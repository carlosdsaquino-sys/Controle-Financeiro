import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, MapPin } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { useAuth } from '@/context/auth';
import {
  createLocation,
  isDuplicateLocationError,
  LOCATION_DESCRIPTION_MAX_LENGTH,
  LOCATION_NAME_MAX_LENGTH,
  updateLocation,
  validateLocationInput,
} from '@/lib/locations';
import type { Location } from '@/types';

interface LocationFormModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (location: Location) => void;
  location?: Location | null;
}

export default function LocationFormModal({
  open,
  onClose,
  onSaved,
  location = null,
}: LocationFormModalProps) {
  const { profile, session } = useAuth();
  const userId = session?.user?.id ?? profile?.id ?? null;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(location?.name ?? '');
    setDescription(location?.description ?? '');
    setActive(location?.active ?? true);
    setError(null);
    setSaving(false);
  }, [open, location]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const validation = validateLocationInput({ name, description, active });
    if (validation) {
      setError(validation);
      return;
    }

    if (!userId) {
      setError('Sessão expirada. Entre novamente para salvar o local.');
      return;
    }

    setSaving(true);
    try {
      const saved = location
        ? await updateLocation(location.id, { name, description, active }, userId)
        : await createLocation({ name, description, active }, userId);
      onSaved(saved);
      onClose();
    } catch (err) {
      if (isDuplicateLocationError(err as { code?: string; message?: string })) {
        setError('Já existe um local com este nome.');
      } else if (err instanceof Error && err.message.includes('row-level security')) {
        setError('Você não tem permissão para gerenciar locais.');
      } else {
        setError('Não foi possível salvar o local.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      closable={!saving}
      title={location ? 'Editar local' : 'Novo local'}
      description="Use um nome claro para identificar o local nos lançamentos e relatórios."
      icon={MapPin}
      accent="cyan"
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="location-form" className="btn-primary" disabled={saving}>
            {saving ? 'Salvando...' : location ? 'Salvar alterações' : 'Salvar local'}
          </button>
        </>
      }
    >
      <form id="location-form" onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div>
          <label className="label" htmlFor="locationName">Nome *</label>
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-info-500" />
            <input
              id="locationName"
              className="input pl-9"
              required
              maxLength={LOCATION_NAME_MAX_LENGTH}
              placeholder="Ex.: Unidade Centro"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="locationDescription">Descrição (opcional)</label>
          <textarea
            id="locationDescription"
            className="input min-h-[92px] resize-y"
            maxLength={LOCATION_DESCRIPTION_MAX_LENGTH}
            placeholder="Endereço, ponto de referência ou observações."
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <p className="mt-1.5 text-right text-[11px] text-ink-400 dark:text-ink-500">
            {description.length}/{LOCATION_DESCRIPTION_MAX_LENGTH}
          </p>
        </div>

        {location && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ink-200 bg-ink-50/60 p-3 transition hover:border-info-300 dark:border-line dark:bg-ink-800">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-primary-600"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-800 dark:text-ink-100">
                <CheckCircle2 className="h-4 w-4 text-positive-600 dark:text-positive-300" />
                Local ativo
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-400 dark:text-ink-500">
                Locais inativos continuam no histórico e nos relatórios, mas não aparecem em novos lançamentos.
              </span>
            </span>
          </label>
        )}
      </form>
    </Modal>
  );
}
