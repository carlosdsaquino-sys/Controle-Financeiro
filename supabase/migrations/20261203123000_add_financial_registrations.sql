/*
# Módulo Financeiro — Cadastros e categorias financeiras independentes

1. Reutiliza `public.counterparties` para clientes/fornecedores (`customer`, `supplier`, `both`),
   adicionando `address` sem remover dados. Nome normalizado continua único.
2. Adiciona validação CPF/CNPJ somente quando `document` é informado; documentos
   antigos inválidos não são reescritos. Não exige CPF/CNPJ.
3. Cria `public.financial_categories`, separada de `public.categories` (despesas).
   Possui `purpose` (`payable`, `receivable`, `both`) e `active`; não há exclusão.
4. Adiciona `financial_accounts.financial_category_id`, preservando `category_id`
   legado e todos os dados. Não migra nem limpa categorias existentes.
5. Adiciona RPCs v2 transacionais e não destrutivas `create_financial_account_v2`
   e `update_financial_account_v2`. RPCs antigas permanecem disponíveis.
6. RLS: leitura autenticada; escrita somente `is_financeiro_or_admin()`.
   Clientes/fornecedores podem ser excluídos somente sem referências, pelas
   mesmas roles; categorias financeiras são desativadas, não excluídas.
*/

ALTER TABLE public.counterparties
  ADD COLUMN IF NOT EXISTS address text;

CREATE OR REPLACE FUNCTION public.is_valid_cpf_cnpj(p_document text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_digits text;
  v_sum integer := 0;
  v_check integer;
  v_index integer;
  v_weights integer[];
BEGIN
  v_digits := regexp_replace(btrim(COALESCE(p_document, '')), '[.\-/[:space:]]', '', 'g');
  IF v_digits = '' THEN RETURN true; END IF;
  IF v_digits !~ '^[0-9]+$' THEN RETURN false; END IF;
  IF length(v_digits) NOT IN (11, 14) THEN RETURN false; END IF;
  IF v_digits ~ '^([0-9])\1+$' THEN RETURN false; END IF;

  IF length(v_digits) = 11 THEN
    v_sum := 0;
    FOR v_index IN 1..9 LOOP
      v_sum := v_sum + substr(v_digits, v_index, 1)::integer * (11 - v_index);
    END LOOP;
    v_check := (v_sum * 10) % 11;
    IF v_check = 10 THEN v_check := 0; END IF;
    IF v_check <> substr(v_digits, 10, 1)::integer THEN RETURN false; END IF;

    v_sum := 0;
    FOR v_index IN 1..10 LOOP
      v_sum := v_sum + substr(v_digits, v_index, 1)::integer * (12 - v_index);
    END LOOP;
    v_check := (v_sum * 10) % 11;
    IF v_check = 10 THEN v_check := 0; END IF;
    IF v_check <> substr(v_digits, 11, 1)::integer THEN RETURN false; END IF;
    RETURN true;
  END IF;

  v_weights := ARRAY[5,4,3,2,9,8,7,6,5,4,3,2];
  v_sum := 0;
  FOR v_index IN 1..12 LOOP
    v_sum := v_sum + substr(v_digits, v_index, 1)::integer * v_weights[v_index];
  END LOOP;
  v_check := 11 - (v_sum % 11);
  IF v_check >= 10 THEN v_check := 0; END IF;
  IF v_check <> substr(v_digits, 13, 1)::integer THEN RETURN false; END IF;

  v_weights := ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2];
  v_sum := 0;
  FOR v_index IN 1..13 LOOP
    v_sum := v_sum + substr(v_digits, v_index, 1)::integer * v_weights[v_index];
  END LOOP;
  v_check := 11 - (v_sum % 11);
  IF v_check >= 10 THEN v_check := 0; END IF;
  IF v_check <> substr(v_digits, 14, 1)::integer THEN RETURN false; END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_counterparty_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  NEW.document := NULLIF(btrim(COALESCE(NEW.document, '')), '');
  NEW.email := NULLIF(btrim(COALESCE(NEW.email, '')), '');
  NEW.address := NULLIF(btrim(COALESCE(NEW.address, '')), '');
  NEW.notes := NULLIF(btrim(COALESCE(NEW.notes, '')), '');

  IF NOT public.is_valid_cpf_cnpj(NEW.document) THEN
    RAISE EXCEPTION 'CPF/CNPJ inválido.';
  END IF;
  IF NEW.email IS NOT NULL
     AND NEW.email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' THEN
    RAISE EXCEPTION 'E-mail inválido.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_counterparty_write ON public.counterparties;

CREATE TRIGGER trg_guard_counterparty_write
BEFORE INSERT OR UPDATE ON public.counterparties
FOR EACH ROW EXECUTE FUNCTION public.guard_counterparty_write();

REVOKE EXECUTE ON FUNCTION public.guard_counterparty_write() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.is_valid_cpf_cnpj(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_valid_cpf_cnpj(text) TO authenticated;

DROP POLICY IF EXISTS "Financeiro or admin can delete counterparties" ON public.counterparties;

CREATE POLICY "Financeiro or admin can delete counterparties"
ON public.counterparties FOR DELETE
TO authenticated
USING (public.is_financeiro_or_admin());

GRANT DELETE ON public.counterparties TO authenticated;

CREATE TABLE IF NOT EXISTS public.financial_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description text,
  purpose text NOT NULL DEFAULT 'both' CHECK (purpose IN ('payable', 'receivable', 'both')),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_financial_categories_name_norm
  ON public.financial_categories (lower(btrim(name)));

CREATE INDEX IF NOT EXISTS idx_financial_categories_purpose_active
  ON public.financial_categories (purpose, active);

DROP TRIGGER IF EXISTS trg_financial_categories_updated_at ON public.financial_categories;

CREATE TRIGGER trg_financial_categories_updated_at
BEFORE UPDATE ON public.financial_categories
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.financial_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated can read financial categories" ON public.financial_categories;

CREATE POLICY "Authenticated can read financial categories"
ON public.financial_categories FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert financial categories" ON public.financial_categories;

CREATE POLICY "Financeiro or admin can insert financial categories"
ON public.financial_categories FOR INSERT TO authenticated
WITH CHECK (public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can update financial categories" ON public.financial_categories;

CREATE POLICY "Financeiro or admin can update financial categories"
ON public.financial_categories FOR UPDATE TO authenticated
USING (public.is_financeiro_or_admin())
WITH CHECK (public.is_financeiro_or_admin());

GRANT SELECT, INSERT, UPDATE ON public.financial_categories TO authenticated;

ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS financial_category_id uuid
  REFERENCES public.financial_categories(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_financial_accounts_financial_category
  ON public.financial_accounts (financial_category_id);

-- RPC v2: mantém category_id legado e usa somente financial_category_id no novo fluxo.
CREATE OR REPLACE FUNCTION public.create_financial_account_v2(
  p_kind text,
  p_description text,
  p_counterparty_id uuid,
  p_counterparty_name text,
  p_counterparty_kind text,
  p_financial_category_id uuid,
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
  v_result jsonb;
  v_account_id uuid;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a alterar dados financeiros.';
  END IF;

  IF p_financial_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_categories
    WHERE id = p_financial_category_id
      AND active = true
      AND purpose IN (p_kind, 'both')
  ) THEN
    RAISE EXCEPTION 'Categoria financeira inativa ou incompatível com a finalidade da conta.';
  END IF;

  v_result := public.create_financial_account(
    p_kind, p_description, p_counterparty_id, p_counterparty_name,
    p_counterparty_kind, NULL, p_total_amount, p_issue_date,
    p_payment_method, p_notes, p_installments
  );
  v_account_id := (v_result->>'account_id')::uuid;

  UPDATE public.financial_accounts
  SET financial_category_id = p_financial_category_id, updated_by = auth.uid()
  WHERE id = v_account_id;

  RETURN v_result || jsonb_build_object('financial_category_id', p_financial_category_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_financial_account_v2(
  p_account_id uuid,
  p_description text,
  p_counterparty_id uuid,
  p_counterparty_name text,
  p_counterparty_kind text,
  p_financial_category_id uuid,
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
  v_result jsonb;
  v_kind text;
  v_legacy_category_id uuid;
  v_current_financial_category_id uuid;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Não autorizado a alterar dados financeiros.';
  END IF;

  SELECT kind, category_id, financial_category_id
  INTO v_kind, v_legacy_category_id, v_current_financial_category_id
  FROM public.financial_accounts WHERE id = p_account_id;

  IF v_kind IS NULL THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;

  IF p_financial_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_categories
    WHERE id = p_financial_category_id
      AND (active = true OR id = v_current_financial_category_id)
      AND purpose IN (v_kind, 'both')
  ) THEN
    RAISE EXCEPTION 'Categoria financeira inativa ou incompatível com a finalidade da conta.';
  END IF;

  -- A função antiga recebe a category_id legado atual, portanto não limpa nem mistura categorias.
  v_result := public.update_financial_account(
    p_account_id, p_description, p_counterparty_id, p_counterparty_name,
    p_counterparty_kind, v_legacy_category_id, p_issue_date,
    p_payment_method, p_notes, p_total_amount, p_installments
  );

  UPDATE public.financial_accounts
  SET financial_category_id = p_financial_category_id, updated_by = auth.uid()
  WHERE id = p_account_id;

  RETURN v_result || jsonb_build_object('financial_category_id', p_financial_category_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_financial_account_v2(text, text, uuid, text, text, uuid, numeric, date, text, text, jsonb) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.update_financial_account_v2(uuid, text, uuid, text, text, uuid, date, text, text, numeric, jsonb) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_financial_account_v2(text, text, uuid, text, text, uuid, numeric, date, text, text, jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.update_financial_account_v2(uuid, text, uuid, text, text, uuid, date, text, text, numeric, jsonb) TO authenticated;
