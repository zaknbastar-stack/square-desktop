/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#07080a",
          900: "#0c0e11",
          850: "#121519",
          800: "#181b20",
        },
        spotify: {
          green: "#1ed760",
          greenBright: "#1fdf64",
          greenDark: "#169c46",
          black: "#000000",
          base: "#121212",
          elevated: "#1f1f1f",
          highlight: "#2a2a2a",
          pressed: "#3e3e3e",
          muted: "#b3b3b3",
          subdued: "#727272",
        },
      },
      fontFamily: {
        sans: ['"Figtree Variable"', "Figtree", '"Segoe UI Variable"', '"Segoe UI"', "system-ui", "sans-serif"],
        display: ['"Figtree Variable"', "Figtree", '"Segoe UI Variable"', '"Segoe UI"', "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 8px 24px rgba(0,0,0,.5)",
        popover: "0 24px 64px rgba(0,0,0,.72), 0 0 0 1px rgba(255,255,255,.06)",
        glow: "0 0 32px rgba(30,215,96,.26)",
        dock: "0 22px 54px rgba(0,0,0,.5)",
      },
      keyframes: {
        "slide-up": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "scale-in": {
          "0%": { opacity: "0", transform: "scale(.97) translateY(6px)" },
          "100%": { opacity: "1", transform: "scale(1) translateY(0)" },
        },
        "eq-1": {
          "0%, 100%": { height: "30%" },
          "50%": { height: "100%" },
        },
        "eq-2": {
          "0%, 100%": { height: "85%" },
          "50%": { height: "25%" },
        },
        "eq-3": {
          "0%, 100%": { height: "45%" },
          "50%": { height: "70%" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "spin-slow": {
          "0%": { transform: "rotate(0deg)" },
          "100%": { transform: "rotate(360deg)" },
        },
      },
      animation: {
        "slide-up": "slide-up .28s cubic-bezier(.2,.8,.2,1) both",
        "fade-in": "fade-in .2s ease both",
        "scale-in": "scale-in .18s cubic-bezier(.2,.8,.2,1) both",
        "eq-1": "eq-1 .9s ease-in-out infinite",
        "eq-2": "eq-2 .8s ease-in-out infinite",
        "eq-3": "eq-3 1s ease-in-out infinite",
        shimmer: "shimmer 1.8s linear infinite",
      },
    },
  },
  plugins: [],
};
