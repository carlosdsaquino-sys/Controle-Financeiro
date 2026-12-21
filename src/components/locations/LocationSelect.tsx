import { useCallback, type ChangeEvent } from 'react';
import { MapPin, Plus } from 'lucide-react';
import Select from '@/components/ui/Select';
import type { Location } from '@/types';

interface LocationSelectProps {
  locations: Pick<Location, 'id' | 'name' | 'active'>[];
  value: string;
  onChange: (value: string) => void;
  onCreate: () => void;
  disabled?: boolean;
}

export default function LocationSelect({
  locations,
  value,
  onChange,
  onCreate,
  disabled = false,
}: LocationSelectProps) {
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => onChange(event.target.value),
    [onChange],
  );

  return (
    <Select
      className="input"
      value={value}
      onChange={handleChange}
      disabled={disabled}
      placeholder="Sem local"
      aria-label="Local"
      icon={MapPin}
      iconClassName="text-info-500"
      footer={(close) => (
        <div className="border-t border-ink-100 p-1 dark:border-line">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-info-700 transition-colors hover:bg-ink-100 dark:text-info-300 dark:hover:bg-ink-800"
            onClick={() => {
              close();
              onCreate();
            }}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" /> Novo local
          </button>
        </div>
      )}
    >
      <option value="">Sem local</option>
      {locations.map((location) => (
        <option
          key={location.id}
          value={location.id}
          data-badge={location.active ? undefined : 'Inativo'}
        >
          {location.name}
        </option>
      ))}
    </Select>
  );
}
