// Exercise the real OfflineAudioContext and workshop encoder without writing recordings.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const executable = process.env.AUDIO_BROWSER || [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
].find(existsSync);
if (!executable) throw new Error("Set AUDIO_BROWSER to a Chrome, Chromium or Edge executable.");

const result = Promise.withResolvers();
const server = await createServer({
  configFile: false,
  server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  plugins: [{
    name: "workshop-result",
    configureServer(server) {
      server.middlewares.use("/__audio_result", async (req, res) => {
        if (req.method !== "POST") return res.writeHead(405).end();
        let body = "";
        for await (const chunk of req) body += chunk;
        res.end();
        result.resolve(body);
      });
    },
  }],
});
const profile = await mkdtemp(join(tmpdir(), "vr-audio-"));
let browser, timer;
try {
  await server.listen();
  const url = new URL("/test/audio.html?render=all&audit=1", server.resolvedUrls.local[0]);
  browser = spawn(executable, [
    "--headless", "--no-first-run", "--disable-background-networking", "--mute-audio",
    "--user-data-dir=" + profile, url.href,
  ], { windowsHide: true, stdio: "ignore" });
  browser.once("error", result.reject);
  browser.once("exit", code => result.reject(new Error("Browser exited before reporting: " + code)));
  timer = setTimeout(() => result.reject(new Error("Workshop timed out")), 60000);
  const { cues, peakDb, error } = JSON.parse(await result.promise);
  if (error || !cues || !Number.isFinite(peakDb)) throw new Error(error || "Missing audio report");
  console.log(cues + " cues passed, peak " + peakDb.toFixed(2) + " dBFS, no silent or clipped cues.");
} finally {
  clearTimeout(timer);
  browser?.kill();
  await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
