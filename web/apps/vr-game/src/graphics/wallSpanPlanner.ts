import type { Tile, WalkableMask, SpaceSession, TileWalls, VirtualNode } from "@vision-spaces/engine";
import { listMultiTileWallKits } from "../generators/core/registry.js";
import type { Cardinal, WallKitId, WallSpanContext } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";

/** Minimal read-only session view required by `WallSpanPlanner` (satisfied by `SpaceSession` and lightweight snapshots). */
export type WallSpanSessionView = Pick<SpaceSession, "getNodes" | "getNeighbors" | "getTimeline">;

/** Assigned multi-tile wall kit slice for a single `(virtualNodeId, cardinal)` face. */
export interface WallSpanAssignment extends WallSpanContext {
  readonly kitId: WallKitId;
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

/**
 * Step vector `[dgx, dgy]` along each wall face's canonical local `+X` axis
 * (matching `WALL_FACES` in `tileBuilder.ts` where N -> +E, S -> -E, E -> -N, W -> +N).
 */
const WALL_LOCAL_RIGHT_STEP: Readonly<Record<Cardinal, readonly [number, number]>> = {
  N: [1, 0],
  S: [-1, 0],
  E: [0, -1],
  W: [0, 1],
};

/** Reject a whole recessed assembly when any slice faces the physical
 * perimeter or an excluded cell. This is a placement filter, not a reach test. */
export function hasInteriorBacking(mask: WalkableMask, tile: Tile, dir: Cardinal,
                                   span?: Pick<WallSpanAssignment, "index" | "length">): boolean {
  const [rx, ry] = WALL_LOCAL_RIGHT_STEP[dir];
  for (let i = 0; i < (span?.length ?? 1); i++) {
    const offset = i - (span?.index ?? 0);
    const x = tile[0] - ry + rx * offset;
    const y = tile[1] + rx + ry * offset;
    if (x < 0 || y < 0 || x >= mask.width || y >= mask.height ||
        mask.blocked.some(([bx, by]) => bx === x && by === y)) return false;
  }
  return true;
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
  const node = nodes[nodeId];
  if (!node) return false;
  const [dx, dy] =
    dir === "N" ? [0, 1] : dir === "S" ? [0, -1] : dir === "E" ? [1, 0] : [-1, 0];
  for (const nbrId of session.getNeighbors(nodeId)) {
    const nbr = nodes[nbrId];
    if (nbr && nbr.tile[0] === node.tile[0] + dx && nbr.tile[1] === node.tile[1] + dy) {
      return false;
    }
  }
  return true;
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

  constructor(worldSeed: number) {
    this.worldSeed = worldSeed;
  }

  clear(): void {
    this.frozen.clear();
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
    const [rx, ry] = WALL_LOCAL_RIGHT_STEP[dir];

    const canJoinRun = (candidateId: number): boolean => {
      const cand = nodes[candidateId];
      if (!cand) return false;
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
