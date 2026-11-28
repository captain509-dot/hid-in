/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        baptist: {
          50: '#f0f5ff',
          100: '#e0ecff',
          500: '#2563eb',
          600: '#1d4ed8',
          700: '#1e40af',
          800: '#1e3a8a',
          900: '#172554',
        },
        duo: {
          green: '#58cc02',
          greenDark: '#46a302',
          blue: '#1cb0f6',
          blueDark: '#1899d6',
          gold: '#ffc800',
          goldDark: '#e5b400',
          ruby: '#ff4b4b',
          rubyDark: '#d33131',
          card: '#ffffff',
          cardBorder: '#e5e7eb'
        }
      }
    },
  },
  plugins: [],
}
