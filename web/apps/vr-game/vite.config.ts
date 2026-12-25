import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  base: "./",
  resolve: {
    alias: {
      "@vision-spaces/engine": resolve(__dirname, "../../packages/engine/src/index.ts"),
    },
  },
  optimizeDeps: {
    exclude: ["@dimforge/rapier3d-compat"],
  },
  build: {
    outDir: resolve(__dirname, "../../dist/game"),
    emptyOutDir: true,
    sourcemap: false,
  },
});
