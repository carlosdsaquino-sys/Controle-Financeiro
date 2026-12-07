/*
# Reversão do modo temporário sem autenticação

Execute este script no SQL Editor do Supabase quando o login for reativado.

Depois de executá-lo, reexecute a migration original
supabase/migrations/20261201141931_add_user_management.sql para restaurar as
definições originais das RPCs de administração (ela também revoga EXECUTE de anon).

No frontend: defina AUTH_DISABLED = false em src/context/AuthContext.tsx e
restaure a rota /login em src/App.tsx.
*/

-- RPCs: remover acesso anon
REVOKE EXECUTE ON FUNCTION public.admin_create_user(text, text, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_active(uuid, boolean) FROM anon;

-- Storage
DROP POLICY IF EXISTS "temp no auth read receipts" ON storage.objects;
DROP POLICY IF EXISTS "temp no auth upload receipts" ON storage.objects;
DROP POLICY IF EXISTS "temp no auth delete receipts" ON storage.objects;
REVOKE SELECT, INSERT, DELETE ON storage.objects FROM anon;

-- Políticas adicionais nas tabelas
DROP POLICY IF EXISTS "temp no auth read profiles" ON public.profiles;
DROP POLICY IF EXISTS "temp no auth read teams" ON public.teams;
DROP POLICY IF EXISTS "temp no auth insert teams" ON public.teams;
DROP POLICY IF EXISTS "temp no auth update teams" ON public.teams;
DROP POLICY IF EXISTS "temp no auth read categories" ON public.categories;
DROP POLICY IF EXISTS "temp no auth insert categories" ON public.categories;
DROP POLICY IF EXISTS "temp no auth update categories" ON public.categories;
DROP POLICY IF EXISTS "temp no auth read expenses" ON public.expenses;
DROP POLICY IF EXISTS "temp no auth insert expenses" ON public.expenses;
DROP POLICY IF EXISTS "temp no auth update expenses" ON public.expenses;
DROP POLICY IF EXISTS "temp no auth read attachments" ON public.expense_attachments;
DROP POLICY IF EXISTS "temp no auth insert attachments" ON public.expense_attachments;
DROP POLICY IF EXISTS "temp no auth delete attachments" ON public.expense_attachments;

-- GRANTs adicionais
REVOKE SELECT ON public.profiles FROM anon;
REVOKE SELECT, INSERT, UPDATE ON public.teams FROM anon;
REVOKE SELECT, INSERT, UPDATE ON public.categories FROM anon;
REVOKE SELECT, INSERT, UPDATE ON public.expenses FROM anon;
REVOKE SELECT, INSERT, DELETE ON public.expense_attachments FROM anon;

-- Restaurar obrigatoriedade dos campos de auditoria.
-- Lançamentos criados sem sessão são atribuídos a um administrador ativo existente.
UPDATE public.expenses
SET created_by = (SELECT id FROM public.profiles WHERE role = 'admin' AND active ORDER BY created_at LIMIT 1)
WHERE created_by IS NULL;

UPDATE public.expense_attachments
SET uploaded_by = (SELECT id FROM public.profiles WHERE role = 'admin' AND active ORDER BY created_at LIMIT 1)
WHERE uploaded_by IS NULL;

ALTER TABLE public.expenses ALTER COLUMN created_by SET NOT NULL;
ALTER TABLE public.expense_attachments ALTER COLUMN uploaded_by SET NOT NULL;
