/*
# Bootstrap seguro do primeiro administrador (promote_first_admin)

Substitui a RPC de bootstrap para impedir promoção indevida.

## Problema
A versão anterior promovia `auth.uid()` quando não existia admin ativo, mas não
comprovava que o chamador era o primeiro usuário criado. Assim, qualquer usuário
autenticado/ativo poderia se promover se o bootstrap ainda não tivesse ocorrido.

## Regra de elegibilidade (fonte de verdade)
O "primeiro usuário" é o menor `created_at` em `auth.users` (empate por `id`),
e o chamador só é elegível se o seu `auth.uid()` corresponder a esse registro E
existir perfil ativo correspondente em `public.profiles` com o mesmo id. Não se
confia no `created_at` do perfil.

## Proteções
- Requer `auth.uid()` autenticado.
- Requer perfil ativo do chamador (`public.is_active_user()`).
- Rejeita se já existe qualquer administrador ativo.
- Trava transacional `pg_advisory_xact_lock` para serializar tentativas
  concorrentes (evita dois admins por corrida).
- Revalida admin ativo e identidade do primeiro usuário SOB O LOCK.
- Só atualiza a linha do próprio chamador (`WHERE id = v_uid`), nunca outro id.
- SECURITY DEFINER com `search_path = public`; EXECUTE só para `authenticated`.

Não altera dados existentes, não promove ninguém automaticamente e não altera
permissões de admins já existentes.
*/

CREATE OR REPLACE FUNCTION public.can_bootstrap_first_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_first_user_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE role = 'admin'
      AND active = true
  ) THEN
    RETURN false;
  END IF;

  SELECT u.id
  INTO v_first_user_id
  FROM auth.users u
  ORDER BY u.created_at ASC, u.id ASC
  LIMIT 1;

  RETURN v_first_user_id IS NOT NULL AND v_first_user_id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.can_bootstrap_first_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_bootstrap_first_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.promote_first_admin()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_first_user_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Conta desativada.';
  END IF;

  -- Serializa o bootstrap: duas sessões não podem passar juntas.
  PERFORM pg_advisory_xact_lock(hashtext('zuno:promote_first_admin'));

  -- Revalidação sob lock: se já existe admin ativo, não há bootstrap.
  IF EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE role = 'admin'
      AND active = true
  ) THEN
    RAISE EXCEPTION 'Já existe um administrador neste sistema.';
  END IF;

  -- Primeiro usuário real do Auth (fonte de verdade), não o perfil.
  SELECT u.id
  INTO v_first_user_id
  FROM auth.users u
  ORDER BY u.created_at ASC, u.id ASC
  LIMIT 1;

  IF v_first_user_id IS NULL OR v_first_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Não autorizado a realizar a configuração inicial.';
  END IF;

  -- Só o próprio primeiro usuário, e somente se tiver perfil ativo.
  UPDATE public.profiles
  SET role = 'admin',
      updated_at = now()
  WHERE id = v_uid
    AND active = true
    AND role IS DISTINCT FROM 'admin';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Não foi possível concluir a configuração inicial.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.promote_first_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promote_first_admin() TO authenticated;
