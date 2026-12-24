/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
    '../frontend/src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "'Plus Jakarta Sans'",
          "'Inter'",
          "'Noto Sans Ethiopic'",
          "'Nyala'",
          "'Abyssinica SIL'",
          '-apple-system',
          'BlinkMacSystemFont',
          "'Segoe UI'",
          'Roboto',
          'sans-serif',
        ],
      },
      colors: {
        dash: {
          canvas: 'rgb(var(--dash-canvas) / <alpha-value>)',
          surface: 'rgb(var(--dash-surface) / <alpha-value>)',
          surfaceAlt: 'rgb(var(--dash-surface-alt) / <alpha-value>)',
          input: 'rgb(var(--dash-input) / <alpha-value>)',
          active: 'rgb(var(--dash-active) / <alpha-value>)',
          border: 'rgb(var(--dash-border) / <alpha-value>)',
          divider: 'rgb(var(--dash-divider) / <alpha-value>)',
          text: 'rgb(var(--dash-text) / <alpha-value>)',
          muted: 'rgb(var(--dash-muted) / <alpha-value>)',
          primary: '#3A36DB',
          primaryLight: '#6C72FF',
          primaryText: 'rgb(var(--dash-primary-text) / <alpha-value>)',
          accent: '#CB3CFF',
          accentAlt: '#8951FF',
          accentText: 'rgb(var(--dash-accent-text) / <alpha-value>)',
          success: 'rgb(var(--dash-success) / <alpha-value>)',
          danger: 'rgb(var(--dash-danger) / <alpha-value>)',
          warning: 'rgb(var(--dash-warning) / <alpha-value>)',
        },
      },
      boxShadow: {
        glow: '0 4px 14px rgba(58, 54, 219, 0.4)',
        glass: 'var(--dash-glass-shadow)',
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.4, 0, 0.2, 1)',
      },
    },
  },
  plugins: [],
};
