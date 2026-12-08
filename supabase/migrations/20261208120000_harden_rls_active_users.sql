/*
# Hardening de acesso: usuários inativos e menor privilégio

## Contexto comprovado no banco real

- A migration temporária `20261201150000_temporary_no_auth_access.sql` nunca foi
  aplicada: não existe no histórico remoto nem há políticas `temp no auth *`.
- `public.is_admin()` e `public.is_financeiro_or_admin()` já exigem
  `active = true`, então as escritas já estavam protegidas.
- As políticas de leitura, porém, usavam `USING (true)` para qualquer sessão
  autenticada. Como o Supabase Auth mantém a sessão de um usuário desativado
  válida, esse usuário continuava lendo perfis, equipes, categorias, despesas,
  anexos e todo o módulo de cobranças pela API.
- Funções `SECURITY DEFINER` não passam por RLS; por isso a leitura de
  notificações em `billing_sync_notifications()` também precisava de guarda.

## O que esta migration faz

1. Cria `public.is_active_user()`, auxiliar `SECURITY DEFINER` e `STABLE`, que
   consulta apenas `profiles` do próprio `auth.uid()`.
2. Recria as políticas de leitura para exigir usuário ativo.
   - Exceção: o próprio perfil continua legível mesmo inativo, para que a UI
     consiga detectar o desligamento e exibir "Acesso desativado".
3. Recria as políticas de preferências/notificações para exigir
   `user_id = auth.uid()` **e** usuário ativo em SELECT/INSERT/UPDATE/DELETE.
4. Recria as políticas de leitura dos buckets `receipts` e `billing-receipts`
   para exigir usuário ativo.
5. Recria `billing_sync_notifications()` com guarda explícita de usuário ativo
   (a função é `SECURITY DEFINER` e, sem isso, poderia devolver notificações
   derivadas de avisos/parcelas para um usuário desativado).
6. Reduz privilégios que o PostgREST não usa e que ampliam o risco:
   `TRUNCATE`, `REFERENCES`, `TRIGGER` e `MAINTAIN` deixam de ser concedidos a
   `anon`/`authenticated`; `anon` perde qualquer acesso às tabelas de `public`.
   `SELECT/INSERT/UPDATE/DELETE` de `authenticated` são preservados e as RLS
   continuam sendo a barreira efetiva.

## Garantias

- Não cria, remove ou altera tabelas/colunas.
- Não apaga, trunca ou atualiza nenhuma linha.
- Não altera dados de `auth.users`, Storage ou migrations anteriores.
- É idempotente: pode ser reaplicada com segurança.
- Ao final, valida que não restou política de leitura `USING (true)` em
  `public` nem leitura de `storage.objects` sem `is_active_user()`.
*/

-- ============ 1. AUXILIAR DE USUÁRIO ATIVO ============

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND active = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated, service_role;

-- ============ 2. LEITURA DAS TABELAS DE NEGÓCIO ============

DROP POLICY IF EXISTS "Authenticated can read profiles" ON public.profiles;
CREATE POLICY "Authenticated can read profiles"
ON public.profiles FOR SELECT TO authenticated
USING (id = auth.uid() OR public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read teams" ON public.teams;
CREATE POLICY "Authenticated can read teams"
ON public.teams FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read categories" ON public.categories;
CREATE POLICY "Authenticated can read categories"
ON public.categories FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read expenses" ON public.expenses;
CREATE POLICY "Authenticated can read expenses"
ON public.expenses FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read attachments" ON public.expense_attachments;
CREATE POLICY "Authenticated can read attachments"
ON public.expense_attachments FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read billing reminders" ON public.billing_reminders;
CREATE POLICY "Authenticated can read billing reminders"
ON public.billing_reminders FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read billing charges" ON public.billing_charges;
CREATE POLICY "Authenticated can read billing charges"
ON public.billing_charges FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read billing installments" ON public.billing_installments;
CREATE POLICY "Authenticated can read billing installments"
ON public.billing_installments FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read billing receipts" ON public.billing_receipts;
CREATE POLICY "Authenticated can read billing receipts"
ON public.billing_receipts FOR SELECT TO authenticated
USING (public.is_active_user());

-- `audit_logs` já usa `is_admin()`, que exige `active = true`.
-- Mantido como está para não duplicar a mesma verificação.

-- ============ 3. PREFERÊNCIAS E NOTIFICAÇÕES DO PRÓPRIO USUÁRIO ============

DROP POLICY IF EXISTS "Users can read own billing notification preferences" ON public.billing_notification_preferences;
CREATE POLICY "Users can read own billing notification preferences"
ON public.billing_notification_preferences FOR SELECT TO authenticated
USING (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can insert own billing notification preferences" ON public.billing_notification_preferences;
CREATE POLICY "Users can insert own billing notification preferences"
ON public.billing_notification_preferences FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can update own billing notification preferences" ON public.billing_notification_preferences;
CREATE POLICY "Users can update own billing notification preferences"
ON public.billing_notification_preferences FOR UPDATE TO authenticated
USING (user_id = auth.uid() AND public.is_active_user())
WITH CHECK (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can read own billing notifications" ON public.billing_notifications;
CREATE POLICY "Users can read own billing notifications"
ON public.billing_notifications FOR SELECT TO authenticated
USING (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can update own billing notifications" ON public.billing_notifications;
CREATE POLICY "Users can update own billing notifications"
ON public.billing_notifications FOR UPDATE TO authenticated
USING (user_id = auth.uid() AND public.is_active_user())
WITH CHECK (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can delete own billing notifications" ON public.billing_notifications;
CREATE POLICY "Users can delete own billing notifications"
ON public.billing_notifications FOR DELETE TO authenticated
USING (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can read own billing view preferences" ON public.billing_view_preferences;
CREATE POLICY "Users can read own billing view preferences"
ON public.billing_view_preferences FOR SELECT TO authenticated
USING (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can insert own billing view preferences" ON public.billing_view_preferences;
CREATE POLICY "Users can insert own billing view preferences"
ON public.billing_view_preferences FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid() AND public.is_active_user());

DROP POLICY IF EXISTS "Users can update own billing view preferences" ON public.billing_view_preferences;
CREATE POLICY "Users can update own billing view preferences"
ON public.billing_view_preferences FOR UPDATE TO authenticated
USING (user_id = auth.uid() AND public.is_active_user())
WITH CHECK (user_id = auth.uid() AND public.is_active_user());

-- ============ 4. STORAGE: LEITURA SOMENTE POR USUÁRIO ATIVO ============

DROP POLICY IF EXISTS "Authenticated can read receipts" ON storage.objects;
CREATE POLICY "Authenticated can read receipts"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'receipts' AND public.is_active_user());

DROP POLICY IF EXISTS "Authenticated can read billing receipts" ON storage.objects;
CREATE POLICY "Authenticated can read billing receipts"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'billing-receipts' AND public.is_active_user());

-- ============ 5. RPC DE NOTIFICAÇÕES (SECURITY DEFINER) ============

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

  -- Função SECURITY DEFINER contorna RLS: sem esta guarda, um usuário
  -- desativado ainda receberia notificações derivadas de avisos e parcelas.
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Conta desativada.';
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

-- ============ 6. MENOR PRIVILÉGIO ============

-- `anon` não precisa de nenhuma tabela de aplicação: o login usa o schema auth.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

-- Privilégios que o PostgREST não utiliza e que permitem operações estruturais
-- ou de manutenção se o papel for usado diretamente.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON ALL TABLES IN SCHEMA public
  FROM anon, authenticated;

-- Novas tabelas criadas pelas próximas migrations seguem a mesma regra.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM authenticated;

-- ============ 7. VERIFICAÇÃO PÓS-APLICAÇÃO ============

DO $$
DECLARE
  v_public_true_reads integer;
  v_storage_unguarded integer;
BEGIN
  SELECT count(*) INTO v_public_true_reads
  FROM pg_policies
  WHERE schemaname = 'public'
    AND cmd = 'SELECT'
    AND 'authenticated'::name = ANY (roles)
    AND qual = 'true';

  IF v_public_true_reads > 0 THEN
    RAISE EXCEPTION
      'Hardening incompleto: % política(s) de leitura pública em public.',
      v_public_true_reads;
  END IF;

  SELECT count(*) INTO v_storage_unguarded
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND cmd = 'SELECT'
    AND 'authenticated'::name = ANY (roles)
    AND qual NOT LIKE '%is_active_user%';

  IF v_storage_unguarded > 0 THEN
    RAISE EXCEPTION
      'Hardening incompleto: % política(s) de leitura de storage sem is_active_user().',
      v_storage_unguarded;
  END IF;
END
$$;
