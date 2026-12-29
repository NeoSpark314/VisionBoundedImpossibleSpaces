import {
  createSpaceSession,
  type PlayAreaCapabilities,
  type SpaceSession,
  type Tile,
  type VisibleWorld,
} from "@vision-spaces/engine";
import { InteractionRoom, type AuthoredFixture } from "./interactionRoom.js";
import { TestCourse } from "./testCourse.js";
import {
  clampCeilingHeight,
  DEFAULT_CEILING_HEIGHT,
  type DungeonMode,
  type GridTransform,
  type PlayAreaFit,
} from "../core/types.js";

export interface SavedPotionSplat {
  readonly localPos: readonly [number, number, number];
  readonly localNormal: readonly [number, number, number];
  readonly variant: number;
  readonly yaw: number;
  readonly scale: number;
}

/** Mutable per-virtualNodeId gameplay state (extension point for doors, levers, caches, loot). */
export interface NodeGameplayState {
  visited: boolean;
  discoveredAtMs: number | null;
  /** Instance IDs of collected coins/keys/relics on this tile. */
  collectedIds: Record<string, boolean>;
  /** Instance IDs of shattered vases/vials/crates/burned cobwebs on this tile. */
  brokenIds: Record<string, boolean>;
  /** Instance IDs of opened chests/doors/alcove shutters on this tile. */
  openedIds: Record<string, boolean>;
  /** Instance IDs of pulled levers/chains/pressed bricks on this tile. */
  triggeredIds: Record<string, boolean>;
  /** Persistent floor/wall liquid splats from shattered potions on this visit. */
  splats: SavedPotionSplat[];
  flags: Record<string, boolean>;
}

/**
 * High-level dungeon coordinator wrapping `@vision-spaces/engine`.
 * Streams infinite valid corridors, rooms, and spurs ahead of the player while keeping
 * all mathematical guarantees strictly inside `@vision-spaces/engine`.
 */
export class DungeonDirector {
  readonly fit: PlayAreaFit;
  readonly transform: GridTransform;
  readonly session: SpaceSession;
  readonly worldSeed: number;
  onTreasure?: (kind: "gold" | "gems") => void;
  readonly wallProgress = new Map<string, number>();
  readonly startNodeId: number;
  readonly startTile: Tile;

  private readonly nodeStates = new Map<number, NodeGameplayState>();
  private readonly blockedEdges = new Set<string>();
  private roomsInserted = 0;
  private lastRoomBackboneIdx = 0;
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

  /** Membership follows virtual visits, so reusing a physical tile never reopens the shaft. */
  isLanding(id: number): boolean {
    return !this.fixture && (id === this.startNodeId ||
      !!this.liftRoom?.nodeIds.includes(id));
  }

  constructor(fit: PlayAreaFit, seed = 42, requestedMode: DungeonMode | boolean = "dungeon") {
    this.fit = fit;
    this.worldSeed = seed;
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

    // Prefer starting inside a 1-exit 2x2 start chamber anchored at grid origin (0, 0)
    const has22 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 2 && r.height === 2
    );
    if (has22) {
      this.session.startInRoom({ width: 2, height: 2 }, true);
    } else {
      this.session.startCorridor(undefined, true);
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
      st.visited = true;
      st.discoveredAtMs = performance.now();
    }
  }

  /** Extension hook for locked doors / barred gates (future Milestone 2). */
  setEdgeBlocked(u: number, v: number, blocked: boolean): void {
    const key = `${Math.min(u, v)}:${Math.max(u, v)}`;
    if (blocked) this.blockedEdges.add(key);
    else this.blockedEdges.delete(key);
  }

  isEdgeBlocked(u: number, v: number): boolean {
    return this.blockedEdges.has(`${Math.min(u, v)}:${Math.max(u, v)}`);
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
    if (prevBbLen - cur.backboneIndex > 12) return;

    this.session.advanceFrontier(14);
    const has22 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 2 && r.height === 2
    );
    const currentTimelineLen = this.session.getTimeline().length;
    if (has22 && currentTimelineLen - this.lastRoomBackboneIdx >= 22) {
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

  /** Steer into a verified 1-exit final chamber on demand, returning its arrival nodeId. */
  steerToFinalRoom(): { stepsTaken: number; roomNodeId: number } | null {
    const has33 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 3 && r.height === 3
    );
    const sz = has33 ? { width: 3, height: 3 } : { width: 2, height: 2 };
    const res = this.session.steerToFinalRoom(sz);
    if (!res) return null;
    const tl = this.session.getTimeline();
    return { stepsTaken: res.stepsTaken, roomNodeId: tl[tl.length - 1] ?? res.room.doorNodeIds[0]! };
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
