/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './App.tsx',
    './index.tsx',
    './components/**/*.{ts,tsx}',
    './services/**/*.{ts,tsx}',
    './utils/**/*.{ts,tsx}'
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['Orbitron', 'sans-serif'],
        mono: ['Space Mono', 'monospace'],
        digits: ['JetBrains Mono', 'monospace']
      },
      colors: {
        bg: {
          main: 'rgb(var(--color-bg-main) / <alpha-value>)',
          secondary: 'rgb(var(--color-bg-secondary) / <alpha-value>)'
        },
        felt: {
          DEFAULT: 'rgb(var(--color-felt) / <alpha-value>)',
          light: 'rgb(var(--color-felt-light) / <alpha-value>)',
          dark: 'rgb(var(--color-felt-dark) / <alpha-value>)'
        },
        rail: {
          light: 'rgb(var(--color-rail-light) / <alpha-value>)',
          dark: 'rgb(var(--color-rail-dark) / <alpha-value>)'
        },
        neon: {
          blue: 'rgb(var(--color-neon-blue) / <alpha-value>)',
          pink: 'rgb(var(--color-neon-pink) / <alpha-value>)',
          green: 'rgb(var(--color-neon-green) / <alpha-value>)',
          yellow: 'rgb(var(--color-neon-yellow) / <alpha-value>)'
        },
        gold: {
          DEFAULT: '#FFD700',
          light: '#FFED4E',
          dark: '#B8860B'
        }
      },
      boxShadow: {
        'neon-blue': '0 0 20px rgb(var(--color-neon-blue) / 0.5)',
        'neon-pink': '0 0 20px rgb(var(--color-neon-pink) / 0.5)',
        'neon-green': '0 0 20px rgb(var(--color-neon-green) / 0.5)',
        card: '0 4px 12px rgba(0, 0, 0, 0.5)',
        chip: '0 2px 8px rgba(0, 0, 0, 0.4)'
      },
      animation: {
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        glow: 'glow 2s ease-in-out infinite alternate'
      },
      keyframes: {
        glow: {
          '0%': { boxShadow: '0 0 10px rgb(var(--color-neon-blue) / 0.3)' },
          '100%': { boxShadow: '0 0 25px rgb(var(--color-neon-blue) / 0.8)' }
        }
      }
    }
  },
  plugins: []
};
