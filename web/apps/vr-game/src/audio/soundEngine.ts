import { AudioMixer, type SoundVec3 } from "./mixer.js";
import type { AcousticMaterial } from "./materials.js";
import { Scrape, type TravelKind } from "./effects/scrape.js";
import { TraceSounds, type ElectricArcCue } from "./effects/traceSounds.js";
import { Contacts, type ChainSoundMode, type ImpactOptions } from "./effects/contacts.js";
import { InterfaceSounds } from "./effects/interfaceSounds.js";
import { GateChain } from "./effects/gateChain.js";
import { LiftSounds } from "./effects/liftSounds.js";
import { ItemSounds } from "./effects/itemSounds.js";
import { DungeonAmbience } from "./ambience/dungeonAmbience.js";

export type { AcousticMaterial } from "./materials.js";
export type { ChainSoundMode, ImpactOptions } from "./effects/contacts.js";
export type { ElectricArcCue } from "./effects/traceSounds.js";

function createLiveContext(): AudioContext | undefined {
  const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Audio && new Audio();
}

/** Gameplay cues are silent until the first user gesture unlocks the mixer. */
export class SoundEngine {
  private ctx: AudioContext | OfflineAudioContext | null = null;
  private mixer?: AudioMixer;
  private lastBreakTime = -Infinity;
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
      const ctx = externalCtx ?? createLiveContext();
      if (!ctx) return;
      const mixer = new AudioMixer(ctx);
      this.lastBreakTime = -Infinity;
      const chain = new GateChain(mixer);
      this.scrape = new Scrape(mixer, chain);
      this.traceSounds = new TraceSounds(mixer);
      this.contacts = new Contacts(mixer);
      this.interfaceSounds = new InterfaceSounds(mixer);
      this.liftSounds = new LiftSounds(mixer, chain.links);
      this.itemSounds = new ItemSounds(mixer);
      this.dungeonAmbience = new DungeonAmbience(mixer, chain.links[3]!);
      this.mixer = mixer;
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
    this.dungeonAmbience?.listen(headPos);
  }

  /** Set subterranean stone-chamber reverb send level (0 in lobby, ~0.22 in dungeon). */
  setReverbLevel(level: number): void {
    this.mixer?.setReverbLevel(level);
  }

  startTravel(pos: SoundVec3, kind: TravelKind = "gate") {
    return this.scrape?.startTravel(pos, kind);
  }

  startScrape(pitch?: number) {
    return this.scrape?.start(pitch);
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

  playLatch(weight: number, pos?: SoundVec3): void {
    this.contacts?.playLatch(weight, pos);
  }

  playSlam(weight: number, pos?: SoundVec3): void {
    if (this.contacts?.playSlam(weight, pos)) this.dungeonAmbience?.afterDrop(weight);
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

  /** The waterwheel far out in the cistern starts to turn. */
  playGreatWheel(): void {
    this.liftSounds?.playGreatWheel();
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

  playStoneBreak(intensity = 1, pos?: SoundVec3): void {
    if (!this.ctx || this.ctx.currentTime - this.lastBreakTime < 0.075) return;
    this.lastBreakTime = this.ctx.currentTime;
    this.playImpact("stone", intensity >= 1 ? "hollow" : "stone", 0.48 + 0.48 * intensity, { pos, massA: 4 });
    this.itemSounds?.playStoneBreak(intensity, pos);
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
