import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0e0f11",
        panel: "#151619",
        line: "#292a2e",
        amber: "#f5b642",
        coral: "#f27d66",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Arial", "sans-serif"],
        display: ["var(--font-dm-sans)", "Arial", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
      boxShadow: {
        glow: "0 0 24px rgba(245,182,66,.12)",
      },
    },
  },
  plugins: [],
};
export default config;
