import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-iran-yekan)", "Tahoma", "Arial", "sans-serif"],
      },
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        card: "var(--card)",
        "card-foreground": "var(--card-foreground)",
        muted: "var(--muted)",
        "muted-foreground": "var(--muted-foreground)",
        border: "var(--border)",
        input: "var(--input)",
        primary: "var(--primary)",
        "primary-foreground": "var(--primary-foreground)",
        popover: "var(--popover)",
        "popover-foreground": "var(--popover-foreground)",
        destructive: "var(--destructive)",
        warning: "var(--theme-warning)",
        "destructive-foreground": "var(--destructive-foreground)",
        ring: "var(--ring)",
        ink: "#19362f",
        moss: "#356859",
        cream: "#f7f3ea",
        sand: "#e8deca",
        coral: "#e8755f",
      },
      boxShadow: {
        soft: "0 18px 50px rgba(25, 54, 47, 0.10)",
      },
    },
  },
  plugins: [],
};

export default config;
