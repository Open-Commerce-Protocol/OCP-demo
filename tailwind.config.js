/** @type {import('tailwindcss').Config} */
export default {
  content: ['./ui-src/**/*.{html,ts,js}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'Cascadia Code', 'monospace'],
      },
    },
  },
  plugins: [],
}
