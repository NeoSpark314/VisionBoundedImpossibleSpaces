import {
  createSpaceSession,
  type PlayAreaCapabilities,
  type SpaceSession,
  type Tile,
  type VisibleWorld,
} from "@vision-spaces/engine";
import { DEFAULT_CEILING_HEIGHT, type GridTransform, type PlayAreaFit } from "../core/types.js";

/** Mutable per-virtualNodeId gameplay state (extension point for doors, levers, loot). */
export interface NodeGameplayState {
  visited: boolean;
  discoveredAtMs: number | null;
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
  readonly startNodeId: number;
  readonly startTile: Tile;

  private readonly nodeStates = new Map<number, NodeGameplayState>();
  private readonly blockedEdges = new Set<string>();
  private roomsInserted = 0;

  constructor(fit: PlayAreaFit, seed = 42) {
    this.fit = fit;
    this.worldSeed = seed;
    this.transform = {
      width: fit.mask.width,
      height: fit.mask.height,
      tileSize: fit.tileSize,
      ceilingHeight: DEFAULT_CEILING_HEIGHT,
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

    // Prefer starting inside a 1-exit 2x2 start chamber (matches elevator arrival cleanly)
    const has22 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 2 && r.height === 2
    );
    if (has22) {
      this.session.startInRoom({ width: 2, height: 2 });
    } else {
      this.session.startCorridor();
    }

    // Stream an initial stretch of corridors + optional room + dead-end alcoves/spurs
    this.session.advanceFrontier(18);
    if (has22) {
      if (this.session.requestPassThroughRoom({ width: 2, height: 2 })) {
        this.roomsInserted++;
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

  get capabilities(): PlayAreaCapabilities {
    return this.session.capabilities;
  }

  getVisibleWorld(activeNodeId: number): VisibleWorld {
    return this.session.getVisibleWorld(activeNodeId);
  }

  getNodeState(nodeId: number): NodeGameplayState {
    let st = this.nodeStates.get(nodeId);
    if (!st) {
      st = { visited: false, discoveredAtMs: null, flags: {} };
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
    const nodes = this.session.getNodes();
    const cur = nodes[activeNodeId];
    if (!cur || cur.backboneIndex === null) return;

    const totalLen = this.session.getTimeline().length;
    if (totalLen - cur.backboneIndex > 12) return;

    this.session.advanceFrontier(14);
    const has22 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 2 && r.height === 2
    );
    if (has22 && this.roomsInserted < 12) {
      const want33 =
        this.roomsInserted % 2 === 1 &&
        this.session.capabilities.supportedRoomSizes.some((r) => r.width === 3 && r.height === 3);
      const sz = want33 ? { width: 3, height: 3 } : { width: 2, height: 2 };
      if (this.session.requestPassThroughRoom(sz)) {
        this.roomsInserted++;
      }
      this.session.advanceFrontier(8);
    }
    this.session.attachDeadEndSpurs(3, 4, 2);
  }

  /** Steer into a verified 1-exit final chamber on demand. */
  steerToFinalRoom(): { stepsTaken: number } | null {
    const has33 = this.session.capabilities.supportedRoomSizes.some(
      (r) => r.width === 3 && r.height === 3
    );
    const sz = has33 ? { width: 3, height: 3 } : { width: 2, height: 2 };
    const res = this.session.steerToFinalRoom(sz);
    return res ? { stepsTaken: res.stepsTaken } : null;
  }

  getVisitedCount(): number {
    let c = 0;
    for (const s of this.nodeStates.values()) if (s.visited) c++;
    return c;
  }
}
