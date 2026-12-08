/*
# Módulo Financeiro — transações, integridade e RPCs

1. Regras de integridade
- A soma das parcelas deve ser exatamente igual ao valor total da conta. A validação
  é feita por constraint trigger diferível, para permitir criar conta + parcelas na
  mesma transação.
- Parcela com pagamento registrado não pode ter o valor reduzido/alterado.
- Pagamento não pode exceder o saldo da parcela.
- Conta cancelada não pode ser editada nem reaberta.
- Conta com pagamento ativo não pode ser cancelada antes do estorno.
- O mesmo pagamento não é registrado duas vezes: `client_token` único + operação idempotente.

2. Funções de histórico
- Toda criação, edição, cancelamento, pagamento, estorno e alteração de parcela gera
  uma linha em `financial_history` com o usuário responsável.

3. RPCs transacionais (SECURITY DEFINER, search_path fixo)
- `create_financial_account`: cria conta + parcelas + fornecedor/cliente se necessário.
- `update_financial_account`: edita metadados e, sem pagamentos, substitui parcelas.
- `update_financial_installment`: edita uma parcela e reajusta o total da conta.
- `register_financial_payment`: registra pagamento parcial/total de forma idempotente.
- `reverse_financial_payment`: estorna um pagamento sem apagar histórico.
- `cancel_financial_account`: cancelamento lógico, bloqueado se houver pagamento ativo.

4. Permissões
- Todas as RPCs verificam `public.is_financeiro_or_admin()` no backend.
- Perfil Consulta não executa nenhuma RPC de escrita.
- Funções de trigger/auxiliares não são executáveis por clientes.
*/

-- ============ HISTÓRICO ============

CREATE OR REPLACE FUNCTION public.financial_log(
  p_account_id uuid,
  p_entity text,
  p_entity_id uuid,
  p_action text,
  p_details jsonb DEFAULT '{}'::jsonb,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.financial_history (account_id, entity, entity_id, action, details, user_id)
  VALUES (p_account_id, p_entity, p_entity_id, p_action, COALESCE(p_details, '{}'::jsonb), p_user_id);
$$;

-- ============ VALIDAÇÃO TOTAL x PARCELAS (DIFERÍVEL) ============

CREATE OR REPLACE FUNCTION public.check_financial_account_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id uuid;
  v_total numeric(14, 2);
  v_sum numeric(14, 2);
BEGIN
  IF TG_TABLE_NAME = 'financial_accounts' THEN
    v_account_id := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    v_account_id := OLD.account_id;
  ELSE
    v_account_id := NEW.account_id;
  END IF;

  SELECT total_amount INTO v_total
  FROM public.financial_accounts
  WHERE id = v_account_id;

  -- Conta removida (cascade): nada a validar.
  IF v_total IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_sum
  FROM public.financial_installments
  WHERE account_id = v_account_id;

  IF ROUND(v_sum, 2) <> ROUND(v_total, 2) THEN
    RAISE EXCEPTION 'A soma das parcelas (%.2f) deve ser igual ao valor total da conta (%.2f).', v_sum, v_total;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_financial_account_total ON public.financial_accounts;

CREATE CONSTRAINT TRIGGER trg_check_financial_account_total
AFTER INSERT OR UPDATE ON public.financial_accounts
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.check_financial_account_total();

DROP TRIGGER IF EXISTS trg_check_financial_installments_total ON public.financial_installments;

CREATE CONSTRAINT TRIGGER trg_check_financial_installments_total
AFTER INSERT OR UPDATE OR DELETE ON public.financial_installments
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.check_financial_account_total();

-- ============ PROTEÇÃO DAS CONTAS ============

CREATE OR REPLACE FUNCTION public.guard_financial_account_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.cancelled_at IS NOT NULL
       AND length(btrim(COALESCE(NEW.cancel_reason, ''))) = 0 THEN
      RAISE EXCEPTION 'Informe o motivo do cancelamento.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.kind <> OLD.kind
     AND EXISTS (SELECT 1 FROM public.financial_payments WHERE account_id = NEW.id) THEN
    RAISE EXCEPTION 'O tipo da conta não pode ser alterado após o registro de pagamentos.';
  END IF;

  IF OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS NULL THEN
    RAISE EXCEPTION 'Conta cancelada não pode ser reaberta.';
  END IF;

  IF OLD.cancelled_at IS NOT NULL
     AND NEW.cancelled_at IS NOT NULL
     AND (
       NEW.description IS DISTINCT FROM OLD.description
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.category_id IS DISTINCT FROM OLD.category_id
       OR NEW.counterparty_id IS DISTINCT FROM OLD.counterparty_id
       OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
       OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
       OR NEW.notes IS DISTINCT FROM OLD.notes
     ) THEN
    RAISE EXCEPTION 'Conta cancelada não pode ser alterada.';
  END IF;

  IF NEW.cancelled_at IS NOT NULL
     AND OLD.cancelled_at IS NULL
     AND length(btrim(COALESCE(NEW.cancel_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Informe o motivo do cancelamento.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_financial_account_write ON public.financial_accounts;

CREATE TRIGGER trg_guard_financial_account_write
BEFORE INSERT OR UPDATE ON public.financial_accounts
FOR EACH ROW EXECUTE FUNCTION public.guard_financial_account_write();

-- ============ PROTEÇÃO DAS PARCELAS ============

CREATE OR REPLACE FUNCTION public.guard_financial_installment_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cancelled_at timestamptz;
  v_account_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.paid_amount > 0 THEN
      RAISE EXCEPTION 'Parcela com pagamento registrado não pode ser excluída.';
    END IF;
    RETURN OLD;
  END IF;

  v_account_id := NEW.account_id;
  SELECT cancelled_at INTO v_cancelled_at
  FROM public.financial_accounts
  WHERE id = v_account_id;

  IF v_cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Conta cancelada não pode ter parcelas alteradas.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.account_id <> OLD.account_id THEN
      RAISE EXCEPTION 'A parcela não pode ser movida para outra conta.';
    END IF;

    IF NEW.amount IS DISTINCT FROM OLD.amount AND OLD.paid_amount > 0 THEN
      RAISE EXCEPTION 'Parcela com pagamento registrado não pode ter o valor alterado.';
    END IF;

    IF NEW.paid_amount < 0 OR NEW.paid_amount > NEW.amount THEN
      RAISE EXCEPTION 'O valor pago da parcela é inválido.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_financial_installment_write ON public.financial_installments;

CREATE TRIGGER trg_guard_financial_installment_write
BEFORE INSERT OR UPDATE OR DELETE ON public.financial_installments
FOR EACH ROW EXECUTE FUNCTION public.guard_financial_installment_write();

-- ============ PROTEÇÃO DOS PAGAMENTOS ============

CREATE OR REPLACE FUNCTION public.guard_financial_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_installment public.financial_installments%ROWTYPE;
  v_cancelled_at timestamptz;
BEGIN
  IF NEW.amount <= 0 THEN
    RAISE EXCEPTION 'O valor do pagamento deve ser maior que zero.';
  END IF;

  SELECT * INTO v_installment
  FROM public.financial_installments
  WHERE id = NEW.installment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parcela não encontrada.';
  END IF;

  IF NEW.account_id <> v_installment.account_id THEN
    RAISE EXCEPTION 'A parcela não pertence à conta informada.';
  END IF;

  SELECT cancelled_at INTO v_cancelled_at
  FROM public.financial_accounts
  WHERE id = v_installment.account_id;

  IF v_cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Não é possível registrar pagamento em conta cancelada.';
  END IF;

  IF NEW.amount > (v_installment.amount - v_installment.paid_amount) THEN
    RAISE EXCEPTION 'O valor informado excede o saldo da parcela.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_financial_payment ON public.financial_payments;

CREATE TRIGGER trg_guard_financial_payment
BEFORE INSERT ON public.financial_payments
FOR EACH ROW EXECUTE FUNCTION public.guard_financial_payment();

CREATE OR REPLACE FUNCTION public.apply_financial_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sequence integer;
BEGIN
  UPDATE public.financial_installments
  SET
    paid_amount = paid_amount + NEW.amount,
    last_payment_at = GREATEST(COALESCE(last_payment_at, NEW.paid_at), NEW.paid_at),
    settled_at = CASE
      WHEN paid_amount + NEW.amount >= amount THEN now()
      ELSE settled_at
    END
  WHERE id = NEW.installment_id;

  SELECT sequence INTO v_sequence
  FROM public.financial_installments
  WHERE id = NEW.installment_id;

  PERFORM public.financial_log(
    NEW.account_id,
    'payment',
    NEW.id,
    'payment_registered',
    jsonb_build_object(
      'installment_id', NEW.installment_id,
      'sequence', v_sequence,
      'amount', NEW.amount,
      'paid_at', NEW.paid_at,
      'method', NEW.method
    ),
    NEW.created_by
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_apply_financial_payment ON public.financial_payments;

CREATE TRIGGER trg_apply_financial_payment
AFTER INSERT ON public.financial_payments
FOR EACH ROW EXECUTE FUNCTION public.apply_financial_payment();

CREATE OR REPLACE FUNCTION public.revert_financial_payment_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sequence integer;
BEGIN
  IF OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL THEN
    UPDATE public.financial_installments
    SET
      paid_amount = GREATEST(paid_amount - NEW.amount, 0),
      settled_at = NULL,
      last_payment_at = (
        SELECT MAX(paid_at)
        FROM public.financial_payments
        WHERE installment_id = NEW.installment_id
          AND reversed_at IS NULL
          AND id <> NEW.id
      )
    WHERE id = NEW.installment_id;

    SELECT sequence INTO v_sequence
    FROM public.financial_installments
    WHERE id = NEW.installment_id;

    PERFORM public.financial_log(
      NEW.account_id,
      'payment',
      NEW.id,
      'payment_reversed',
      jsonb_build_object(
        'installment_id', NEW.installment_id,
        'sequence', v_sequence,
        'amount', NEW.amount,
        'reason', NEW.reversal_reason
      ),
      NEW.reversed_by
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_revert_financial_payment_balance ON public.financial_payments;

CREATE TRIGGER trg_revert_financial_payment_balance
AFTER UPDATE ON public.financial_payments
FOR EACH ROW EXECUTE FUNCTION public.revert_financial_payment_balance();

-- ============ CRIAÇÃO DE CONTA ============

CREATE OR REPLACE FUNCTION public.create_financial_account(
  p_kind text,
  p_description text,
  p_counterparty_id uuid,
  p_counterparty_name text,
  p_counterparty_kind text,
  p_category_id uuid,
  p_total_amount numeric,
  p_issue_date date,
  p_payment_method text,
  p_notes text,
  p_installments jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id uuid;
  v_counterparty_id uuid := p_counterparty_id;
  v_total numeric(14, 2) := ROUND(COALESCE(p_total_amount, 0), 2);
  v_item jsonb;
  v_amount numeric(14, 2);
  v_due date;
  v_sum numeric(14, 2) := 0;
  v_seq integer := 0;
  v_name text := btrim(COALESCE(p_counterparty_name, ''));
  v_cp_kind text;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a alterar dados financeiros.';
  END IF;

  IF p_kind NOT IN ('payable', 'receivable') THEN
    RAISE EXCEPTION 'Tipo de conta inválido.';
  END IF;

  IF length(btrim(COALESCE(p_description, ''))) = 0 THEN
    RAISE EXCEPTION 'Informe a descrição da conta.';
  END IF;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'O valor total deve ser maior que zero.';
  END IF;

  IF p_issue_date IS NULL THEN
    RAISE EXCEPTION 'Informe a data de emissão.';
  END IF;

  IF p_installments IS NULL
     OR jsonb_typeof(p_installments) <> 'array'
     OR jsonb_array_length(p_installments) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma parcela.';
  END IF;

  IF v_counterparty_id IS NULL AND v_name <> '' THEN
    SELECT id INTO v_counterparty_id
    FROM public.counterparties
    WHERE lower(btrim(name)) = lower(v_name)
    LIMIT 1;

    IF v_counterparty_id IS NULL THEN
      v_cp_kind := CASE WHEN p_kind = 'payable' THEN 'supplier' ELSE 'customer' END;
      IF p_counterparty_kind IN ('supplier', 'customer', 'both') THEN
        v_cp_kind := p_counterparty_kind;
      END IF;

      INSERT INTO public.counterparties (name, kind, created_by, updated_by)
      VALUES (v_name, v_cp_kind, auth.uid(), auth.uid())
      RETURNING id INTO v_counterparty_id;
    END IF;
  END IF;

  INSERT INTO public.financial_accounts (
    kind,
    description,
    counterparty_id,
    category_id,
    total_amount,
    issue_date,
    payment_method,
    notes,
    created_by,
    updated_by
  ) VALUES (
    p_kind,
    btrim(p_description),
    v_counterparty_id,
    p_category_id,
    v_total,
    p_issue_date,
    NULLIF(btrim(COALESCE(p_payment_method, '')), ''),
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    auth.uid(),
    auth.uid()
  )
  RETURNING id INTO v_account_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_installments)
  LOOP
    v_seq := v_seq + 1;
    v_amount := ROUND(COALESCE((v_item->>'amount')::numeric, 0), 2);
    v_due := (v_item->>'due_date')::date;

    IF v_amount <= 0 THEN
      RAISE EXCEPTION 'O valor da parcela % deve ser maior que zero.', v_seq;
    END IF;

    IF v_due IS NULL THEN
      RAISE EXCEPTION 'Informe o vencimento da parcela %.', v_seq;
    END IF;

    INSERT INTO public.financial_installments (account_id, sequence, amount, due_date)
    VALUES (v_account_id, v_seq, v_amount, v_due);

    v_sum := v_sum + v_amount;
  END LOOP;

  IF ROUND(v_sum, 2) <> v_total THEN
    RAISE EXCEPTION 'A soma das parcelas (%.2f) deve ser igual ao valor total da conta (%.2f).', v_sum, v_total;
  END IF;

  PERFORM public.financial_log(
    v_account_id,
    'account',
    v_account_id,
    'created',
    jsonb_build_object(
      'kind', p_kind,
      'description', btrim(p_description),
      'total_amount', v_total,
      'installments', v_seq,
      'counterparty_id', v_counterparty_id
    )
  );

  RETURN jsonb_build_object(
    'account_id', v_account_id,
    'counterparty_id', v_counterparty_id
  );
END;
$$;

-- ============ EDIÇÃO DE CONTA ============

CREATE OR REPLACE FUNCTION public.update_financial_account(
  p_account_id uuid,
  p_description text,
  p_counterparty_id uuid,
  p_counterparty_name text,
  p_counterparty_kind text,
  p_category_id uuid,
  p_issue_date date,
  p_payment_method text,
  p_notes text,
  p_total_amount numeric DEFAULT NULL,
  p_installments jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account public.financial_accounts%ROWTYPE;
  v_counterparty_id uuid := p_counterparty_id;
  v_name text := btrim(COALESCE(p_counterparty_name, ''));
  v_cp_kind text;
  v_item jsonb;
  v_amount numeric(14, 2);
  v_due date;
  v_sum numeric(14, 2) := 0;
  v_seq integer := 0;
  v_total numeric(14, 2);
  v_has_payments boolean;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a alterar dados financeiros.';
  END IF;

  SELECT * INTO v_account
  FROM public.financial_accounts
  WHERE id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta não encontrada.';
  END IF;

  IF v_account.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Conta cancelada não pode ser editada.';
  END IF;

  IF length(btrim(COALESCE(p_description, ''))) = 0 THEN
    RAISE EXCEPTION 'Informe a descrição da conta.';
  END IF;

  IF p_issue_date IS NULL THEN
    RAISE EXCEPTION 'Informe a data de emissão.';
  END IF;

  IF v_counterparty_id IS NULL AND v_name <> '' THEN
    SELECT id INTO v_counterparty_id
    FROM public.counterparties
    WHERE lower(btrim(name)) = lower(v_name)
    LIMIT 1;

    IF v_counterparty_id IS NULL THEN
      v_cp_kind := CASE WHEN v_account.kind = 'payable' THEN 'supplier' ELSE 'customer' END;
      IF p_counterparty_kind IN ('supplier', 'customer', 'both') THEN
        v_cp_kind := p_counterparty_kind;
      END IF;

      INSERT INTO public.counterparties (name, kind, created_by, updated_by)
      VALUES (v_name, v_cp_kind, auth.uid(), auth.uid())
      RETURNING id INTO v_counterparty_id;
    END IF;
  END IF;

  v_total := v_account.total_amount;

  IF p_installments IS NOT NULL THEN
    IF jsonb_typeof(p_installments) <> 'array' OR jsonb_array_length(p_installments) = 0 THEN
      RAISE EXCEPTION 'Informe ao menos uma parcela.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.financial_payments WHERE account_id = p_account_id
    ) INTO v_has_payments;

    IF v_has_payments THEN
      RAISE EXCEPTION 'Não é possível alterar as parcelas de uma conta com pagamentos registrados.';
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_installments)
    LOOP
      v_amount := ROUND(COALESCE((v_item->>'amount')::numeric, 0), 2);
      v_due := (v_item->>'due_date')::date;

      IF v_amount <= 0 THEN
        RAISE EXCEPTION 'Todas as parcelas devem ter valor maior que zero.';
      END IF;

      IF v_due IS NULL THEN
        RAISE EXCEPTION 'Informe o vencimento de todas as parcelas.';
      END IF;

      v_sum := v_sum + v_amount;
    END LOOP;

    IF p_total_amount IS NOT NULL AND ROUND(p_total_amount, 2) <> ROUND(v_sum, 2) THEN
      RAISE EXCEPTION 'A soma das parcelas (%.2f) deve ser igual ao valor total (%.2f).', v_sum, ROUND(p_total_amount, 2);
    END IF;

    v_total := ROUND(v_sum, 2);

    DELETE FROM public.financial_installments WHERE account_id = p_account_id;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_installments)
    LOOP
      v_seq := v_seq + 1;
      v_amount := ROUND((v_item->>'amount')::numeric, 2);
      v_due := (v_item->>'due_date')::date;

      INSERT INTO public.financial_installments (account_id, sequence, amount, due_date)
      VALUES (p_account_id, v_seq, v_amount, v_due);
    END LOOP;
  ELSIF p_total_amount IS NOT NULL THEN
    SELECT COALESCE(SUM(amount), 0) INTO v_sum
    FROM public.financial_installments
    WHERE account_id = p_account_id;

    IF ROUND(p_total_amount, 2) <> ROUND(v_sum, 2) THEN
      RAISE EXCEPTION 'O valor total deve ser igual à soma das parcelas (%.2f).', v_sum;
    END IF;

    v_total := ROUND(p_total_amount, 2);
  END IF;

  UPDATE public.financial_accounts
  SET
    description = btrim(p_description),
    counterparty_id = v_counterparty_id,
    category_id = p_category_id,
    total_amount = v_total,
    issue_date = p_issue_date,
    payment_method = NULLIF(btrim(COALESCE(p_payment_method, '')), ''),
    notes = NULLIF(btrim(COALESCE(p_notes, '')), ''),
    updated_by = auth.uid()
  WHERE id = p_account_id;

  PERFORM public.financial_log(
    p_account_id,
    'account',
    p_account_id,
    CASE WHEN p_installments IS NOT NULL THEN 'installments_replaced' ELSE 'updated' END,
    jsonb_build_object(
      'description', btrim(p_description),
      'total_amount', v_total,
      'previous_total_amount', v_account.total_amount,
      'installments', v_seq,
      'counterparty_id', v_counterparty_id
    )
  );

  RETURN jsonb_build_object(
    'account_id', p_account_id,
    'total_amount', v_total,
    'counterparty_id', v_counterparty_id
  );
END;
$$;

-- ============ EDIÇÃO DE PARCELA ============

CREATE OR REPLACE FUNCTION public.update_financial_installment(
  p_installment_id uuid,
  p_amount numeric,
  p_due_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_installment public.financial_installments%ROWTYPE;
  v_account public.financial_accounts%ROWTYPE;
  v_new_total numeric(14, 2);
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a alterar dados financeiros.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Informe um valor válido para a parcela.';
  END IF;

  IF p_due_date IS NULL THEN
    RAISE EXCEPTION 'Informe o vencimento da parcela.';
  END IF;

  SELECT * INTO v_installment
  FROM public.financial_installments
  WHERE id = p_installment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parcela não encontrada.';
  END IF;

  SELECT * INTO v_account
  FROM public.financial_accounts
  WHERE id = v_installment.account_id
  FOR UPDATE;

  IF v_account.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Conta cancelada não pode ser editada.';
  END IF;

  IF v_installment.paid_amount > 0
     AND ROUND(p_amount, 2) <> v_installment.amount THEN
    RAISE EXCEPTION 'Parcela com pagamento registrado não pode ter o valor alterado.';
  END IF;

  IF ROUND(p_amount, 2) < v_installment.paid_amount THEN
    RAISE EXCEPTION 'O valor da parcela não pode ser menor que o valor já pago.';
  END IF;

  UPDATE public.financial_installments
  SET amount = ROUND(p_amount, 2), due_date = p_due_date
  WHERE id = p_installment_id;

  SELECT COALESCE(SUM(amount), 0) INTO v_new_total
  FROM public.financial_installments
  WHERE account_id = v_installment.account_id;

  UPDATE public.financial_accounts
  SET total_amount = v_new_total, updated_by = auth.uid()
  WHERE id = v_installment.account_id;

  PERFORM public.financial_log(
    v_installment.account_id,
    'installment',
    p_installment_id,
    'installment_updated',
    jsonb_build_object(
      'sequence', v_installment.sequence,
      'old_amount', v_installment.amount,
      'amount', ROUND(p_amount, 2),
      'old_due_date', v_installment.due_date,
      'due_date', p_due_date,
      'total_amount', v_new_total
    )
  );

  RETURN jsonb_build_object(
    'account_id', v_installment.account_id,
    'total_amount', v_new_total
  );
END;
$$;

-- ============ PAGAMENTO / RECEBIMENTO ============

CREATE OR REPLACE FUNCTION public.register_financial_payment(
  p_installment_id uuid,
  p_amount numeric,
  p_paid_at date,
  p_method text,
  p_notes text,
  p_client_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_installment public.financial_installments%ROWTYPE;
  v_account public.financial_accounts%ROWTYPE;
  v_payment_id uuid;
  v_installment_id uuid := p_installment_id;
  v_duplicate boolean := false;
  v_result jsonb;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a registrar pagamentos.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Informe um valor de pagamento válido.';
  END IF;

  IF p_client_token IS NULL THEN
    RAISE EXCEPTION 'Token da operação ausente.';
  END IF;

  SELECT id, installment_id INTO v_payment_id, v_installment_id
  FROM public.financial_payments
  WHERE client_token = p_client_token;

  IF v_payment_id IS NOT NULL THEN
    v_duplicate := true;
  ELSE
    v_installment_id := p_installment_id;

    SELECT * INTO v_installment
    FROM public.financial_installments
    WHERE id = p_installment_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Parcela não encontrada.';
    END IF;

    SELECT * INTO v_account
    FROM public.financial_accounts
    WHERE id = v_installment.account_id;

    IF v_account.cancelled_at IS NOT NULL THEN
      RAISE EXCEPTION 'Conta cancelada não pode receber pagamentos.';
    END IF;

    IF ROUND(p_amount, 2) > (v_installment.amount - v_installment.paid_amount) THEN
      RAISE EXCEPTION 'O valor informado excede o saldo da parcela.';
    END IF;

    BEGIN
      INSERT INTO public.financial_payments (
        account_id,
        installment_id,
        amount,
        paid_at,
        method,
        notes,
        client_token,
        created_by
      ) VALUES (
        v_installment.account_id,
        p_installment_id,
        ROUND(p_amount, 2),
        COALESCE(p_paid_at, current_date),
        NULLIF(btrim(COALESCE(p_method, '')), ''),
        NULLIF(btrim(COALESCE(p_notes, '')), ''),
        p_client_token,
        auth.uid()
      )
      RETURNING id INTO v_payment_id;
    EXCEPTION WHEN unique_violation THEN
      SELECT id, installment_id INTO v_payment_id, v_installment_id
      FROM public.financial_payments
      WHERE client_token = p_client_token;

      v_duplicate := true;
    END;
  END IF;

  SELECT jsonb_build_object(
    'payment_id', v_payment_id,
    'duplicate', v_duplicate,
    'installment_id', v_installment_id,
    'amount', i.amount,
    'paid_amount', i.paid_amount,
    'remaining', i.amount - i.paid_amount,
    'settled', i.paid_amount >= i.amount
  ) INTO v_result
  FROM public.financial_installments i
  WHERE i.id = v_installment_id;

  RETURN v_result;
END;
$$;

-- ============ ESTORNO ============

CREATE OR REPLACE FUNCTION public.reverse_financial_payment(
  p_payment_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.financial_payments%ROWTYPE;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a estornar pagamentos.';
  END IF;

  IF length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Informe o motivo do estorno.';
  END IF;

  SELECT * INTO v_payment
  FROM public.financial_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento não encontrado.';
  END IF;

  IF v_payment.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este pagamento já foi estornado.';
  END IF;

  UPDATE public.financial_payments
  SET
    reversed_at = now(),
    reversed_by = auth.uid(),
    reversal_reason = btrim(p_reason)
  WHERE id = p_payment_id;

  RETURN jsonb_build_object(
    'payment_id', p_payment_id,
    'account_id', v_payment.account_id,
    'installment_id', v_payment.installment_id,
    'reversed', true
  );
END;
$$;

-- ============ CANCELAMENTO ============

CREATE OR REPLACE FUNCTION public.cancel_financial_account(
  p_account_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account public.financial_accounts%ROWTYPE;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a cancelar contas.';
  END IF;

  IF length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Informe o motivo do cancelamento.';
  END IF;

  SELECT * INTO v_account
  FROM public.financial_accounts
  WHERE id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta não encontrada.';
  END IF;

  IF v_account.cancelled_at IS NOT NULL THEN
    RETURN jsonb_build_object('account_id', p_account_id, 'already_cancelled', true);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.financial_payments
    WHERE account_id = p_account_id AND reversed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Estorne os pagamentos registrados antes de cancelar a conta.';
  END IF;

  UPDATE public.financial_accounts
  SET
    cancelled_at = now(),
    cancelled_by = auth.uid(),
    cancel_reason = btrim(p_reason)
  WHERE id = p_account_id;

  PERFORM public.financial_log(
    p_account_id,
    'account',
    p_account_id,
    'cancelled',
    jsonb_build_object('reason', btrim(p_reason))
  );

  RETURN jsonb_build_object('account_id', p_account_id, 'cancelled', true);
END;
$$;

-- ============ PERMISSÕES ============

REVOKE EXECUTE ON FUNCTION public.financial_log(uuid, text, uuid, text, jsonb, uuid) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.check_financial_account_total() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.guard_financial_account_write() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.guard_financial_installment_write() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.guard_financial_payment() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.apply_financial_payment() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.revert_financial_payment_balance() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.create_financial_account(text, text, uuid, text, text, uuid, numeric, date, text, text, jsonb) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.update_financial_account(uuid, text, uuid, text, text, uuid, date, text, text, numeric, jsonb) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.update_financial_installment(uuid, numeric, date) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.register_financial_payment(uuid, numeric, date, text, text, uuid) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.reverse_financial_payment(uuid, text) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.cancel_financial_account(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_financial_account(text, text, uuid, text, text, uuid, numeric, date, text, text, jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.update_financial_account(uuid, text, uuid, text, text, uuid, date, text, text, numeric, jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.update_financial_installment(uuid, numeric, date) TO authenticated;

GRANT EXECUTE ON FUNCTION public.register_financial_payment(uuid, numeric, date, text, text, uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.reverse_financial_payment(uuid, text) TO authenticated;

GRANT EXECUTE ON FUNCTION public.cancel_financial_account(uuid, text) TO authenticated;
