import { AudioMixer, type SoundVec3 } from "./mixer.js";
import type { AcousticMaterial } from "./materials.js";
import { Scrape } from "./effects/scrape.js";
import { TraceSounds, type ElectricArcCue } from "./effects/traceSounds.js";
import { Contacts, type ChainSoundMode, type ImpactOptions } from "./effects/contacts.js";
import { InterfaceSounds } from "./effects/interfaceSounds.js";
import { LiftSounds } from "./effects/liftSounds.js";
import { ItemSounds } from "./effects/itemSounds.js";
import { DungeonAmbience } from "./ambience/dungeonAmbience.js";

export type { AcousticMaterial } from "./materials.js";
export type { ChainSoundMode, ImpactOptions } from "./effects/contacts.js";
export type { ElectricArcCue } from "./effects/traceSounds.js";

/** Gameplay cues are silent until the first user gesture unlocks the mixer. */
export class SoundEngine {
  private ctx: AudioContext | OfflineAudioContext | null = null;
  private mixer?: AudioMixer;
  private scrape?: Scrape;
  private traceSounds?: TraceSounds;
  private contacts?: Contacts;
  private interfaceSounds?: InterfaceSounds;
  private liftSounds?: LiftSounds;
  private itemSounds?: ItemSounds;
  private dungeonAmbience?: DungeonAmbience;

  /** Must be called from a user gesture (click / VR trigger), or passed an OfflineAudioContext for WAV rendering. */
  unlock(externalCtx?: AudioContext | OfflineAudioContext): void {
    if (!this.ctx || this.ctx.state === "closed") {
      const ctx = externalCtx ?? (() => {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        return AudioCtx ? new AudioCtx() : null;
      })();
      if (!ctx) return;
      this.mixer = new AudioMixer(ctx);
      const masterGain = this.mixer.masterGain;
      // A single room feed for puzzle, scrape, lift and reward sounds. Menu cues stay dry.
      const room = this.mixer.createVoiceBus(0, 0.52);
      const noise = this.mixer.noiseBuffer;
      this.scrape = new Scrape(ctx, room, noise);
      this.traceSounds = new TraceSounds(this.mixer, room);
      this.contacts = new Contacts(this.mixer);
      this.interfaceSounds = new InterfaceSounds(ctx, masterGain);
      this.liftSounds = new LiftSounds(this.mixer, room);
      this.itemSounds = new ItemSounds(this.mixer, room);
      this.dungeonAmbience = new DungeonAmbience(ctx, masterGain, this.mixer);
      this.ctx = ctx;
    }
    if (!externalCtx && this.ctx.state === "suspended" && !("startRendering" in this.ctx)) {
      // A rejected gesture can be retried on the next unlock.
      void this.ctx.resume().catch(() => {});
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

  startElectricArc(pos?: SoundVec3): ElectricArcCue | undefined {
    return this.traceSounds?.startElectricArc(pos);
  }

  playTraceStart(pos?: SoundVec3): void {
    this.traceSounds?.playTraceStart(pos);
  }

  playTraceNodeSnap(completedEdges = 1, totalEdges = 4, pos?: SoundVec3): void {
    this.traceSounds?.playTraceNodeSnap(completedEdges, totalEdges, pos);
  }

  playTraceBreak(pos?: SoundVec3): void {
    this.traceSounds?.playTraceBreak(pos);
  }

  playTraceSolve(pos?: SoundVec3): void {
    this.traceSounds?.playTraceSolve(pos);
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

  playCoinPling(streakIndex = 0, pos?: SoundVec3): void {
    this.itemSounds?.playCoinPling(streakIndex, pos);
  }

  playGemPickup(): void {
    this.itemSounds?.playGemPickup();
  }

  playCeramicShatter(intensity = 0.8, pos?: SoundVec3): void {
    this.itemSounds?.playCeramicShatter(intensity, pos);
  }

  playGlassPop(intensity = 0.8, pos?: SoundVec3): void {
    this.itemSounds?.playGlassPop(intensity, pos);
  }

  playLiquidSlosh(intensity = 0.5, pos?: SoundVec3): void {
    this.itemSounds?.playLiquidSlosh(intensity, pos);
  }

  playBoneClatter(intensity = 0.6, pos?: SoundVec3): void {
    this.itemSounds?.playBoneClatter(intensity, pos);
  }

  playGrabPop(isGrab: boolean, pos?: SoundVec3): void {
    this.itemSounds?.playGrabPop(isGrab, pos);
  }

  setDungeonAmbience(level: number): void {
    this.dungeonAmbience?.setDungeonAmbience(level);
    // Automatically enable subtle stone-chamber acoustics in the dungeon and keep open lobby dry.
    this.mixer?.setReverbLevel(level > 0.005 ? 0.24 : 0);
  }

  setWaterProximity(nearestWaterPos: SoundVec3 | null): void {
    this.dungeonAmbience?.setWaterProximity(nearestWaterPos);
  }

  setVistaProximity(proximity: number, nearestPortalPos: SoundVec3 | null): void {
    this.dungeonAmbience?.setVistaProximity(proximity, nearestPortalPos);
  }

  playWaterDrip(pos?: SoundVec3, intoWater = false): void {
    this.dungeonAmbience?.playWaterDrip(pos, intoWater);
  }
}
