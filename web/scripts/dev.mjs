import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(scriptDir, "..");
const viteBin = resolve(webDir, "node_modules/vite/bin/vite.js");

if (!existsSync(viteBin)) {
  console.error('Dependencies not installed. Run "npm --prefix web install" first.');
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
const useHttps = !rawArgs.includes("--http");
const filteredArgs = rawArgs.filter((a) => a !== "--https" && a !== "--http");
const targetArg = filteredArgs[0] && !filteredArgs[0].startsWith("-") ? filteredArgs[0] : "all";
const extraViteArgs = filteredArgs[0] && !filteredArgs[0].startsWith("-") ? filteredArgs.slice(1) : filteredArgs;
const proto = useHttps ? "https" : "http";

function getLanIpv4Addresses() {
  const ips = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const info of list ?? []) {
      if (info.family === "IPv4" && !info.internal) ips.push(info.address);
    }
  }
  return ips;
}

const targets = {
  explorer: {
    label: "explorer",
    cwd: resolve(webDir, "apps/explorer"),
    port: 5173,
    args: ["--host", "--port", "5173", "--strictPort", ...extraViteArgs],
  },
  game: {
    label: "vr-game ",
    cwd: resolve(webDir, "apps/vr-game"),
    port: 5174,
    args: ["--host", "--port", "5174", "--strictPort", ...extraViteArgs],
  },
};

let selected;
if (targetArg === "all") {
  selected = [targets.explorer, targets.game];
} else if (targetArg === "explorer") {
  selected = [targets.explorer];
} else if (targetArg === "game" || targetArg === "vr-game") {
  selected = [targets.game];
} else {
  console.error(`Unknown target "${targetArg}". Use: all (default), explorer, or game (optional --http).`);
  process.exit(2);
}

const lanIps = getLanIpv4Addresses();
console.log(
  `\nStarting Vision-Bounded Impossible Spaces dev server(s) (${useHttps ? "HTTPS + LAN" : "HTTP + LAN"}):`
);
for (const t of selected) {
  console.log(`  - ${t.label.trim()}: ${proto}://localhost:${t.port}/`);
  if (t.port === 5174) {
    console.log(`  - studio  : ${proto}://localhost:${t.port}/preview.html`);
  }
  for (const ip of lanIps) {
    console.log(`              ${proto}://${ip}:${t.port}/`);
  }
}
if (useHttps) {
  console.log("  WebXR ready on LAN: open the https://<LAN-IP>:5174/ URL on your VR headset");
  console.log("  and accept the local self-signed certificate warning (Advanced -> Proceed).");
  console.log("  (Pass --http if you want plain HTTP instead.)");
} else {
  console.log("  Running in plain HTTP mode (omit --http for wireless WebXR HTTPS).");
}
console.log("Press Ctrl+C to stop.\n");

const childEnv = {
  ...process.env,
  ...(useHttps ? { VITE_DEV_HTTPS: "1" } : {}),
};

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

function pipePrefixed(stream, prefix, target) {
  let buf = "";
  stream.on("data", (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim().length > 0) {
        target.write(`[${prefix}] ${line}\n`);
      }
    }
  });
}

for (const t of selected) {
  const child = spawn(process.execPath, [viteBin, ...t.args], {
    cwd: t.cwd,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  pipePrefixed(child.stdout, t.label, process.stdout);
  pipePrefixed(child.stderr, t.label, process.stderr);
  child.on("exit", (code) => {
    if (!shuttingDown && code !== 0) {
      console.error(`[${t.label.trim()}] exited with code ${code}`);
      shutdown(code ?? 1);
    }
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
