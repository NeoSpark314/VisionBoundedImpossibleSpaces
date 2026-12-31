import {
  createSpaceSession,
  type PlayAreaCapabilities,
  type SpaceSession,
  type StartAnchor,
  type Tile,
  type VisibleWorld,
} from "@vision-spaces/engine";
import type { Cardinal, WallMountAnchor } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import { GATE_PASSABLE, gateKey } from "../generators/walls/passageGate.js";
import {
  DELVER_LORE_PLATES,
  selectLorePlateIndex,
  type LoreConcept,
  type LoreContextTag,
} from "../generators/core/delverLore.js";
import { InteractionRoom, type AuthoredFixture } from "./interactionRoom.js";
import { TestCourse } from "./testCourse.js";
import {
  clampCeilingHeight,
  DEFAULT_CEILING_HEIGHT,
  gridToWorld,
  type DungeonMode,
  type GridTransform,
  type PlayAreaFit,
} from "../core/types.js";

/** Liquid on one tile's stone, already cut to shape, so a return visit only copies it back. */
export interface SavedLiquidMark {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly uv: Float32Array;
  /** Pose of the tile. Its place in the room is part of the visit. */
  readonly origin: readonly [number, number, number];
  readonly turn: readonly [number, number, number, number];
  readonly shape: number;
  /** Height over width, which keeps the bead of a run round. */
  readonly aspect: number;
  readonly variant: number;
  readonly born: number;
  readonly spread: number;
}

/** A loose item left on another spot than planned, with its world pose. */
export interface LeftItem {
  readonly id: string;
  readonly propId: string;
  readonly variantSeed: number;
  readonly originNode: number;
  readonly urn?: WallMountAnchor["urn"];
  readonly position: readonly [number, number, number];
  readonly quaternion: readonly [number, number, number, number];
}

/** Mutable per-virtualNodeId gameplay state (extension point for doors, levers, caches, loot). */
export interface NodeGameplayState {
  visited: boolean;
  discoveredAtMs: number | null;
  /** Instance IDs of collected coins/keys/relics on this tile. */
  collectedIds: Record<string, boolean>;
  /** Instance IDs of shattered vases/vials/crates/burned cobwebs on this tile. */
  brokenIds: Record<string, boolean>;
  /** Instance IDs of items moved from their planned place on this tile. */
  takenIds: Record<string, boolean>;
  /** Moved items lying on this tile while it is out of sight. */
  leftItems: LeftItem[];
  /** Instance IDs of opened chests/doors/alcove shutters on this tile. */
  openedIds: Record<string, boolean>;
  /** Instance IDs of pulled levers/chains/pressed bricks on this tile. */
  triggeredIds: Record<string, boolean>;
  /** Persistent floor/wall liquid splats from shattered potions on this visit. */
  splats: SavedLiquidMark[];
  flags: Record<string, boolean>;
}

/** A barred gate on the edge between two passage tiles of the main path. */
export interface PassageGate {
  /** Tile before the gate, with the push stone on one of its walls. */
  readonly stoneNode: number;
  /** Tile the gate stands on, just past the edge. */
  readonly gateNode: number;
  /** Open face of `gateNode` that the gate closes. */
  readonly side: Cardinal;
}

/** Number of strata in a standard expedition before ascending home from the Final Vault. */
export const EXPEDITION_FLOORS = 3;

/**
 * High-level dungeon coordinator wrapping `@vision-spaces/engine`.
 * Streams valid corridors, rooms, and spurs ahead of the player while keeping
 * all mathematical guarantees strictly inside `@vision-spaces/engine`.
 */
export class DungeonDirector {
  readonly fit: PlayAreaFit;
  readonly transform: GridTransform;
  readonly session: SpaceSession;
  readonly worldSeed: number;
  /** 1-indexed floor depth (`1..EXPEDITION_FLOORS`) incremented on each Mid-Dungeon Quarry Cableway ride. */
  readonly depth: number;
  onTreasure?: (kind: "gold" | "gems") => void;
  readonly wallProgress = new Map<string, number>();
  /** Balcony doors currently animating shut via counterweight release (cancelled if player re-grabs). */
  readonly autoClosingDoors = new Set<string>();
  readonly startNodeId: number;
  readonly startTile: Tile;

  private readonly nodeStates = new Map<number, NodeGameplayState>();
  private readonly blockedEdges = new Set<string>();
  private gates = new Map<number, PassageGate>();
  private gatesVersion = -1;
  private readonly usedLoreIndices: Set<number>;
  private readonly recentLoreConcepts: LoreConcept[];
  private readonly nodeLoreIndices = new Map<number, number>();
  private roomsInserted = 0;
  private lastRoomBackboneIdx = 0;
  private finalLiftNodeId: number | null = null;
  private depthBrakeCache: { nodeId: number; cardinal: Cardinal } | null | undefined;
  private visCacheKey = "";
  private visCacheVal: VisibleWorld | null = null;

  readonly mode: DungeonMode;
  readonly lab?: InteractionRoom;
  readonly course?: TestCourse;
  readonly fixture?: AuthoredFixture;

  get liftRoom() {
    return this.session.getRooms().find(r => r.role === "start" &&
      r.width === 2 && r.height === 2 && r.nodeIds.includes(this.startNodeId));
  }

  /** Mid-dungeon 2x2 Depth Lift Chamber at the end of the current floor (if spawned). */
  get depthLiftRoom() {
    return this.session.getRooms().find(r => r.role === "final" && r.width === 2 && r.height === 2);
  }

  /** Membership follows virtual visits, so reusing a physical tile never reopens the shaft. */
  isLanding(id: number): boolean {
    return !this.fixture && (id === this.startNodeId ||
      !!this.liftRoom?.nodeIds.includes(id));
  }

  /** True on the final stratum of the expedition (Floor 3 — Deep Vault & Surface Return Lift). */
  get isFinalFloor(): boolean {
    return this.depth >= EXPEDITION_FLOORS;
  }

  /** True when `id` belongs to the floor's outgoing Lift Chamber (Depth Cableway on Floors 1-2, Surface Return Vault on Floor 3). */
  isDepthLift(id: number): boolean {
    if (this.fixture) return false;
    const room = this.depthLiftRoom;
    if (room) return room.nodeIds.includes(id);
    return this.finalLiftNodeId !== null && id === this.finalLiftNodeId;
  }

  /** True when `id` is inside the Floor 3 Final Vault & Surface Return Chamber. */
  isReturnLift(id: number): boolean {
    return this.isFinalFloor && this.isDepthLift(id);
  }

  /**
   * Deterministically allocate a quarry delver slate index for `nodeId` on this floor,
   * avoiding repeats across the entire multi-floor expedition while staying frozen on backtracking.
   */
  allocateLoreIndex(nodeId: number, preferredTag: LoreContextTag, seed: number): number {
    const existing = this.nodeLoreIndices.get(nodeId);
    if (existing !== undefined) return existing;
    const avoid = new Set(this.recentLoreConcepts.slice(-2));
    const picked = selectLorePlateIndex(seed, this.depth, preferredTag, this.usedLoreIndices, avoid);
    this.nodeLoreIndices.set(nodeId, picked);
    this.usedLoreIndices.add(picked);
    const entry = DELVER_LORE_PLATES[picked];
    if (entry) this.recentLoreConcepts.push(entry.concept);
    return picked;
  }

  /** Deterministic closed wall face inside the Depth Lift Chamber hosting the forged-iron brake lever. */
  getDepthLiftBrakePlacement(): { readonly nodeId: number; readonly cardinal: Cardinal } | null {
    if (this.fixture) return null;
    if (this.depthBrakeCache !== undefined) return this.depthBrakeCache;
    const room = this.depthLiftRoom;
    const nodeIds = room ? room.nodeIds : this.finalLiftNodeId !== null ? [this.finalLiftNodeId] : [];
    if (nodeIds.length === 0) return null;

    const doorId = room ? room.doorNodeIds[0]! : this.finalLiftNodeId!;
    const nodes = this.session.getNodes();
    const doorTile = nodes[doorId]!.tile;
    const outsideNbr = this.session.getNeighbors(doorId).find((nid) => !nodeIds.includes(nid));
    const entryDir: Cardinal | null = outsideNbr !== undefined
      ? (() => {
          const nt = nodes[outsideNbr]!.tile;
          const dx = doorTile[0] - nt[0];
          const dy = doorTile[1] - nt[1];
          return dy === 1 ? "N" : dy === -1 ? "S" : dx === 1 ? "E" : "W";
        })()
      : null;

    // Prefer a closed wall straight ahead of the entry doorway (opposite entry wall) so the
    // iron brake lever greets the player immediately on stepping onto the oak lift deck!
    let best: { nodeId: number; cardinal: Cardinal; score: number } | null = null;
    for (const nid of nodeIds) {
      const vis = this.getVisibleWorld(nid);
      const cell = vis.cells.find((c) => c.virtualNodeId === nid);
      if (!cell) continue;
      const distFromDoor = Math.abs(cell.tile[0] - doorTile[0]) + Math.abs(cell.tile[1] - doorTile[1]);
      for (const dir of ["N", "E", "S", "W"] as const) {
        if (!cell.walls[dir]) continue;
        let score = distFromDoor * 10;
        if (entryDir && dir === entryDir) score += 25;
        if (!best || score > best.score) best = { nodeId: nid, cardinal: dir, score };
      }
    }
    this.depthBrakeCache = best ? { nodeId: best.nodeId, cardinal: best.cardinal } : null;
    return this.depthBrakeCache;
  }

  /** World-space footprint of the current floor's Depth Lift Chamber (2x2 or 1x1). */
  getDepthLiftFootprint() {
    if (this.fixture) return null;
    const tf = this.transform;
    const room = this.depthLiftRoom;
    const nodes = this.session.getNodes();
    if (room) {
      const doorNodeId = room.doorNodeIds[0]!;
      const tile = [room.origin[0] + 0.5, room.origin[1] + 0.5] as const;
      return {
        origin: room.origin,
        span: 2 * tf.tileSize,
        center: gridToWorld(tile, tf),
        wide: true,
        avoidDoorTile: nodes[doorNodeId]?.tile,
      };
    }
    if (this.finalLiftNodeId !== null && nodes[this.finalLiftNodeId]) {
      const liftTile = nodes[this.finalLiftNodeId]!.tile;
      const prevNbr = this.session.getNeighbors(this.finalLiftNodeId)[0];
      return {
        origin: liftTile,
        span: tf.tileSize,
        center: gridToWorld(liftTile, tf),
        wide: false,
        avoidDoorTile: prevNbr !== undefined ? nodes[prevNbr]?.tile : undefined,
      };
    }
    return null;
  }

  /** Create the next deeper dungeon floor anchored to the exact physical Depth Lift footprint & player tile. */
  createNextFloor(playerNodeId: number): DungeonDirector {
    const nodes = this.session.getNodes();
    const playerTile = nodes[playerNodeId]?.tile ?? this.startTile;
    const fp = this.getDepthLiftFootprint();
    const anchor: StartAnchor | undefined = fp
      ? { origin: fp.origin, startTile: playerTile, avoidDoorTile: fp.avoidDoorTile }
      : { origin: playerTile, startTile: playerTile };
    return new DungeonDirector(this.fit, this.worldSeed + 997, "dungeon", {
      depth: this.depth + 1,
      anchor,
      usedLoreIndices: this.usedLoreIndices,
      recentLoreConcepts: this.recentLoreConcepts,
    });
  }

  constructor(
    fit: PlayAreaFit,
    seed = 42,
    requestedMode: DungeonMode | boolean = "dungeon",
    opts?: {
      readonly fixed?: AuthoredFixture & { load(session: SpaceSession): void };
      readonly depth?: number;
      readonly anchor?: StartAnchor;
      readonly usedLoreIndices?: Set<number>;
      readonly recentLoreConcepts?: LoreConcept[];
    }
  ) {
    this.fit = fit;
    this.worldSeed = seed;
    this.depth = Math.max(1, opts?.depth ?? 1);
    this.usedLoreIndices = opts?.usedLoreIndices ?? new Set<number>();
    this.recentLoreConcepts = opts?.recentLoreConcepts ?? [];
    this.transform = {
      width: fit.mask.width,
      height: fit.mask.height,
      tileSize: fit.tileSize,
      ceilingHeight: clampCeilingHeight(fit.ceilingHeight ?? DEFAULT_CEILING_HEIGHT),
      originOffsetX: fit.originOffsetX,
      originOffsetZ: fit.originOffsetZ,
      rotationYaw: fit.rotationYaw,
    };

    const capsProbe = createSpaceSession({
      playArea: fit.mask,
      maxWinding: 4,
      straightness: 0.2,
      revisitAvoidance: 18,
      seed,
    });
    // Automatically fall back to unbounded winding only on grids where W_max=4 is impossible (e.g. G_4)
    const useCap = capsProbe.capabilities.boundedWindingSccSize !== null ? 4 : null;
    this.session =
      useCap === 4
        ? capsProbe
        : createSpaceSession({
            playArea: fit.mask,
            maxWinding: null,
            straightness: 0.2,
            revisitAvoidance: 18,
            seed,
          });

    const targetMode: DungeonMode =
      requestedMode === true ? "lab" : requestedMode === false ? "dungeon" : requestedMode;

    if (opts?.fixed) {
      this.fixture = opts.fixed;
      this.mode = opts.fixed.mode;
      opts.fixed.load(this.session);
      this.startNodeId = this.session.getTimeline()[0]!;
      this.startTile = this.session.getNodes()[this.startNodeId]!.tile;
      this.markVisited(this.startNodeId);
      return;
    }
    if (targetMode === "lab") {
      this.lab = InteractionRoom.fit(fit.mask);
      if (this.lab) {
        this.fixture = this.lab;
        this.mode = "lab";
        this.session.loadFixedRoom(this.lab.origin, this.lab, this.lab.start);
        this.startNodeId = this.session.getTimeline()[0]!;
        this.startTile = this.lab.start;
        this.markVisited(this.startNodeId);
        return;
      }
    } else if (targetMode === "course") {
      this.course = TestCourse.fit(fit.mask);
      if (this.course) {
        this.fixture = this.course;
        this.mode = "course";
        this.session.loadFixedWalk(this.course.walk);
        this.startNodeId = this.session.getTimeline()[0]!;
        this.startTile = this.course.start;
        this.markVisited(this.startNodeId);
        return;
      }
    }
    this.mode = "dungeon";

    // Prefer starting inside a 1-exit 2x2 start chamber (anchored to exact physical footprint on Floor 2+)
    const anchor = opts?.anchor;
    const has22 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 2 && r.height === 2
    );
    if (has22 && this.session.startInRoom({ width: 2, height: 2 }, !anchor, anchor)) {
      // Started cleanly inside 2x2 lift chamber
    } else {
      this.session.startCorridor(undefined, !anchor, anchor);
    }

    // Stream an initial stretch of corridors + optional room + dead-end alcoves/spurs
    this.session.advanceFrontier(18);
    if (has22) {
      if (this.session.requestPassThroughRoom({ width: 2, height: 2 })) {
        this.roomsInserted++;
        this.lastRoomBackboneIdx = this.session.getTimeline().length;
      }
      this.session.advanceFrontier(12);
    }
    this.session.attachDeadEndSpurs(4, 4, 2);

    const tl = this.session.getTimeline();
    this.startNodeId = tl[0] ?? 0;
    const nodes = this.session.getNodes();
    this.startTile = nodes.length > 0 ? nodes[this.startNodeId]!.tile : [0, 0];
    this.markVisited(this.startNodeId);
  }

  resetFixture(): void {
    if (!this.fixture) return;
    this.wallProgress.clear();
    this.autoClosingDoors.clear();
    this.nodeStates.clear();
    this.markVisited(this.startNodeId);
  }

  resetLab(): void {
    this.resetFixture();
  }

  get capabilities(): PlayAreaCapabilities {
    return this.session.capabilities;
  }

  getVisibleWorld(activeNodeId: number): VisibleWorld {
    const key = `${activeNodeId}:${this.session.getGraphVersion()}`;
    if (this.visCacheVal && this.visCacheKey === key) {
      return this.visCacheVal;
    }
    const vis = this.session.getVisibleWorld(activeNodeId);
    this.visCacheKey = key;
    this.visCacheVal = vis;
    return vis;
  }

  getNodeState(nodeId: number): NodeGameplayState {
    let st = this.nodeStates.get(nodeId);
    if (!st) {
      st = {
        visited: false,
        discoveredAtMs: null,
        collectedIds: {},
        brokenIds: {},
        takenIds: {},
        leftItems: [],
        openedIds: {},
        triggeredIds: {},
        splats: [],
        flags: {},
      };
      this.nodeStates.set(nodeId, st);
    }
    return st;
  }

  markVisited(nodeId: number): void {
    const st = this.getNodeState(nodeId);
    if (!st.visited) {
      // Whoever arrives behind a gate without its stone must still be able to walk back.
      const gate = this.gateBetween(nodeId);
      if (gate?.gateNode === nodeId && !this.wallProgress.get(gateKey(gate.stoneNode))) {
        this.wallProgress.set(gateKey(gate.stoneNode), 1);
        this.wallProgress.set(`push_stone:${gate.stoneNode}`, 1);
      }
      st.visited = true;
      st.discoveredAtMs = performance.now();
    }
  }

  /**
   * The barred gate that `nodeId` belongs to, as its stone tile or as its gate tile.
   * Gates stand about every 10 to 16 steps on straight passages of the main path. The choice depends only
   * on tiles up to one step ahead, so it never changes near the player.
   */
  gateBetween(nodeId: number): PassageGate | undefined {
    const version = this.session.getGraphVersion();
    if (version !== this.gatesVersion) {
      this.gatesVersion = version;
      this.gates = this.planGates();
    }
    return this.gates.get(nodeId);
  }

  private planGates() {
    const gates = new Map<number, PassageGate>();
    const nodes = this.session.getNodes(), path = this.session.getTimeline();
    const add = (stoneNode: number, gateNode: number) => {
      const [ax, ay] = nodes[stoneNode]!.tile, [bx, by] = nodes[gateNode]!.tile;
      const side = ay > by ? "N" : ay < by ? "S" : ax > bx ? "E" : "W";
      const gate = { stoneNode, gateNode, side } as const;
      gates.set(stoneNode, gate);
      gates.set(gateNode, gate);
    };
    if (this.fixture) {
      const at = this.fixture.gateNode;
      if (at !== undefined) add(path[at - 1]!, path[at]!);
      return gates;
    }
    let last = -2;
    for (let i = 4; i + 1 < path.length; i++) {
      const [before, at, after] = [nodes[path[i - 1]!]!, nodes[path[i]!]!, nodes[path[i + 1]!]!];
      const straight = after.tile[0] - at.tile[0] === at.tile[0] - before.tile[0]
        && after.tile[1] - at.tile[1] === at.tile[1] - before.tile[1];
      if (i - last < 10 || !straight || before.kind !== "corridor" || at.kind !== "corridor" || after.kind !== "corridor"
        || this.isLanding(before.id) || this.session.getNeighbors(at.id).length !== 2
        || this.session.getNeighbors(before.id).length > 3) continue;
      if (hashInt(this.worldSeed, at.id, 407) > 0.25 && i - last < 16) continue;
      add(before.id, at.id);
      last = i;
    }
    return gates;
  }

  private isGateClosed(u: number, v: number) {
    const gate = this.gateBetween(u);
    return gate !== undefined && gate === this.gateBetween(v) &&
      (this.wallProgress.get(gateKey(gate.stoneNode)) ?? 0) < GATE_PASSABLE;
  }

  /** Extension hook for doors whose state lives outside `wallProgress`. */
  setEdgeBlocked(u: number, v: number, blocked: boolean): void {
    const key = `${Math.min(u, v)}:${Math.max(u, v)}`;
    if (blocked) this.blockedEdges.add(key);
    else this.blockedEdges.delete(key);
  }

  isEdgeBlocked(u: number, v: number): boolean {
    return this.isGateClosed(u, v) || this.blockedEdges.has(`${Math.min(u, v)}:${Math.max(u, v)}`);
  }

  /**
   * Ensure the dungeon always has plenty of generated corridor/rooms ahead of `activeNodeId`
   * so exploration feels genuinely infinite with zero hitches.
   */
  ensureFrontierAhead(activeNodeId: number): void {
    if (this.fixture) return;
    const nodes = this.session.getNodes();
    const cur = nodes[activeNodeId];
    if (!cur || cur.backboneIndex === null) return;

    const prevBbLen = this.session.getBackboneLength();
    if (this.depthLiftRoom || this.finalLiftNodeId !== null) return;
    if (prevBbLen - cur.backboneIndex > 12) return;

    // Keep each stratum punchy (~24-26 backbone steps) so a full 3-floor expedition flows smoothly
    // through two Quarry Cableway rides into the Floor 3 Deep Vault & Surface Return Lift.
    const floorTargetSteps = this.depth === 1 ? 24 : 26;
    if (cur.backboneIndex >= floorTargetSteps) {
      if (this.steerToFinalRoom()) return;
    }

    this.session.advanceFrontier(12);
    const has22 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 2 && r.height === 2
    );
    const currentTimelineLen = this.session.getTimeline().length;
    if (has22 && currentTimelineLen - this.lastRoomBackboneIdx >= 16) {
      const want33 =
        this.roomsInserted % 2 === 1 &&
        this.session.capabilities.supportedRoomSizes.some((r) => r.width === 3 && r.height === 3);
      const sz = want33 ? { width: 3, height: 3 } : { width: 2, height: 2 };
      if (this.session.requestPassThroughRoom(sz)) {
        this.roomsInserted++;
        this.lastRoomBackboneIdx = this.session.getTimeline().length;
      }
      this.session.advanceFrontier(8);
    }
    // Only graft spurs onto newly streamed future tiles (strictly outside player's V_box!)
    this.session.attachDeadEndSpurs(3, 4, 2, Math.max(2, prevBbLen - 2));
  }

  /** Steer into a verified 1-exit Depth Lift Chamber (2x2 when supported, 1x1 corridor lift fallback). */
  steerToFinalRoom(): { stepsTaken: number; roomNodeId: number } | null {
    if (this.depthLiftRoom) {
      return { stepsTaken: 0, roomNodeId: this.depthLiftRoom.doorNodeIds[0]! };
    }
    if (this.finalLiftNodeId !== null) {
      return { stepsTaken: 0, roomNodeId: this.finalLiftNodeId };
    }
    const has22 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 2 && r.height === 2
    );
    if (has22) {
      const res = this.session.steerToFinalRoom({ width: 2, height: 2 });
      if (!res) return null;
      this.depthBrakeCache = undefined;
      const tl = this.session.getTimeline();
      return { stepsTaken: res.stepsTaken, roomNodeId: tl[tl.length - 1] ?? res.room.doorNodeIds[0]! };
    }
    // Corridor-only play areas: designate the frontier tip tile as a 1x1 Depth Lift alcove
    const tl = this.session.getTimeline();
    const tip = tl[tl.length - 1];
    if (tip === undefined || tip === this.startNodeId) return null;
    this.finalLiftNodeId = tip;
    this.depthBrakeCache = undefined;
    return { stepsTaken: 0, roomNodeId: tip };
  }

  /** Debug jump helper: advance `delta` timeline steps forward (streaming if needed). */
  findForwardStepNode(fromNodeId: number, delta: number): number {
    const tl = this.session.getTimeline();
    const curIdx = tl.indexOf(fromNodeId);
    const baseIdx = curIdx >= 0 ? curIdx : 0;
    const targetIdx = baseIdx + delta;
    if (targetIdx >= tl.length - 6) {
      const prevBbLen = this.session.getBackboneLength();
      this.session.advanceFrontier(targetIdx - tl.length + 14);
      this.session.attachDeadEndSpurs(3, 4, 2, Math.max(2, prevBbLen - 2));
    }
    const updatedTl = this.session.getTimeline();
    const clamped = Math.max(0, Math.min(updatedTl.length - 1, targetIdx));
    const nid = updatedTl[clamped]!;
    this.markVisited(nid);
    return nid;
  }

  /** Debug jump helper: find the next pass-through or final chamber ahead of `fromNodeId`. */
  findNextRoomNode(fromNodeId: number): number | null {
    const nodes = this.session.getNodes();
    const curRoom = nodes[fromNodeId]?.roomId ?? null;
    const rooms = this.session.getRooms();
    for (const r of rooms) {
      if (r.id !== curRoom && r.nodeIds.length > 0 && (curRoom === null || r.id > curRoom)) {
        const target = r.doorNodeIds[0] ?? r.nodeIds[0]!;
        this.markVisited(target);
        return target;
      }
    }
    // Try inserting a fresh pass-through room on demand if none lies ahead
    const has22 = this.session.capabilities.supportedRoomSizes.some((s) => s.width === 2 && s.height === 2);
    if (has22 && this.session.requestPassThroughRoom({ width: 2, height: 2 })) {
      this.roomsInserted++;
      this.session.advanceFrontier(8);
      const added = this.session.getRooms()[this.session.getRooms().length - 1]!;
      const target = added.doorNodeIds[0] ?? added.nodeIds[0]!;
      this.markVisited(target);
      return target;
    }
    return null;
  }

  /** Debug jump helper: find the nearest grafted dead-end spur junction node. */
  findNearestSpurNode(fromNodeId: number): number | null {
    const nodes = this.session.getNodes();
    let best: number | null = null;
    let bestDist = Infinity;
    for (const n of nodes) {
      if (n.kind !== "spur") continue;
      // Jump to the corridor junction or spur entrance so the player sees the spur archway
      const d = Math.abs(n.id - fromNodeId);
      if (d < bestDist) {
        bestDist = d;
        best = n.id;
      }
    }
    if (best !== null) {
      // Return parent corridor node if connected so player faces right into the spur
      const parentCorridor = this.session.getNeighbors(best).find((nid) => nodes[nid]!.kind === "corridor");
      const target = parentCorridor ?? best;
      this.markVisited(target);
      return target;
    }
    return null;
  }

  getVisitedCount(): number {
    let c = 0;
    for (const s of this.nodeStates.values()) if (s.visited) c++;
    return c;
  }
}
