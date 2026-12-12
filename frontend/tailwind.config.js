/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['Georgia', 'Cambria', '"Times New Roman"', 'serif'],
      },
      colors: {
        parchment: {
          50: '#FFFDF8',
          100: '#F6F1E6',
          200: '#EDE4D1',
          300: '#DFD2B8',
          400: '#C9B794',
        },
        sanctuary: {
          50: '#ECF5F0',
          100: '#D4E8DC',
          200: '#A9D1BA',
          500: '#2D6A4F',
          600: '#23533E',
          700: '#1B4332',
          800: '#143326',
          900: '#0D241B',
        },
        brass: {
          50: '#FDF8EC',
          100: '#F8EBC9',
          200: '#F0D68F',
          400: '#D9A441',
          500: '#C48B23',
          600: '#A47119',
          700: '#7E5511',
        },
        wax: {
          50: '#FDF2F4',
          100: '#FAE1E6',
          500: '#9E2A3B',
          600: '#8B2635',
          700: '#6E1C28',
        },
        ink: {
          50: '#F5F4F2',
          400: '#78716C',
          600: '#44403C',
          800: '#24211E',
          900: '#181614',
        },
        baptist: {
          50: '#ECF5F0',
          100: '#D4E8DC',
          500: '#2D6A4F',
          600: '#23533E',
          700: '#1B4332',
          800: '#143326',
          900: '#0D241B',
        },
      }
    },
  },
  plugins: [],
}
