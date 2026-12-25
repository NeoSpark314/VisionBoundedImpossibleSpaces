export interface CornerControlsCallbacks {
  readonly onEnterVr: () => Promise<void>;
}

export interface CornerControlsHandle {
  setInXr(inXr: boolean): void;
  setLobbyControlsVisible(visible: boolean): void;
}

/**
 * Non-blocking corner overlay replacing the old full-screen boot modal:
 * - Starts immediately playable in the 3D Lobby with zero click-through dialog.
 * - Shows a floating brass "Enter VR" button at the bottom-right ONLY when WebXR is detected.
 * - Shows a subtle top-left back link to the Paper & 2D Explorer while in the Desktop Lobby.
 */
export async function mountCornerControls(
  container: HTMLElement,
  cb: CornerControlsCallbacks
): Promise<CornerControlsHandle> {
  const hasAr = Boolean(
    navigator.xr && (await navigator.xr.isSessionSupported("immersive-ar").catch(() => false))
  );
  const hasVr = Boolean(
    navigator.xr && (await navigator.xr.isSessionSupported("immersive-vr").catch(() => false))
  );
  const hasAnyXr = hasAr || hasVr;
  const xrLabel = hasAr ? "Enter VR (Passthrough)" : "Enter VR";

  const explorerHref =
    import.meta.env.DEV && typeof window !== "undefined"
      ? `${window.location.protocol}//${window.location.hostname}:5173/`
      : "../";

  container.innerHTML = `
    <a class="corner-back-link" id="corner-back-link" href="${explorerHref}">← Overview &amp; 2D Explorer</a>
    ${hasAnyXr ? `<button class="corner-vr-btn" id="btn-enter-vr">${xrLabel}</button>` : ""}
  `;

  const backLink = container.querySelector<HTMLElement>("#corner-back-link");
  const vrBtn = container.querySelector<HTMLButtonElement>("#btn-enter-vr");

  vrBtn?.addEventListener("click", () => {
    void cb.onEnterVr();
  });

  let inXr = false;
  let lobbyVisible = true;

  const sync = (): void => {
    if (backLink) backLink.style.display = !inXr && lobbyVisible ? "inline-flex" : "none";
    if (vrBtn) vrBtn.style.display = !inXr && hasAnyXr ? "inline-flex" : "none";
  };
  sync();

  return {
    setInXr(v: boolean) {
      inXr = v;
      sync();
    },
    setLobbyControlsVisible(v: boolean) {
      lobbyVisible = v;
      sync();
    },
  };
}

/** Lightweight Desktop-only HUD bar + pointer-lock crosshair with memoized DOM updates. */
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

  setText(text: string): void {
    if (text === this.lastText) return;
    this.lastText = text;
    this.hudBar.textContent = text;
  }

  setCrosshairVisible(visible: boolean): void {
    if (visible === this.lastCrosshair) return;
    this.lastCrosshair = visible;
    this.crosshair.style.display = visible ? "block" : "none";
  }
}
