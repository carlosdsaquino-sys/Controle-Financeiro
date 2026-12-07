/*
# Acesso temporário sem autenticação (REVERSÍVEL)

MODO TEMPORÁRIO — aplicar somente enquanto o login estiver desativado.

O que esta migration faz:
- Mantém RLS habilitado em todas as tabelas; NENHUMA política original é alterada.
- Adiciona políticas e GRANTs específicos para o papel anon nas operações usadas pela UI.
- Permite valores nulos em expenses.created_by e expense_attachments.uploaded_by,
  já que não existe auth.uid() quando não há sessão.
- Redefine as três RPCs de administração para aceitar chamadas anon (sem sessão),
  preservando a verificação de administrador para usuários autenticados.

Nenhuma chave service_role é usada ou exposta. Para reverter, execute
supabase/revert_temporary_no_auth_access.sql e redefina AUTH_DISABLED como false.
*/

-- ============ TABELAS: POLÍTICAS ANON ADICIONAIS ============
-- As políticas TO authenticated continuam vigentes e intactas.

DROP POLICY IF EXISTS "temp no auth read profiles" ON public.profiles;
CREATE POLICY "temp no auth read profiles"
ON public.profiles FOR SELECT TO anon
USING (true);

DROP POLICY IF EXISTS "temp no auth read teams" ON public.teams;
CREATE POLICY "temp no auth read teams"
ON public.teams FOR SELECT TO anon
USING (true);

DROP POLICY IF EXISTS "temp no auth insert teams" ON public.teams;
CREATE POLICY "temp no auth insert teams"
ON public.teams FOR INSERT TO anon
WITH CHECK (true);

DROP POLICY IF EXISTS "temp no auth update teams" ON public.teams;
CREATE POLICY "temp no auth update teams"
ON public.teams FOR UPDATE TO anon
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "temp no auth read categories" ON public.categories;
CREATE POLICY "temp no auth read categories"
ON public.categories FOR SELECT TO anon
USING (true);

DROP POLICY IF EXISTS "temp no auth insert categories" ON public.categories;
CREATE POLICY "temp no auth insert categories"
ON public.categories FOR INSERT TO anon
WITH CHECK (true);

DROP POLICY IF EXISTS "temp no auth update categories" ON public.categories;
CREATE POLICY "temp no auth update categories"
ON public.categories FOR UPDATE TO anon
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "temp no auth read expenses" ON public.expenses;
CREATE POLICY "temp no auth read expenses"
ON public.expenses FOR SELECT TO anon
USING (true);

DROP POLICY IF EXISTS "temp no auth insert expenses" ON public.expenses;
CREATE POLICY "temp no auth insert expenses"
ON public.expenses FOR INSERT TO anon
WITH CHECK (true);

DROP POLICY IF EXISTS "temp no auth update expenses" ON public.expenses;
CREATE POLICY "temp no auth update expenses"
ON public.expenses FOR UPDATE TO anon
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "temp no auth read attachments" ON public.expense_attachments;
CREATE POLICY "temp no auth read attachments"
ON public.expense_attachments FOR SELECT TO anon
USING (true);

DROP POLICY IF EXISTS "temp no auth insert attachments" ON public.expense_attachments;
CREATE POLICY "temp no auth insert attachments"
ON public.expense_attachments FOR INSERT TO anon
WITH CHECK (true);

DROP POLICY IF EXISTS "temp no auth delete attachments" ON public.expense_attachments;
CREATE POLICY "temp no auth delete attachments"
ON public.expense_attachments FOR DELETE TO anon
USING (true);

-- ============ GRANTs ANON ============

GRANT SELECT ON public.profiles TO anon;
GRANT SELECT, INSERT, UPDATE ON public.teams TO anon;
GRANT SELECT, INSERT, UPDATE ON public.categories TO anon;
GRANT SELECT, INSERT, UPDATE ON public.expenses TO anon;
GRANT SELECT, INSERT, DELETE ON public.expense_attachments TO anon;

-- Sem sessão não há auth.uid(); as colunas de auditoria ficam nulas.
ALTER TABLE public.expenses ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.expense_attachments ALTER COLUMN uploaded_by DROP NOT NULL;

-- ============ STORAGE (COMPROVANTES) ============

DROP POLICY IF EXISTS "temp no auth read receipts" ON storage.objects;
CREATE POLICY "temp no auth read receipts"
ON storage.objects FOR SELECT TO anon
USING (bucket_id = 'receipts');

DROP POLICY IF EXISTS "temp no auth upload receipts" ON storage.objects;
CREATE POLICY "temp no auth upload receipts"
ON storage.objects FOR INSERT TO anon
WITH CHECK (bucket_id = 'receipts');

DROP POLICY IF EXISTS "temp no auth delete receipts" ON storage.objects;
CREATE POLICY "temp no auth delete receipts"
ON storage.objects FOR DELETE TO anon
USING (bucket_id = 'receipts');

GRANT SELECT, INSERT, DELETE ON storage.objects TO anon;

-- ============ RPCs DE ADMINISTRAÇÃO ============
-- Chamadas anon são permitidas apenas neste modo temporário. Usuários autenticados
-- continuam sendo validados como admin ativo exatamente como antes.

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
  IF auth.uid() IS NOT NULL THEN
    SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid() AND active = true;
    IF v_caller_role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'Não autorizado';
    END IF;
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
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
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
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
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

GRANT EXECUTE ON FUNCTION public.admin_create_user(text, text, text, text) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_active(uuid, boolean) TO authenticated, anon;
