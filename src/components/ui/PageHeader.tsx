import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { accentStyles, type Accent } from '@/lib/accents';

interface PageHeaderProps {
  title: string;
  description?: string;
  icon: LucideIcon;
  accent?: Accent;
  eyebrow?: string;
  actions?: ReactNode;
}

export default function PageHeader({
  title,
  description,
  icon: Icon,
  accent = 'blue',
  eyebrow = 'Controle financeiro',
  actions,
}: PageHeaderProps) {
  const style = accentStyles[accent];

  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-4">
        <span
          className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1 ring-inset ring-white/60 shadow-soft dark:ring-white/10 ${style.tile}`}
        >
          <Icon className="h-6 w-6" />
        </span>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-ink-400 dark:text-ink-500">
            {eyebrow}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 dark:text-white sm:text-[28px]">
            {title}
          </h1>
          {description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-500 dark:text-ink-400">
              {description}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
