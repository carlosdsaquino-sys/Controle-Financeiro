/*
# Correção RLS para cadastro em public.locations

Migration aditiva e não destrutiva. Não desativa RLS e não cria políticas
`USING (true)` / `WITH CHECK (true)`.

## Diagnóstico compatível com o erro `42501`

A política original exigia, com `AND`, que TODAS as condições abaixo fossem
verdadeiras no momento do INSERT:

1. `public.is_financeiro_or_admin()`
   - `auth.uid()` precisa estar presente;
   - a linha `public.profiles` do mesmo id precisa existir;
   - `profiles.active = true`;
   - `profiles.role IN ('financeiro', 'admin')`.
2. `created_by = auth.uid()`
   - o valor enviado em `created_by` precisa ser exatamente o id da sessão,
     não `profiles.id` obtido de outro objeto, nem `updated_by`, nulo ou outro
     usuário.

Qualquer uma das condições retornando `false`, `NULL` ou `UNKNOWN` faz o
PostgreSQL rejeitar a linha com `42501`, sem revelar qual condição falhou.

## Correção segura

- Garante atribuição no servidor: em INSERT autenticado, `created_by` e
  `updated_by` recebem `auth.uid()`, ignorando valores incorretos enviados pelo
  cliente. Requisições privilegiadas no servidor podem informar atribuição
  explicitamente somente quando `auth.uid()` não existe.
- Recria a política de INSERT do fluxo já existente no ZUNO, exatamente no
  mesmo padrão das demais tabelas: usuário ativo `financeiro`/`admin` e
  `created_by = auth.uid()`.
- Recria políticas de SELECT/UPDATE/DELETE restritas a usuário ativo e,
  quando aplicável, `financeiro`/`admin`; não afrouxa permissões.
- Mantém `created_by = auth.uid()` como `DEFAULT`, sem tornar nenhuma coluna
  obrigatória nova nem remover dados.

Escopo: somente `public.locations`. Nenhuma política de outras tabelas é
alterada. Nenhuma migration anterior é editada.

## Diagnóstico remoto (somente leitura), se ainda rejeitar

SELECT policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'locations'
ORDER BY cmd, policyname;

Com a sessão autorizada, verificar:
SELECT auth.uid() AS auth_uid, public.is_active_user(), public.is_financeiro_or_admin(),
       (SELECT id FROM public.profiles WHERE id = auth.uid()) AS profile_id,
       (SELECT role FROM public.profiles WHERE id = auth.uid()) AS role,
       (SELECT active FROM public.profiles WHERE id = auth.uid()) AS active;
*/

-- ============ ATRIBUIÇÃO VERIFICADA NO SERVIDOR ============

ALTER TABLE public.locations
  ALTER COLUMN created_by SET DEFAULT auth.uid();

CREATE OR REPLACE FUNCTION public.set_location_insert_attribution()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
  NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_locations_set_insert_attribution ON public.locations;

CREATE TRIGGER trg_locations_set_insert_attribution
BEFORE INSERT ON public.locations
FOR EACH ROW EXECUTE FUNCTION public.set_location_insert_attribution();

REVOKE ALL ON FUNCTION public.set_location_insert_attribution() FROM PUBLIC, anon;

-- ============ POLÍTICAS DE LOCATIONS ============

ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated can read locations" ON public.locations;
CREATE POLICY "Authenticated can read locations"
ON public.locations FOR SELECT
TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Financeiro or admin can insert locations" ON public.locations;
CREATE POLICY "Financeiro or admin can insert locations"
ON public.locations FOR INSERT
TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND created_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can update locations" ON public.locations;
CREATE POLICY "Financeiro or admin can update locations"
ON public.locations FOR UPDATE
TO authenticated
USING (public.is_financeiro_or_admin())
WITH CHECK (public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can delete locations" ON public.locations;
CREATE POLICY "Financeiro or admin can delete locations"
ON public.locations FOR DELETE
TO authenticated
USING (public.is_financeiro_or_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.locations TO authenticated;
