import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Run one local page with an isolated profile. Its POST is the test result. */
export function headlessRunner(endpoint, executable) {
  const browser = executable || process.env.TEST_BROWSER || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium",
  ].find(existsSync);
  if (!browser) throw new Error("Set TEST_BROWSER to a Chrome, Chromium or Edge executable.");

  let report;
  const plugin = {
    name: "headless-result",
    configureServer(server) {
      server.middlewares.use(endpoint, async (req, res) => {
        if (req.method !== "POST") return res.writeHead(405).end();
        let body = "";
        for await (const chunk of req) body += chunk;
        res.end();
        report?.(body);
      });
    },
  };

  async function run(server, path, seconds = 60) {
    const profile = await mkdtemp(join(tmpdir(), "vbis-test-"));
    const url = new URL(path, server.resolvedUrls.local[0]);
    let child, timer;
    try {
      const body = await new Promise((resolve, reject) => {
        report = resolve;
        child = spawn(browser, [
          "--headless", "--no-first-run", "--disable-background-networking", "--mute-audio",
          "--user-data-dir=" + profile, url.href,
        ], { windowsHide: true, stdio: "ignore" });
        child.once("error", reject);
        child.once("exit", code => reject(new Error("Browser exited before reporting: " + code)));
        timer = setTimeout(() => reject(new Error("Timed out loading " + path)), seconds * 1000);
      });
      const result = JSON.parse(body);
      if (result.error) throw new Error(path + " " + result.error);
      return result;
    } finally {
      clearTimeout(timer);
      report = undefined;
      child?.kill();
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  return { plugin, run };
}
