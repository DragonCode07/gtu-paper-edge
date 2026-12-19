import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [svelte(), tailwindcss()],
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    sourcemap: false,
    outDir: "dist",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/svelte/src/internal/client/dom/")) {
            return "vendor-svelte-dom";
          }
          if (id.includes("node_modules/svelte")) {
            return "vendor-svelte-core";
          }
          if (id.includes("TimetablePage.svelte")) {
            return "page-timetable";
          }
          if (id.includes("HomePage.svelte") || id.includes("DownloadResults.svelte")) {
            return "page-home";
          }
        },
      },
    },
  },
});
