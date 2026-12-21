import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
  type LucideIcon,
} from 'lucide-react';
import { displayISODate, dayAriaLabel, firstOfMonth, getTodayISO, isISODate, monthGrid, monthTitle, parseISODate, shiftMonth, toISODate, WEEKDAY_LABELS } from './datePickerUtils';

interface PopoverRect {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

interface DatePickerProps {
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  id?: string;
  name?: string;
  className?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  clearable?: boolean;
  placeholder?: string;
  min?: string;
  max?: string;
  disabledDates?: string[] | ((iso: string) => boolean);
  icon?: LucideIcon | null;
  iconClassName?: string;
  showToday?: boolean;
  title?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

const POPOVER_WIDTH = 304;
const POPOVER_MARGIN = 8;
const CLOSE_ANIMATION_MS = 160;

function sameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export default function DatePicker({
  value,
  onChange,
  id,
  name,
  className,
  disabled = false,
  readOnly = false,
  required = false,
  clearable,
  placeholder = 'dd/mm/aaaa',
  min,
  max,
  disabledDates,
  icon: Icon = CalendarDays,
  iconClassName = 'text-ink-400 dark:text-ink-500',
  showToday = true,
  title,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [viewDate, setViewDate] = useState<Date>(() => {
    const base =
      parseISODate(value) ?? parseISODate(min ?? '') ?? parseISODate(getTodayISO()) ?? new Date();
    return firstOfMonth(base);
  });
  const [focusedISO, setFocusedISO] = useState<string | null>(null);
  const [rect, setRect] = useState<PopoverRect | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const dayRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const closeTimerRef = useRef<number | null>(null);
  const baseId = useId();
  const gridId = `${baseId}-calendar`;

  const selectedISO = isISODate(value) ? value : '';
  const todayISO = getTodayISO();

  const days = useMemo(() => monthGrid(viewDate), [viewDate]);

  const isDisabled = useCallback(
    (iso: string): boolean => {
      if (!isISODate(iso)) return true;
      if (min && iso < min) return true;
      if (max && iso > max) return true;
      if (Array.isArray(disabledDates) && disabledDates.includes(iso)) return true;
      if (typeof disabledDates === 'function' && disabledDates(iso)) return true;
      return false;
    },
    [disabledDates, max, min],
  );

  const firstEnabledISOInMonth = useCallback(
    (month: Date): string | null => {
      for (const day of monthGrid(month)) {
        if (day.getMonth() !== month.getMonth()) continue;
        const iso = toISODate(day);
        if (!isDisabled(iso)) return iso;
      }
      return null;
    },
    [isDisabled],
  );

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      if (!open) return;
      clearCloseTimer();
      setClosing(true);
      if (restoreFocus) triggerRef.current?.focus();
      closeTimerRef.current = window.setTimeout(() => {
        setOpen(false);
        setClosing(false);
        setFocusedISO(null);
        closeTimerRef.current = null;
      }, CLOSE_ANIMATION_MS);
    },
    [clearCloseTimer, open],
  );

  const focusISO = useCallback((iso: string) => {
    const parsed = parseISODate(iso);
    if (!parsed) return;
    const month = firstOfMonth(parsed);
    setViewDate((current) => (sameMonth(current, month) ? current : month));
    setFocusedISO(iso);
    window.setTimeout(() => dayRefs.current[iso]?.focus(), 0);
  }, []);

  const openMenu = useCallback(
    (preferredISO?: string) => {
      if (disabled || readOnly) return;
      clearCloseTimer();
      setClosing(false);
      setOpen(true);

      const reference = preferredISO ?? selectedISO ?? min ?? todayISO;
      const month = firstOfMonth(parseISODate(reference) ?? parseISODate(todayISO) ?? new Date());
      setViewDate(month);

      const preferred = isISODate(reference) ? reference : todayISO;
      const parsedPreferred = parseISODate(preferred);
      const initial =
        parsedPreferred &&
        sameMonth(parsedPreferred, month) &&
        !isDisabled(preferred)
          ? preferred
          : firstEnabledISOInMonth(month) ?? toISODate(month);

      setFocusedISO(initial);
    },
    [clearCloseTimer, disabled, firstEnabledISOInMonth, isDisabled, min, readOnly, selectedISO, todayISO],
  );

  const emitValue = useCallback(
    (nextValue: string) => {
      const target = {
        value: nextValue,
        id,
        name,
        type: 'date',
      } as HTMLInputElement;
      onChange({
        target,
        currentTarget: target,
      } as unknown as ChangeEvent<HTMLInputElement>);
      closeMenu(true);
    },
    [closeMenu, id, name, onChange],
  );

  const selectDay = useCallback(
    (iso: string) => {
      if (isDisabled(iso)) return;
      emitValue(iso);
    },
    [emitValue, isDisabled],
  );

  const goToMonth = useCallback(
    (amount: number) => {
      const next = shiftMonth(viewDate, amount);
      setViewDate(next);

      const preferredDate =
        parseISODate(focusedISO ?? selectedISO ?? todayISO) ?? parseISODate(todayISO);
      const preferredDay = preferredDate?.getDate() ?? 1;
      const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      const candidate = toISODate(
        new Date(next.getFullYear(), next.getMonth(), Math.min(preferredDay, lastDay)),
      );
      setFocusedISO(
        isDisabled(candidate) ? firstEnabledISOInMonth(next) ?? candidate : candidate,
      );
    },
    [firstEnabledISOInMonth, focusedISO, isDisabled, selectedISO, todayISO, viewDate],
  );

  const moveFocusByDays = useCallback(
    (days: number) => {
      const base =
        parseISODate(focusedISO ?? selectedISO ?? todayISO) ??
        parseISODate(todayISO) ??
        new Date();
      const step = days < 0 ? -1 : 1;
      const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);

      for (let attempt = 0; attempt < 400; attempt += 1) {
        const iso = toISODate(candidate);
        if (!isDisabled(iso)) {
          focusISO(iso);
          return;
        }
        candidate.setDate(candidate.getDate() + step);
      }
    },
    [focusISO, focusedISO, isDisabled, selectedISO, todayISO],
  );

  const moveToWeekEdge = useCallback(
    (edge: 'start' | 'end') => {
      const base =
        parseISODate(focusedISO ?? selectedISO ?? todayISO) ??
        parseISODate(todayISO) ??
        new Date();
      const weekdayIndex = (base.getDay() + 6) % 7;
      const offset = edge === 'start' ? -weekdayIndex : 6 - weekdayIndex;
      const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
      const step = edge === 'start' ? 1 : -1;

      for (let attempt = 0; attempt < 7; attempt += 1) {
        const iso = toISODate(candidate);
        if (!isDisabled(iso)) {
          focusISO(iso);
          return;
        }
        candidate.setDate(candidate.getDate() + step);
      }
    },
    [focusISO, focusedISO, isDisabled, selectedISO, todayISO],
  );

  useLayoutEffect(() => {
    if (!open) return;

    const updateRect = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const bounds = trigger.getBoundingClientRect();
      const spaceBelow = window.innerHeight - bounds.bottom - POPOVER_MARGIN;
      const spaceAbove = bounds.top - POPOVER_MARGIN;
      const openUp = spaceBelow < 340 && spaceAbove > spaceBelow;
      const width = Math.min(POPOVER_WIDTH, window.innerWidth - POPOVER_MARGIN * 2);
      const left = Math.max(POPOVER_MARGIN, Math.min(bounds.left, window.innerWidth - width - POPOVER_MARGIN));
      const available = Math.max(180, (openUp ? spaceAbove : spaceBelow) - 6);

      setRect({
        top: openUp ? undefined : bounds.bottom + 6,
        bottom: openUp ? window.innerHeight - bounds.top + 6 : undefined,
        left,
        width,
        maxHeight: Math.min(384, available),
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
    if (!open || closing || !rect) return;

    const timer = window.setTimeout(() => {
      const preferred = focusedISO ?? selectedISO ?? todayISO;
      const parsed = parseISODate(preferred);
      const target =
        parsed && sameMonth(parsed, viewDate) && !isDisabled(preferred)
          ? preferred
          : firstEnabledISOInMonth(viewDate) ?? toISODate(viewDate);
      setFocusedISO(target);
      dayRefs.current[target]?.focus();
    }, 30);

    return () => window.clearTimeout(timer);
  }, [closing, firstEnabledISOInMonth, focusedISO, isDisabled, open, rect, selectedISO, todayISO, viewDate]);

  useEffect(() => {
    if (!open || closing) return;

    function handlePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      closeMenu();
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [closeMenu, closing, open]);

  useEffect(() => {
    if (!selectedISO) return;
    const parsed = parseISODate(selectedISO);
    if (!parsed) return;
    setViewDate((current) => (sameMonth(current, parsed) ? current : firstOfMonth(parsed)));
  }, [selectedISO]);

  function handleEscape(event: ReactKeyboardEvent<HTMLElement>): boolean {
    if (event.key !== 'Escape') return false;
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    closeMenu(true);
    return true;
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (handleEscape(event)) return;
    if (open || disabled || readOnly) return;
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openMenu();
    }
  }

  function handlePopoverKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (handleEscape(event)) return;

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        moveFocusByDays(-1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        moveFocusByDays(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveFocusByDays(-7);
        break;
      case 'ArrowDown':
        event.preventDefault();
        moveFocusByDays(7);
        break;
      case 'Home':
        event.preventDefault();
        moveToWeekEdge('start');
        break;
      case 'End':
        event.preventDefault();
        moveToWeekEdge('end');
        break;
      case 'PageUp':
        event.preventDefault();
        goToMonth(-1);
        break;
      case 'PageDown':
        event.preventDefault();
        goToMonth(1);
        break;
      case 'Tab':
        event.preventDefault();
        closeMenu(true);
        break;
      default:
        break;
    }
  }

  const canClear = clearable ?? !required;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        id={id}
        title={title}
        className={`input flex w-full items-center gap-2 text-left ${className ?? ''}`}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open && !closing}
        aria-controls={open ? gridId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-readonly={readOnly || undefined}
        aria-required={required || undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        {Icon && <Icon className={`h-4 w-4 shrink-0 ${iconClassName}`} />}
        <span
          className={`min-w-0 flex-1 truncate tabular-nums ${
            selectedISO ? '' : 'text-ink-400 dark:text-ink-500'
          }`}
        >
          {selectedISO ? displayISODate(selectedISO) : placeholder}
        </span>
        {canClear && selectedISO && !disabled && !readOnly && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Limpar data"
            title="Limpar data"
            className="icon-btn -mr-1 h-6 w-6 shrink-0"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              emitValue('');
            }}
          >
            <X className="h-3.5 w-3.5" />
          </span>
        )}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-400 transition-transform duration-200 dark:text-ink-500 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <input
        type="date"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        value={selectedISO}
        name={name}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        min={min}
        max={max}
        onChange={() => {}}
        onInvalid={() => triggerRef.current?.focus()}
        onFocus={() => triggerRef.current?.focus()}
      />

      {open &&
        rect &&
        createPortal(
          <div
            ref={popoverRef}
            id={gridId}
            role="dialog"
            aria-label={ariaLabel ? `Escolher ${ariaLabel}` : 'Escolher data'}
            tabIndex={-1}
            onKeyDown={handlePopoverKeyDown}
            style={{
              position: 'fixed',
              top: rect.top,
              bottom: rect.bottom,
              left: rect.left,
              width: rect.width,
              maxHeight: rect.maxHeight,
              zIndex: 70,
            }}
            className={`card scroll-thin overflow-y-auto rounded-xl outline-none ${
              closing ? 'animate-fade-out' : 'animate-fade-up'
            }`}
          >
            <div className="flex items-center gap-1 border-b border-ink-100 px-2 py-2 dark:border-line">
              <button
                type="button"
                className="icon-btn h-7 w-7 rounded-lg"
                title="Ano anterior"
                aria-label="Ano anterior"
                onClick={() => goToMonth(-12)}
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="icon-btn h-7 w-7 rounded-lg"
                title="Mês anterior"
                aria-label="Mês anterior"
                onClick={() => goToMonth(-1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <p className="flex-1 text-center text-sm font-bold capitalize text-ink-800 dark:text-ink-100">
                {monthTitle(viewDate)}
              </p>
              <button
                type="button"
                className="icon-btn h-7 w-7 rounded-lg"
                title="Próximo mês"
                aria-label="Próximo mês"
                onClick={() => goToMonth(1)}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="icon-btn h-7 w-7 rounded-lg"
                title="Próximo ano"
                aria-label="Próximo ano"
                onClick={() => goToMonth(12)}
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 px-2 pb-1 pt-2 text-center">
              {WEEKDAY_LABELS.map((label) => (
                <span
                  key={label}
                  className="text-[10px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500"
                >
                  {label}
                </span>
              ))}
            </div>

            <div
              role="group"
              aria-label="Dias do mês"
              className="grid grid-cols-7 gap-1 p-2 pt-1"
            >
              {days.map((day) => {
                const iso = toISODate(day);
                const isSelected = iso === selectedISO;
                const isToday = iso === todayISO;
                const outside = day.getMonth() !== viewDate.getMonth();
                const unavailable = isDisabled(iso);

                return (
                  <button
                    key={iso}
                    ref={(element) => {
                      dayRefs.current[iso] = element;
                    }}
                    type="button"
                    tabIndex={iso === focusedISO ? 0 : -1}
                    disabled={unavailable}
                    aria-label={dayAriaLabel(day)}
                    aria-current={isToday ? 'date' : undefined}
                    aria-pressed={isSelected}
                    onClick={() => selectDay(iso)}
                    className={`grid h-9 w-full place-items-center rounded-lg text-xs tabular-nums transition-colors duration-150 ${
                      isSelected
                        ? 'bg-violet-500 font-bold text-white shadow-sm hover:bg-violet-600'
                        : 'text-ink-700 hover:bg-violet-500/10 dark:text-ink-300 dark:hover:bg-violet-400/15'
                    } ${isToday && !isSelected ? 'ring-1 ring-inset ring-violet-400/50 text-violet-700 dark:text-violet-300' : ''} ${
                      outside && !isSelected ? 'text-ink-300 dark:text-ink-600' : ''
                    } ${unavailable ? 'cursor-not-allowed opacity-35 hover:bg-transparent' : ''}`}
                  >
                    {day.getDate()}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-ink-100 p-2 dark:border-line">
              {showToday && (
                <button
                  type="button"
                  className="btn-secondary px-3 py-1.5 text-xs"
                  disabled={isDisabled(todayISO)}
                  onClick={() => selectDay(todayISO)}
                >
                  Hoje
                </button>
              )}
              {canClear && selectedISO && (
                <button
                  type="button"
                  className="icon-btn px-3 py-1.5 text-xs"
                  onClick={() => emitValue('')}
                >
                  Limpar
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
