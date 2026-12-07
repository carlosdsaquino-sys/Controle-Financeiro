/*
# Create initial schema for the financial control system

1. New Tables
- `profiles`: application users linked to auth.users. Holds full name, role (admin, financeiro, consulta), active flag and timestamps.
- `teams`: work teams. Soft-deactivated via `active` flag; history is preserved.
- `categories`: expense categories, seeded with Combustível, Refeição, Material de consumo, Outros.
- `expenses`: financial entries. Amount is NUMERIC(12,2). Linked to team, category and creating user. Soft delete via `deleted_at`.
- `expense_attachments`: metadata of receipt files stored in private storage bucket `receipts`.
- `audit_logs`: record of inserts/updates performed on expenses (automatic via trigger).

2. Helper Functions (SECURITY DEFINER, search_path fixed)
- `current_role_name()`: returns the caller's profile role.
- `is_admin()`, `is_financeiro_or_admin()`: role checks used by RLS policies (avoids RLS recursion on profiles).
- `handle_new_user()`: trigger on auth.users creating a `consulta` profile for every new user.
- `promote_first_admin()`: allows the first signed-up user to become administrator when no admin exists yet.
- `set_updated_at()`: keeps `updated_at` fresh on updates.

3. Security
- RLS enabled on every table; policies scoped `TO authenticated`.
- SELECT for all authenticated users on teams/categories/expenses/profiles.
- Writes on expenses/attachments restricted to financeiro/admin; teams/categories management restricted to admin.
- profiles UPDATE restricted to admins (role changes are admin-only).
- audit_logs: admin-only SELECT; inserts happen through the SECURITY DEFINER trigger.
- Private storage bucket `receipts` with policies for authenticated users.
- Explicit GRANTs for the roles targeted by policies; EXECUTE on helper functions restricted.
*/

-- Extensions for uuid generation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============ TABLES ============

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'consulta' CHECK (role IN ('admin', 'financeiro', 'consulta')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  description text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.expense_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id uuid NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  file_size bigint,
  mime_type text,
  uploaded_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id),
  action text NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
  entity text NOT NULL,
  entity_id uuid,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============ INDEXES ============

CREATE INDEX IF NOT EXISTS idx_expenses_date ON public.expenses (expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_team ON public.expenses (team_id);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON public.expenses (category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_deleted ON public.expenses (deleted_at);
CREATE INDEX IF NOT EXISTS idx_expense_attachments_expense ON public.expense_attachments (expense_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- ============ SEED CATEGORIES ============

INSERT INTO public.categories (name) VALUES
  ('Combustível'),
  ('Refeição'),
  ('Material de consumo'),
  ('Outros')
ON CONFLICT (name) DO NOTHING;

-- ============ HELPER FUNCTIONS ============

CREATE OR REPLACE FUNCTION public.current_role_name()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin' AND active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_financeiro_or_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('financeiro', 'admin') AND active = true
  );
$$;

-- ============ TRIGGERS ============

-- Keep updated_at fresh
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_teams_updated_at ON public.teams;
CREATE TRIGGER trg_teams_updated_at BEFORE UPDATE ON public.teams
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Create a profile for every new auth user (default: consulta)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'full_name', ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Audit log for expenses (insert/update incl. soft delete)
CREATE OR REPLACE FUNCTION public.audit_expense()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  action_name text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    action_name := 'insert';
  ELSIF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    action_name := 'delete';
  ELSE
    action_name := 'update';
  END IF;

  INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
  VALUES (
    COALESCE(NEW.updated_by, NEW.created_by),
    action_name,
    'expenses',
    NEW.id,
    jsonb_build_object(
      'amount', NEW.amount,
      'description', NEW.description,
      'expense_date', NEW.expense_date,
      'team_id', NEW.team_id,
      'category_id', NEW.category_id,
      'deleted_at', NEW.deleted_at
    )
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_expense ON public.expenses;
CREATE TRIGGER trg_audit_expense AFTER INSERT OR UPDATE ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.audit_expense();

-- Allow the very first user to promote themselves to admin (no admin exists yet)
CREATE OR REPLACE FUNCTION public.promote_first_admin()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') THEN
    RAISE EXCEPTION 'Já existe um administrador neste sistema.';
  END IF;
  UPDATE public.profiles SET role = 'admin' WHERE id = auth.uid();
END;
$$;

REVOKE EXECUTE ON FUNCTION public.promote_first_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promote_first_admin() TO authenticated;

-- ============ ROW LEVEL SECURITY ============

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- profiles
DROP POLICY IF EXISTS "Authenticated can read profiles" ON public.profiles;
CREATE POLICY "Authenticated can read profiles"
ON public.profiles FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Admins can manage profiles" ON public.profiles;
CREATE POLICY "Admins can manage profiles"
ON public.profiles FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- teams
DROP POLICY IF EXISTS "Authenticated can read teams" ON public.teams;
CREATE POLICY "Authenticated can read teams"
ON public.teams FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Admins can insert teams" ON public.teams;
CREATE POLICY "Admins can insert teams"
ON public.teams FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update teams" ON public.teams;
CREATE POLICY "Admins can update teams"
ON public.teams FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- categories
DROP POLICY IF EXISTS "Authenticated can read categories" ON public.categories;
CREATE POLICY "Authenticated can read categories"
ON public.categories FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
CREATE POLICY "Admins can insert categories"
ON public.categories FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update categories" ON public.categories;
CREATE POLICY "Admins can update categories"
ON public.categories FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- expenses
DROP POLICY IF EXISTS "Authenticated can read expenses" ON public.expenses;
CREATE POLICY "Authenticated can read expenses"
ON public.expenses FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert expenses" ON public.expenses;
CREATE POLICY "Financeiro or admin can insert expenses"
ON public.expenses FOR INSERT
TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND created_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can update expenses" ON public.expenses;
CREATE POLICY "Financeiro or admin can update expenses"
ON public.expenses FOR UPDATE
TO authenticated
USING (public.is_financeiro_or_admin())
WITH CHECK (public.is_financeiro_or_admin());

-- expense_attachments
DROP POLICY IF EXISTS "Authenticated can read attachments" ON public.expense_attachments;
CREATE POLICY "Authenticated can read attachments"
ON public.expense_attachments FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert attachments" ON public.expense_attachments;
CREATE POLICY "Financeiro or admin can insert attachments"
ON public.expense_attachments FOR INSERT
TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND uploaded_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can delete attachments" ON public.expense_attachments;
CREATE POLICY "Financeiro or admin can delete attachments"
ON public.expense_attachments FOR DELETE
TO authenticated
USING (public.is_financeiro_or_admin());

-- audit_logs
DROP POLICY IF EXISTS "Admins can read audit logs" ON public.audit_logs;
CREATE POLICY "Admins can read audit logs"
ON public.audit_logs FOR SELECT
TO authenticated
USING (public.is_admin());

-- ============ GRANTS ============

GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.teams TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.expenses TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.expense_attachments TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

-- ============ STORAGE ============

INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated can read receipts" ON storage.objects;
CREATE POLICY "Authenticated can read receipts"
ON storage.objects FOR SELECT
TO authenticated
USING (bucket_id = 'receipts');

DROP POLICY IF EXISTS "Financeiro or admin can upload receipts" ON storage.objects;
CREATE POLICY "Financeiro or admin can upload receipts"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'receipts' AND public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can delete receipts" ON storage.objects;
CREATE POLICY "Financeiro or admin can delete receipts"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'receipts' AND public.is_financeiro_or_admin());
