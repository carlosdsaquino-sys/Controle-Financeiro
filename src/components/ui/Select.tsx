import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Search, X, type LucideIcon } from 'lucide-react';

interface OptionNodeProps {
  value?: string | number | readonly string[];
  children?: ReactNode;
  disabled?: boolean;
  'data-badge'?: string;
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  badge?: string;
}

interface SelectProps {
  value: string | number;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
  id?: string;
  name?: string;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  loading?: boolean;
  clearable?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  placeholder?: string;
  icon?: LucideIcon;
  iconClassName?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  title?: string;
  footer?: (close: () => void) => ReactNode;
}

interface MenuRect {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

const SEARCH_THRESHOLD = 8;
const MAX_MENU_HEIGHT = 320;

function optionLabel(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(optionLabel).join('');
  if (isValidElement<OptionNodeProps>(node)) return optionLabel(node.props.children);
  return '';
}

function normalizeOptions(children: ReactNode): SelectOption[] {
  const normalized: SelectOption[] = [];

  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const props = child.props as OptionNodeProps;

    if (child.type === Fragment) {
      normalized.push(...normalizeOptions(props.children));
      return;
    }
    if (typeof child.type === 'string' && child.type === 'optgroup') {
      normalized.push(...normalizeOptions(props.children));
      return;
    }
    if (typeof child.type !== 'string' || child.type !== 'option') return;

    const value = String(props.value ?? '');
    const label = optionLabel(props.children) || value;

    normalized.push({
      value,
      label,
      disabled: Boolean(props.disabled),
      badge: props['data-badge'],
    });
  });

  return normalized;
}

export default function Select({
  value,
  onChange,
  children,
  id,
  name,
  className,
  disabled = false,
  required = false,
  loading = false,
  clearable,
  searchable,
  searchPlaceholder = 'Pesquisar opção...',
  placeholder,
  icon: Icon,
  iconClassName = 'text-ink-400 dark:text-ink-500',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  title,
  footer,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuRect, setMenuRect] = useState<MenuRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const options = useMemo(() => normalizeOptions(children), [children]);
  const currentValue = String(value);
  const selected = useMemo(
    () => options.find((option) => option.value === currentValue) ?? null,
    [options, currentValue],
  );
  const emptyOption = useMemo(
    () => options.find((option) => option.value === ''),
    [options],
  );
  const canClear = clearable ?? Boolean(emptyOption && !emptyOption.disabled);
  const shouldSearch = searchable ?? options.length > SEARCH_THRESHOLD;

  const visibleOptions = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    if (!term) return options;
    return options.filter((option) =>
      option.label.toLocaleLowerCase('pt-BR').includes(term),
    );
  }, [options, search]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setSearch('');
    setActiveIndex(0);
  }, []);

  const openMenu = useCallback(
    (preferredIndex = 0) => {
      if (disabled || loading) return;
      setSearch('');
      const firstEnabled = options.findIndex((option) => !option.disabled);
      const candidate = options[preferredIndex];
      setActiveIndex(
        candidate && !candidate.disabled ? preferredIndex : Math.max(0, firstEnabled),
      );
      setOpen(true);
    },
    [disabled, loading, options],
  );

  const selectOption = useCallback(
    (nextValue: string) => {
      const target = { value: nextValue, id, name } as HTMLSelectElement;
      onChange({
        target,
        currentTarget: target,
      } as unknown as ChangeEvent<HTMLSelectElement>);
      closeMenu();
      triggerRef.current?.focus();
    },
    [closeMenu, id, name, onChange],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [search]);

  useLayoutEffect(() => {
    if (!open) return;

    const updateRect = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const margin = 8;
      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
      const width = Math.min(Math.max(rect.width, 180), 420, window.innerWidth - margin * 2);
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));

      setMenuRect({
        top: openUp ? undefined : rect.bottom + 6,
        bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
        left,
        width,
        maxHeight: Math.max(140, Math.min(MAX_MENU_HEIGHT, openUp ? spaceAbove : spaceBelow)),
      });
    };

    updateRect();
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu();
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [closeMenu, open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      if (shouldSearch) searchRef.current?.focus();
      else menuRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, shouldSearch]);

  const moveActive = useCallback(
    (direction: 1 | -1) => {
      if (visibleOptions.length === 0) return;
      setActiveIndex((current) => {
        let next = current;
        for (let attempt = 0; attempt < visibleOptions.length; attempt += 1) {
          next = (next + direction + visibleOptions.length) % visibleOptions.length;
          if (!visibleOptions[next]?.disabled) return next;
        }
        return current;
      });
    },
    [visibleOptions],
  );

  function handleEscape(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return false;
    event.preventDefault();
    event.stopPropagation();
    // Evita que um Modal pai também trate Escape e feche junto com o menu.
    event.nativeEvent.stopImmediatePropagation();
    closeMenu();
    triggerRef.current?.focus();
    return true;
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (handleEscape(event)) return;
    if (open) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openMenu(event.key === 'ArrowUp' ? Math.max(0, options.length - 1) : 0);
    }
  }

  function handleListKeyDown(event: ReactKeyboardEvent<HTMLElement>, allowSpace: boolean) {
    if (handleEscape(event)) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, visibleOptions.length - 1));
    } else if (event.key === 'Enter' || (allowSpace && event.key === ' ')) {
      event.preventDefault();
      const option = visibleOptions[activeIndex];
      if (option && !option.disabled) selectOption(option.value);
    } else if (event.key === 'Tab') {
      closeMenu();
    }
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        id={id}
        title={title}
        className={`input flex w-full items-center gap-2 text-left ${className ?? ''}`}
        disabled={disabled || loading}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-required={required || undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        {Icon && <Icon className={`h-4 w-4 shrink-0 ${iconClassName}`} />}
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-ink-400 dark:text-ink-500'}`}>
          {selected?.label ?? placeholder ?? 'Selecione'}
        </span>
        {selected?.badge && (
          <span className="tag shrink-0 bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">
            {selected.badge}
          </span>
        )}
        {canClear && currentValue !== '' && !disabled && !loading && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Limpar seleção"
            title="Limpar seleção"
            className="icon-btn -mr-1 h-6 w-6 shrink-0"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              selectOption('');
            }}
          >
            <X className="h-3.5 w-3.5" />
          </span>
        )}
        {loading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-ink-400 dark:text-ink-500" />
        ) : (
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-ink-400 transition-transform duration-200 dark:text-ink-500 ${
              open ? 'rotate-180' : ''
            }`}
          />
        )}
      </button>

      <select
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        value={currentValue}
        name={name}
        disabled={disabled}
        required={required}
        onChange={() => {}}
        onInvalid={() => triggerRef.current?.focus()}
        onFocus={() => triggerRef.current?.focus()}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>

      {open &&
        menuRect &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-activedescendant={visibleOptions[activeIndex] ? optionId(activeIndex) : undefined}
            onKeyDown={(event) => handleListKeyDown(event, true)}
            style={{
              position: 'fixed',
              top: menuRect.top,
              bottom: menuRect.bottom,
              left: menuRect.left,
              width: menuRect.width,
              maxHeight: menuRect.maxHeight,
              zIndex: 70,
            }}
            className="card flex flex-col overflow-hidden rounded-xl outline-none animate-fade-up"
          >
            {shouldSearch && (
              <div className="border-b border-ink-100 p-2 dark:border-line">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                  <input
                    ref={searchRef}
                    className="input py-1.5 pl-8 text-xs"
                    placeholder={searchPlaceholder}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => handleListKeyDown(event, false)}
                  />
                </div>
              </div>
            )}

            <ul className="scroll-thin flex-1 overflow-y-auto p-1">
              {visibleOptions.length === 0 ? (
                <li className="px-3 py-4 text-center text-xs text-ink-400 dark:text-ink-500">
                  Nenhuma opção encontrada.
                </li>
              ) : (
                visibleOptions.map((option, index) => {
                  const isSelected = option.value === currentValue;
                  return (
                    <li key={option.value}>
                      <button
                        type="button"
                        id={optionId(index)}
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={option.disabled || undefined}
                        tabIndex={-1}
                        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors duration-150 ${
                          isSelected
                            ? 'bg-primary-500/10 font-semibold text-primary-700 dark:bg-primary-500/20 dark:text-ink-100'
                            : 'text-ink-700 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800'
                        } ${
                          index === activeIndex
                            ? 'ring-1 ring-inset ring-primary-500/30 dark:ring-primary-400/30'
                            : ''
                        } ${option.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => {
                          if (!option.disabled) selectOption(option.value);
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">{option.label}</span>
                        {option.badge && (
                          <span className="tag shrink-0 bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">
                            {option.badge}
                          </span>
                        )}
                        {isSelected && <Check className="h-4 w-4 shrink-0" />}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>

            {footer?.(closeMenu)}
          </div>,
          document.body,
        )}
    </div>
  );
}
