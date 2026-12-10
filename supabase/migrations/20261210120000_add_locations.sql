/*
# Área de Locais

1. Nova tabela `public.locations`
- Nome obrigatório (2 a 120 caracteres), descrição opcional (até 500),
  status ativo/inativo e timestamps.
- O escopo de acesso atual do ZUNO é organizacional: todos os usuários ativos
  leem os mesmos locais e apenas `financeiro`/`admin` gerenciam. Por isso a
  unicidade de nome normalizado é global, que é o "mesmo escopo de acesso".
- A exclusão física é permitida apenas para locais sem despesas vinculadas
  (FK `ON DELETE RESTRICT`). O fluxo normal é inativar/reativar.

2. Relacionamento com despesas
- `expenses.location_id` é anulável. Lançamentos antigos permanecem sem local,
  sem qualquer atribuição fictícia e sem tornar o campo obrigatório.
- Um trigger impede vincular novas despesas a locais inativos, mas preserva a
  edição de despesas antigas que já apontavam para um local inativado.

3. Relatórios
- `location_expense_summary` calcula total, quantidade e totais por categoria
  de TODOS os registros filtrados, não apenas da página carregada.
- É `SECURITY INVOKER`: as políticas RLS de `expenses` continuam valendo.

4. Segurança
- RLS habilitado. Leitura apenas para usuário ativo; escrita apenas para
  `financeiro`/`admin` ativo, exatamente como o módulo de despesas.
- Nenhuma política existente é enfraquecida.
- Migração aditiva e idempotente: não altera migrations antigas nem remove dados.
*/

-- ============ TABELA ============

CREATE TABLE IF NOT EXISTS public.locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  description text CHECK (description IS NULL OR length(description) <= 500),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.locations IS
  'Locais cadastrados para associar despesas e gerar relatórios por local.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_name_norm
  ON public.locations (lower(btrim(name)));

CREATE INDEX IF NOT EXISTS idx_locations_active_name
  ON public.locations (active, name);

-- ============ DESPESAS ============

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS location_id uuid
  REFERENCES public.locations(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_expenses_location_date
  ON public.expenses (location_id, expense_date DESC)
  WHERE deleted_at IS NULL;

-- ============ UPDATED_AT ============

DROP TRIGGER IF EXISTS trg_locations_updated_at ON public.locations;

CREATE TRIGGER trg_locations_updated_at
BEFORE UPDATE ON public.locations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ INTEGRIDADE: LOCAL ATIVO EM NOVOS VÍNCULOS ============

CREATE OR REPLACE FUNCTION public.guard_expense_location()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.location_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Editar outros campos de uma despesa antiga sem trocar o local é permitido,
  -- mesmo que o local tenha sido inativado depois do lançamento.
  IF TG_OP = 'UPDATE' AND NEW.location_id IS NOT DISTINCT FROM OLD.location_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.locations
    WHERE id = NEW.location_id AND active = true
  ) THEN
    RAISE EXCEPTION 'O local selecionado está inativo ou não existe.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_expenses_guard_location ON public.expenses;

CREATE TRIGGER trg_expenses_guard_location
BEFORE INSERT OR UPDATE ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.guard_expense_location();

-- ============ AUDITORIA DE DESPESAS ============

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
      'location_id', NEW.location_id,
      'deleted_at', NEW.deleted_at
    )
  );
  RETURN NEW;
END;
$$;

-- ============ ROW LEVEL SECURITY ============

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

-- ============ AGREGAÇÃO DO RELATÓRIO POR LOCAL ============

CREATE OR REPLACE FUNCTION public.location_expense_summary(
  p_location_id uuid,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH filtered AS (
    SELECT
      e.category_id,
      e.amount,
      c.name AS category_name
    FROM public.expenses e
    LEFT JOIN public.categories c ON c.id = e.category_id
    WHERE e.location_id = p_location_id
      AND e.deleted_at IS NULL
      AND (p_from IS NULL OR e.expense_date >= p_from)
      AND (p_to IS NULL OR e.expense_date <= p_to)
      AND (p_category_id IS NULL OR e.category_id = p_category_id)
      AND (
        p_search IS NULL
        OR btrim(p_search) = ''
        OR e.description ILIKE '%' || btrim(p_search) || '%'
      )
  ),
  grouped AS (
    SELECT
      category_id,
      category_name,
      SUM(amount)::numeric(14, 2) AS total,
      COUNT(*)::bigint AS count
    FROM filtered
    GROUP BY category_id, category_name
  )
  SELECT jsonb_build_object(
    'total', COALESCE((SELECT SUM(amount) FROM filtered), 0)::numeric(14, 2),
    'count', (SELECT COUNT(*) FROM filtered)::bigint,
    'by_category', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'category_id', category_id,
            'name', COALESCE(category_name, 'Outros'),
            'total', total,
            'count', count
          )
          ORDER BY total DESC, category_name
        )
        FROM grouped
      ),
      '[]'::jsonb
    )
  );
$$;

REVOKE ALL ON FUNCTION public.location_expense_summary(uuid, date, date, uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.location_expense_summary(uuid, date, date, uuid, text)
  TO authenticated;
