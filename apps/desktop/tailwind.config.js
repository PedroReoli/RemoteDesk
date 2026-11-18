/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}', './design-system/**/*.{html,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        domus: {
          bg: 'hsl(var(--domus-bg) / <alpha-value>)',
          surface: 'hsl(var(--domus-surface) / <alpha-value>)',
          paper: 'hsl(var(--domus-paper) / <alpha-value>)',
          border: 'hsl(var(--domus-border) / <alpha-value>)',
          ink: 'hsl(var(--domus-ink) / <alpha-value>)',
          muted: 'hsl(var(--domus-muted) / <alpha-value>)',
          accent: 'hsl(var(--domus-accent) / <alpha-value>)',
          'accent-strong': 'hsl(var(--domus-accent-strong) / <alpha-value>)',
          'accent-soft': 'hsl(var(--domus-accent-soft) / <alpha-value>)',
          'on-accent': 'hsl(var(--domus-on-accent) / <alpha-value>)',
          success: 'hsl(var(--domus-success) / <alpha-value>)',
          'success-soft': 'hsl(var(--domus-success-soft) / <alpha-value>)',
          warning: 'hsl(var(--domus-warning) / <alpha-value>)',
          'warning-soft': 'hsl(var(--domus-warning-soft) / <alpha-value>)',
          danger: 'hsl(var(--domus-danger) / <alpha-value>)',
          'danger-strong': 'hsl(var(--domus-danger-strong) / <alpha-value>)',
          'danger-soft': 'hsl(var(--domus-danger-soft) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Segoe UI Variable', 'Inter', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'monospace'],
      },
      boxShadow: {
        panel: '0 1px 2px rgb(3 10 18 / 0.35), 0 8px 20px rgb(3 10 18 / 0.25)',
      },
    },
  },
  plugins: [],
}
