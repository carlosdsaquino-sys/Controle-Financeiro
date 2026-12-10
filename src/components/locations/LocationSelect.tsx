import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Plus, Search } from 'lucide-react';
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
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => locations.find((location) => location.id === value) ?? null,
    [locations, value],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    if (!term) return locations;
    return locations.filter((location) =>
      location.name.toLocaleLowerCase('pt-BR').includes(term),
    );
  }, [locations, search]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function handleSelect(id: string) {
    onChange(id);
    setOpen(false);
    setSearch('');
  }

  function handleCreate() {
    setOpen(false);
    setSearch('');
    onCreate();
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        className="input flex items-center gap-2 text-left"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <MapPin className="h-4 w-4 shrink-0 text-info-500" />
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-ink-400 dark:text-ink-500'}`}>
          {selected ? selected.name : 'Sem local'}
        </span>
        {selected && !selected.active && (
          <span className="tag shrink-0 bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">
            Inativo
          </span>
        )}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-2 overflow-hidden rounded-xl border border-ink-200 bg-white shadow-xl animate-fade-up dark:border-line dark:bg-ink-900">
          <div className="border-b border-ink-100 p-2 dark:border-line">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <input
                ref={searchRef}
                className="input py-1.5 pl-8 text-xs"
                placeholder="Pesquisar local..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.preventDefault();
                }}
              />
            </div>
          </div>

          <ul role="listbox" className="scroll-thin max-h-52 overflow-y-auto p-1">
            <li>
              <button
                type="button"
                role="option"
                aria-selected={!value}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                  !value
                    ? 'bg-info-50 font-semibold text-info-700 dark:bg-primary-500/10 dark:text-ink-100'
                    : 'text-ink-600 hover:bg-ink-50 dark:text-ink-300 dark:hover:bg-ink-800'
                }`}
                onClick={() => handleSelect('')}
              >
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">
                  <MapPin className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1 truncate">Sem local</span>
                {!value && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            </li>

            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-center text-xs text-ink-400 dark:text-ink-500">
                Nenhum local ativo encontrado.
              </li>
            ) : (
              filtered.map((location) => {
                const isSelected = location.id === value;
                return (
                  <li key={location.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? 'bg-info-50 font-semibold text-info-700 dark:bg-primary-500/10 dark:text-ink-100'
                          : 'text-ink-600 hover:bg-ink-50 dark:text-ink-300 dark:hover:bg-ink-800'
                      }`}
                      onClick={() => handleSelect(location.id)}
                    >
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-info-100 text-info-700 dark:bg-ink-800 dark:text-ink-200">
                        <MapPin className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{location.name}</span>
                      {!location.active && (
                        <span className="tag shrink-0 bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">
                          Inativo
                        </span>
                      )}
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          <div className="border-t border-ink-100 p-1 dark:border-line">
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold text-info-700 transition-colors hover:bg-info-50 dark:text-info-300 dark:hover:bg-primary-500/10"
              onClick={handleCreate}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" /> Novo local
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
