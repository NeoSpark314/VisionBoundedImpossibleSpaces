import {
  areBoundarySignaturesSameRoom,
  computeBoundaryFingerprint,
  computeBoundarySignature,
  fitPlayAreaFromPolygon,
  fitPlayAreaManualGrid,
  normalizeYaw,
  type BoundarySignature,
} from "./playArea.js";
import {
  clampCeilingHeight,
  DEFAULT_CEILING_HEIGHT,
  DEFAULT_TILE_SIZE,
  MAX_TILE_SIZE,
  MIN_TILE_SIZE,
  type PlayAreaFit,
} from "./types.js";
import {
  NullXrAnchorService,
  type AnchorPose,
  type IXrAnchorService,
} from "../input/xrAnchorProvider.js";

export type PlaySpaceStorageTier =
  | "persistent_anchor"
  | "boundary_saved"
  | "boundary_auto"
  | "saved_dimensions"
  | "default";

export interface SavedRoomCalibration {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly ceilingHeight?: number;
  readonly originOffsetX: number;
  readonly originOffsetZ: number;
  readonly rotationYaw: number;
  readonly isManual: boolean;
  readonly signature?: BoundarySignature;
}

export interface PlaySpaceStorageData {
  readonly version: 1;
  readonly tileSize: number;
  readonly ceilingHeight: number;
  readonly manualWidth: number;
  readonly manualHeight: number;
  /** Tier 1: Most recent WebXR persistent anchor calibration (survives reboots & recentering). */
  readonly persistentAnchor: {
    readonly uuid: string;
    readonly width: number;
    readonly height: number;
    readonly tileSize: number;
    readonly ceilingHeight?: number;
  } | null;
  /** Tier 2: Per-room calibrations matched by continuous boundary polygon signature. */
  readonly boundaryProfiles: Record<string, SavedRoomCalibration>;
}

const STORAGE_KEY = "impossible_descent_playspace_v1";

function clampTileSize(v: number): number {
  return Math.round(Math.max(MIN_TILE_SIZE, Math.min(MAX_TILE_SIZE, v)) * 100) / 100;
}

function clampGridDim(v: number): number {
  return Math.max(3, Math.min(10, Math.round(v)));
}

export function defaultPlaySpaceStorage(): PlaySpaceStorageData {
  return {
    version: 1,
    tileSize: DEFAULT_TILE_SIZE,
    ceilingHeight: DEFAULT_CEILING_HEIGHT,
    manualWidth: 5,
    manualHeight: 5,
    persistentAnchor: null,
    boundaryProfiles: {},
  };
}

export function loadPlaySpaceStorage(storage?: Storage | null): PlaySpaceStorageData {
  const def = defaultPlaySpaceStorage();
  const store =
    storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
  if (!store) return def;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<PlaySpaceStorageData>;
    if (parsed.version !== 1) return def;
    return {
      version: 1,
      tileSize: typeof parsed.tileSize === "number" ? clampTileSize(parsed.tileSize) : def.tileSize,
      ceilingHeight:
        typeof parsed.ceilingHeight === "number"
          ? clampCeilingHeight(parsed.ceilingHeight)
          : def.ceilingHeight,
      manualWidth:
        typeof parsed.manualWidth === "number" ? clampGridDim(parsed.manualWidth) : def.manualWidth,
      manualHeight:
        typeof parsed.manualHeight === "number"
          ? clampGridDim(parsed.manualHeight)
          : def.manualHeight,
      persistentAnchor:
        parsed.persistentAnchor && parsed.persistentAnchor.tileSize >= MIN_TILE_SIZE && typeof parsed.persistentAnchor.uuid === "string"
          ? {
              uuid: parsed.persistentAnchor.uuid,
              width: clampGridDim(parsed.persistentAnchor.width),
              height: clampGridDim(parsed.persistentAnchor.height),
              tileSize: clampTileSize(parsed.persistentAnchor.tileSize),
              ceilingHeight:
                typeof parsed.persistentAnchor.ceilingHeight === "number"
                  ? clampCeilingHeight(parsed.persistentAnchor.ceilingHeight)
                  : undefined,
            }
          : null,
      boundaryProfiles:
        parsed.boundaryProfiles && typeof parsed.boundaryProfiles === "object"
          ? { ...parsed.boundaryProfiles }
          : {},
    };
  } catch {
    return def;
  }
}

export function savePlaySpaceStorage(data: PlaySpaceStorageData, storage?: Storage | null): void {
  const store =
    storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore restricted/full storage
  }
}

export function clearPlaySpaceStorage(storage?: Storage | null): void {
  const store =
    storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
  if (!store) return;
  try {
    store.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export interface MutablePlaySpaceState {
  width: number;
  height: number;
  tileSize: number;
  ceilingHeight: number;
  originOffsetX: number;
  originOffsetZ: number;
  rotationYaw: number;
  /** True when user explicitly switched to manual W×D or moved/rotated away from auto polygon. */
  isManual: boolean;
  /** Active room boundary polygon supplied by the runtime (real XR bounds or emulated room). */
  boundaryPolygon: [number, number][] | null;
  tier: PlaySpaceStorageTier;
}

/**
 * Unified VR-first Play-Space Manager & three-tier persistence engine.
 * Runs the exact same resolution chain whether backed by a real WebXR headset or
 * the Desktop VR Emulator:
 * 1. Tier 1 — WebXR Persistent Anchor (`IXrAnchorService`)
 * 2. Tier 2 — Room-Signature-Matched `localStorage` (same room restores pose & size)
 * 3. Oriented Boundary Auto-Fit (`fitPlayAreaFromPolygon`)
 * 4. Tier 3 — Saved manual dimensions centered at `(0, 0, 0)` when no boundary is provided
 */
export class PlaySpaceManager {
  private readonly storageBackend: Storage | null | undefined;
  private boundaryGeneration = 0;
  private anchorService: IXrAnchorService;
  private data: PlaySpaceStorageData;
  private state: MutablePlaySpaceState;
  private lastAnchorPose: AnchorPose | null = null;

  constructor(
    anchorService: IXrAnchorService = new NullXrAnchorService(),
    storageBackend?: Storage | null
  ) {
    this.anchorService = anchorService;
    this.storageBackend = storageBackend;
    this.data = loadPlaySpaceStorage(storageBackend);
    this.state = {
      width: this.data.manualWidth,
      height: this.data.manualHeight,
      tileSize: this.data.tileSize,
      ceilingHeight: this.data.ceilingHeight,
      originOffsetX: 0,
      originOffsetZ: 0,
      rotationYaw: 0,
      isManual: true,
      boundaryPolygon: null,
      tier: "default",
    };
  }

  setAnchorService(service: IXrAnchorService): void {
    this.boundaryGeneration++;
    this.anchorService = service;
    this.lastAnchorPose = null;
  }

  getState(): Readonly<MutablePlaySpaceState> {
    return this.state;
  }

  getStorageTierLabel(): string {
    switch (this.state.tier) {
      case "persistent_anchor":
        return "XR Persistent Anchor";
      case "boundary_saved":
        return "Saved Room Profile";
      case "boundary_auto":
        return "Room Boundary Auto-Fit";
      case "saved_dimensions":
        return "Saved Dimensions";
      default:
        return "Default Grid";
    }
  }

  /**
   * Initialize play space from the active runtime's tracking boundary polygon (if any)
   * using the unified 3-tier resolution chain:
   * Tier 1 (Persistent Anchor) -> Tier 2 (Saved Room Signature) ->
   * Oriented Boundary Auto-Fit -> Tier 3 (Saved Manual Dimensions centered at origin).
   */
  async initializeFromBoundary(polygon: [number, number][] | null): Promise<PlayAreaFit> {
    const generation = ++this.boundaryGeneration;
    this.state.boundaryPolygon = polygon && polygon.length >= 3 ? polygon : null;
    this.lastAnchorPose = null;

    // Tier 1: Try restoring a WebXR Persistent Anchor
    if (this.data.persistentAnchor && this.anchorService.isPersistentSupported()) {
      const ok = await this.anchorService.restorePersistentAnchor(this.data.persistentAnchor.uuid);
      if (generation !== this.boundaryGeneration) return this.buildCurrentFit();
      if (ok) {
        const pa = this.data.persistentAnchor;
        this.state.width = pa.width;
        this.state.height = pa.height;
        this.state.tileSize = pa.tileSize;
        this.state.ceilingHeight = clampCeilingHeight(pa.ceilingHeight ?? this.data.ceilingHeight);
        this.state.originOffsetX = 0;
        this.state.originOffsetZ = 0;
        this.state.rotationYaw = 0;
        this.state.isManual = true;
        this.state.tier = "persistent_anchor";
        return this.buildCurrentFit();
      }
    }

    // Tier 2: Room-signature-matched localStorage profile (restores exact alignment in same room)
    if (this.state.boundaryPolygon) {
      const saved = this.findMatchingBoundaryProfile(this.state.boundaryPolygon);
      if (saved && saved.tileSize >= MIN_TILE_SIZE) {
        this.state.width = saved.width;
        this.state.height = saved.height;
        this.state.tileSize = saved.tileSize;
        this.state.ceilingHeight = clampCeilingHeight(saved.ceilingHeight ?? this.data.ceilingHeight);
        this.state.originOffsetX = saved.originOffsetX;
        this.state.originOffsetZ = saved.originOffsetZ;
        this.state.rotationYaw = saved.rotationYaw;
        this.state.isManual = saved.isManual;
        this.state.tier = "boundary_saved";
        return this.buildCurrentFit();
      }

      // Fresh room boundary -> oriented auto-fit
      const fit = fitPlayAreaFromPolygon(this.state.boundaryPolygon, this.data.tileSize);
      this.state.width = fit.mask.width;
      this.state.height = fit.mask.height;
      this.state.tileSize = fit.tileSize;
      this.state.ceilingHeight = this.data.ceilingHeight;
      this.state.originOffsetX = fit.originOffsetX;
      this.state.originOffsetZ = fit.originOffsetZ;
      this.state.rotationYaw = fit.rotationYaw;
      this.state.isManual = false;
      this.state.tier = "boundary_auto";
      return { ...fit, ceilingHeight: this.state.ceilingHeight };
    }

    // Tier 3: local-floor without bounds -> use saved manual dimensions centered at (0, 0)
    this.state.width = this.data.manualWidth;
    this.state.height = this.data.manualHeight;
    this.state.tileSize = this.data.tileSize;
    this.state.ceilingHeight = this.data.ceilingHeight;
    this.state.originOffsetX = 0;
    this.state.originOffsetZ = 0;
    this.state.rotationYaw = 0;
    this.state.isManual = true;
    this.state.tier = "saved_dimensions";
    return this.buildCurrentFit();
  }

  /**
   * Apply a live WebXR tracked anchor pose update (called in Lobby when Tier 1 anchor refines).
   * Returns true if the play space moved/rotated meaningfully (> 8 mm or > 0.5 deg).
   */
  applyTrackedAnchorPose(pose: AnchorPose): boolean {
    if (this.state.tier !== "persistent_anchor") return false;
    const prev = this.lastAnchorPose;
    const dx = prev ? Math.abs(pose.x - prev.x) : Infinity;
    const dz = prev ? Math.abs(pose.z - prev.z) : Infinity;
    const dyaw = prev ? Math.abs(normalizeYaw(pose.yaw - prev.yaw)) : Infinity;
    if (dx < 0.008 && dz < 0.008 && dyaw < 0.009) return false;
    this.lastAnchorPose = pose;
    this.state.originOffsetX = pose.x;
    this.state.originOffsetZ = pose.z;
    this.state.rotationYaw = normalizeYaw(pose.yaw);
    return true;
  }

  /** Update `(originOffsetX, originOffsetZ, rotationYaw)` directly (from 3D Move/Rotate handles). */
  setPose(originOffsetX: number, originOffsetZ: number, rotationYaw: number): void {
    this.state.originOffsetX = originOffsetX;
    this.state.originOffsetZ = originOffsetZ;
    this.state.rotationYaw = normalizeYaw(rotationYaw);
    this.state.isManual = true;
  }

  /** Adjust grid tile count `W × D` cleanly (switches to crisp manual rectangle). */
  adjustGridSize(dWidth: number, dHeight: number): PlayAreaFit {
    this.state.width = clampGridDim(this.state.width + dWidth);
    this.state.height = clampGridDim(this.state.height + dHeight);
    this.state.isManual = true;
    return this.buildCurrentFit();
  }

  /** Adjust tile size (`50 cm .. 100 cm`). Preserves manual W×D or re-fits polygon if auto. */
  adjustTileSize(deltaMeters: number): PlayAreaFit {
    this.state.tileSize = clampTileSize(this.state.tileSize + deltaMeters);
    if (!this.state.isManual) {
      const fit = this.buildCurrentFit();
      this.state.width = fit.mask.width;
      this.state.height = fit.mask.height;
      this.state.originOffsetX = fit.originOffsetX;
      this.state.originOffsetZ = fit.originOffsetZ;
      this.state.rotationYaw = fit.rotationYaw;
      return fit;
    }
    return this.buildCurrentFit();
  }

  /** Smoothly set physical max ceiling height (1 cm precision, never below `minHeight`). */
  setCeilingHeight(heightMeters: number, minHeight?: number): number {
    this.state.ceilingHeight = clampCeilingHeight(heightMeters, minHeight);
    return this.state.ceilingHeight;
  }

  /** Step ceiling height from the Adjust panel (`±5 cm`, clamped cleanly above `minHeight`). */
  adjustCeilingHeight(deltaMeters: number, minHeight?: number): PlayAreaFit {
    this.state.ceilingHeight = clampCeilingHeight(this.state.ceilingHeight + deltaMeters, minHeight);
    return this.buildCurrentFit();
  }

  /** Quick 90-degree rotation convenience tap. */
  rotateQuarterTurn(): PlayAreaFit {
    this.state.rotationYaw = normalizeYaw(this.state.rotationYaw + Math.PI / 2);
    this.state.isManual = true;
    return this.buildCurrentFit();
  }

  /** Reset to automatic oriented boundary fit (or centered 5×5 default if no bounds exist). */
  autoFit(polygon?: [number, number][] | null): PlayAreaFit {
    this.boundaryGeneration++;
    if (polygon !== undefined) {
      this.state.boundaryPolygon = polygon && polygon.length >= 3 ? polygon : null;
    }
    this.anchorService.clearActiveAnchor();
    this.lastAnchorPose = null;

    if (this.state.boundaryPolygon) {
      const fit = fitPlayAreaFromPolygon(this.state.boundaryPolygon, this.state.tileSize);
      this.state.width = fit.mask.width;
      this.state.height = fit.mask.height;
      this.state.originOffsetX = fit.originOffsetX;
      this.state.originOffsetZ = fit.originOffsetZ;
      this.state.rotationYaw = fit.rotationYaw;
      this.state.isManual = false;
      this.state.tier = "boundary_auto";
      return fit;
    }

    this.state.width = 5;
    this.state.height = 5;
    this.state.originOffsetX = 0;
    this.state.originOffsetZ = 0;
    this.state.rotationYaw = 0;
    this.state.isManual = true;
    this.state.tier = "default";
    return this.buildCurrentFit();
  }

  /** Fallback helper when XR reports a tiny stationary boundary (dominantSccSize === 0). */
  fallbackToPlayableManualGrid(cols = 5, rows = 5): PlayAreaFit {
    this.state.width = clampGridDim(cols);
    this.state.height = clampGridDim(rows);
    this.state.originOffsetX = 0;
    this.state.originOffsetZ = 0;
    this.state.rotationYaw = 0;
    this.state.isManual = true;
    this.state.tier = "default";
    return this.buildCurrentFit();
  }

  /**
   * Persist current calibration across all applicable tiers:
   * - Tier 1: Creates a new WebXR Persistent Anchor (and deletes the previous handle)
   * - Tier 2: Saves room-signature-matched profile if `boundaryPolygon` exists
   * - Tier 3: Saves preferred tileSize & manual W×D
   */
  async persistCurrent(): Promise<PlaySpaceStorageTier> {
    const generation = this.boundaryGeneration;
    const cal: SavedRoomCalibration = {
      width: this.state.width,
      height: this.state.height,
      tileSize: this.state.tileSize,
      ceilingHeight: this.state.ceilingHeight,
      originOffsetX: this.state.originOffsetX,
      originOffsetZ: this.state.originOffsetZ,
      rotationYaw: this.state.rotationYaw,
      isManual: this.state.isManual,
    };

    const nextBoundaryProfiles = { ...this.data.boundaryProfiles };
    let nextPersistent = this.data.persistentAnchor;
    let resolvedTier: PlaySpaceStorageTier = "saved_dimensions";

    if (this.state.boundaryPolygon) {
      const sig = computeBoundarySignature(this.state.boundaryPolygon);
      const existingKey = this.findMatchingBoundaryProfileKey(this.state.boundaryPolygon);
      const fp = existingKey ?? computeBoundaryFingerprint(this.state.boundaryPolygon);
      nextBoundaryProfiles[fp] = { ...cal, signature: sig };
      resolvedTier = "boundary_saved";
    }

    if (this.anchorService.isPersistentSupported()) {
      const oldUuid = this.data.persistentAnchor?.uuid ?? null;
      const newUuid = await this.anchorService.createPersistentAnchor({
        x: this.state.originOffsetX,
        z: this.state.originOffsetZ,
        yaw: this.state.rotationYaw,
      });
      if (generation !== this.boundaryGeneration) return this.state.tier;
      if (newUuid) {
        if (oldUuid && oldUuid !== newUuid) {
          await this.anchorService.deletePersistentAnchor(oldUuid);
          if (generation !== this.boundaryGeneration) return this.state.tier;
        }
        nextPersistent = {
          uuid: newUuid,
          width: this.state.width,
          height: this.state.height,
          tileSize: this.state.tileSize,
          ceilingHeight: this.state.ceilingHeight,
        };
        this.lastAnchorPose = {
          x: this.state.originOffsetX,
          z: this.state.originOffsetZ,
          yaw: this.state.rotationYaw,
        };
        resolvedTier = "persistent_anchor";
      }
    }

    this.state.tier = resolvedTier;
    this.data = {
      version: 1,
      tileSize: this.state.tileSize,
      ceilingHeight: this.state.ceilingHeight,
      manualWidth: this.state.width,
      manualHeight: this.state.height,
      persistentAnchor: nextPersistent,
      boundaryProfiles: nextBoundaryProfiles,
    };
    savePlaySpaceStorage(this.data, this.storageBackend);
    return resolvedTier;
  }

  /** Debug action: wipe saved localStorage profiles and any headset persistent anchor. */
  async resetAllSaved(): Promise<PlayAreaFit> {
    const generation = ++this.boundaryGeneration;
    if (this.data.persistentAnchor?.uuid && this.anchorService.isPersistentSupported()) {
      await this.anchorService.deletePersistentAnchor(this.data.persistentAnchor.uuid);
      if (generation !== this.boundaryGeneration) return this.buildCurrentFit();
    }
    this.anchorService.clearActiveAnchor();
    clearPlaySpaceStorage(this.storageBackend);
    this.data = defaultPlaySpaceStorage();
    this.state.tileSize = this.data.tileSize;
    this.state.ceilingHeight = this.data.ceilingHeight;
    return this.autoFit();
  }

  buildCurrentFit(): PlayAreaFit {
    if (!this.state.isManual && this.state.boundaryPolygon) {
      return {
        ...fitPlayAreaFromPolygon(this.state.boundaryPolygon, this.state.tileSize),
        ceilingHeight: this.state.ceilingHeight,
      };
    }
    return {
      ...fitPlayAreaManualGrid(
        this.state.width,
        this.state.height,
        this.state.tileSize,
        this.state.originOffsetX,
        this.state.originOffsetZ,
        this.state.rotationYaw
      ),
      ceilingHeight: this.state.ceilingHeight,
    };
  }

  private findMatchingBoundaryProfileKey(
    poly: readonly (readonly [number, number])[]
  ): string | null {
    const exactFp = computeBoundaryFingerprint(poly);
    if (this.data.boundaryProfiles[exactFp]) return exactFp;

    const sig = computeBoundarySignature(poly);
    let bestKey: string | null = null;
    let bestScore = Infinity;
    for (const [key, profile] of Object.entries(this.data.boundaryProfiles)) {
      if (!profile.signature) continue;
      if (!areBoundarySignaturesSameRoom(sig, profile.signature)) continue;
      const score =
        Math.abs(sig.minDim - profile.signature.minDim) +
        Math.abs(sig.maxDim - profile.signature.maxDim) +
        Math.abs(sig.area - profile.signature.area) * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestKey = key;
      }
    }
    return bestKey;
  }

  private findMatchingBoundaryProfile(
    poly: readonly (readonly [number, number])[]
  ): SavedRoomCalibration | null {
    const key = this.findMatchingBoundaryProfileKey(poly);
    return key ? this.data.boundaryProfiles[key] ?? null : null;
  }
}
