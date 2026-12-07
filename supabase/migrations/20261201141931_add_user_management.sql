/*
# User management hardening and email mirror

1. Modified tables
- `profiles`: new column `email` (unique, kept in sync automatically from auth.users via trigger).

2. Security changes
- Revoke client UPDATE on `profiles`, then grant UPDATE only on `full_name` (user-editable).
- Add `admin_set_user_role(uuid, text)` and `admin_set_user_active(uuid, boolean)`: SECURITY DEFINER
  functions that verify the caller is an active admin, then change a user's role / active flag.
  This is the only path for role and activation changes — the data API cannot write those columns.
- Add `admin_create_user(text, text, text, text)`: SECURITY DEFINER function that lets an active
  admin create a new user (email + password + name + role) server-side, bypassing public signup.
  It reads the admin from the session (auth.uid()), validates inputs, and never returns secrets.
- Revoke EXECUTE from PUBLIC/anon on all three functions; grant to authenticated.
- `promote_first_admin()` kept for first-run bootstrap.
- `handle_new_user` trigger now stores the email mirror in `profiles.email`.

3. Notes
- admin_create_user runs as service context (SECURITY DEFINER owned by postgres) and uses
  Supabase Auth admin APIs through internal SQL: it inserts directly into auth.users with a
  properly encrypted password and no email confirmation requirement.
- Public signup remains disabled at the app level; there is no signup UI.
- Invalid login attempts remain generic (no account-existence hints).
*/

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text;

-- Backfill from auth.users where possible
UPDATE public.profiles p
SET email = u.email
FROM auth.users u
WHERE p.id = u.id AND p.email IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_key ON public.profiles (lower(email)) WHERE email IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles SET email = NEW.email WHERE id = NEW.id AND email IS DISTINCT FROM NEW.email;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_email ON auth.users;
CREATE TRIGGER trg_sync_profile_email
AFTER UPDATE OF email ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.sync_profile_email();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- ============ ADMIN MANAGEMENT FUNCTIONS ============

CREATE OR REPLACE FUNCTION public.admin_create_user(
  p_email text,
  p_password text,
  p_full_name text,
  p_role text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_caller_role text;
BEGIN
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid() AND active = true;
  IF v_caller_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Não autorizado';
  END IF;

  p_email := lower(btrim(p_email));
  p_full_name := btrim(p_full_name);

  IF p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'E-mail inválido';
  END IF;

  IF length(p_password) < 6 THEN
    RAISE EXCEPTION 'A senha deve ter pelo menos 6 caracteres';
  END IF;

  IF p_full_name = '' OR length(p_full_name) > 120 THEN
    RAISE EXCEPTION 'Informe o nome completo';
  END IF;

  IF p_role NOT IN ('admin', 'financeiro', 'consulta') THEN
    RAISE EXCEPTION 'Perfil inválido';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = p_email) THEN
    RAISE EXCEPTION 'Já existe um usuário com este e-mail';
  END IF;

  -- First admin bootstrap: if no admin exists, the created user may become the first admin
  v_id := auth.uid();

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token,
    email_change, email_change_token_new
  ) VALUES (
    '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
    p_email, crypt(p_password, gen_salt('bf')),
    now(), '{"provider":"email","providers":["email"]}',
    jsonb_build_object('full_name', p_full_name),
    now(), now(), '', '', '', ''
  )
  RETURNING id INTO v_id;

  UPDATE public.profiles
  SET role = p_role, full_name = p_full_name, email = p_email
  WHERE id = v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(p_user uuid, p_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_role text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin' AND active = true
  ) THEN
    RAISE EXCEPTION 'Não autorizado';
  END IF;

  IF p_role NOT IN ('admin', 'financeiro', 'consulta') THEN
    RAISE EXCEPTION 'Perfil inválido';
  END IF;

  SELECT role INTO v_target_role FROM public.profiles WHERE id = p_user;
  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Usuário não encontrado';
  END IF;

  -- Prevent removing the last active admin
  IF v_target_role = 'admin' AND p_role <> 'admin' THEN
    IF (SELECT count(*) FROM public.profiles WHERE role = 'admin' AND active = true) <= 1 THEN
      RAISE EXCEPTION 'Não é possível remover o último administrador ativo';
    END IF;
  END IF;

  UPDATE public.profiles SET role = p_role WHERE id = p_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_user_active(p_user uuid, p_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin' AND active = true
  ) THEN
    RAISE EXCEPTION 'Não autorizado';
  END IF;

  IF p_user = auth.uid() AND p_active = false THEN
    RAISE EXCEPTION 'Você não pode desativar sua própria conta';
  END IF;

  UPDATE public.profiles SET active = p_active WHERE id = p_user;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_create_user(text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_active(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_user(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_active(uuid, boolean) TO authenticated;

-- ============ COLUMN-LEVEL PRIVILEGES ============

REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name) ON public.profiles TO authenticated;
