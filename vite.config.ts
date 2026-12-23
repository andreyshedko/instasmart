import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

export default defineConfig(() => ({
  plugins: [react(), tailwind()],
  define: {
    __CURIOUS_ON_VERCEL__: JSON.stringify(Boolean(process.env.VERCEL)),
  },
  server: {
    watch: { ignored: ["**/test-results/**", "**/playwright-report/**", "**/dist/**"] },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "journal-content", test: /src[/\\]content\.json$/ }],
        },
      },
    },
  },
}));
