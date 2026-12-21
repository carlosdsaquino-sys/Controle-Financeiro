/*
# Lembretes mensais recorrentes em `public.billing_reminders`

Migration aditiva. Preserva todos os avisos existentes, não altera RLS,
não cria acesso anon/service_role e não modifica cobranças, parcelas,
comprovantes ou notificações.

## Modelo

- `recurrence_enabled`: habilita a recorrência mensal daquele aviso.
- `recurrence_day`: dia do mês desejado (1 a 31).
- `recurrence_source_id`: raiz da série. O primeiro aviso aponta para si mesmo;
  cada ocorrência gerada mantém a mesma raiz.
- `occurrence_key`: chave determinística por raiz e mês, com UNIQUE. Ela impede
  duplicatas mesmo se a conclusão for enviada duas vezes ou em abas diferentes.

A geração da próxima ocorrência acontece em `billing_set_reminder_status()`,
uma RPC `SECURITY DEFINER` com autorização explícita. A conclusão atual, a
criação da próxima pendente e a gravação da chave ocorrem em uma única transação.

## Datas

O próximo vencimento é sempre o mês seguinte ao da ocorrência concluída.
Quando o mês não possui o dia configurado (por exemplo, dia 31 em fevereiro),
usa-se o último dia daquele mês. Em março a data volta ao dia 31.

## Compatibilidade

Avisos sem recorrência continuam usando exatamente o mesmo UPDATE de status.
Reabrir um aviso não apaga nada e não gera novas ocorrências.
*/

-- ============ ESTRUTURA ============

ALTER TABLE public.billing_reminders
  ADD COLUMN IF NOT EXISTS recurrence_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.billing_reminders
  ADD COLUMN IF NOT EXISTS recurrence_day integer;

ALTER TABLE public.billing_reminders
  ADD COLUMN IF NOT EXISTS recurrence_source_id uuid;

ALTER TABLE public.billing_reminders
  ADD COLUMN IF NOT EXISTS occurrence_key text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'billing_reminders_recurrence_day_check'
      AND conrelid = 'public.billing_reminders'::regclass
  ) THEN
    ALTER TABLE public.billing_reminders
      ADD CONSTRAINT billing_reminders_recurrence_day_check
      CHECK (
        recurrence_day IS NULL
        OR (recurrence_day BETWEEN 1 AND 31 AND recurrence_enabled)
      );
  END IF;
END;
$$;

-- Chave única apenas para ocorrências da série; avisos comuns não são afetados.
CREATE UNIQUE INDEX IF NOT EXISTS billing_reminders_occurrence_key_key
  ON public.billing_reminders (occurrence_key)
  WHERE occurrence_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_billing_reminders_recurrence_source
  ON public.billing_reminders (recurrence_source_id, due_date)
  WHERE recurrence_source_id IS NOT NULL;

-- ============ NORMALIZAÇÃO DA SÉRIE ============

CREATE OR REPLACE FUNCTION public.billing_normalize_recurring_reminder()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT COALESCE(NEW.recurrence_enabled, false) THEN
    NEW.recurrence_day := NULL;
    RETURN NEW;
  END IF;

  NEW.recurrence_source_id := COALESCE(NEW.recurrence_source_id, NEW.id);

  IF NEW.recurrence_day IS NULL AND NEW.due_date IS NOT NULL THEN
    NEW.recurrence_day := EXTRACT(DAY FROM NEW.due_date)::integer;
  END IF;

  IF NEW.recurrence_day IS NULL OR NEW.due_date IS NULL THEN
    RAISE EXCEPTION 'Aviso recorrente precisa de dia e data de referência.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.occurrence_key IS NULL THEN
    NEW.occurrence_key := NEW.recurrence_source_id::text || ':'
      || to_char(NEW.due_date, 'YYYY-MM-DD');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_normalize_recurring_reminder ON public.billing_reminders;
CREATE TRIGGER trg_billing_normalize_recurring_reminder
BEFORE INSERT OR UPDATE OF recurrence_enabled, recurrence_day, recurrence_source_id, due_date
ON public.billing_reminders
FOR EACH ROW EXECUTE FUNCTION public.billing_normalize_recurring_reminder();

-- ============ PRÓXIMA DATA ============

CREATE OR REPLACE FUNCTION public.billing_next_monthly_date(
  p_from date,
  p_day integer
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_year integer;
  v_month integer;
  v_next_year integer;
  v_next_month integer;
  v_last_day integer;
BEGIN
  IF p_from IS NULL OR p_day IS NULL OR p_day < 1 OR p_day > 31 THEN
    RETURN NULL;
  END IF;

  v_year := EXTRACT(YEAR FROM p_from)::integer;
  v_month := EXTRACT(MONTH FROM p_from)::integer;

  IF v_month = 12 THEN
    v_next_year := v_year + 1;
    v_next_month := 1;
  ELSE
    v_next_year := v_year;
    v_next_month := v_month + 1;
  END IF;

  v_last_day := EXTRACT(
    DAY FROM (make_date(v_next_year, v_next_month, 1) + interval '1 month - 1 day')::date
  )::integer;

  RETURN make_date(v_next_year, v_next_month, LEAST(p_day, v_last_day));
END;
$$;

REVOKE ALL ON FUNCTION public.billing_next_monthly_date(date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.billing_next_monthly_date(date, integer) TO authenticated;

-- ============ CONCLUSÃO / REABERTURA ATÔMICA ============

CREATE OR REPLACE FUNCTION public.billing_set_reminder_status(
  p_reminder_id uuid,
  p_status text
)
RETURNS public.billing_reminders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current public.billing_reminders;
  v_updated public.billing_reminders;
  v_source uuid;
  v_next_due date;
  v_occurrence_key text;
  v_occurrences integer;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Sem permissão para atualizar avisos.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_status NOT IN ('pending', 'done') THEN
    RAISE EXCEPTION 'Situação de aviso inválida.'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT *
  INTO v_current
  FROM public.billing_reminders
  WHERE id = p_reminder_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aviso não encontrado.'
      USING ERRCODE = 'no_data_found';
  END IF;

  UPDATE public.billing_reminders
  SET status = p_status,
      updated_by = auth.uid()
  WHERE id = p_reminder_id
  RETURNING * INTO v_updated;

  -- Reabrir não gera ocorrência; apenas devolve o aviso para pendente.
  IF p_status <> 'done'
     OR v_updated.status <> 'done'
     OR NOT COALESCE(v_updated.recurrence_enabled, false) THEN
    RETURN v_updated;
  END IF;

  -- Conclusão duplicada: se já existe uma próxima occurrence para o mês seguinte,
  -- não criar outra. A checagem e o INSERT ocorrem sob a mesma transação.
  v_source := COALESCE(v_updated.recurrence_source_id, v_updated.id);
  v_next_due := public.billing_next_monthly_date(
    v_updated.due_date,
    v_updated.recurrence_day
  );

  IF v_next_due IS NULL THEN
    RAISE EXCEPTION 'Não foi possível calcular o próximo vencimento mensal.'
      USING ERRCODE = 'check_violation';
  END IF;

  v_occurrence_key := v_source::text || ':' || to_char(v_next_due, 'YYYY-MM-DD');

  SELECT count(*)
  INTO v_occurrences
  FROM public.billing_reminders
  WHERE occurrence_key = v_occurrence_key;

  IF v_occurrences > 0 THEN
    RETURN v_updated;
  END IF;

  INSERT INTO public.billing_reminders (
    kind,
    title,
    client_name,
    amount,
    due_date,
    notes,
    priority,
    status,
    created_by,
    updated_by,
    recurrence_enabled,
    recurrence_day,
    recurrence_source_id,
    occurrence_key
  )
  VALUES (
    v_updated.kind,
    v_updated.title,
    v_updated.client_name,
    v_updated.amount,
    v_next_due,
    v_updated.notes,
    v_updated.priority,
    'pending',
    COALESCE(v_updated.created_by, auth.uid()),
    auth.uid(),
    true,
    v_updated.recurrence_day,
    v_source,
    v_occurrence_key
  )
  ON CONFLICT (occurrence_key) WHERE occurrence_key IS NOT NULL DO NOTHING;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.billing_set_reminder_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.billing_set_reminder_status(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
