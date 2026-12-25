import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  // Relative base works cleanly at GitHub Pages (/RepoName/), custom domains (/), and local preview.
  base: "./",
  resolve: {
    alias: {
      "@vision-spaces/engine": resolve(__dirname, "../../packages/engine/src/index.ts"),
    },
  },
  build: {
    outDir: resolve(__dirname, "../../dist"),
    emptyOutDir: true,
    sourcemap: false,
  },
});
