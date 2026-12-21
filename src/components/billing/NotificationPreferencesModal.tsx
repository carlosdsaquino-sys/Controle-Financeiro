import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  EyeOff,
  Settings2,
  Volume2,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { useNotifications } from '@/context/notifications';
import { errorMessage } from '@/lib/billing';
import type { BillingOverdueFrequency } from '@/types';

interface NotificationPreferencesModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function NotificationPreferencesModal({
  open,
  onClose,
  onSaved,
}: NotificationPreferencesModalProps) {
  const { preferences, savePreferences } = useNotifications();
  const [advanceDays, setAdvanceDays] = useState<1 | 3 | 5 | 7>(3);
  const [overdueFrequency, setOverdueFrequency] =
    useState<BillingOverdueFrequency>('daily');
  const [dueTodayEnabled, setDueTodayEnabled] = useState(true);
  const [visualEnabled, setVisualEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [notifyTime, setNotifyTime] = useState('09:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    setAdvanceDays(preferences?.advance_days ?? 3);
    setOverdueFrequency(preferences?.overdue_frequency ?? 'daily');
    setDueTodayEnabled(preferences?.due_today_enabled ?? true);
    setVisualEnabled(preferences?.visual_enabled ?? true);
    setSoundEnabled(preferences?.sound_enabled ?? false);
    setNotifyTime((preferences?.notify_time ?? '09:00').slice(0, 5));
  }, [open, preferences]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await savePreferences({
        advance_days: advanceDays,
        overdue_frequency: overdueFrequency,
        due_today_enabled: dueTodayEnabled,
        visual_enabled: visualEnabled,
        sound_enabled: soundEnabled,
        notify_time: notifyTime || '09:00',
      });
      onSaved('Preferências de notificação salvas.');
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível salvar as preferências.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      closable={!saving}
      title="Preferências de notificação"
      description="As preferências são individuais e valem apenas para a sua conta."
      icon={Settings2}
      accent="cyan"
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="notification-preferences-form"
            className="btn-primary"
            disabled={saving}
          >
            {saving ? 'Salvando...' : 'Salvar preferências'}
          </button>
        </>
      }
    >
      <form
        id="notification-preferences-form"
        onSubmit={handleSubmit}
        className="space-y-6"
      >
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="advanceDays">
              Antecedência dos avisos
            </label>
            <Select
              id="advanceDays"
              className="input"
              value={advanceDays}
              onChange={(event) =>
                setAdvanceDays(Number(event.target.value) as 1 | 3 | 5 | 7)
              }
            >
              <option value={1}>1 dia antes</option>
              <option value={3}>3 dias antes</option>
              <option value={5}>5 dias antes</option>
              <option value={7}>7 dias antes</option>
            </Select>
            <p className="mt-1.5 text-[11px] text-ink-400 dark:text-ink-500">
              Aplicada a avisos e parcelas que ainda vão vencer.
            </p>
          </div>

          <div>
            <label className="label" htmlFor="overdueFrequency">
              Frequência de vencidos
            </label>
            <Select
              id="overdueFrequency"
              className="input"
              value={overdueFrequency}
              onChange={(event) =>
                setOverdueFrequency(event.target.value as BillingOverdueFrequency)
              }
            >
              <option value="once">Uma vez</option>
              <option value="daily">Diária</option>
              <option value="weekly">Semanal</option>
            </Select>
            <p className="mt-1.5 text-[11px] text-ink-400 dark:text-ink-500">
              Define quando um novo alerta de atraso pode ser criado.
            </p>
          </div>

          <div>
            <label className="label" htmlFor="notifyTime">
              Horário dos avisos
            </label>
            <div className="relative">
              <CalendarClock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-report-500" />
              <input
                id="notifyTime"
                type="time"
                className="input pl-9"
                value={notifyTime}
                onChange={(event) => setNotifyTime(event.target.value)}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-ink-400 dark:text-ink-500">
              A partir deste horário os alertas do dia podem aparecer.
            </p>
          </div>
        </div>

        <section className="space-y-2.5">
          <p className="section-label">
            <BellRing className="h-3.5 w-3.5" /> Canais e visibilidade
          </p>

          <ToggleRow
            icon={CalendarClock}
            title="Avisos do dia"
            description="Inclui avisos e parcelas que vencem hoje."
            checked={dueTodayEnabled}
            onChange={setDueTodayEnabled}
          />
          <ToggleRow
            icon={EyeOff}
            title="Notificações visuais"
            description="Exibe o sino, o contador e a central de notificações. Ao desligar, os alertas não lidos são ocultados."
            checked={visualEnabled}
            onChange={setVisualEnabled}
          />
          <ToggleRow
            icon={Volume2}
            title="Sons de notificação"
            description="Toca um som curto quando um novo alerta não lido aparece."
            checked={soundEnabled}
            onChange={setSoundEnabled}
          />
        </section>

        <div className="flex items-start gap-2 rounded-xl border border-info-200/70 bg-info-50/60 px-3.5 py-3 text-xs leading-relaxed text-info-700 dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-ink-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          Avisos concluídos e parcelas pagas deixam de gerar alertas. Notificações já
          lidas permanecem no histórico e não reaparecem.
        </div>
      </form>
    </Modal>
  );
}

interface ToggleRowProps {
  icon: typeof CalendarClock;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ icon: Icon, title, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ink-200/70 bg-white px-3.5 py-3 transition hover:border-primary-200 dark:border-line dark:bg-ink-800 dark:hover:border-ink-600">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink-800 dark:text-ink-100">
          {title}
        </span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-400 dark:text-ink-500">
          {description}
        </span>
      </span>
      <span className="relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="absolute inset-0 rounded-full bg-ink-200 transition-colors peer-checked:bg-primary-500 dark:bg-ink-800" />
        <span className="absolute left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
      </span>
    </label>
  );
}
