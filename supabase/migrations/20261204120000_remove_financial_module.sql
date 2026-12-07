/*
# Remove exclusive Financeiro module structures

One-way cleanup of the Financeiro module only. Reviewed against the remote
project `eyokuraarryjxjunqqmx` on 2026-12-04.

Before applying, a logical data export of every financial table was written
outside the repository and the exclusive migration files were kept as the
schema source. This SQL refuses to delete the `financial-receipts` bucket while
it still contains objects.

No `CASCADE` is used. Unknown dependencies make PostgreSQL abort safely.
No shared schema/table/column/function/role is dropped.
No `public.categories`, `public.expenses`, `public.receipts`, `public.profiles`,
`public.audit_logs`, `public.teams`, `auth.*`, `public.is_admin`,
`public.is_financeiro_or_admin`, `public.current_role_name`, `public.set_updated_at`,
`public.handle_new_user`, or existing `receipts` objects are changed.

Old migration files are NOT removed by this SQL. Remove exclusive old files only
after this migration has been applied and validated.
*/

-- ============ STORAGE (exclusive financial bucket) ============
-- The bucket is exclusive to Financeiro and was verified empty before applying.
-- Abort instead of deleting objects if anything was uploaded later.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'financial-receipts') THEN
    RAISE EXCEPTION 'financial-receipts still contains objects; export and empty it through the Storage API before applying this migration';
  END IF;
END
$$;

DROP POLICY IF EXISTS "Authenticated can read financial receipts" ON storage.objects;
DROP POLICY IF EXISTS "Financeiro or admin can upload financial receipts" ON storage.objects;
DROP POLICY IF EXISTS "Financeiro or admin can delete financial receipts" ON storage.objects;

-- Supabase blocks direct storage deletes via `storage.protect_delete`. The
-- documented setting is enabled only for this empty, exclusive bucket; the
-- protection triggers are neither disabled nor dropped.
SET storage.allow_delete_query = 'true';
DELETE FROM storage.buckets
WHERE id = 'financial-receipts'
  AND NOT EXISTS (
    SELECT 1 FROM storage.objects WHERE bucket_id = 'financial-receipts'
  );
RESET storage.allow_delete_query;

-- ============ VIEWS ============
DROP VIEW IF EXISTS public.financial_accounts_overview;
DROP VIEW IF EXISTS public.financial_installments_overview;

-- ============ TRIGGERS ============
DROP TRIGGER IF EXISTS trg_check_financial_account_total ON public.financial_accounts;
DROP TRIGGER IF EXISTS trg_guard_financial_account_write ON public.financial_accounts;
DROP TRIGGER IF EXISTS trg_financial_accounts_updated_at ON public.financial_accounts;

DROP TRIGGER IF EXISTS trg_check_financial_installments_total ON public.financial_installments;
DROP TRIGGER IF EXISTS trg_guard_financial_installment_write ON public.financial_installments;
DROP TRIGGER IF EXISTS trg_financial_installments_updated_at ON public.financial_installments;

DROP TRIGGER IF EXISTS trg_guard_financial_payment ON public.financial_payments;
DROP TRIGGER IF EXISTS trg_apply_financial_payment ON public.financial_payments;
DROP TRIGGER IF EXISTS trg_revert_financial_payment_balance ON public.financial_payments;

DROP TRIGGER IF EXISTS trg_guard_counterparty_write ON public.counterparties;
DROP TRIGGER IF EXISTS trg_counterparties_updated_at ON public.counterparties;

DROP TRIGGER IF EXISTS trg_financial_categories_updated_at ON public.financial_categories;

-- ============ RLS POLICIES ============
DROP POLICY IF EXISTS "Authenticated can read counterparties" ON public.counterparties;
DROP POLICY IF EXISTS "Financeiro or admin can insert counterparties" ON public.counterparties;
DROP POLICY IF EXISTS "Financeiro or admin can update counterparties" ON public.counterparties;
DROP POLICY IF EXISTS "Financeiro or admin can delete counterparties" ON public.counterparties;

DROP POLICY IF EXISTS "Authenticated can read financial accounts" ON public.financial_accounts;
DROP POLICY IF EXISTS "Authenticated can read financial installments" ON public.financial_installments;
DROP POLICY IF EXISTS "Authenticated can read financial payments" ON public.financial_payments;

DROP POLICY IF EXISTS "Authenticated can read financial attachments" ON public.financial_attachments;
DROP POLICY IF EXISTS "Financeiro or admin can insert financial attachments" ON public.financial_attachments;
DROP POLICY IF EXISTS "Financeiro or admin can delete financial attachments" ON public.financial_attachments;

DROP POLICY IF EXISTS "Authenticated can read financial history" ON public.financial_history;

DROP POLICY IF EXISTS "Authenticated can read financial categories" ON public.financial_categories;
DROP POLICY IF EXISTS "Financeiro or admin can insert financial categories" ON public.financial_categories;
DROP POLICY IF EXISTS "Financeiro or admin can update financial categories" ON public.financial_categories;

-- ============ EXCLUSIVE INDEXES ============
-- Table-owned indexes are also removed by DROP TABLE; names are explicit for auditability.
DROP INDEX IF EXISTS public.idx_counterparties_kind_active;
DROP INDEX IF EXISTS public.uq_counterparties_name_norm;

DROP INDEX IF EXISTS public.idx_financial_accounts_kind;
DROP INDEX IF EXISTS public.idx_financial_accounts_counterparty;
DROP INDEX IF EXISTS public.idx_financial_accounts_category;
DROP INDEX IF EXISTS public.idx_financial_accounts_financial_category;

DROP INDEX IF EXISTS public.idx_financial_installments_account_due;
DROP INDEX IF EXISTS public.idx_financial_installments_open_due;

DROP INDEX IF EXISTS public.idx_financial_payments_account_date;
DROP INDEX IF EXISTS public.idx_financial_payments_installment;
DROP INDEX IF EXISTS public.idx_financial_payments_open_date;

DROP INDEX IF EXISTS public.idx_financial_attachments_account;
DROP INDEX IF EXISTS public.idx_financial_attachments_payment;

DROP INDEX IF EXISTS public.idx_financial_history_account_date;

DROP INDEX IF EXISTS public.uq_financial_categories_name_norm;
DROP INDEX IF EXISTS public.idx_financial_categories_purpose_active;

-- ============ TABLES: incoming references first; no CASCADE ============
DROP TABLE IF EXISTS public.financial_attachments;
DROP TABLE IF EXISTS public.financial_payments;
DROP TABLE IF EXISTS public.financial_installments;
DROP TABLE IF EXISTS public.financial_history;
DROP TABLE IF EXISTS public.financial_accounts;
DROP TABLE IF EXISTS public.financial_categories;
DROP TABLE IF EXISTS public.counterparties;

-- ============ EXCLUSIVE FUNCTIONS ============
DROP FUNCTION IF EXISTS public.financial_log(uuid, text, uuid, text, jsonb, uuid);
DROP FUNCTION IF EXISTS public.check_financial_account_total();
DROP FUNCTION IF EXISTS public.guard_financial_account_write();
DROP FUNCTION IF EXISTS public.guard_financial_installment_write();
DROP FUNCTION IF EXISTS public.guard_financial_payment();
DROP FUNCTION IF EXISTS public.apply_financial_payment();
DROP FUNCTION IF EXISTS public.revert_financial_payment_balance();

DROP FUNCTION IF EXISTS public.create_financial_account(text, text, uuid, text, text, uuid, numeric, date, text, text, jsonb);
DROP FUNCTION IF EXISTS public.update_financial_account(uuid, text, uuid, text, text, uuid, date, text, text, numeric, jsonb);
DROP FUNCTION IF EXISTS public.update_financial_installment(uuid, numeric, date);
DROP FUNCTION IF EXISTS public.register_financial_payment(uuid, numeric, date, text, text, uuid);
DROP FUNCTION IF EXISTS public.reverse_financial_payment(uuid, text);
DROP FUNCTION IF EXISTS public.cancel_financial_account(uuid, text);

DROP FUNCTION IF EXISTS public.create_financial_account_v2(text, text, uuid, text, text, uuid, numeric, date, text, text, jsonb);
DROP FUNCTION IF EXISTS public.update_financial_account_v2(uuid, text, uuid, text, text, uuid, date, text, text, numeric, jsonb);

DROP FUNCTION IF EXISTS public.guard_counterparty_write();
DROP FUNCTION IF EXISTS public.is_valid_cpf_cnpj(text);

-- Reload PostgREST schema cache after successful commit.
NOTIFY pgrst, 'reload schema';
