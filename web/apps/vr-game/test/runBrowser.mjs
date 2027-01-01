import { createServer } from "vite";
import { headlessRunner } from "./headless.mjs";

const runner = headlessRunner("/__browser_result");
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  plugins: [runner.plugin, {
    name: "entry-smoke",
    transformIndexHtml: {
      order: "pre",
      handler: html => html.replace("/src/main.ts", "/test/browserSmoke.mjs"),
    },
  }],
});
try {
  await server.listen();
  for (const query of ["xr&debug=1", "desktop", "shortcut&course=1&skip=1", "webgl", "startup"]) {
    const { passed } = await runner.run(server, "/?smoke=" + query);
    if (!passed) throw new Error("Missing smoke report for " + query);
    console.log("PASS", passed);
  }
} finally {
  await server.close();
}
