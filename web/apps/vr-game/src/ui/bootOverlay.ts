export type EntryMode = "immersive-ar" | "immersive-vr" | "desktop";

export async function detectMode(xr?: Pick<XRSystem, "isSessionSupported">): Promise<EntryMode> {
  if (!xr) return "desktop";
  const supports = async (mode: XRSessionMode) => {
    // A stalled platform probe must not block the other mode or desktop entry.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        xr.isSessionSupported(mode),
        new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 5000); }),
      ]);
    }
    catch { return false; }
    finally { clearTimeout(timer); }
  };
  const vr = supports("immersive-vr");
  if (await supports("immersive-ar")) return "immersive-ar";
  return await vr ? "immersive-vr" : "desktop";
}

export async function desktopShortcut(params: URLSearchParams, mode: Promise<EntryMode>): Promise<boolean> {
  if (params.get("desktop") === "1") return true;
  const fixture = ["lab", "course"].includes(params.get("mode") ?? "");
  const debug = params.get("debug") === "true" || ["debug", "skip", "lab", "course", "showcase", "light"]
    .some(key => params.get(key) === "1");
  return (fixture || debug) && await mode === "desktop";
}

export function showBootFailure(root: HTMLElement, error: unknown): void {
  console.error("Game initialization failed", error);
  root.hidden = false;
  root.querySelector<HTMLElement>("#entry-info")!.textContent =
    "The game couldn’t start. Check that WebGL is enabled and reload this page.";
  root.querySelector<HTMLElement>("#retry")!.hidden = false;
  root.querySelector<HTMLElement>("#btn-enter-vr")!.hidden = true;
  root.querySelector<HTMLElement>("#desktop-option")!.hidden = true;
}

/** One explicit choice before gameplay. Do not consume the WebXR user gesture with an async probe. */
export function presentEntry(root: HTMLElement, mode: EntryMode, enter: (mode: EntryMode) => Promise<void>) {
  const button = root.querySelector<HTMLButtonElement>("#btn-enter-vr")!;
  const desktop = root.querySelector<HTMLElement>("#desktop-option")!;
  const info = root.querySelector<HTMLElement>("#entry-info")!;
  const error = root.querySelector<HTMLElement>("#entry-error")!;
  const start = mode === "immersive-ar" ? "Start in passthrough to set up your play area."
    : mode === "immersive-vr" ? "Set up your play area in VR. Passthrough is unavailable."
    : window.isSecureContext ? "Open this page in Meta Quest Browser to enter the lobby in passthrough."
    : "Open the HTTPS address in your headset to enable WebXR.";

  root.hidden = false;
  button.hidden = mode === "desktop";
  desktop.hidden = mode !== "desktop";
  button.disabled = false;
  info.textContent = start;
  error.hidden = true;
  const launch = async () => {
    if (button.disabled) return;
    button.disabled = true;
    info.textContent = "Opening the lobby…";
    error.hidden = true;
    try {
      await enter(mode);
    } catch (reason) {
      console.error("Lobby entry failed", reason);
      button.disabled = false;
      info.textContent = start;
      error.hidden = false;
      error.textContent = reason instanceof DOMException && reason.name === "NotAllowedError"
        ? "Allow immersive access in the browser, then try again."
        : "Couldn’t open the lobby. Close any other immersive session and try again.";
    }
  };
  button.onclick = launch;
  desktop.querySelector("button")!.onclick = launch;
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
