/** @type {import('tailwindcss').Config} */

// Colours are CSS variables (space-separated RGB channels, set in index.css)
// so `.dark` on <html> swaps the whole palette and opacity modifiers such as
// `text-navy/70` keep working.
const token = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        flag: token('flag'),
        star: token('star'),
        starText: token('star-text'),
        // Hover for red buttons with white text: stays dark in both themes.
        starHover: '#c4001f',
        navy: token('navy'),
        link: token('link'),
        page: token('page'),
        card: token('card'),
        chartCreated: token('chart-created'),
        chartFinalized: token('chart-finalized'),
      },
      fontFamily: {
        display: ['Oswald', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
