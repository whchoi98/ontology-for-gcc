import type { Config } from 'tailwindcss';

/*
  Design tokens. The chrome is one graphite ramp (`ink`), one accent and three
  status colours; hue belongs to the graph, the maps and the charts
  (lib/ontology-meta.ts, lib/chart-colors.ts).

    surfaces  ink-975 sidebar, graph canvas · ink-950 page · ink-900 card · ink-800 raised
    hairline  ink-700 (hover: ink-600) — also what a bare `border` draws
    text      ink-100 primary · ink-400 secondary · ink-500 muted
    accent    selection, links, focus ring — never a surface or a button fill
    status    ok / warn / bad — only where the colour carries a state

  Component classes built on these live in app/globals.css.
*/
const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-ui)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-code)', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        ink: {
          50:  '#f5f5f6',
          100: '#ededed',
          200: '#dadadd',
          300: '#bcbcc1',
          400: '#a1a1a6',
          500: '#85858b',
          600: '#3a3a3e',
          700: '#2b2b2e',
          800: '#232325',
          900: '#19191b',
          950: '#141415',
          975: '#0f0f10',
        },
        // Tints of the GS Caltex navy (#0067B1 / #0050A0), lifted so the
        // 300–400 steps read on the dark surfaces.
        accent: {
          100: '#dcebf9',
          200: '#b9d6f3',
          300: '#8fbdea',
          400: '#62a1de',
          500: '#3d86cf',
          600: '#0067b1',
          700: '#0050a0',
        },
        ok:   '#4cc38a',
        warn: '#e0a53a',
        bad:  '#f0676a',
      },
      borderColor: {
        DEFAULT: '#2b2b2e',
      },
      fontSize: {
        // 11px — the smallest step: ids, counts and meta.
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      // Radius by role: sm tag · md control · lg card · xl panel.
      borderRadius: {
        sm: '0.25rem',
        md: '0.5rem',
        lg: '0.75rem',
        xl: '1rem',
      },
      // One easing curve; `transition-colors` etc. pick these up.
      transitionDuration: {
        DEFAULT: '150ms',
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      keyframes: {
        pulse_soft: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.5' },
        },
      },
      animation: {
        // Only for something that is live right now (a stream in progress).
        'pulse-soft': 'pulse_soft 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
};

export default config;
