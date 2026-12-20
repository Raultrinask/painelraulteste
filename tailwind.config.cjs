/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./dashboard/**/*.{html,jsx}", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#08070D",
          900: "#12101E",
          850: "#17142A",
          800: "#1A172B",
          700: "#24203D",
          600: "#3D3766",
          500: "#514B75"
        },
        steel: {
          700: "#1f2937",
          600: "#374151",
          500: "#4b5563",
          400: "#6b7280",
          300: "#9ca3af"
        },
        accent: {
          50:  "#F0EEFF",
          100: "#DED9FF",
          200: "#C2BAFF",
          300: "#A69BF3",
          400: "#7A6CEB",
          500: "#5B4EB5",
          600: "#5145A4",
          700: "#433896",
          800: "#352B78",
          900: "#261D5B"
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace']
      },
      boxShadow: {
        glow: "none"
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fadeIn 0.25s ease-out both'
      },
      keyframes: {
        fadeIn: { '0%': { opacity: 0, transform: 'translateY(4px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } }
      }
    }
  },
  plugins: []
};
