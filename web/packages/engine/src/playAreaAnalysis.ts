import { buildAutomaton, nontrivialSccs, type AutomatonGraph } from "./automaton.js";
import {
  buildBoundedWindingPolicy,
  buildTiltedPolicy,
  type BoundedWindingPolicy,
  type SparseMarkovPolicy,
} from "./markov.js";
import {
  analyzeRooms,
  computeBoundedSteering,
  type BoundedSteeringTable,
  type RoomAnalysis,
} from "./rooms.js";
import type { PlayAreaCapabilities, RoomSize, WalkableMask } from "./types.js";

const CANDIDATE_ROOM_SIZES: readonly RoomSize[] = [
  { width: 2, height: 2 },
  { width: 2, height: 3 },
  { width: 3, height: 3 },
  { width: 4, height: 4 },
];

/**
 * Everything about a play area that does not depend on the seed: the automaton, its policies and the possible rooms.
 * This takes tens of milliseconds, so all sessions on the same (immutable) mask share it.
 */
export class PlayAreaAnalysis {
  private static readonly known = new WeakMap<WalkableMask, Map<string, PlayAreaAnalysis>>();

  static of(playArea: WalkableMask, maxWinding: number | null, straightness: number): PlayAreaAnalysis {
    let variants = this.known.get(playArea);
    if (!variants) this.known.set(playArea, variants = new Map());
    const key = `${maxWinding}:${straightness}`;
    let analysis = variants.get(key);
    if (!analysis) variants.set(key, analysis = new PlayAreaAnalysis(playArea, maxWinding, straightness));
    return analysis;
  }

  readonly graph: AutomatonGraph;
  readonly domScc: readonly number[];
  readonly basePolicy: SparseMarkovPolicy | null;
  readonly bwPolicy: BoundedWindingPolicy | null;
  readonly capabilities: PlayAreaCapabilities;
  private readonly sccs: readonly (readonly number[])[];
  private readonly analyses = new Map<string, { readonly passthrough: boolean; readonly rooms: RoomAnalysis }>();
  private readonly steeringTables = new Map<string, BoundedSteeringTable>();

  private constructor(playArea: WalkableMask, maxWinding: number | null, beta: number) {
    this.graph = buildAutomaton(playArea);
    this.sccs = nontrivialSccs(this.graph.adj);
    this.domScc = this.sccs[0] ?? [];

    this.basePolicy = this.domScc.length > 0 ? buildTiltedPolicy(this.graph, this.domScc, beta) : null;
    const parryPolicy =
      beta === 0
        ? this.basePolicy
        : this.domScc.length > 0
          ? buildTiltedPolicy(this.graph, this.domScc, 0.0)
          : null;

    this.bwPolicy =
      maxWinding !== null && this.domScc.length > 0
        ? buildBoundedWindingPolicy(this.graph, this.domScc, maxWinding, beta)
        : null;

    // Probe supported room sizes cleanly (skip pass-through enumeration on huge grids until needed)
    const supportedRoomSizes: RoomSize[] = [];
    const finalRoomMaxSteer: Record<string, number | null> = {};
    const smallGrid = playArea.width * playArea.height <= 42;
    for (const sz of CANDIDATE_ROOM_SIZES) {
      if (sz.width > playArea.width || sz.height > playArea.height) continue;
      if (Math.max(playArea.width - sz.width, playArea.height - sz.height) < 2) continue;
      const ra = this.rooms(sz.width, sz.height, smallGrid);
      if (ra.oneExitStarts.length > 0) {
        supportedRoomSizes.push(sz);
        const steering = this.steering(sz.width, sz.height);
        finalRoomMaxSteer[`${sz.width}x${sz.height}`] = steering ? steering.maxSteer : ra.maxSteerToFinal;
      }
    }

    const canUnwind =
      this.bwPolicy !== null ||
      (this.domScc.length > 0 && buildBoundedWindingPolicy(this.graph, this.domScc, 4, 0) !== null);

    this.capabilities = {
      width: playArea.width,
      height: playArea.height,
      walkableTiles: this.graph.walkable.size,
      numStates: this.graph.states.length,
      numEdges: this.graph.numEdges,
      sccSizes: this.sccs.map((c) => c.length),
      dominantSccSize: this.domScc.length,
      parryLambda: parryPolicy ? parryPolicy.lambda : 0,
      parryEntropyBits: parryPolicy ? parryPolicy.entropyBits : 0,
      canReconfigure: (parryPolicy ? parryPolicy.lambda : 0) > 1 + 1e-6,
      canUnwind,
      boundedWindingSccSize: this.bwPolicy ? this.bwPolicy.prodStates.length : null,
      boundedWindingLambda: this.bwPolicy ? this.bwPolicy.lambda : null,
      supportedRoomSizes,
      finalRoomMaxSteer,
    };
  }

  rooms(width: number, height: number, needPassthrough: boolean): RoomAnalysis {
    const key = `${width}x${height}`;
    const cached = this.analyses.get(key);
    if (cached && (cached.passthrough || !needPassthrough)) return cached.rooms;
    const rooms = analyzeRooms(this.graph, this.sccs, width, height, needPassthrough);
    this.analyses.set(key, { passthrough: needPassthrough, rooms });
    return rooms;
  }

  /** Shortest ways into a final room of this size, or null without a winding bound. */
  steering(width: number, height: number): BoundedSteeringTable | null {
    if (!this.bwPolicy) return null;
    const key = `${width}x${height}`;
    let table = this.steeringTables.get(key);
    if (!table) {
      table = computeBoundedSteering(this.bwPolicy, this.rooms(width, height, false).oneExitRecEntryStates);
      this.steeringTables.set(key, table);
    }
    return table;
  }
}
