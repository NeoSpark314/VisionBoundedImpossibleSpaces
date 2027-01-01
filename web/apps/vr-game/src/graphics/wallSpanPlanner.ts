import type { Tile, WalkableMask, SpaceSession, TileWalls, VirtualNode } from "@vision-spaces/engine";
import { getWallKit, listMultiTileWallKits, type WallKitSpec } from "../generators/core/registry.js";
import type { Cardinal, WallBackingClearance, WallKitId, WallLineEnds, WallSpanContext } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import { FACE_AROUND_CORNER, FACE_RIGHT, FACE_STEP } from "../generators/core/wallCorners.js";

/** Minimal read-only session view required by `WallSpanPlanner` (satisfied by `SpaceSession` and lightweight snapshots). */
export type WallSpanSessionView = Pick<SpaceSession, "getNodes" | "getNeighbors" | "getTimeline">;

/** Assigned multi-tile wall kit slice for a single `(virtualNodeId, cardinal)` face. */
export interface WallSpanAssignment extends WallSpanContext {
  readonly kitId: WallKitId;
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

/** Reject a whole recessed assembly when any slice faces the physical
 * perimeter or an excluded cell. This is a placement filter, not a reach test. */
export function hasInteriorBacking(mask: WalkableMask, tile: Tile, dir: Cardinal,
                                   span?: Pick<WallSpanAssignment, "index" | "length">): boolean {
  const [rx, ry] = FACE_RIGHT[dir];
  for (let i = 0; i < (span?.length ?? 1); i++) {
    const offset = i - (span?.index ?? 0);
    const x = tile[0] - ry + rx * offset;
    const y = tile[1] + rx + ry * offset;
    if (x < 0 || y < 0 || x >= mask.width || y >= mask.height ||
        mask.blocked.some(([bx, by]) => bx === x && by === y)) return false;
  }
  return true;
}

/** What is really built where `kit` was asked for. A recess has no room on the edge of the play area. */
export function kitThatFits(kit: WallKitSpec, mask: WalkableMask | undefined, tile: Tile, dir: Cardinal,
                            span?: Pick<WallSpanAssignment, "index" | "length">): WallKitSpec {
  if (!mask || kit.recessDepthRatio === 0 || kit.allowOuterPerimeter || hasInteriorBacking(mask, tile, dir, span)) return kit;
  return getWallKit(span ? "guild_relief_wall" : "irregular_stones");
}

function faceKey(nodeId: number, dir: Cardinal): string {
  return `${nodeId}:${dir}`;
}

/** Check if virtual node `nodeId` has a closed wall on cardinal face `dir` in `session`. */
function hasClosedWall(
  session: WallSpanSessionView,
  nodes: readonly VirtualNode[],
  nodeId: number,
  dir: Cardinal
): boolean {
  const [dx, dy] = FACE_STEP[dir];
  return nodes[nodeId] !== undefined && findStepNeighbor(session, nodes, nodeId, dx, dy) === null;
}

/** Find the directly connected virtual neighbor shifted by `(dx, dy)` on the physical grid. */
function findStepNeighbor(
  session: WallSpanSessionView,
  nodes: readonly VirtualNode[],
  nodeId: number,
  dx: number,
  dy: number
): number | null {
  const node = nodes[nodeId];
  if (!node) return null;
  for (const nbrId of session.getNeighbors(nodeId)) {
    const nbr = nodes[nbrId];
    if (nbr && nbr.tile[0] === node.tile[0] + dx && nbr.tile[1] === node.tile[1] + dy) {
      return nbrId;
    }
  }
  return null;
}

/**
 * True when `node`'s wall topology is frozen (cannot gain new corridor edges on future frontier
 * expansion). Rooms, dead-end spurs, fixed fixtures, and corridor tiles >= 2 steps behind the
 * live frontier are permanently frozen.
 */
function isNodeTopologyFrozen(node: VirtualNode, timelineLen: number): boolean {
  if (node.kind === "room" || node.kind === "spur") return true;
  if (node.backboneIndex === null || timelineLen <= 4) return true;
  return node.backboneIndex < timelineLen - 2;
}

/**
 * Exact local backing-cell clearance for a closed wall face `(nodeId, dir)`.
 *
 * By Condition (C2) (local inducedness in `V_box`), the backing cell `W = tile + dir` is always
 * non-floor. Another visible floor tile can share `W` in ANY visibility set `V_box(v)` containing
 * `nodeId` IF AND ONLY IF a 2-step convex L-turn wraps around `W` on the left (`-rx, -ry` then `dir`)
 * or right (`+rx, +ry` then `dir`). An opposite tile across `W` can coexist only if at least one
 * such L-turn exists.
 *
 * Therefore, when neither side wraps around `W`, `W` is 100% exclusively owned by `(nodeId, dir)`
 * across every visibility window the player can ever enter.
 */
export function computeWallBackingClearance(
  session: WallSpanSessionView,
  nodeId: number,
  dir: Cardinal
): { readonly clearance: WallBackingClearance; readonly straightL: boolean; readonly straightR: boolean } {
  const nodes = session.getNodes();
  const node = nodes[nodeId];
  if (!node || !hasClosedWall(session, nodes, nodeId, dir)) {
    return { clearance: "corner_shared", straightL: false, straightR: false };
  }
  const timelineLen = session.getTimeline().length;
  const [rx, ry] = FACE_RIGHT[dir];

  const leftId = findStepNeighbor(session, nodes, nodeId, -rx, -ry);
  const leftClosed = leftId === null;
  const straightL =
    leftId !== null &&
    isNodeTopologyFrozen(nodes[leftId]!, timelineLen) &&
    hasClosedWall(session, nodes, leftId, dir);
  const leftClear = leftClosed || straightL;

  const rightId = findStepNeighbor(session, nodes, nodeId, rx, ry);
  const rightClosed = rightId === null;
  const straightR =
    rightId !== null &&
    isNodeTopologyFrozen(nodes[rightId]!, timelineLen) &&
    hasClosedWall(session, nodes, rightId, dir);
  const rightClear = rightClosed || straightR;

  const clearance: WallBackingClearance =
    leftClear && rightClear ? "exclusive" : leftClear || rightClear ? "one_sided" : "corner_shared";
  return { clearance, straightL, straightR };
}

/** Outside corners seen by one tile: along its own walls, and in its open quadrants. */
export interface TileCorners {
  readonly lineEnds: Partial<Record<Cardinal, WallLineEnds>>;
  /** Corners this tile turns around, named by the wall whose right end lies on the corner. */
  readonly turns: readonly Cardinal[];
}

/**
 * Find where walls around `nodeId` fold away at the inner side of a turn. Edges are only ever
 * added beyond the player's view, so a corner never appears on a mounted visible tile.
 */
export function computeTileCorners(session: WallSpanSessionView, nodeId: number): TileCorners {
  const nodes = session.getNodes();
  const step = (id: number | null, [dx, dy]: Tile, sign = 1) =>
    id === null ? null : findStepNeighbor(session, nodes, id, sign * dx, sign * dy);

  const endsAtCorner = (id: number, dir: Cardinal, side: -1 | 1) => {
    const turn = step(id, FACE_RIGHT[dir], side);
    const beyond = step(turn, FACE_STEP[dir]);
    return beyond !== null && step(beyond, FACE_RIGHT[dir], -side) === null;
  };
  const lineEnd = (dir: Cardinal, side: -1 | 1) => {
    let id: number | null = nodeId;
    for (const tiles of [0, 1, 2] as const) {
      if (id === null || !hasClosedWall(session, nodes, id, dir)) return;
      if (endsAtCorner(id, dir, side)) return tiles;
      id = step(id, FACE_RIGHT[dir], side);
    }
    return undefined;
  };

  const lineEnds: Partial<Record<Cardinal, WallLineEnds>> = {};
  const turns: Cardinal[] = [];
  for (const dir of CARDINALS) {
    if (hasClosedWall(session, nodes, nodeId, dir)) {
      const ends = [lineEnd(dir, -1), lineEnd(dir, 1)] as const;
      if (ends.some(end => end !== undefined)) lineEnds[dir] = ends;
      continue;
    }
    const before = step(nodeId, FACE_RIGHT[dir], -1), after = step(nodeId, FACE_STEP[dir]);
    if (before !== null && after !== null && hasClosedWall(session, nodes, before, dir) &&
        hasClosedWall(session, nodes, after, FACE_AROUND_CORNER[dir])) turns.push(dir);
  }
  return { lineEnds, turns };
}

/** Stable cache-key fragment for `TileCorners`. */
export function tileCornersTag({ lineEnds, turns }: TileCorners): string {
  return CARDINALS.map(d => lineEnds[d] ? `${d}${lineEnds[d]!.map(n => n ?? "-").join("")}` : "").join("") + "/" + turns.join("");
}

export interface TileFaceTopology {
  readonly clearance: Partial<Record<Cardinal, WallBackingClearance>>;
  readonly straightEdges: Partial<Record<Cardinal, readonly [boolean, boolean]>>;
  /**
   * True when no tile at `d_inf >= 2` has a straight-hallway sightline into `(nodeId, dir)`:
   * either the opposite face is closed (side-wall / baffled embrasure) or the neighbor opposite
   * `dir` has a closed wall continuing away (player must round a 90° turn to face this wall).
   */
  readonly vistaSafe: Partial<Record<Cardinal, boolean>>;
}

const OPPOSITE_DIR: Readonly<Record<Cardinal, Cardinal>> = {
  N: "S",
  S: "N",
  E: "W",
  W: "E",
};

/**
 * Sightline-safe vista placement rule:
 * Returns true iff `(nodeId, dir)` never sits at the end of a straight 2+ tile hallway
 * (so the illuminated vista is always geometrically occluded from every `d_inf >= 2` tile
 * by a 90° turn or the deep embrasure baffle, requiring zero artificial fade-in).
 */
export function computeFaceVistaSafe(
  session: WallSpanSessionView,
  nodeId: number,
  dir: Cardinal
): boolean {
  const nodes = session.getNodes();
  const node = nodes[nodeId];
  if (!node || !hasClosedWall(session, nodes, nodeId, dir)) return false;
  const timelineLen = session.getTimeline().length;

  // For a dead-end spur tip (1-tile or 2-tile L-bent Cliff Overlook Balcony), every balcony is
  // physically sealed by a heavy counterweighted oak-and-iron doorway shutter (`balcony_door`)
  // and prefers a 90° entry turn off its parent, guaranteeing zero diagonal or d_inf >= 2 sightlines.
  if (node.kind === "spur") {
    const nbrs = session.getNeighbors(nodeId);
    if (nbrs.length !== 1) return false;
    const parentId = nbrs[0]!;
    const parent = nodes[parentId];
    if (!parent || !isNodeTopologyFrozen(parent, timelineLen)) return false;
    const dx = parent.tile[0] - node.tile[0];
    const dy = parent.tile[1] - node.tile[1];
    const entryDir: Cardinal = dy === 1 ? "N" : dy === -1 ? "S" : dx === 1 ? "E" : "W";
    return hasClosedWall(session, nodes, parentId, entryDir);
  }

  // For barred windows on corridors/rooms, require the opposite face to be closed solid stone so
  // the ~42° deep splayed limestone embrasure + solid back wall physically occlude EVERY d_inf >= 2
  // and diagonal tile (allowing 100% full brightness with zero artificial fade-in!).
  const opp = OPPOSITE_DIR[dir];
  const [odx, ody] = FACE_STEP[opp];
  const backId = findStepNeighbor(session, nodes, nodeId, odx, ody);
  return backId === null;
}

/**
 * Pure, frontier-safe multi-tile wall span planner.
 *
 * Inspects contiguous collinear wall runs along the already-generated virtual graph in
 * `SpaceSession` (zero changes to `@vision-spaces/engine`) and deterministically assigns
 * registered 2-tile or 3-tile `WallKitSpec`s to rooms and straight corridor runs.
 *
 * Stability guarantee:
 * - Every evaluated `(virtualNodeId, cardinal)` face is frozen forever in `this.frozen`,
 *   and corridor runs are only evaluated once all participating tiles sit >= 2 steps behind
 *   the streaming frontier—so backtracking and forward walking are 100% deterministic & pop-free.
 */
export class WallSpanPlanner {
  private readonly worldSeed: number;
  private readonly frozen = new Map<string, WallSpanAssignment | null>();
  private readonly frozenTopology = new Map<
    string,
    {
      readonly clearance: WallBackingClearance;
      readonly straightL: boolean;
      readonly straightR: boolean;
      readonly vistaSafe: boolean;
    }
  >();

  /** `keepSingle` names tiles whose walls stay out of every span. */
  constructor(worldSeed: number, private readonly keepSingle: (nodeId: number) => boolean = () => false) {
    this.worldSeed = worldSeed;
  }

  clear(): void {
    this.frozen.clear();
    this.frozenTopology.clear();
  }

  /**
   * Resolve frozen, pop-free backing clearances and straight-seam flags for `nodeId`'s closed faces.
   * For multi-tile spans, every slice gets `"exclusive"` only when ALL slices of the span are clear
   * so span depth stays uniform across internal seams.
   */
  getTileTopology(
    session: WallSpanSessionView,
    nodeId: number,
    walls: TileWalls,
    spans?: Partial<Record<Cardinal, WallSpanAssignment>>
  ): TileFaceTopology {
    const nodes = session.getNodes();
    const node = nodes[nodeId];
    if (!node) return { clearance: {}, straightEdges: {}, vistaSafe: {} };

    const clearance: Partial<Record<Cardinal, WallBackingClearance>> = {};
    const straightEdges: Partial<Record<Cardinal, readonly [boolean, boolean]>> = {};
    const vistaSafe: Partial<Record<Cardinal, boolean>> = {};

    for (const dir of CARDINALS) {
      if (!walls[dir]) continue;
      const key = faceKey(nodeId, dir);
      let topo = this.frozenTopology.get(key);
      if (!topo) {
        const base = computeWallBackingClearance(session, nodeId, dir);
        let effClearance = base.clearance;
        const [rx, ry] = FACE_RIGHT[dir];
        // If part of a multi-tile span, ensure every slice in the span shares the most restrictive clearance
        const sp = spans?.[dir];
        if (sp && sp.length >= 2 && effClearance === "exclusive") {
          let allExclusive = true;
          let cur = nodeId;
          for (let step = 0; step < sp.index && allExclusive; step++) {
            const prev = findStepNeighbor(session, nodes, cur, -rx, -ry);
            if (prev === null || computeWallBackingClearance(session, prev, dir).clearance !== "exclusive") {
              allExclusive = false;
              break;
            }
            cur = prev;
          }
          cur = nodeId;
          for (let step = sp.index + 1; step < sp.length && allExclusive; step++) {
            const next = findStepNeighbor(session, nodes, cur, rx, ry);
            if (next === null || computeWallBackingClearance(session, next, dir).clearance !== "exclusive") {
              allExclusive = false;
              break;
            }
            cur = next;
          }
          if (!allExclusive) {
            effClearance = "corner_shared";
          }
        }
        // Keep continuous deep-stone seams strictly symmetric: only skip edge tapering when BOTH
        // sides of the straight seam are exclusive (guaranteeing both faces emit deepStone).
        let straightL = false;
        let straightR = false;
        if (effClearance === "exclusive") {
          if (base.straightL) {
            const leftId = findStepNeighbor(session, nodes, nodeId, -rx, -ry);
            straightL = leftId !== null && computeWallBackingClearance(session, leftId, dir).clearance === "exclusive";
          }
          if (base.straightR) {
            const rightId = findStepNeighbor(session, nodes, nodeId, rx, ry);
            straightR = rightId !== null && computeWallBackingClearance(session, rightId, dir).clearance === "exclusive";
          }
        }
        const safe = computeFaceVistaSafe(session, nodeId, dir);
        topo = { clearance: effClearance, straightL, straightR, vistaSafe: safe };
        this.frozenTopology.set(key, topo);
      }
      clearance[dir] = topo.clearance;
      straightEdges[dir] = [topo.straightL, topo.straightR];
      vistaSafe[dir] = topo.vistaSafe;
    }

    return { clearance, straightEdges, vistaSafe };
  }

  /**
   * Resolve any multi-tile wall spans assigned to `nodeId`'s closed wall faces.
   * Returns a partial map keyed by cardinal direction (empty if all walls are single-tile).
   */
  getTileSpans(
    session: WallSpanSessionView,
    nodeId: number,
    walls: TileWalls
  ): Partial<Record<Cardinal, WallSpanAssignment>> {
    const nodes = session.getNodes();
    const node = nodes[nodeId];
    if (!node) return {};

    // Skip if no multi-tile wall kits are registered yet
    if (listMultiTileWallKits().length === 0) return {};

    const timelineLen = session.getTimeline().length;
    const out: Partial<Record<Cardinal, WallSpanAssignment>> = {};

    for (const dir of CARDINALS) {
      if (!walls[dir]) continue;
      const key = faceKey(nodeId, dir);
      if (this.frozen.has(key)) {
        const cached = this.frozen.get(key);
        if (cached) out[dir] = cached;
        continue;
      }

      this.planRunForFace(session, nodes, nodeId, dir, timelineLen);
      const assigned = this.frozen.get(key);
      if (assigned) out[dir] = assigned;
    }

    return out;
  }

  private planRunForFace(
    session: WallSpanSessionView,
    nodes: readonly VirtualNode[],
    seedNodeId: number,
    dir: Cardinal,
    timelineLen: number
  ): void {
    const seedNode = nodes[seedNodeId]!;
    const [rx, ry] = FACE_RIGHT[dir];

    const canJoinRun = (candidateId: number): boolean => {
      const cand = nodes[candidateId];
      if (!cand || this.keepSingle(candidateId)) return false;
      if (cand.kind !== seedNode.kind || cand.roomId !== seedNode.roomId) return false;
      if (!hasClosedWall(session, nodes, candidateId, dir)) return false;
      if (this.frozen.has(faceKey(candidateId, dir))) return false;
      // Keep corridor runs at least 2 steps behind the live frontier so future streaming never mutates them
      if (
        cand.kind !== "room" &&
        cand.backboneIndex !== null &&
        timelineLen > 4 &&
        cand.backboneIndex >= timelineLen - 2
      ) {
        return false;
      }
      return true;
    };

    if (!canJoinRun(seedNodeId)) {
      // Frontier tip: defer freezing until frontier advances, unless already past frontier
      return;
    }

    // Walk left (-rx, -ry) to find the canonical leftmost tile of this collinear wall run
    const leftChain: number[] = [];
    let cur = seedNodeId;
    while (leftChain.length < 8) {
      const prev = findStepNeighbor(session, nodes, cur, -rx, -ry);
      if (prev === null || !canJoinRun(prev)) break;
      leftChain.push(prev);
      cur = prev;
    }
    leftChain.reverse();

    // Walk right (+rx, +ry) from seedNodeId
    const run: number[] = [...leftChain, seedNodeId];
    cur = seedNodeId;
    while (run.length < 8) {
      const next = findStepNeighbor(session, nodes, cur, rx, ry);
      if (next === null || !canJoinRun(next)) break;
      run.push(next);
      cur = next;
    }

    if (run.length < 2) {
      this.frozen.set(faceKey(seedNodeId, dir), null);
      return;
    }

    // Greedily partition the contiguous run left-to-right into 3-tile / 2-tile spans (or single-tile)
    const isRoomWall = seedNode.kind === "room";
    const dirSalt = dir === "N" ? 1 : dir === "E" ? 2 : dir === "S" ? 3 : 4;
    let cursor = 0;
    while (cursor < run.length) {
      const remaining = run.length - cursor;
      const anchorId = run[cursor]!;
      const roll = hashInt(this.worldSeed, anchorId * 7 + dirSalt, 91);

      // Rooms showcase multi-tile structures generously (~82%) and mix them into straight runs (~58%)
      const spanChance = isRoomWall ? 0.82 : 0.58;
      let chosenLen = 1;
      let chosenKit: WallKitId | null = null;

      if (remaining >= 2 && roll < spanChance) {
        const tryLens = remaining >= 3 && (isRoomWall || roll < 0.26) ? [3, 2] : [2, 3];
        for (const len of tryLens) {
          if (len > remaining) continue;
          const kits = listMultiTileWallKits(len);
          if (kits.length === 0) continue;
          const pickIdx = Math.floor(hashInt(this.worldSeed, anchorId * 13 + dirSalt, 97) * kits.length);
          chosenLen = len;
          chosenKit = kits[pickIdx]!.id;
          break;
        }
      }

      if (chosenKit && chosenLen >= 2) {
        const spanSeed = this.worldSeed * 41 + anchorId * 19 + dirSalt * 7;
        for (let i = 0; i < chosenLen; i++) {
          const nid = run[cursor + i]!;
          this.frozen.set(faceKey(nid, dir), {
            kitId: chosenKit,
            index: i,
            length: chosenLen,
            spanSeed,
            isRoomWall,
          });
        }
        cursor += chosenLen;
      } else {
        this.frozen.set(faceKey(anchorId, dir), null);
        cursor += 1;
      }
    }
  }
}
