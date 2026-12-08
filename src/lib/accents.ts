export type Accent = 'blue' | 'green' | 'orange' | 'purple' | 'cyan' | 'red';

interface AccentStyle {
  tile: string;
  text: string;
  soft: string;
  bar: string;
  dot: string;
  gradient: string;
}

export const accentStyles: Record<Accent, AccentStyle> = {
  blue: {
    tile: 'bg-primary-100 text-primary-600 dark:bg-primary-500/15 dark:text-ink-200',
    text: 'text-primary-600 dark:text-ink-200',
    soft: 'from-primary-500/25 to-primary-500/0',
    bar: 'bg-primary-500',
    dot: 'bg-primary-500',
    gradient: 'from-primary-500 to-primary-600',
  },
  green: {
    tile: 'bg-positive-100 text-positive-700 dark:bg-positive-500/15 dark:text-positive-300',
    text: 'text-positive-700 dark:text-positive-300',
    soft: 'from-positive-500/25 to-positive-500/0',
    bar: 'bg-positive-500',
    dot: 'bg-positive-500',
    gradient: 'from-positive-500 to-positive-600',
  },
  orange: {
    tile: 'bg-expense-100 text-expense-700 dark:bg-primary-500/15 dark:text-ink-200',
    text: 'text-expense-700 dark:text-ink-200',
    soft: 'from-expense-500/25 to-expense-500/0 dark:from-primary-500/15 dark:to-transparent',
    bar: 'bg-expense-500 dark:bg-primary-500',
    dot: 'bg-expense-500 dark:bg-primary-500',
    gradient: 'from-expense-500 to-expense-600 dark:from-primary-500 dark:to-primary-600',
  },
  purple: {
    tile: 'bg-report-100 text-report-700 dark:bg-primary-500/15 dark:text-ink-200',
    text: 'text-report-700 dark:text-ink-200',
    soft: 'from-report-500/25 to-report-500/0 dark:from-primary-500/15 dark:to-transparent',
    bar: 'bg-report-500 dark:bg-primary-500',
    dot: 'bg-report-500 dark:bg-primary-500',
    gradient: 'from-report-500 to-report-600 dark:from-primary-500 dark:to-primary-600',
  },
  cyan: {
    tile: 'bg-info-100 text-info-700 dark:bg-primary-500/15 dark:text-ink-200',
    text: 'text-info-700 dark:text-ink-200',
    soft: 'from-info-500/25 to-info-500/0 dark:from-primary-500/15 dark:to-transparent',
    bar: 'bg-info-500 dark:bg-primary-500',
    dot: 'bg-info-500 dark:bg-primary-500',
    gradient: 'from-info-500 to-info-600 dark:from-primary-500 dark:to-primary-600',
  },
  red: {
    tile: 'bg-danger-100 text-danger-700 dark:bg-danger-500/15 dark:text-danger-300',
    text: 'text-danger-700 dark:text-danger-300',
    soft: 'from-danger-500/25 to-danger-500/0',
    bar: 'bg-danger-500',
    dot: 'bg-danger-500',
    gradient: 'from-danger-500 to-danger-600',
  },
};

function nameHash(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash;
}

// Paleta usada pelo PDF (sempre a mesma, independente do tema da interface).
export function colorForName(name: string): string {
  return chartPalette[nameHash(name) % chartPalette.length];
}

export const chartPalette = [
  '#3563f6',
  '#8b5cf6',
  '#10b981',
  '#f97316',
  '#06b6d4',
  '#f43f5e',
  '#14b8a6',
  '#a78bfa',
  '#fbbf24',
  '#0ea5e9',
];

// Paleta da interface: resolve via variáveis CSS, acompanhando a troca de tema
// sem exigir re-render e sem alterar as cores do tema escuro.
function themedColor(index: number): string {
  return `rgb(var(--chart-${(index % chartPalette.length) + 1}))`;
}

export function themedColorAlpha(index: number, alpha: number): string {
  return `rgb(var(--chart-${(index % chartPalette.length) + 1}) / ${alpha})`;
}

export function themedColorForName(name: string): string {
  return themedColor(nameHash(name));
}

export function themedColorForNameAlpha(name: string, alpha: number): string {
  return themedColorAlpha(nameHash(name), alpha);
}

export const chartColors = {
  tick: 'rgb(var(--chart-tick))',
  line1: 'rgb(var(--chart-line-1))',
  line2: 'rgb(var(--chart-line-2))',
  tooltipBorder: 'rgb(var(--chart-tooltip-border) / 0.25)',
  grid: 'rgb(var(--chart-tooltip-border) / 0.22)',
  tooltipShadow: 'var(--chart-tooltip-shadow)',
};
