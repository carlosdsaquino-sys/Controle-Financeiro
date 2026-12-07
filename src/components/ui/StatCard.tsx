import type { LucideIcon } from 'lucide-react';
import { accentStyles, type Accent } from '@/lib/accents';

interface StatCardProps {
  label: string;
  value: string;
  icon: LucideIcon;
  accent: Accent;
  hint?: string;
}

export default function StatCard({ label, value, icon: Icon, accent, hint }: StatCardProps) {
  const style = accentStyles[accent];

  return (
    <div className="group card relative overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-lg">
      <div
        className={`pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-gradient-to-br ${style.soft} blur-2xl`}
      />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500 dark:text-ink-400">
            {label}
          </p>
          <p className="mt-3 truncate font-display text-[26px] font-bold tracking-tight text-ink-900 tabular-nums dark:text-white">
            {value}
          </p>
          {hint && <p className="mt-1.5 text-xs text-ink-400 dark:text-ink-500">{hint}</p>}
        </div>
        <span
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ring-1 ring-inset ring-white/60 transition-transform duration-300 group-hover:scale-105 dark:ring-white/10 ${style.tile}`}
        >
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <span className={`absolute inset-x-0 bottom-0 h-0.5 opacity-70 ${style.bar}`} />
    </div>
  );
}
