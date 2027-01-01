// Exercise the real OfflineAudioContext and workshop encoder without writing recordings.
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
  const { cues, peakDb } = await runner.run(server, "/test/audio.html?render=all&audit=1");
  if (!cues || !Number.isFinite(peakDb)) throw new Error("Missing audio report");
  console.log(cues + " cues passed, peak " + peakDb.toFixed(2) + " dBFS, no silent or clipped cues.");
} finally {
  await server.close();
}
