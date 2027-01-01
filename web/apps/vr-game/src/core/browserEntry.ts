import type { DesktopInput } from "../input/desktopInput.js";
import type { XrInput } from "../input/xrInput.js";
import type { IXrRuntime } from "../input/xrRuntime.js";
import type { LobbyController } from "../scenes/lobbyController.js";
import { WelcomeLift } from "../scenes/welcomeLift.js";
import { detectMode, presentEntry, showBootFailure, type EntryMode } from "../ui/bootOverlay.js";
import type { GameServices } from "./phaseController.js";

interface BrowserBindings {
  boot: HTMLElement;
  hud: HTMLElement;
  desktop: DesktopInput;
  xr: XrInput;
  emulator: IXrRuntime;
  immersive: IXrRuntime;
  lobby: LobbyController;
  activate(runtime: IXrRuntime): void;
}

/** Owns the browser title and the transition between emulator and immersive sessions. */
export class BrowserEntry {
  private lift?: WelcomeLift;
  private generation = 0;
  private returning = false;

  constructor(private readonly s: GameServices, private readonly bindings: BrowserBindings) {
    s.renderer.xr.addEventListener("sessionend", () => {
      void this.returnToTitle().catch(error => showBootFailure(bindings.boot, error));
    });
  }

  async show(mode: Promise<EntryMode>): Promise<void> {
    const { desktop, hud, boot } = this.bindings;
    const generation = this.generation;
    desktop.enabled = false;
    hud.hidden = true;
    boot.hidden = false;
    this.lift = new WelcomeLift(this.s.mats, this.s.lobby.totals);
    const choice = await mode;
    if (generation === this.generation) presentEntry(boot, choice, mode => this.enter(mode));
  }

  resize(): void {
    this.lift?.resize();
  }

  /** Return true while the entry screen owns the frame, including boundary restoration. */
  tick(now: number, frame: XRFrame | null): boolean {
    if (!this.lift) return this.returning;
    if (!frame && !this.s.renderer.xr.isPresenting && !document.hidden) {
      const ready = this.bindings.lobby.warmup();
      this.lift.render(this.s.renderer, now, ready);
    }
    return true;
  }

  private async enter(mode: EntryMode): Promise<void> {
    const { desktop, hud, boot, xr, immersive, lobby, activate } = this.bindings;
    const s = this.s;
    s.sound.unlock();
    s.sound.playPedestalPress();
    if (mode === "desktop") {
      desktop.enabled = true;
      hud.hidden = false;
      s.desktopHud.setVisible(true);
    } else {
      const generation = this.generation;
      try {
        const { polygon } = await xr.startSession(mode);
        if (generation !== this.generation) return;
        // Avoid lantern shadow crashes on visionOS Safari.
        const ua = navigator.userAgent;
        s.quality.suppressShadows = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OculusBrowser/.test(ua);
        desktop.resetForXr();
        activate(immersive);
        await s.playSpace.initializeFromBoundary(polygon);
        if (generation !== this.generation) return;
        lobby.requestMenuAlign();
        s.desktopHud.setVisible(false);
        s.minimap.setVisible(false);
        s.enterLobby();
      } catch (error) {
        if (generation !== this.generation) return;
        await s.renderer.xr.getSession()?.end().catch(() => {});
        if (generation === this.generation) throw error;
        return;
      }
    }
    this.releaseLift();
    boot.hidden = true;
    boot.classList.remove("ready");
  }

  private releaseLift(): void {
    this.lift?.dispose();
    this.lift = undefined;
  }

  private async returnToTitle(): Promise<void> {
    const { xr, desktop, emulator, activate, boot } = this.bindings;
    if (this.returning) return;
    this.generation++;
    this.returning = true;
    this.releaseLift();
    boot.classList.remove("ready");
    boot.querySelector<HTMLElement>("#entry-info")!.textContent = "Preparing the lift…";
    xr.onSessionEnded();
    this.s.quality.suppressShadows = false;
    desktop.setPositionAndLookAt(0, 1.05, 0, -.8);
    activate(emulator);
    await this.s.playSpace.initializeFromBoundary(emulator.readBoundaryPolygon());
    this.s.enterLobby();
    await this.show(detectMode(navigator.xr));
    this.returning = false;
  }
}
