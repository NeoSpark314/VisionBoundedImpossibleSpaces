import { Scrape } from "./effects/scrape.js";
import { Contacts } from "./effects/contacts.js";
import { InterfaceSounds } from "./effects/interfaceSounds.js";
import { LiftSounds } from "./effects/liftSounds.js";
import { ItemSounds } from "./effects/itemSounds.js";
import { DungeonAmbience } from "./ambience/dungeonAmbience.js";

/** Gameplay cues are silent until the first user gesture unlocks the mixer. */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private scrape?: Scrape;
  private contacts?: Contacts;
  private interfaceSounds?: InterfaceSounds;
  private liftSounds?: LiftSounds;
  private itemSounds?: ItemSounds;
  private dungeonAmbience?: DungeonAmbience;

  /** Must be called from a user gesture (click / VR trigger) to unlock Web Audio. */
  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      const masterGain = this.ctx.createGain();
      masterGain.gain.value = 0.6;
      masterGain.connect(this.ctx.destination);
      this.scrape = new Scrape(this.ctx, masterGain);
      this.contacts = new Contacts(this.ctx, masterGain);
      this.interfaceSounds = new InterfaceSounds(this.ctx, masterGain);
      this.liftSounds = new LiftSounds(this.ctx, masterGain);
      this.itemSounds = new ItemSounds(this.ctx, masterGain);
      this.dungeonAmbience = new DungeonAmbience(this.ctx, masterGain);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  startScrape() {
    return this.scrape?.start();
  }

  playContact(...args: Parameters<Contacts["playContact"]>): void {
    this.contacts?.playContact(...args);
  }

  playLanternClank(intensity: number): void {
    this.contacts?.playLanternClank(intensity);
  }

  playChainClank(intensity = .5, pan = 0, wall = false): void {
    this.contacts?.playChainClank(intensity, pan, wall);
  }

  playUiClick(): void {
    this.interfaceSounds?.playUiClick();
  }

  playUiHover(): void {
    this.interfaceSounds?.playUiHover();
  }

  playHandleSnap(): void {
    this.interfaceSounds?.playHandleSnap();
  }

  playDebugToggle(enabled: boolean): void {
    this.interfaceSounds?.playDebugToggle(enabled);
  }

  playPedestalPress(): void {
    this.liftSounds?.playPedestalPress();
  }

  playElevatorDescent(durationSec = 7.6): void {
    this.liftSounds?.playElevatorDescent(durationSec);
  }

  playCoinPling(streakIndex = 0): void {
    this.itemSounds?.playCoinPling(streakIndex);
  }

  playCeramicShatter(intensity = 0.8): void {
    this.itemSounds?.playCeramicShatter(intensity);
  }

  playGlassPop(intensity = 0.8): void {
    this.itemSounds?.playGlassPop(intensity);
  }

  playBoneClatter(intensity = 0.6): void {
    this.itemSounds?.playBoneClatter(intensity);
  }

  playGrabPop(isGrab: boolean): void {
    this.itemSounds?.playGrabPop(isGrab);
  }

  setDungeonAmbience(level: number): void {
    this.dungeonAmbience?.setDungeonAmbience(level);
  }
}
