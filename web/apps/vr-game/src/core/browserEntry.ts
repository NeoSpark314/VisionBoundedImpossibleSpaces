import type { DesktopInput } from "../input/desktopInput.js";
import type { XrInput } from "../input/xrInput.js";
import type { IXrRuntime } from "../input/xrRuntime.js";
import type { LobbyController } from "../scenes/lobbyController.js";
import { WelcomeLift } from "../scenes/welcomeLift.js";
import { detectMode, presentEntry, showBootFailure, supportsBothViews, type EntryMode } from "../ui/bootOverlay.js";
import type { GameServices } from "./phaseController.js";
import { saveView, type ImmersiveView } from "./viewPreference.js";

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
  private bothViews = false;
  /** One immersive session replaces another. The world waits until the new one runs. */
  private switching = false;
  /** The session that ends next makes room for another one. */
  private leaving = false;

  constructor(private readonly s: GameServices, private readonly bindings: BrowserBindings) {
    s.renderer.xr.addEventListener("sessionend", () => {
      if (this.leaving) {
        this.leaving = false;
        bindings.xr.onSessionEnded();
        return;
      }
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
    const probe = supportsBothViews(navigator.xr).then(both => this.bothViews = both);
    const choice = await mode;
    // Only the wording for VR depends on the probe. Passthrough never waits for it.
    if (choice === "immersive-vr") await probe;
    if (generation === this.generation) presentEntry(boot, choice, mode => this.enter(mode), this.bothViews);
  }

  /** Switches between passthrough and VR. Missing where the headset only has one of them. */
  get viewSwitch(): (() => void) | undefined {
    return this.bothViews && !this.switching && this.s.renderer.xr.getSession() ? this.armViewSwitch : undefined;
  }

  /** The menu reacts when the trigger is pressed, but the browser only counts it as a gesture on release. */
  private readonly armViewSwitch = (): void => {
    const session = this.s.renderer.xr.getSession()!;
    session.addEventListener("select", () => {
      if (this.switching || !this.bindings.lobby.isActive) return;
      // Without this permission the old session would end and no new one could start.
      if (navigator.userActivation?.isActive === false) this.s.enterLobby("The browser refused to switch. Try again.", true);
      else void this.switchView(session).catch(error => showBootFailure(this.bindings.boot, error));
    }, { once: true });
  };

  resize(): void {
    this.lift?.resize();
  }

  /** Return true while the entry screen owns the frame, including boundary restoration. */
  tick(now: number, frame: XRFrame | null): boolean {
    if (!this.lift) return this.returning || this.switching;
    if (!frame && !this.s.renderer.xr.isPresenting && !document.hidden) {
      const ready = this.bindings.lobby.warmup();
      this.lift.render(this.s.renderer, now, ready);
    }
    return true;
  }

  private async enter(mode: EntryMode): Promise<void> {
    const { desktop, hud, boot } = this.bindings;
    const s = this.s;
    s.sound.unlock();
    s.sound.playPedestalPress();
    if (mode === "desktop") {
      desktop.enabled = true;
      hud.hidden = false;
      s.desktopHud.setVisible(true);
    } else if (!await this.openLobby(mode)) return;
    this.releaseLift();
    boot.hidden = true;
    boot.classList.remove("ready");
  }

  /** Returns false if the session ended before the lobby was ready. */
  private async openLobby(mode: ImmersiveView): Promise<boolean> {
    const { desktop, xr, immersive, lobby, activate } = this.bindings;
    const s = this.s, generation = this.generation;
    try {
      const { polygon } = await xr.startSession(mode);
      if (generation !== this.generation) return false;
      // Avoid lantern shadow crashes on visionOS Safari.
      const ua = navigator.userAgent;
      s.quality.suppressShadows = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OculusBrowser/.test(ua);
      desktop.resetForXr();
      activate(immersive);
      await s.playSpace.initializeFromBoundary(polygon);
      if (generation !== this.generation) return false;
      lobby.requestMenuAlign();
      s.desktopHud.setVisible(false);
      s.minimap.setVisible(false);
      s.enterLobby();
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      await s.renderer.xr.getSession()?.end().catch(() => {});
      if (generation === this.generation) throw error;
      return false;
    }
  }

  /**
   * Only one immersive session can exist, so the player sees the real room and this page
   * for about five seconds in between. That is why the switch is only offered in the lobby.
   */
  private async switchView(session: XRSession): Promise<void> {
    const { boot, xr } = this.bindings;
    const mode = xr.getIsArPassthrough() ? "immersive-vr" : "immersive-ar";
    this.switching = this.leaving = true;
    boot.querySelector<HTMLElement>("#entry-info")!.textContent = `Switching to ${mode === "immersive-vr" ? "VR" : "mixed reality"}…`;
    boot.hidden = false;
    try {
      await session.end();
      if (!await this.openLobby(mode)) return;
      saveView(mode);
      boot.hidden = true;
    } catch (error) {
      console.error("Switching the view failed", error);
      await this.returnToTitle();
    } finally {
      this.switching = this.leaving = false;
    }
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
