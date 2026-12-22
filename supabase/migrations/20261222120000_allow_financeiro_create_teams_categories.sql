/*
# Financeiro pode cadastrar equipes e categorias

## Contexto

As políticas de INSERT de `public.teams` e `public.categories` exigiam
`public.is_admin()`. No frontend, os botões de cadastro usam
`profile?.role === 'admin'`, enquanto o restante do módulo financeiro já usa
`canManageFinances` (`src/context/AuthContext.tsx`), que espelha
`public.is_financeiro_or_admin()`.

## O que esta migration faz

1. Recria as políticas de INSERT de `public.teams` e `public.categories` com
   `public.is_financeiro_or_admin()` — regra compartilhada, `SECURITY DEFINER`,
   que exige sessão autenticada, `profiles.active = true` e
   `role IN ('financeiro', 'admin')`.
2. Mantém inalteradas as políticas de SELECT (`is_active_user()`) e UPDATE
   (`is_admin()`), bem como os privilégios de tabela já concedidos a
   `authenticated` (`SELECT, INSERT, UPDATE`). Não há RPC para esses cadastros.

## Garantias

- Não cria nem modifica funções, tabelas, colunas, triggers ou dados.
- Não concede UPDATE/DELETE nem qualquer privilégio administrativo a financeiro.
- Perfil `consulta` e usuários inativos/anon permanecem sem INSERT.
- Idempotente: remove os nomes antigos e os novos antes de criar as políticas.
*/

-- ============ EQUIPES ============

DROP POLICY IF EXISTS "Admins can insert teams" ON public.teams;
DROP POLICY IF EXISTS "Financeiro or admin can insert teams" ON public.teams;
CREATE POLICY "Financeiro or admin can insert teams"
ON public.teams FOR INSERT TO authenticated
WITH CHECK (public.is_financeiro_or_admin());

-- ============ CATEGORIAS ============

DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
DROP POLICY IF EXISTS "Financeiro or admin can insert categories" ON public.categories;
CREATE POLICY "Financeiro or admin can insert categories"
ON public.categories FOR INSERT TO authenticated
WITH CHECK (public.is_financeiro_or_admin());
