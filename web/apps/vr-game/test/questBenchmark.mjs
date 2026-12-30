// Node 22+. Control only the local replay tab through a temporary USB DevTools forward.
// Disconnect immediately so profiling and polling stay outside measured frames.
import { startGpuCapture } from "./questGpu.mjs";

const [, , port, action = "status", flag, ...extra] = process.argv;
const starting = action === "run" || action === "start";
if (extra.length || (flag !== undefined && (!starting || flag !== "--masked"))) {
  throw new Error("Only start and run accept the optional --masked flag");
}
if (!/^\d+$/.test(port) || !["status", "prepare", "start", "run"].includes(action)) {
  throw new Error("Usage: node test/questBenchmark.mjs <forwarded-port> [status|prepare|start|run] [--masked]");
}
const host = "127.0.0.1:" + port;
const page = "http://127.0.0.1:5175/test/xrBenchmark.html";
const tabs = await (await fetch("http://" + host + "/json/list", { signal: AbortSignal.timeout(5000) })).json();
const matches = tabs.filter(t => t.type === "page" && t.url.split("?")[0] === page);
if (matches.length !== 1) throw new Error("Open exactly one Quest benchmark tab on port 5175");
const tab = matches[0];
const socket = new URL(tab.webSocketDebuggerUrl);
if (socket.protocol !== "ws:" || socket.host !== host) throw new Error("Unexpected DevTools endpoint");

function control(expected, action, runId, display) {
  if (location.href !== expected) throw new Error("Benchmark tab navigated");
  const button = document.querySelector("button");
  const status = document.querySelector("pre");
  if (!button || !status) throw new Error("Benchmark page not ready");
  if (action !== "status") {
    const label = action === "start" ? "Start benchmark" : "Prepare another run";
    if (document.hidden || button.disabled || button.textContent !== label) {
      throw new Error("Cannot " + action + " while " + document.visibilityState + ": " + status.textContent);
    }
    if (runId) button.dataset.runId = runId;
    if (action === "start") button.dataset.remoteDisplay = display;
    try {
      button.click();
    } finally {
      delete button.dataset.remoteDisplay;
    }
  }
  return { visibility: document.visibilityState, status: status.textContent, button: button.textContent, disabled: button.disabled };
}

const display = flag === "--masked" ? "masked" : "unmasked";
if (starting && display === "unmasked") console.log("Unattended replay. Keep the headset off your head.");
const capture = action === "run" ? startGpuCapture() : undefined;
const command = capture ? "start" : action;
const ws = new WebSocket(socket);
try {
  const reply = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Quest Browser timed out")), 6000);
    timeout.unref();
    ws.onerror = () => reject(new Error("DevTools connection failed"));
    ws.onopen = () => ws.send(JSON.stringify({
      id: 1, method: "Runtime.evaluate", params: {
        expression: `(${control})(${JSON.stringify(tab.url)}, ${JSON.stringify(command)}, ${JSON.stringify(capture?.runId)}, ${JSON.stringify(display)})`,
        userGesture: command === "start", returnByValue: true,
      },
    }));
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id === 1) resolve(message);
    };
  });
  if (reply.error) throw new Error(reply.error.message);
  if (reply.result.exceptionDetails) throw new Error(reply.result.result.description);
  ws.close();
  console.log(reply.result.result.value);
  await capture?.collect();
} finally {
  capture?.stop();
  ws.close();
}
