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
  },
});
