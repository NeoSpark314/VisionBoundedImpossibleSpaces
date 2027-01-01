/** Renders the picture of one version: `node trailer/news/render.mjs v0.5.0`. See README.md beside this file. */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { headlessRunner } from "../../web/apps/vr-game/test/headless.mjs";
import { createServer } from "../../web/node_modules/vite/dist/node/index.js";

const path = s => fileURLToPath(new URL(s, import.meta.url));
const { values: { scene }, positionals: [version] } = parseArgs({ allowPositionals: true, options: { scene: { type: "string" } } });
if (!version || !existsSync(path(`./${version}.js`))) throw new Error("Name a list of scenes in trailer/news, such as v0.5.0");

const runner = headlessRunner("/__news");
const server = await createServer({
  configFile: false,
  root: path("."),
  cacheDir: path("../output/news/.vite"),
  assetsInclude: ["**/*.gz"],
  define: { "import.meta.env.GAME_VERSION": JSON.stringify(version) },
  resolve: { alias: {
    three: path("../../web/node_modules/three"),
    "@vision-spaces/engine": path("../../web/packages/engine/src/index.ts"),
  } },
  optimizeDeps: { exclude: ["@dimforge/rapier3d-compat"] },
  server: { host: "127.0.0.1", port: 5190, hmr: false, watch: null, fs: { allow: [path("../..")] } },
  plugins: [runner.plugin],
});
try {
  await server.listen();
  const { image } = await runner.run(server, "/?" + new URLSearchParams({ version, ...scene && { scene } }), 600);
  const file = scene ? path(`../output/news/${version}-${scene}.jpg`) : path(`./${version}.jpg`);
  await mkdir(path("../output/news"), { recursive: true });
  await writeFile(file, Buffer.from(image.split(",")[1], "base64"));
  console.log(file);
} finally {
  await server.close();
}
