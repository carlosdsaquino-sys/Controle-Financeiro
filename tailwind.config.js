const SHADES = [
  '50', '100', '200', '300', '400',
  '500', '600', '700', '800', '900', '950',
];

// Tokens de cor passam a ser variáveis CSS: o tema claro usa a nova identidade
// e o tema escuro redefine as mesmas variáveis com os valores originais.
const palette = (name) =>
  Object.fromEntries(
    SHADES.map((shade) => [shade, `rgb(var(--color-${name}-${shade}) / <alpha-value>)`]),
  );

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        primary: palette('primary'),
        positive: palette('positive'),
        expense: palette('expense'),
        report: palette('report'),
        info: palette('info'),
        danger: palette('danger'),
        ink: palette('ink'),
        lime: 'rgb(var(--color-lime) / <alpha-value>)',
        line: 'rgb(var(--color-line) / <alpha-value>)',
        sidebar: 'rgb(var(--color-sidebar) / <alpha-value>)',
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 28px -18px rgba(15, 23, 42, 0.35)',
        glow: '0 12px 26px -12px rgba(36, 80, 232, 0.55)',
        soft: '0 8px 24px -16px rgba(15, 23, 42, 0.45)',
      },
      keyframes: {
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-out': {
          from: { opacity: '1', transform: 'translateY(0) scale(1)' },
          to: { opacity: '0', transform: 'translateY(6px) scale(0.985)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        'pulse-ring': {
          '0%': { opacity: '0.55', transform: 'scale(0.92)' },
          '100%': { opacity: '0', transform: 'scale(1.35)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.45s cubic-bezier(0.22, 1, 0.36, 1) both',
        'fade-out': 'fade-out 0.16s ease-in both',
        shimmer: 'shimmer 1.7s infinite',
        'pulse-ring': 'pulse-ring 2.4s ease-out infinite',
      },
    },
  },
  plugins: [],
};
