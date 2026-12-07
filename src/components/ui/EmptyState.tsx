import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { accentStyles, type Accent } from '@/lib/accents';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  accent?: Accent;
  action?: ReactNode;
  compact?: boolean;
}

export default function EmptyState({
  icon: Icon,
  title,
  description,
  accent = 'blue',
  action,
  compact = false,
}: EmptyStateProps) {
  const style = accentStyles[accent];

  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'px-4 py-10' : 'px-6 py-16'
      }`}
    >
      <span className={`relative grid place-items-center rounded-2xl ${style.tile} ${compact ? 'h-12 w-12' : 'h-16 w-16'}`}>
        <span className={`absolute inset-0 animate-pulse-ring rounded-2xl ring-2 ${style.bar}`} />
        <Icon className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
      </span>
      <p className="mt-4 font-display text-base font-bold text-ink-800 dark:text-ink-100">{title}</p>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-500 dark:text-ink-400">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
