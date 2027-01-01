// Exercise the real OfflineAudioContext and workshop encoder. Only explicit exports write recordings.
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { headlessRunner } from "./headless.mjs";

const runner = headlessRunner("/__audio_result", process.env.AUDIO_BROWSER);
const server = await createServer({
  configFile: false,
  server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  plugins: [runner.plugin],
});
try {
  await server.listen();
  const [, , preset = "all", name] = process.argv;
  const query = new URLSearchParams({ render: preset, audit: "1" });
  if (name) query.set("export", "1");
  const { cues, peakDb, wav, reports } = await runner.run(server, "/test/audio.html?" + query);
  if (!cues || !Number.isFinite(peakDb)) throw new Error("Missing audio report");
  if (name) {
    if (!/^[\w-]+$/.test(name)) throw new Error("Use a simple filename without extension");
    await mkdir("recordings", { recursive: true });
    await writeFile("recordings/" + name + ".wav", Buffer.from(wav, "base64"), { flag: "wx" });
    console.log(reports.join("\n"));
  }
  console.log(cues + " cues passed, peak " + peakDb.toFixed(2) + " dBFS, no silent or clipped cues.");
} finally {
  await server.close();
}
