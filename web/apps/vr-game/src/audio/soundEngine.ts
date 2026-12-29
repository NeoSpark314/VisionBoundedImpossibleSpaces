import { AudioMixer, type SoundVec3 } from "./mixer.js";
import type { AcousticMaterial } from "./materials.js";
import { Scrape } from "./effects/scrape.js";
import { Contacts, type ChainSoundMode, type ImpactOptions } from "./effects/contacts.js";
import { InterfaceSounds } from "./effects/interfaceSounds.js";
import { LiftSounds } from "./effects/liftSounds.js";
import { ItemSounds } from "./effects/itemSounds.js";
import { DungeonAmbience } from "./ambience/dungeonAmbience.js";

export type { AcousticMaterial } from "./materials.js";
export type { ChainSoundMode, ImpactOptions } from "./effects/contacts.js";

/** Gameplay cues are silent until the first user gesture unlocks the mixer. */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private mixer?: AudioMixer;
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
      this.mixer = new AudioMixer(this.ctx);
      const masterGain = this.mixer.masterGain;
      this.scrape = new Scrape(this.ctx, masterGain);
      this.contacts = new Contacts(this.mixer);
      this.interfaceSounds = new InterfaceSounds(this.ctx, masterGain);
      this.liftSounds = new LiftSounds(this.ctx, masterGain);
      this.itemSounds = new ItemSounds(this.ctx, masterGain);
      this.dungeonAmbience = new DungeonAmbience(this.ctx, masterGain, this.mixer);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  /** Update head-relative 3D listener pose once per frame for spatialized impacts. */
  setListener(headPos: SoundVec3, forwardXZ: SoundVec3): void {
    this.mixer?.setListener(headPos, forwardXZ);
  }

  /** Set subterranean stone-chamber reverb send level (0 in lobby, ~0.22 in dungeon). */
  setReverbLevel(level: number): void {
    this.mixer?.setReverbLevel(level);
  }

  startScrape() {
    return this.scrape?.start();
  }

  playImpact(
    matA: AcousticMaterial,
    matB: AcousticMaterial,
    strength: number,
    opts?: ImpactOptions
  ): void {
    this.contacts?.playImpact(matA, matB, strength, opts);
  }

  playContact(...args: Parameters<Contacts["playContact"]>): void {
    this.contacts?.playContact(...args);
  }

  playLanternClank(intensity: number, surface: AcousticMaterial = "stone", pos?: SoundVec3): void {
    this.contacts?.playLanternClank(intensity, surface, pos);
  }

  playChainClank(
    intensity = 0.5,
    pan = 0,
    wall = false,
    mode?: ChainSoundMode,
    pos?: SoundVec3
  ): void {
    this.contacts?.playChainClank(intensity, pan, wall, mode, pos);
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

  playLiftArrival(): void {
    this.liftSounds?.playLiftArrival();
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
    // Automatically enable subtle stone-chamber acoustics in the dungeon and keep open lobby dry.
    this.mixer?.setReverbLevel(level > 0.005 ? 0.24 : 0);
  }

  setWaterProximity(nearestWaterPos: SoundVec3 | null): void {
    this.dungeonAmbience?.setWaterProximity(nearestWaterPos);
  }

  playWaterDrip(pos?: SoundVec3, intoWater = false): void {
    this.dungeonAmbience?.playWaterDrip(pos, intoWater);
  }
}
