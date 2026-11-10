/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Design tokens canônicos da Domus (D4 definida: #0F273F - Azul Petróleo Institucional)
        domus: {
          bg: '#0F273F',
          surface: '#153350',
          paper: '#1B4063',
          border: '#234F7A',
          ink: '#F7F5F4',
          muted: '#8CA3BA',
          accent: '#FFDE59',
          'on-accent': '#0F273F',
          success: '#10B981',
          warning: '#F59E0B',
          danger: '#EF4444',
          info: '#3B82F6',
        },
      },
      fontFamily: {
        sans: ['Sora', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
