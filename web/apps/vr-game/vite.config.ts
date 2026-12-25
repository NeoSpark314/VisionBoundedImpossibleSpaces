import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { resolve } from "node:path";

const useHttps = process.env.VITE_DEV_HTTPS === "1";

export default defineConfig({
  base: "./",
  plugins: useHttps ? [basicSsl()] : [],
  resolve: {
    alias: {
      "@vision-spaces/engine": resolve(__dirname, "../../packages/engine/src/index.ts"),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
  },
  optimizeDeps: {
    exclude: ["@dimforge/rapier3d-compat"],
  },
  build: {
    outDir: resolve(__dirname, "../../dist/game"),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/@dimforge/rapier3d-compat")) return "rapier";
          if (id.includes("node_modules/three")) return "three";
          return undefined;
        },
      },
    },
  },
});
