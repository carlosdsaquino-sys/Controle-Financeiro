/*
# Módulo Avisos e Cobranças

Estruturas exclusivas do novo módulo, sem alterar tabelas de despesas,
autenticação, perfis ou permissões existentes.

Decisão de modelagem:
- `billing_reminders` guarda avisos simples (nota fiscal, boleto, cliente
  para cobrar, outro).
- `billing_charges` é a cobrança principal de um cliente. Os dados de
  contato/documento são opcionais e ficam na própria cobrança, pois o projeto
  não possui uma entidade de clientes compartilhada.
- `billing_installments` pertence sempre a uma única cobrança; valores e
  vencimentos são individuais e o total da cobrança é recalculado por trigger.
- `billing_receipts` pertence sempre a uma única parcela (nunca à cobrança).
- `billing_notifications` guarda as notificações por usuário e o estado de leitura.
  Elas são geradas pela função `billing_sync_notifications()` conforme as
  preferências individuais, portanto não há configuração global.
- `billing_notification_preferences` e `billing_view_preferences` são por usuário.

Permissões seguem o modelo atual: leitura para autenticados; escrita somente
para `is_financeiro_or_admin()`. Preferências e notificações são sempre do
próprio usuário.
*/

-- ============ TABELAS ============

CREATE TABLE IF NOT EXISTS public.billing_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('invoice', 'boleto', 'collect', 'other')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  client_name text,
  amount numeric(14, 2) CHECK (amount IS NULL OR amount >= 0),
  due_date date,
  notes text,
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  completed_at timestamptz,
  completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_reminders_completed_check CHECK (
    (status = 'done' AND completed_at IS NOT NULL) OR (status = 'pending' AND completed_at IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.billing_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name text NOT NULL CHECK (length(btrim(client_name)) BETWEEN 1 AND 160),
  client_document text,
  client_contact text,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  total_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes text,
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  charge_id uuid NOT NULL REFERENCES public.billing_charges(id) ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence > 0),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  paid_at date,
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_installments_charge_sequence_key UNIQUE (charge_id, sequence),
  CONSTRAINT billing_installments_payment_check CHECK (
    (status = 'paid' AND paid_at IS NOT NULL) OR (status = 'pending' AND paid_at IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.billing_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  installment_id uuid NOT NULL REFERENCES public.billing_installments(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  file_size bigint CHECK (file_size IS NULL OR file_size >= 0),
  mime_type text CHECK (
    mime_type IS NULL OR mime_type IN ('application/pdf', 'image/jpeg', 'image/png')
  ),
  uploaded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_key text NOT NULL,
  reminder_id uuid REFERENCES public.billing_reminders(id) ON DELETE CASCADE,
  installment_id uuid REFERENCES public.billing_installments(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (
    kind IN (
      'reminder_due_soon', 'reminder_today', 'reminder_overdue',
      'installment_due_soon', 'installment_today', 'installment_overdue'
    )
  ),
  title text NOT NULL,
  detail text,
  due_date date NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_notifications_key_key UNIQUE (user_id, notification_key),
  CONSTRAINT billing_notifications_target_check CHECK (
    (reminder_id IS NOT NULL AND installment_id IS NULL)
    OR (reminder_id IS NULL AND installment_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.billing_notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  advance_days integer NOT NULL DEFAULT 3 CHECK (advance_days IN (1, 3, 5, 7)),
  overdue_frequency text NOT NULL DEFAULT 'daily' CHECK (overdue_frequency IN ('once', 'daily', 'weekly')),
  due_today_enabled boolean NOT NULL DEFAULT true,
  visual_enabled boolean NOT NULL DEFAULT true,
  sound_enabled boolean NOT NULL DEFAULT false,
  notify_time time NOT NULL DEFAULT '09:00',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_view_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  view_mode text NOT NULL DEFAULT 'cards' CHECK (view_mode IN ('cards', 'list')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============ ÍNDICES ============

CREATE INDEX IF NOT EXISTS idx_billing_reminders_due
  ON public.billing_reminders (due_date, status);

CREATE INDEX IF NOT EXISTS idx_billing_reminders_created_by
  ON public.billing_reminders (created_by);

CREATE INDEX IF NOT EXISTS idx_billing_charges_client_norm
  ON public.billing_charges (lower(btrim(client_name)));

CREATE INDEX IF NOT EXISTS idx_billing_installments_charge
  ON public.billing_installments (charge_id, sequence);

CREATE INDEX IF NOT EXISTS idx_billing_installments_due
  ON public.billing_installments (due_date, status);

CREATE INDEX IF NOT EXISTS idx_billing_receipts_installment
  ON public.billing_receipts (installment_id, created_at);

CREATE INDEX IF NOT EXISTS idx_billing_notifications_user
  ON public.billing_notifications (user_id, read_at, due_date);

-- ============ UPDATED_AT / NORMALIZAÇÃO ============

DROP TRIGGER IF EXISTS trg_billing_reminders_updated_at ON public.billing_reminders;
CREATE TRIGGER trg_billing_reminders_updated_at
BEFORE UPDATE ON public.billing_reminders
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_billing_charges_updated_at ON public.billing_charges;
CREATE TRIGGER trg_billing_charges_updated_at
BEFORE UPDATE ON public.billing_charges
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_billing_installments_updated_at ON public.billing_installments;
CREATE TRIGGER trg_billing_installments_updated_at
BEFORE UPDATE ON public.billing_installments
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_billing_notification_preferences_updated_at ON public.billing_notification_preferences;
CREATE TRIGGER trg_billing_notification_preferences_updated_at
BEFORE UPDATE ON public.billing_notification_preferences
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_billing_view_preferences_updated_at ON public.billing_view_preferences;
CREATE TRIGGER trg_billing_view_preferences_updated_at
BEFORE UPDATE ON public.billing_view_preferences
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.billing_normalize_reminder()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'done' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done' THEN
      NEW.completed_at := COALESCE(NEW.completed_at, now());
      NEW.completed_by := COALESCE(NEW.completed_by, auth.uid());
    END IF;
  ELSE
    NEW.completed_at := NULL;
    NEW.completed_by := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_normalize_reminder ON public.billing_reminders;
CREATE TRIGGER trg_billing_normalize_reminder
BEFORE INSERT OR UPDATE ON public.billing_reminders
FOR EACH ROW EXECUTE FUNCTION public.billing_normalize_reminder();

CREATE OR REPLACE FUNCTION public.billing_normalize_installment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'paid' THEN
    NEW.paid_at := COALESCE(NEW.paid_at, (now() AT TIME ZONE 'America/Sao_Paulo')::date);
    NEW.paid_by := COALESCE(NEW.paid_by, auth.uid());
  ELSE
    NEW.paid_at := NULL;
    NEW.paid_by := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_normalize_installment ON public.billing_installments;
CREATE TRIGGER trg_billing_normalize_installment
BEFORE INSERT OR UPDATE ON public.billing_installments
FOR EACH ROW EXECUTE FUNCTION public.billing_normalize_installment();

CREATE OR REPLACE FUNCTION public.billing_recalc_charge_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_charge uuid;
BEGIN
  v_charge := COALESCE(NEW.charge_id, OLD.charge_id);

  UPDATE public.billing_charges c
  SET total_amount = COALESCE((
    SELECT sum(i.amount)
    FROM public.billing_installments i
    WHERE i.charge_id = v_charge
  ), 0)
  WHERE c.id = v_charge;

  -- If an installment moved between charges, both totals must be refreshed.
  IF TG_OP = 'UPDATE' AND OLD.charge_id IS DISTINCT FROM NEW.charge_id THEN
    UPDATE public.billing_charges c
    SET total_amount = COALESCE((
      SELECT sum(i.amount)
      FROM public.billing_installments i
      WHERE i.charge_id = OLD.charge_id
    ), 0)
    WHERE c.id = OLD.charge_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_recalc_charge_total ON public.billing_installments;
CREATE TRIGGER trg_billing_recalc_charge_total
AFTER INSERT OR DELETE OR UPDATE OF amount, charge_id ON public.billing_installments
FOR EACH ROW EXECUTE FUNCTION public.billing_recalc_charge_total();

-- A parcela só pode ser marcada como paga quando houver pelo menos um
-- comprovante anexado. A validação também protege contra chamadas diretas à API.
CREATE OR REPLACE FUNCTION public.billing_require_receipt_for_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'paid'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'paid')
     AND NOT EXISTS (
       SELECT 1 FROM public.billing_receipts r WHERE r.installment_id = NEW.id
     ) THEN
    RAISE EXCEPTION 'Anexe ao menos um comprovante antes de registrar o pagamento desta parcela.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_require_receipt_for_paid ON public.billing_installments;
CREATE TRIGGER trg_billing_require_receipt_for_paid
BEFORE INSERT OR UPDATE OF status ON public.billing_installments
FOR EACH ROW EXECUTE FUNCTION public.billing_require_receipt_for_paid();

-- O último comprovante de uma parcela paga não pode ser removido. A troca de
-- arquivo deve enviar o novo comprovante antes de excluir o anterior.
CREATE OR REPLACE FUNCTION public.billing_guard_receipt_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_count integer;
BEGIN
  SELECT status INTO v_status
  FROM public.billing_installments
  WHERE id = OLD.installment_id;

  IF v_status = 'paid' THEN
    SELECT count(*) INTO v_count
    FROM public.billing_receipts
    WHERE installment_id = OLD.installment_id;

    IF v_count <= 1 THEN
      RAISE EXCEPTION 'Não é possível remover o único comprovante de uma parcela paga.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_guard_receipt_delete ON public.billing_receipts;
CREATE TRIGGER trg_billing_guard_receipt_delete
BEFORE DELETE ON public.billing_receipts
FOR EACH ROW EXECUTE FUNCTION public.billing_guard_receipt_delete();

-- ============ NOTIFICAÇÕES ============

CREATE OR REPLACE FUNCTION public.billing_sync_notifications()
RETURNS SETOF public.billing_notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_advance integer;
  v_freq text;
  v_today_enabled boolean;
  v_visual boolean;
  v_notify_time time;
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_now_time time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  v_bucket text;
  v_after_time boolean;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  INSERT INTO public.billing_notification_preferences (user_id)
  VALUES (v_user)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT advance_days, overdue_frequency, due_today_enabled, visual_enabled, notify_time
  INTO v_advance, v_freq, v_today_enabled, v_visual, v_notify_time
  FROM public.billing_notification_preferences
  WHERE user_id = v_user;

  v_after_time := v_now_time >= v_notify_time;
  v_bucket := CASE v_freq
    WHEN 'once' THEN 'once'
    WHEN 'weekly' THEN to_char(date_trunc('week', v_today), 'IYYY-IW')
    ELSE to_char(v_today, 'YYYY-MM-DD')
  END;

  -- Remove apenas alertas não lidos que deixaram de ser válidos.
  -- Lidos permanecem no histórico e não voltam a ser gerados.
  DELETE FROM public.billing_notifications n
  WHERE n.user_id = v_user
    AND n.read_at IS NULL
    AND (
      (n.reminder_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.billing_reminders r
        WHERE r.id = n.reminder_id
          AND r.status = 'pending'
          AND r.due_date = n.due_date
      ))
      OR
      (n.installment_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.billing_installments i
        WHERE i.id = n.installment_id
          AND i.status = 'pending'
          AND i.due_date = n.due_date
      ))
      OR (n.kind IN ('reminder_due_soon', 'installment_due_soon') AND n.due_date <= v_today)
      OR (n.kind IN ('reminder_today', 'installment_today') AND n.due_date <> v_today)
    );

  -- Com notificações visuais desligadas, o usuário não vê alertas pendentes.
  IF NOT v_visual THEN
    DELETE FROM public.billing_notifications
    WHERE user_id = v_user AND read_at IS NULL;
  END IF;

  IF v_after_time AND v_visual THEN
    -- Avisos simples: próximos.
    INSERT INTO public.billing_notifications
      (user_id, notification_key, reminder_id, kind, title, detail, due_date)
    SELECT v_user,
           'reminder:' || r.id || ':due_soon:' || r.due_date || ':' || v_advance,
           r.id, 'reminder_due_soon', r.title, COALESCE(r.client_name, ''), r.due_date
    FROM public.billing_reminders r
    WHERE r.status = 'pending'
      AND r.due_date > v_today
      AND r.due_date <= v_today + v_advance
    ON CONFLICT (user_id, notification_key) DO NOTHING;

    -- Avisos simples: hoje.
    IF v_today_enabled THEN
      INSERT INTO public.billing_notifications
        (user_id, notification_key, reminder_id, kind, title, detail, due_date)
      SELECT v_user,
             'reminder:' || r.id || ':today:' || r.due_date,
             r.id, 'reminder_today', r.title, COALESCE(r.client_name, ''), r.due_date
      FROM public.billing_reminders r
      WHERE r.status = 'pending' AND r.due_date = v_today
      ON CONFLICT (user_id, notification_key) DO NOTHING;
    END IF;

    -- Avisos simples: vencidos.
    INSERT INTO public.billing_notifications
      (user_id, notification_key, reminder_id, kind, title, detail, due_date)
    SELECT v_user,
           'reminder:' || r.id || ':overdue:' || r.due_date || ':' || v_bucket,
           r.id, 'reminder_overdue', r.title, COALESCE(r.client_name, ''), r.due_date
    FROM public.billing_reminders r
    WHERE r.status = 'pending' AND r.due_date < v_today
    ON CONFLICT (user_id, notification_key) DO NOTHING;

    -- Parcelas: próximas.
    INSERT INTO public.billing_notifications
      (user_id, notification_key, installment_id, kind, title, detail, due_date)
    SELECT v_user,
           'installment:' || i.id || ':due_soon:' || i.due_date || ':' || v_advance,
           i.id, 'installment_due_soon',
           'Parcela ' || i.sequence || ' — ' || c.client_name,
           c.description, i.due_date
    FROM public.billing_installments i
    JOIN public.billing_charges c ON c.id = i.charge_id
    WHERE i.status = 'pending'
      AND i.due_date > v_today
      AND i.due_date <= v_today + v_advance
    ON CONFLICT (user_id, notification_key) DO NOTHING;

    -- Parcelas: hoje.
    IF v_today_enabled THEN
      INSERT INTO public.billing_notifications
        (user_id, notification_key, installment_id, kind, title, detail, due_date)
      SELECT v_user,
             'installment:' || i.id || ':today:' || i.due_date,
             i.id, 'installment_today',
             'Parcela ' || i.sequence || ' — ' || c.client_name,
             c.description, i.due_date
      FROM public.billing_installments i
      JOIN public.billing_charges c ON c.id = i.charge_id
      WHERE i.status = 'pending' AND i.due_date = v_today
      ON CONFLICT (user_id, notification_key) DO NOTHING;
    END IF;

    -- Parcelas: vencidas.
    INSERT INTO public.billing_notifications
      (user_id, notification_key, installment_id, kind, title, detail, due_date)
    SELECT v_user,
           'installment:' || i.id || ':overdue:' || i.due_date || ':' || v_bucket,
           i.id, 'installment_overdue',
           'Parcela ' || i.sequence || ' — ' || c.client_name,
           c.description, i.due_date
    FROM public.billing_installments i
    JOIN public.billing_charges c ON c.id = i.charge_id
    WHERE i.status = 'pending' AND i.due_date < v_today
    ON CONFLICT (user_id, notification_key) DO NOTHING;
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.billing_notifications
  WHERE user_id = v_user
  ORDER BY (read_at IS NULL) DESC, due_date ASC, created_at DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.billing_sync_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.billing_sync_notifications() TO authenticated;

-- ============ RLS ============

ALTER TABLE public.billing_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_view_preferences ENABLE ROW LEVEL SECURITY;

-- Avisos
DROP POLICY IF EXISTS "Authenticated can read billing reminders" ON public.billing_reminders;
CREATE POLICY "Authenticated can read billing reminders"
ON public.billing_reminders FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert billing reminders" ON public.billing_reminders;
CREATE POLICY "Financeiro or admin can insert billing reminders"
ON public.billing_reminders FOR INSERT TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND created_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can update billing reminders" ON public.billing_reminders;
CREATE POLICY "Financeiro or admin can update billing reminders"
ON public.billing_reminders FOR UPDATE TO authenticated
USING (public.is_financeiro_or_admin())
WITH CHECK (public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can delete billing reminders" ON public.billing_reminders;
CREATE POLICY "Financeiro or admin can delete billing reminders"
ON public.billing_reminders FOR DELETE TO authenticated
USING (public.is_financeiro_or_admin());

-- Cobranças
DROP POLICY IF EXISTS "Authenticated can read billing charges" ON public.billing_charges;
CREATE POLICY "Authenticated can read billing charges"
ON public.billing_charges FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert billing charges" ON public.billing_charges;
CREATE POLICY "Financeiro or admin can insert billing charges"
ON public.billing_charges FOR INSERT TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND created_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can update billing charges" ON public.billing_charges;
CREATE POLICY "Financeiro or admin can update billing charges"
ON public.billing_charges FOR UPDATE TO authenticated
USING (public.is_financeiro_or_admin())
WITH CHECK (public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can delete billing charges" ON public.billing_charges;
CREATE POLICY "Financeiro or admin can delete billing charges"
ON public.billing_charges FOR DELETE TO authenticated
USING (public.is_financeiro_or_admin());

-- Parcelas
DROP POLICY IF EXISTS "Authenticated can read billing installments" ON public.billing_installments;
CREATE POLICY "Authenticated can read billing installments"
ON public.billing_installments FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert billing installments" ON public.billing_installments;
CREATE POLICY "Financeiro or admin can insert billing installments"
ON public.billing_installments FOR INSERT TO authenticated
WITH CHECK (public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can update billing installments" ON public.billing_installments;
CREATE POLICY "Financeiro or admin can update billing installments"
ON public.billing_installments FOR UPDATE TO authenticated
USING (public.is_financeiro_or_admin())
WITH CHECK (public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can delete billing installments" ON public.billing_installments;
CREATE POLICY "Financeiro or admin can delete billing installments"
ON public.billing_installments FOR DELETE TO authenticated
USING (public.is_financeiro_or_admin());

-- Comprovantes
DROP POLICY IF EXISTS "Authenticated can read billing receipts" ON public.billing_receipts;
CREATE POLICY "Authenticated can read billing receipts"
ON public.billing_receipts FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Financeiro or admin can insert billing receipts" ON public.billing_receipts;
CREATE POLICY "Financeiro or admin can insert billing receipts"
ON public.billing_receipts FOR INSERT TO authenticated
WITH CHECK (public.is_financeiro_or_admin() AND uploaded_by = auth.uid());

DROP POLICY IF EXISTS "Financeiro or admin can delete billing receipts" ON public.billing_receipts;
CREATE POLICY "Financeiro or admin can delete billing receipts"
ON public.billing_receipts FOR DELETE TO authenticated
USING (public.is_financeiro_or_admin());

-- Notificações: cada usuário somente as próprias
DROP POLICY IF EXISTS "Users can read own billing notifications" ON public.billing_notifications;
CREATE POLICY "Users can read own billing notifications"
ON public.billing_notifications FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own billing notifications" ON public.billing_notifications;
CREATE POLICY "Users can update own billing notifications"
ON public.billing_notifications FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can delete own billing notifications" ON public.billing_notifications;
CREATE POLICY "Users can delete own billing notifications"
ON public.billing_notifications FOR DELETE TO authenticated
USING (user_id = auth.uid());

-- Preferências de notificação
DROP POLICY IF EXISTS "Users can read own billing notification preferences" ON public.billing_notification_preferences;
CREATE POLICY "Users can read own billing notification preferences"
ON public.billing_notification_preferences FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own billing notification preferences" ON public.billing_notification_preferences;
CREATE POLICY "Users can insert own billing notification preferences"
ON public.billing_notification_preferences FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own billing notification preferences" ON public.billing_notification_preferences;
CREATE POLICY "Users can update own billing notification preferences"
ON public.billing_notification_preferences FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- Preferência de visualização
DROP POLICY IF EXISTS "Users can read own billing view preferences" ON public.billing_view_preferences;
CREATE POLICY "Users can read own billing view preferences"
ON public.billing_view_preferences FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own billing view preferences" ON public.billing_view_preferences;
CREATE POLICY "Users can insert own billing view preferences"
ON public.billing_view_preferences FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own billing view preferences" ON public.billing_view_preferences;
CREATE POLICY "Users can update own billing view preferences"
ON public.billing_view_preferences FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- ============ GRANTS ============

GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing_reminders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing_charges TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing_installments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing_receipts TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.billing_notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing_notification_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing_view_preferences TO authenticated;

-- ============ STORAGE ============

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'billing-receipts',
  'billing-receipts',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Authenticated can read billing receipts" ON storage.objects;
CREATE POLICY "Authenticated can read billing receipts"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'billing-receipts');

DROP POLICY IF EXISTS "Financeiro or admin can upload billing receipts" ON storage.objects;
CREATE POLICY "Financeiro or admin can upload billing receipts"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'billing-receipts' AND public.is_financeiro_or_admin());

DROP POLICY IF EXISTS "Financeiro or admin can delete billing receipts" ON storage.objects;
CREATE POLICY "Financeiro or admin can delete billing receipts"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'billing-receipts' AND public.is_financeiro_or_admin());

NOTIFY pgrst, 'reload schema';
