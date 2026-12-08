/*
# Módulo Financeiro — estrutura de Contas a Pagar e Contas a Receber

1. Novas tabelas
- `counterparties`: fornecedores e clientes em um único cadastro, com `kind`
  (`supplier`, `customer`, `both`). Nome normalizado é único para evitar duplicidade.
- `financial_accounts`: conta a pagar ou a receber. Guarda valor total, emissão,
  categoria, forma de pagamento, observações e cancelamento lógico (sem apagar histórico).
- `financial_installments`: parcelas independentes, com valor, vencimento, valor pago,
  data do último pagamento e marcação de quitação.
- `financial_payments`: movimentações de pagamento/recebimento. Cada linha é um
  lançamento imutável; estorno é registrado por `reversed_at`, nunca por exclusão.
- `financial_attachments`: metadados de comprovantes no bucket privado
  `financial-receipts`, vinculados à conta, parcela ou pagamento.
- `financial_history`: trilha de auditoria do módulo, com usuário responsável,
  entidade, ação e detalhes em JSON.

2. Relacionamentos e integridade
- Valores monetários usam NUMERIC(14,2).
- Uma parcela pertence a uma conta e a soma das parcelas deve ser igual ao total
  (validado por trigger diferível na migration de transações).
- Pagamentos referenciam a parcela e a conta; o saldo pago nunca ultrapassa o valor
  da parcela (CHECK + trigger).
- Exclusão de conta remove parcelas, mas pagamentos são preservados (RESTRICT).
- `financial_attachments` usa ON DELETE SET NULL para parcela e CASCADE para conta/pagamento.

3. Segurança
- RLS habilitado em todas as tabelas.
- Leitura para todos os usuários autenticados (perfil Consulta é somente leitura).
- Escrita direta em contas, parcelas e pagamentos é bloqueada; as operações passam
  pelas RPCs transacionais da migration seguinte, que validam o perfil no backend.
- Cadastro de fornecedores/clientes e anexos: escrita somente financeiro/admin.
- Storage privado `financial-receipts` com políticas de leitura autenticada e
  escrita/remoção somente financeiro/admin.

4. Views
- `financial_accounts_overview`: totais pagos/em aberto, próximo vencimento,
  valores vencidos e status calculado.
- `financial_installments_overview`: status individual de cada parcela.

Nenhuma tabela existente é alterada. Nenhum dado é apagado.
*/

-- ============ TABELAS ============

CREATE TABLE IF NOT EXISTS public.counterparties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 160),
  kind text NOT NULL DEFAULT 'supplier' CHECK (kind IN ('supplier', 'customer', 'both')),
  document text,
  email text,
  phone text,
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_counterparties_name_norm
  ON public.counterparties (lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.financial_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('payable', 'receivable')),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 240),
  counterparty_id uuid REFERENCES public.counterparties(id) ON DELETE RESTRICT,
  category_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT,
  total_amount numeric(14, 2) NOT NULL CHECK (total_amount > 0),
  issue_date date NOT NULL,
  payment_method text,
  notes text,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  cancel_reason text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT financial_accounts_cancel_reason_check
    CHECK (cancelled_at IS NULL OR length(btrim(coalesce(cancel_reason, ''))) > 0)
);

CREATE TABLE IF NOT EXISTS public.financial_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence >= 1),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  due_date date NOT NULL,
  paid_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  last_payment_at date,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_installments_account_sequence_key UNIQUE (account_id, sequence),
  CONSTRAINT financial_installments_paid_limit CHECK (paid_amount <= amount)
);

CREATE TABLE IF NOT EXISTS public.financial_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  installment_id uuid NOT NULL REFERENCES public.financial_installments(id) ON DELETE RESTRICT,
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  paid_at date NOT NULL DEFAULT current_date,
  method text,
  notes text,
  client_token uuid NOT NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reversal_reason text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_payments_client_token_key UNIQUE (client_token)
);

CREATE TABLE IF NOT EXISTS public.financial_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE CASCADE,
  installment_id uuid REFERENCES public.financial_installments(id) ON DELETE SET NULL,
  payment_id uuid REFERENCES public.financial_payments(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  file_size bigint,
  mime_type text,
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.financial_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES public.financial_accounts(id) ON DELETE CASCADE,
  entity text NOT NULL CHECK (entity IN ('account', 'installment', 'payment')),
  entity_id uuid,
  action text NOT NULL CHECK (action IN (
    'created',
    'updated',
    'cancelled',
    'payment_registered',
    'payment_reversed',
    'installment_updated',
    'installments_replaced'
  )),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============ ÍNDICES ============

CREATE INDEX IF NOT EXISTS idx_counterparties_kind_active
  ON public.counterparties (kind, active);

CREATE INDEX IF NOT EXISTS idx_financial_accounts_kind
  ON public.financial_accounts (kind, cancelled_at, issue_date DESC);

CREATE INDEX IF NOT EXISTS idx_financial_accounts_counterparty
  ON public.financial_accounts (counterparty_id);

CREATE INDEX IF NOT EXISTS idx_financial_accounts_category
  ON public.financial_accounts (category_id);

CREATE INDEX IF NOT EXISTS idx_financial_installments_account_due
  ON public.financial_installments (account_id, due_date, sequence);

CREATE INDEX IF NOT EXISTS idx_financial_installments_open_due
  ON public.financial_installments (due_date)
  WHERE paid_amount < amount;

CREATE INDEX IF NOT EXISTS idx_financial_payments_account_date
  ON public.financial_payments (account_id, paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_payments_installment
  ON public.financial_payments (installment_id);

CREATE INDEX IF NOT EXISTS idx_financial_payments_open_date
  ON public.financial_payments (paid_at)
  WHERE reversed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_financial_attachments_account
  ON public.financial_attachments (account_id);

CREATE INDEX IF NOT EXISTS idx_financial_attachments_payment
  ON public.financial_attachments (payment_id);

CREATE INDEX IF NOT EXISTS idx_financial_history_account_date
  ON public.financial_history (account_id, created_at DESC);

-- ============ UPDATED_AT ============
-- Reutiliza public.set_updated_at() criado na migration inicial.

DROP TRIGGER IF EXISTS trg_counterparties_updated_at ON public.counterparties;

CREATE TRIGGER trg_counterparties_updated_at
BEFORE UPDATE ON public.counterparties
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_financial_accounts_updated_at ON public.financial_accounts;

CREATE TRIGGER trg_financial_accounts_updated_at
BEFORE UPDATE ON public.financial_accounts
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_financial_installments_updated_at ON public.financial_installments;

CREATE TRIGGER trg_financial_installments_updated_at
BEFORE UPDATE ON public.financial_installments
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ ROW LEVEL SECURITY ============

ALTER TABLE public.counterparties ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.financial_installments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.financial_payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.financial_attachments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.financial_history ENABLE ROW LEVEL SECURITY;

-- Fornecedores / clientes
DROP POLICY IF EXISTS "Authenticated can read counterparties" ON public.counterparties;

CREATE POLICY "Authenticated can read counterparties"
ON public.counterparties FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert counterparties" ON public.counterparties;

CREATE POLICY "Financeiro or admin can insert counterparties"
ON public.counterparties FOR INSERT
TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND created_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can update counterparties" ON public.counterparties;

CREATE POLICY "Financeiro or admin can update counterparties"
ON public.counterparties FOR UPDATE
TO authenticated
USING (public.is_financeiro_or_admin())
WITH CHECK (public.is_financeiro_or_admin());

-- Contas: leitura para todos; escrita somente pelas RPCs (sem GRANT de INSERT/UPDATE).
DROP POLICY IF EXISTS "Authenticated can read financial accounts" ON public.financial_accounts;

CREATE POLICY "Authenticated can read financial accounts"
ON public.financial_accounts FOR SELECT
TO authenticated
USING (true);

-- Parcelas: leitura para todos; escrita somente pelas RPCs.
DROP POLICY IF EXISTS "Authenticated can read financial installments" ON public.financial_installments;

CREATE POLICY "Authenticated can read financial installments"
ON public.financial_installments FOR SELECT
TO authenticated
USING (true);

-- Pagamentos: leitura para todos; escrita somente pelas RPCs.
DROP POLICY IF EXISTS "Authenticated can read financial payments" ON public.financial_payments;

CREATE POLICY "Authenticated can read financial payments"
ON public.financial_payments FOR SELECT
TO authenticated
USING (true);

-- Anexos: leitura para todos; escrita/remoção financeiro/admin.
DROP POLICY IF EXISTS "Authenticated can read financial attachments" ON public.financial_attachments;

CREATE POLICY "Authenticated can read financial attachments"
ON public.financial_attachments FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert financial attachments" ON public.financial_attachments;

CREATE POLICY "Financeiro or admin can insert financial attachments"
ON public.financial_attachments FOR INSERT
TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND uploaded_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can delete financial attachments" ON public.financial_attachments;

CREATE POLICY "Financeiro or admin can delete financial attachments"
ON public.financial_attachments FOR DELETE
TO authenticated
USING (public.is_financeiro_or_admin());

-- Histórico: leitura para todos; inserts apenas por funções SECURITY DEFINER.
DROP POLICY IF EXISTS "Authenticated can read financial history" ON public.financial_history;

CREATE POLICY "Authenticated can read financial history"
ON public.financial_history FOR SELECT
TO authenticated
USING (true);

-- ============ GRANTS ============

GRANT SELECT, INSERT, UPDATE ON public.counterparties TO authenticated;

GRANT SELECT ON public.financial_accounts TO authenticated;

GRANT SELECT ON public.financial_installments TO authenticated;

GRANT SELECT ON public.financial_payments TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.financial_attachments TO authenticated;

GRANT SELECT ON public.financial_history TO authenticated;

-- ============ VIEWS ============

CREATE OR REPLACE VIEW public.financial_accounts_overview
WITH (security_invoker = true) AS
SELECT
  a.id,
  a.kind,
  a.description,
  a.counterparty_id,
  a.category_id,
  a.total_amount,
  a.issue_date,
  a.payment_method,
  a.notes,
  a.cancelled_at,
  a.cancelled_by,
  a.cancel_reason,
  a.created_by,
  a.created_at,
  a.updated_at,
  a.updated_by,
  COALESCE(i.paid_total, 0)::numeric(14, 2) AS paid_total,
  (a.total_amount - COALESCE(i.paid_total, 0))::numeric(14, 2) AS open_total,
  i.next_due_date,
  COALESCE(i.overdue_total, 0)::numeric(14, 2) AS overdue_total,
  COALESCE(i.overdue_count, 0)::integer AS overdue_count,
  CASE
    WHEN a.cancelled_at IS NOT NULL THEN 'cancelled'
    WHEN COALESCE(i.paid_total, 0) >= a.total_amount
      THEN CASE WHEN a.kind = 'payable' THEN 'paid' ELSE 'received' END
    WHEN COALESCE(i.overdue_total, 0) > 0 THEN 'overdue'
    WHEN COALESCE(i.paid_total, 0) > 0 THEN 'partial'
    ELSE 'pending'
  END AS status
FROM public.financial_accounts a
LEFT JOIN LATERAL (
  SELECT
    SUM(fi.paid_amount) AS paid_total,
    MIN(fi.due_date) FILTER (WHERE fi.paid_amount < fi.amount) AS next_due_date,
    SUM(fi.amount - fi.paid_amount) FILTER (
      WHERE fi.due_date < current_date AND fi.paid_amount < fi.amount
    ) AS overdue_total,
    COUNT(*) FILTER (
      WHERE fi.due_date < current_date AND fi.paid_amount < fi.amount
    ) AS overdue_count
  FROM public.financial_installments fi
  WHERE fi.account_id = a.id
) i ON TRUE;

CREATE OR REPLACE VIEW public.financial_installments_overview
WITH (security_invoker = true) AS
SELECT
  i.id,
  i.account_id,
  i.sequence,
  i.amount,
  i.due_date,
  i.paid_amount,
  i.last_payment_at,
  i.settled_at,
  i.created_at,
  i.updated_at,
  a.kind,
  CASE
    WHEN a.cancelled_at IS NOT NULL THEN 'cancelled'
    WHEN i.paid_amount >= i.amount
      THEN CASE WHEN a.kind = 'payable' THEN 'paid' ELSE 'received' END
    WHEN i.due_date < current_date THEN 'overdue'
    WHEN i.paid_amount > 0 THEN 'partial'
    ELSE 'pending'
  END AS status
FROM public.financial_installments i
JOIN public.financial_accounts a ON a.id = i.account_id;

GRANT SELECT ON public.financial_accounts_overview TO authenticated;

GRANT SELECT ON public.financial_installments_overview TO authenticated;

-- ============ STORAGE ============

INSERT INTO storage.buckets (id, name, public)
VALUES ('financial-receipts', 'financial-receipts', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated can read financial receipts" ON storage.objects;

CREATE POLICY "Authenticated can read financial receipts"
ON storage.objects FOR SELECT
TO authenticated
USING (bucket_id = 'financial-receipts');

DROP POLICY IF EXISTS "Financeiro or admin can upload financial receipts" ON storage.objects;

CREATE POLICY "Financeiro or admin can upload financial receipts"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'financial-receipts' AND public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can delete financial receipts" ON storage.objects;

CREATE POLICY "Financeiro or admin can delete financial receipts"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'financial-receipts' AND public.is_financeiro_or_admin());
