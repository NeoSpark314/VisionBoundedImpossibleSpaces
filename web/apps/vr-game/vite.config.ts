import { defineConfig, type Plugin } from "vite";
import { execFileSync } from "node:child_process";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { resolve } from "node:path";

const { version } = JSON.parse(await readFile(resolve(__dirname, "package.json"), "utf8"));

function buildId(): string {
  const git = (...args: string[]) => execFileSync("git", args, {
    cwd: __dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  try {
    const revision = git("rev-parse", "--short=7", "HEAD");
    return revision + (git("status", "--porcelain", "--untracked-files=normal") ? "+local" : "");
  } catch {
    return "unversioned";
  }
}

const useHttps = process.env.VITE_DEV_HTTPS === "1";
const RECORDINGS_DIR = resolve(__dirname, "recordings");
const SAFE_NAME_RE = /^[a-zA-Z0-9._-]+$/;
const MAX_BODY_BYTES = 32 * 1024 * 1024;

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new Error("Payload too large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function timestampSlug(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function sanitizeBase(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "").slice(0, 96) || timestampSlug();
}

/**
 * Dev-only server middleware (`/__dev/recordings`) so Quest 3 headsets and desktop sessions
 * save recordings + compact summary.md + replay contact-sheet PNGs straight into
 * `web/apps/vr-game/recordings/` without browser download friction.
 */
function devRecordingsPlugin(): Plugin {
  return {
    name: "vr-game-dev-recordings",
    configureServer(server) {
      server.middlewares.use("/__dev/recordings", async (req, res) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const subPath = url.pathname.replace(/^\/+/, "");
        const sendJson = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify(body));
        };

        try {
          if (req.method === "GET" && subPath === "") {
            await mkdir(RECORDINGS_DIR, { recursive: true });
            const entries = await readdir(RECORDINGS_DIR);
            const entrySet = new Set(entries);
            const recs = entries.filter((f) => f.endsWith(".rec.json"));
            const files = await Promise.all(
              recs.map(async (name) => {
                const st = await stat(resolve(RECORDINGS_DIR, name));
                const base = name.slice(0, -".rec.json".length);
                return {
                  name,
                  size: st.size,
                  mtimeMs: st.mtimeMs,
                  hasSummary: entrySet.has(`${base}.summary.md`),
                  hasSheet: entrySet.has(`${base}.sheet.png`),
                };
              })
            );
            files.sort((a, b) => b.mtimeMs - a.mtimeMs);
            return sendJson(200, { files });
          }

          if (req.method === "GET" && subPath.length > 0) {
            const name = decodeURIComponent(subPath);
            if (!SAFE_NAME_RE.test(name) || name.includes("..")) {
              return sendJson(400, { error: "Invalid filename" });
            }
            const fullPath = resolve(RECORDINGS_DIR, name);
            if (!fullPath.startsWith(RECORDINGS_DIR)) {
              return sendJson(400, { error: "Invalid path" });
            }
            const data = await readFile(fullPath);
            const type = name.endsWith(".json")
              ? "application/json; charset=utf-8"
              : name.endsWith(".md")
                ? "text/markdown; charset=utf-8"
                : name.endsWith(".png")
                  ? "image/png"
                  : name.endsWith(".wav")
                    ? "audio/wav"
                    : "application/octet-stream";
            res.statusCode = 200;
            res.setHeader("Content-Type", type);
            res.end(data);
            return;
          }

          if (req.method === "POST" && subPath === "") {
            const raw = await readBody(req);
            const parsed = JSON.parse(raw) as {
              name?: string;
              clip?: { fixture?: { mode?: string } };
              summary?: string;
            };
            if (!parsed.clip) return sendJson(400, { error: "Missing clip" });
            await mkdir(RECORDINGS_DIR, { recursive: true });
            const mode = sanitizeBase(parsed.clip.fixture?.mode ?? "run");
            const base = parsed.name ? sanitizeBase(parsed.name) : `${timestampSlug()}_${mode}`;
            const recFile = `${base}.rec.json`;
            const summaryFile = `${base}.summary.md`;
            await writeFile(resolve(RECORDINGS_DIR, recFile), JSON.stringify(parsed.clip), "utf8");
            if (parsed.summary) {
              await writeFile(resolve(RECORDINGS_DIR, summaryFile), parsed.summary, "utf8");
            }
            return sendJson(200, { ok: true, file: recFile, summaryFile });
          }

          if (req.method === "POST" && subPath === "sheet") {
            const raw = await readBody(req);
            const parsed = JSON.parse(raw) as { name?: string; pngDataUrl?: string };
            const prefix = "data:image/png;base64,";
            if (!parsed.name || !parsed.pngDataUrl?.startsWith(prefix)) {
              return sendJson(400, { error: "Invalid PNG payload" });
            }
            await mkdir(RECORDINGS_DIR, { recursive: true });
            const base = sanitizeBase(parsed.name.replace(/\.png$/i, ""));
            const file = `${base}.png`;
            const buf = Buffer.from(parsed.pngDataUrl.slice(prefix.length), "base64");
            await writeFile(resolve(RECORDINGS_DIR, file), buf);
            return sendJson(200, { ok: true, file });
          }

          if (req.method === "POST" && subPath === "audio") {
            const raw = await readBody(req);
            const parsed = JSON.parse(raw) as { name?: string; wavDataUrl?: string };
            const prefix = "data:audio/wav;base64,";
            if (!parsed.name || !parsed.wavDataUrl?.startsWith(prefix)) {
              return sendJson(400, { error: "Invalid WAV payload" });
            }
            await mkdir(RECORDINGS_DIR, { recursive: true });
            const base = sanitizeBase(parsed.name.replace(/\.wav$/i, ""));
            const file = `${base}.wav`;
            const buf = Buffer.from(parsed.wavDataUrl.slice(prefix.length), "base64");
            await writeFile(resolve(RECORDINGS_DIR, file), buf);
            return sendJson(200, { ok: true, file });
          }

          sendJson(404, { error: "Not found" });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sendJson(500, { error: msg });
        }
      });
    },
  };
}

export default defineConfig({
  base: "./",
  assetsInclude: ["**/*.gz"],
  define: { "import.meta.env.GAME_VERSION": JSON.stringify(version) },
  plugins: [
    {
      name: "game-build-stamp",
      // Re-read Git on page loads so a running dev.bat picks up new commits.
      transformIndexHtml(html) {
        return html.includes("__BUILD__")
          ? html.replaceAll("__VERSION__", version).replaceAll("__BUILD__", buildId())
          : html;
      },
    },
    devRecordingsPlugin(),
    ...(useHttps ? [basicSsl()] : []),
  ],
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
      input: {
        main: resolve(__dirname, "index.html"),
        embed: resolve(__dirname, "embed.html"),
      },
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
