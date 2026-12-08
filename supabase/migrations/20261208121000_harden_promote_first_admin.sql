/*
# Hardening da RPC de bootstrap `promote_first_admin()`

## Divergência comprovada

`public.promote_first_admin()` é executável por `authenticated` e promove
`auth.uid()` a administrador quando não existe nenhum perfil com
`role = 'admin'`. A versão anterior:

- não verificava se o chamador estava ativo, permitindo que uma conta
  desativada contornasse o bloqueio de RLS e se promovesse;
- considerava administradores desativados como suficientes para bloquear o
  bootstrap, deixando o sistema sem um administrador ativo.

## Correção

- Exige `public.is_active_user()` antes de qualquer alteração.
- Só considera administradores **ativos** ao verificar se o bootstrap já foi
  feito.
- Mantém a função disponível para o primeiro administrador legítimo.
- Não altera dados, não remove a função e é idempotente.
*/

CREATE OR REPLACE FUNCTION public.promote_first_admin()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Conta desativada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE role = 'admin'
      AND active = true
  ) THEN
    RAISE EXCEPTION 'Já existe um administrador neste sistema.';
  END IF;

  UPDATE public.profiles
  SET role = 'admin'
  WHERE id = auth.uid();
END;
$$;

REVOKE EXECUTE ON FUNCTION public.promote_first_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promote_first_admin() TO authenticated;
