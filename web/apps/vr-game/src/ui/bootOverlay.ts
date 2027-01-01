import { loadView, type ImmersiveView } from "../core/viewPreference.js";

export type EntryMode = ImmersiveView | "desktop";

type XrProbe = Pick<XRSystem, "isSessionSupported">;

async function supports(xr: XrProbe | undefined, mode: XRSessionMode): Promise<boolean> {
  if (!xr) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      xr.isSessionSupported(mode),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 5000); }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Both kinds of session, so the lobby can switch between them. */
export async function supportsBothViews(xr?: XrProbe): Promise<boolean> {
  const vr = supports(xr, "immersive-vr");
  return await supports(xr, "immersive-ar") && await vr;
}

export async function detectMode(xr?: XrProbe, preferred = loadView()): Promise<EntryMode> {
  const vr = supports(xr, "immersive-vr");
  if (await supports(xr, "immersive-ar")) return preferred === "immersive-vr" && await vr ? "immersive-vr" : "immersive-ar";
  return await vr ? "immersive-vr" : "desktop";
}

export async function desktopShortcut(params: URLSearchParams, mode: Promise<EntryMode>): Promise<boolean> {
  if (params.get("desktop") === "1") return true;
  const fixture = ["lab", "course", "works"].includes(params.get("mode") ?? "");
  const debug = params.get("debug") === "true" || ["debug", "skip", "lab", "course", "works", "showcase", "light"]
    .some(key => params.get(key) === "1");
  return (fixture || debug) && await mode === "desktop";
}

export class WebGlStartupError extends Error {}

export function showBootFailure(root: HTMLElement, error: unknown): void {
  console.error("Game initialization failed", error);
  root.hidden = false;
  root.querySelector<HTMLElement>("#entry-info")!.textContent =
    error instanceof WebGlStartupError
      ? "WebGL 2 couldn’t start. Check hardware acceleration or try a different browser."
      : "The game couldn’t finish loading. Check your connection and reload the page.";
  root.querySelector<HTMLElement>("#vr-fallback")!.hidden = true;
  root.querySelector<HTMLElement>("#entry-error")!.hidden = true;
  root.querySelector<HTMLElement>("#retry")!.hidden = false;
  root.querySelector<HTMLElement>("#btn-enter-vr")!.hidden = true;
  root.querySelector<HTMLElement>("#desktop-option")!.hidden = true;
}

/** One explicit choice before gameplay. Do not consume the WebXR user gesture with an async probe. */
export function presentEntry(root: HTMLElement, mode: EntryMode, enter: (mode: EntryMode) => Promise<void>,
  bothViews = false) {
  const button = root.querySelector<HTMLButtonElement>("#btn-enter-vr")!;
  const fallback = root.querySelector<HTMLButtonElement>("#vr-fallback")!;
  const desktop = root.querySelector<HTMLElement>("#desktop-option")!;
  const emulator = desktop.querySelector("button")!;
  const info = root.querySelector<HTMLElement>("#entry-info")!;
  const error = root.querySelector<HTMLElement>("#entry-error")!;
  const start = mode === "immersive-ar" ? "Start in passthrough to set up your play area."
    : mode === "immersive-vr" && bothViews ? "Starts in VR, as you chose. The lobby menu switches back to mixed reality."
    : mode === "immersive-vr" ? "Set up your play area in VR. Passthrough is unavailable."
    : window.isSecureContext ? "Open this page in Meta Quest Browser to enter the lobby in passthrough."
    : "Open the HTTPS address in your headset to enable WebXR.";

  root.hidden = false;
  button.hidden = mode === "desktop";
  desktop.hidden = mode !== "desktop";
  fallback.hidden = true;
  button.disabled = emulator.disabled = false;
  info.textContent = start;
  error.hidden = true;
  let attempt = 0;
  const launch = async (choice: EntryMode) => {
    if (button.disabled) return;
    const id = ++attempt;
    button.disabled = emulator.disabled = true;
    fallback.hidden = true;
    info.textContent = "Opening the lobby…";
    error.hidden = true;
    try {
      await enter(choice);
    } catch (reason) {
      console.error("Lobby entry failed", reason);
      button.disabled = emulator.disabled = false;
      info.textContent = start;
      error.hidden = false;
      const name = reason instanceof DOMException ? reason.name : "";
      error.textContent = name === "NotAllowedError" || name === "SecurityError"
        ? "Allow immersive access in the browser, then try again."
        : name === "NotSupportedError" ? "This immersive mode is unavailable."
        : "Couldn’t open the lobby. Close any other immersive session and try again.";
      // A fallback needs its own click. Re-check VR availability only after a failure.
      if (mode === "immersive-ar" && await supports(navigator.xr, "immersive-vr") &&
          id === attempt && button.onclick === primary) fallback.hidden = false;
    }
  };
  const primary = () => launch(mode);
  button.onclick = emulator.onclick = primary;
  fallback.onclick = () => launch("immersive-vr");
  root.classList.add("ready");
}

/** Lightweight Desktop Emulator-only HUD bar + pointer-lock crosshair with memoized DOM updates. */
export class DesktopHud {
  private readonly hudBar: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private lastText = "";
  private lastCrosshair = false;

  constructor(parent: HTMLElement) {
    this.hudBar = document.createElement("div");
    this.hudBar.className = "hud-bar";
    this.hudBar.style.display = "none";
    parent.appendChild(this.hudBar);

    this.crosshair = document.createElement("div");
    this.crosshair.className = "hud-crosshair";
    this.crosshair.style.display = "none";
    parent.appendChild(this.crosshair);
  }

  setVisible(visible: boolean): void {
    this.hudBar.style.display = visible ? "block" : "none";
    if (!visible) this.setCrosshairVisible(false);
  }

  setText(text: string, debugStyle = false): void {
    const key = `${debugStyle ? 1 : 0}:${text}`;
    if (key === this.lastText) return;
    this.lastText = key;
    this.hudBar.textContent = text;
    this.hudBar.classList.toggle("hud-debug", debugStyle);
    this.hudBar.style.display = text.length > 0 ? "block" : "none";
  }

  setCrosshairVisible(visible: boolean): void {
    if (visible === this.lastCrosshair) return;
    this.lastCrosshair = visible;
    this.crosshair.style.display = visible ? "block" : "none";
  }
}
