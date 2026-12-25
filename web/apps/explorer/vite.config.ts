import { defineConfig, type Plugin } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { createReadStream, existsSync } from "node:fs";
import { basename, resolve } from "node:path";

const useHttps = process.env.VITE_DEV_HTTPS === "1";

/**
 * Local dev convenience plugin:
 * - Redirects /game (or /game/...) to the vr-game dev server (:5174) instead of SPA fallback stacking.
 * - Serves locally compiled PDFs from repo-root `out/` at /reports/*.pdf.
 */
function localCompanionDevPlugin(): Plugin {
  const outDir = resolve(__dirname, "../../../out");
  const proto = useHttps ? "https" : "http";
  return {
    name: "local-companion-dev",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";

        if (url === "/game" || url.startsWith("/game/")) {
          const host = (req.headers.host ?? "localhost:5173").split(":")[0] || "localhost";
          res.statusCode = 302;
          res.setHeader("Location", `${proto}://${host}:5174/`);
          res.end();
          return;
        }

        if (url.startsWith("/reports/")) {
          const file = basename(url);
          const pdfPath = resolve(outDir, file);
          if (file.endsWith(".pdf") && existsSync(pdfPath)) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/pdf");
            createReadStream(pdfPath).pipe(res);
            return;
          }
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(
            `PDF not found in out/${file}. Run "python build.py docs" from the repo root to compile the reports locally.`
          );
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  // Relative base works cleanly at GitHub Pages (/RepoName/), custom domains (/), and local preview.
  base: "./",
  plugins: [localCompanionDevPlugin(), ...(useHttps ? [basicSsl()] : [])],
  resolve: {
    alias: {
      "@vision-spaces/engine": resolve(__dirname, "../../packages/engine/src/index.ts"),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: resolve(__dirname, "../../dist"),
    emptyOutDir: true,
    sourcemap: false,
  },
});
