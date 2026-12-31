import { buildAutomaton, nontrivialSccs, type AutomatonGraph } from "./automaton.js";
import { createRng, DIRS, d1, dInf, inGrid, roomTiles, tileEq, tileKey, turnOfTriple } from "./grid.js";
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
  type PassThroughGadget,
  type RoomAnalysis,
} from "./rooms.js";
import { validAlcoveCandidates } from "./spurs.js";
import type {
  FloorPlanGraph,
  PhysicalGridSnapshot,
  PlacedRoom,
  PlayAreaCapabilities,
  RoomSize,
  SessionConfig,
  SessionTelemetry,
  StartAnchor,
  Tile,
  TileKey,
  TileWalls,
  VirtualNode,
  VisibleTileCell,
  VisibleWorld,
  WalkableMask,
} from "./types.js";
import {
  checkFloorPlan,
  checkFloorPlanLocal,
  floorPlanVisibleSet,
  visibleComponent,
} from "./verifier.js";

const CANDIDATE_ROOM_SIZES: readonly RoomSize[] = [
  { width: 2, height: 2 },
  { width: 2, height: 3 },
  { width: 3, height: 3 },
  { width: 4, height: 4 },
];

/**
 * High-level spatial session facade for both the 2D Explorer and 3D WebXR VR Game.
 *
 * Hides all SFT states, SCCs, Perron eigenvectors, and visibility formulas behind
 * intuitive spatial methods (`startInRoom`, `advanceFrontier`, `requestPassThroughRoom`,
 * `attachDeadEndSpurs`, `steerToFinalRoom`, `movePlayerTo`, `getVisibleWorld`).
 */
export class SpaceSession {
  readonly playArea: WalkableMask;
  readonly capabilities: PlayAreaCapabilities;

  private readonly graph: AutomatonGraph;
  private readonly sccs: readonly (readonly number[])[];
  private readonly domScc: readonly number[];
  private readonly basePolicy: SparseMarkovPolicy | null;
  private readonly bwPolicy: BoundedWindingPolicy | null;
  private readonly roomAnalyses = new Map<string, RoomAnalysis>();
  private readonly boundedSteerCache = new Map<string, BoundedSteeringTable>();
  private readonly maxWinding: number | null;
  private readonly revisitAvoidance: number;
  private readonly rng: () => number;
  private readonly blockedSet: ReadonlySet<TileKey>;

  private nodes: VirtualNode[] = [];
  private nodePositions: Tile[] = [];
  private edges: [number, number][] = [];
  private edgeSet = new Set<string>();
  private adj: number[][] = [];
  private rooms: PlacedRoom[] = [];
  private backboneIds: number[] = [];
  private timeline: number[] = [];
  private windingAtBackbone: number[] = [];
  private currentStateIdx: number | null = null; // base automaton state index
  private currentProdIdx: number | null = null;  // bounded-winding SCC index (if active)
  private currentWinding = 0;
  private lastVisitStep = new Map<TileKey, number>();
  private finalized = false;
  private graphVersion = 0;

  constructor(config: SessionConfig) {
    this.playArea = config.playArea;
    this.blockedSet = new Set(config.playArea.blocked.map(tileKey));
    this.maxWinding = config.maxWinding === undefined ? 4 : config.maxWinding;
    const beta = config.straightness ?? 0.0;
    this.revisitAvoidance = Math.max(0, config.revisitAvoidance ?? 0.0);
    this.rng = createRng(config.seed ?? 42);

    this.graph = buildAutomaton(config.playArea);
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
      this.maxWinding !== null && this.domScc.length > 0
        ? buildBoundedWindingPolicy(this.graph, this.domScc, this.maxWinding, beta)
        : null;

    // Probe supported room sizes cleanly (skip pass-through enumeration on huge grids until needed)
    const supportedRoomSizes: RoomSize[] = [];
    const finalRoomMaxSteer: Record<string, number | null> = {};
    const smallGrid = this.playArea.width * this.playArea.height <= 42;
    for (const sz of CANDIDATE_ROOM_SIZES) {
      if (sz.width > this.playArea.width || sz.height > this.playArea.height) continue;
      if (Math.max(this.playArea.width - sz.width, this.playArea.height - sz.height) < 2) continue;
      const ra = analyzeRooms(this.graph, this.sccs, sz.width, sz.height, smallGrid);
      const key = `${sz.width}x${sz.height}`;
      this.roomAnalyses.set(key, ra);
      if (ra.oneExitStarts.length > 0) {
        supportedRoomSizes.push(sz);
        if (this.bwPolicy) {
          const bs = computeBoundedSteering(this.bwPolicy, ra.oneExitRecEntryStates);
          this.boundedSteerCache.set(key, bs);
          finalRoomMaxSteer[key] = bs.maxSteer;
        } else {
          finalRoomMaxSteer[key] = ra.maxSteerToFinal;
        }
      }
    }

    const canUnwind =
      this.bwPolicy !== null ||
      (this.domScc.length > 0 && buildBoundedWindingPolicy(this.graph, this.domScc, 4, 0) !== null);

    this.capabilities = {
      width: this.playArea.width,
      height: this.playArea.height,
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

  /** Create a session pre-loaded with a fixed canonical walk (e.g., Paper 1-3 figures). */
  static fromFixedWalk(
    playArea: WalkableMask,
    walk: readonly Tile[],
    seed = 0
  ): SpaceSession {
    const s = new SpaceSession({ playArea, maxWinding: null, seed });
    s.loadFixedWalk(walk);
    return s;
  }

  /** Finite rectangular fixture with induced grid adjacency and no frontier.
   * Validate before replacing the current graph. Visibility uses the usual local BFS. */
  loadFixedRoom(origin: Tile, size: RoomSize, start: Tile): void {
    const { width, height } = size;
    if (![...origin, width, height].every(Number.isInteger) || width < 1 || height < 1 ||
        width > this.playArea.width || height > this.playArea.height) throw new RangeError("Invalid room extent");
    const tiles = roomTiles(origin, width, height);
    if (!tiles.some(t => tileEq(t, start)) || tiles.some(t =>
      !inGrid(this.playArea.width, this.playArea.height, t) || this.blockedSet.has(tileKey(t)))) {
      throw new RangeError("Room or start outside fitted area");
    }
    this.resetGraph();
    const ids = tiles.map(([x, y]) => this.addNode([x,y], [x-origin[0], y-origin[1]], "room", 0, null));
    for (let i = 0; i < ids.length; i++) {
      if (i >= height) this.addEdge(ids[i-height]!, ids[i]!);
      if (i % height) this.addEdge(ids[i-1]!, ids[i]!);
    }
    this.rooms.push({ id: 0, origin, width, height, role: "start", nodeIds: ids, doorNodeIds: [] });
    this.timeline.push(ids[tiles.findIndex(t => tileEq(t, start))]!);
  }

  /** Fixed, finite scene with branches and rooms. IDs follow graph order, not visit order. */
  loadFixedLayout(plan: FloorPlanGraph, route: readonly number[], rooms: readonly PlacedRoom[]): void {
    const { width, height, pos, edges } = plan;
    if (width !== this.playArea.width || height !== this.playArea.height ||
        pos.some(t => !t.every(Number.isInteger) || this.blockedSet.has(tileKey(t))) ||
        edges.some(edge => edge.some(id => !Number.isInteger(id) || !pos[id])) ||
        !checkFloorPlan(plan, "box").valid) throw new RangeError("Invalid fixed floor plan");
    const adjacent = (a: number, b: number) =>
      edges.some(([u,v]) => (u === a && v === b) || (v === a && u === b));
    if (!route.length || route.some((id,i) => !pos[id] || (i > 0 && !adjacent(route[i-1]!,id))))
      throw new RangeError("Invalid fixed route");
    const owners = new Map<number, number>();
    for (const [index, room] of rooms.entries()) {
      if (![room.width, room.height].every(n => Number.isInteger(n) && n > 0) ||
          room.width > width || room.height > height) throw new RangeError("Invalid fixed room extent");
      const tiles = roomTiles(room.origin, room.width, room.height);
      if (room.id !== index || room.nodeIds.length !== tiles.length ||
          !room.doorNodeIds.every(id => room.nodeIds.includes(id)) ||
          !tiles.every(t => room.nodeIds.some(id => pos[id] && tileEq(pos[id]!, t))))
        throw new RangeError("Invalid fixed room");
      for (const id of room.nodeIds) {
        if (owners.has(id)) throw new RangeError("Duplicate room node");
        const hasExit = edges.some(([a,b]) =>
          (a === id && !room.nodeIds.includes(b)) || (b === id && !room.nodeIds.includes(a)));
        if (hasExit !== room.doorNodeIds.includes(id)) throw new RangeError("Invalid room doorway");
        for (const other of room.nodeIds) {
          if (d1(pos[id]!,pos[other]!) === 1 && !adjacent(id,other))
            throw new RangeError("Missing room edge");
        }
        owners.set(id, index);
      }
    }
    const connected = new Set([route[0]!]);
    for (const id of connected) {
      for (const [a,b] of edges) {
        if (a === id) connected.add(b);
        if (b === id) connected.add(a);
      }
    }
    if (connected.size !== pos.length) throw new RangeError("Disconnected fixed layout");
    this.resetGraph();
    const start = pos[route[0]!]!;
    const visited = new Set(route);
    pos.forEach(([x,y],id) => {
      const room = owners.get(id) ?? null;
      this.addNode([x,y], [x-start[0], y-start[1]], room !== null ? "room" :
        visited.has(id) ? "corridor" : "spur", room, null);
    });
    for (const [a,b] of edges) this.addEdge(a,b);
    this.rooms.push(...rooms);
    this.timeline.push(...route);
    this.finalized = true;
  }

  /** Reset and load an explicit corridor walk (for Paper 1-3 canonical demos). */
  loadFixedWalk(walk: readonly Tile[]): void {
    this.resetGraph();
    if (walk.length === 0) return;
    let prevId = this.addNode(walk[0]!, [0, 0], "corridor", null, 0);
    this.backboneIds.push(prevId);
    this.timeline.push(prevId);
    this.windingAtBackbone.push(0);
    this.lastVisitStep.set(tileKey(walk[0]!), 0);

    let accW = 0;
    for (let i = 1; i < walk.length; i++) {
      const prevTile = walk[i - 1]!;
      const curTile = walk[i]!;
      const prevVc = this.nodes[prevId]!.virtualCoord;
      const vc: Tile = [prevVc[0] + (curTile[0] - prevTile[0]), prevVc[1] + (curTile[1] - prevTile[1])];
      const id = this.addNode(curTile, vc, "corridor", null, i);
      this.addEdge(prevId, id);
      this.backboneIds.push(id);
      this.timeline.push(id);
      this.lastVisitStep.set(tileKey(curTile), i);
      if (i >= 2) {
        accW += turnOfTriple(walk[i - 2]!, walk[i - 1]!, curTile);
      }
      this.windingAtBackbone.push(accW);
      prevId = id;
    }
    this.currentWinding = accW;
    if (walk.length >= 3) {
      const n = walk.length;
      const stKey = `${walk[n - 3]![0]},${walk[n - 3]![1]};${walk[n - 2]![0]},${walk[n - 2]![1]};${walk[n - 1]![0]},${walk[n - 1]![1]}`;
      this.currentStateIdx = this.graph.stateIndex.get(stKey) ?? null;
    }
  }

  /** Initialize a fresh corridor run (optionally starting inside a 1-exit rigid room or anchored to an exact tile). */
  startCorridor(startRoom?: RoomSize, preferOrigin = false, anchor?: StartAnchor): boolean {
    this.resetGraph();
    if (this.domScc.length === 0) return false;

    if (startRoom) {
      const ok = this.startInRoom(startRoom, preferOrigin, anchor);
      if (ok) return true;
    }

    let stateIdx: number;
    if (this.bwPolicy) {
      // Pick a starting product state with winding 0 when available
      const zeroStates: number[] = [];
      for (let i = 0; i < this.bwPolicy.prodStates.length; i++) {
        if (this.bwPolicy.prodStates[i]![1] === 0) zeroStates.push(i);
      }
      let pool = zeroStates.length > 0 ? zeroStates : Array.from({ length: this.bwPolicy.prodStates.length }, (_, i) => i);
      if (anchor) {
        const anchored = pool.filter((pi) => {
          const u = this.graph.states[this.bwPolicy!.prodStates[pi]![0]]![0];
          return tileEq(u, anchor.origin);
        });
        if (anchored.length > 0) {
          pool = anchored;
          if (anchor.avoidDoorTile) {
            const fresh = pool.filter((pi) => {
              const v = this.graph.states[this.bwPolicy!.prodStates[pi]![0]]![1];
              return !tileEq(v, anchor.avoidDoorTile!);
            });
            if (fresh.length > 0) pool = fresh;
          }
        }
      } else if (preferOrigin) {
        let minOriginDist = Infinity;
        for (const pi of pool) {
          const u = this.graph.states[this.bwPolicy.prodStates[pi]![0]]![0];
          const d = u[0] + u[1];
          if (d < minOriginDist) minOriginDist = d;
        }
        pool = pool.filter((pi) => {
          const u = this.graph.states[this.bwPolicy!.prodStates[pi]![0]]![0];
          return u[0] + u[1] === minOriginDist;
        });
      }
      const chosenProd = pool[Math.floor(this.rng() * pool.length)]!;
      this.currentProdIdx = chosenProd;
      stateIdx = this.bwPolicy.prodStates[chosenProd]![0];
      this.currentWinding = this.bwPolicy.prodStates[chosenProd]![1];
    } else {
      let pool = this.domScc;
      if (anchor) {
        const anchored = pool.filter((si) => tileEq(this.graph.states[si]![0], anchor.origin));
        if (anchored.length > 0) {
          pool = anchored;
          if (anchor.avoidDoorTile) {
            const fresh = pool.filter((si) => !tileEq(this.graph.states[si]![1], anchor.avoidDoorTile!));
            if (fresh.length > 0) pool = fresh;
          }
        }
      } else if (preferOrigin) {
        let minOriginDist = Infinity;
        for (const si of pool) {
          const u = this.graph.states[si]![0];
          const d = u[0] + u[1];
          if (d < minOriginDist) minOriginDist = d;
        }
        pool = pool.filter((si) => {
          const u = this.graph.states[si]![0];
          return u[0] + u[1] === minOriginDist;
        });
      }
      stateIdx = pool[Math.floor(this.rng() * pool.length)]!;
      this.currentProdIdx = null;
      this.currentWinding = 0;
    }

    this.currentStateIdx = stateIdx;
    const [u, v, w] = this.graph.states[stateIdx]!;
    const n0 = this.addNode(u, [0, 0], "corridor", null, 0);
    const n1 = this.addNode(v, [v[0] - u[0], v[1] - u[1]], "corridor", null, 1);
    const n2 = this.addNode(w, [w[0] - u[0], w[1] - u[1]], "corridor", null, 2);
    this.addEdge(n0, n1);
    this.addEdge(n1, n2);
    this.backboneIds.push(n0, n1, n2);
    this.timeline.push(n0, n1, n2);
    this.windingAtBackbone.push(0, 0, this.currentWinding);
    this.lastVisitStep.set(tileKey(u), 0);
    this.lastVisitStep.set(tileKey(v), 1);
    this.lastVisitStep.set(tileKey(w), 2);
    return true;
  }

  /** Start the session inside a valid 1-exit rigid start room (optionally anchored to a fixed physical footprint). */
  startInRoom(
    size: RoomSize = { width: 2, height: 2 },
    preferOrigin = false,
    anchor?: StartAnchor
  ): boolean {
    this.resetGraph();
    const ra = this.getRoomAnalysis(size.width, size.height, false);
    if (ra.oneExitStarts.length === 0) return false;

    const domSet = new Set(this.domScc);
    // Prefer starts whose exit snippet lands directly in the active bounded-winding or dominant SCC
    const prodByBase = new Map<number, number[]>();
    if (this.bwPolicy) {
      for (let i = 0; i < this.bwPolicy.prodStates.length; i++) {
        const [bs, w] = this.bwPolicy.prodStates[i]!;
        if (Math.abs(w) <= 1) {
          let list = prodByBase.get(bs);
          if (!list) {
            list = [];
            prodByBase.set(bs, list);
          }
          list.push(i);
        }
      }
    }

    const candidates = ra.oneExitStarts.filter((d) =>
      this.bwPolicy ? prodByBase.has(d.stateIdx) : domSet.has(d.stateIdx)
    );
    let pool = candidates.length > 0 ? candidates : ra.oneExitStarts;
    if (anchor) {
      const exactOrigin = pool.filter((d) => tileEq(d.origin, anchor.origin));
      const allOrigin =
        exactOrigin.length > 0
          ? exactOrigin
          : ra.oneExitStarts.filter((d) => tileEq(d.origin, anchor.origin));
      if (allOrigin.length === 0) return false;
      pool = allOrigin;
      if (anchor.avoidDoorTile) {
        const freshDoor = pool.filter((d) => {
          const [door, c1] = this.graph.states[d.stateIdx]!;
          return !tileEq(door, anchor.avoidDoorTile!) && !tileEq(c1, anchor.avoidDoorTile!);
        });
        if (freshDoor.length > 0) pool = freshDoor;
      }
    } else if (preferOrigin) {
      // Anchor start chamber at grid origin (0, 0) (or closest walkable corner if blocked)
      let minOriginDist = Infinity;
      for (const d of pool) {
        const dist = d.origin[0] + d.origin[1];
        if (dist < minOriginDist) minOriginDist = dist;
      }
      const originPool = pool.filter((d) => d.origin[0] + d.origin[1] === minOriginDist);
      // Prefer doorways orthogonally adjacent to origin so the player starts literally on origin (0, 0)
      const adjOriginPool = originPool.filter((d) => {
        const doorTile = this.graph.states[d.stateIdx]![0];
        return d1(d.origin, doorTile) === 1;
      });
      pool = adjOriginPool.length > 0 ? adjOriginPool : originPool;
    }
    const chosen = pool[Math.floor(this.rng() * pool.length)]!;

    const [door, c1, c2] = this.graph.states[chosen.stateIdx]!;
    const roomId = this.rooms.length;
    const rTiles = roomTiles(chosen.origin, size.width, size.height);
    const rNodeByTile = new Map<TileKey, number>();
    const nodeIds: number[] = [];

    for (const rt of rTiles) {
      const vc: Tile = [rt[0] - door[0], rt[1] - door[1]];
      const nid = this.addNode(rt, vc, "room", roomId, null);
      rNodeByTile.set(tileKey(rt), nid);
      nodeIds.push(nid);
    }
    for (let i = 0; i < rTiles.length; i++) {
      for (let j = i + 1; j < rTiles.length; j++) {
        if (d1(rTiles[i]!, rTiles[j]!) === 1) {
          this.addEdge(nodeIds[i]!, nodeIds[j]!);
        }
      }
    }

    const doorNodeId = rNodeByTile.get(tileKey(door))!;
    // Preserve exact physical player tile when anchored (mid-dungeon floor transitions -> zero VR teleport!)
    const anchoredStartNode = anchor?.startTile ? rNodeByTile.get(tileKey(anchor.startTile)) : undefined;
    // When anchored to origin, start directly on the room's origin corner tile (e.g. (0, 0))
    const originNodeId = rNodeByTile.get(tileKey(chosen.origin));
    const startTileNode =
      anchoredStartNode !== undefined
        ? anchoredStartNode
        : preferOrigin && originNodeId !== undefined && originNodeId !== doorNodeId && d1(chosen.origin, door) === 1
          ? originNodeId
          : (nodeIds.find((id) => id !== doorNodeId && d1(this.nodes[id]!.tile, door) === 1) ?? doorNodeId);
    const c1Vc: Tile = [c1[0] - door[0], c1[1] - door[1]];
    const c2Vc: Tile = [c2[0] - door[0], c2[1] - door[1]];
    const c1Id = this.addNode(c1, c1Vc, "corridor", null, 1);
    const c2Id = this.addNode(c2, c2Vc, "corridor", null, 2);
    this.addEdge(doorNodeId, c1Id);
    this.addEdge(c1Id, c2Id);

    this.rooms.push({
      id: roomId,
      origin: chosen.origin,
      width: size.width,
      height: size.height,
      role: "start",
      nodeIds,
      doorNodeIds: [doorNodeId],
    });

    this.backboneIds.push(doorNodeId, c1Id, c2Id);
    if (startTileNode !== doorNodeId) this.timeline.push(startTileNode);
    this.timeline.push(doorNodeId, c1Id, c2Id);

    this.currentStateIdx = chosen.stateIdx;
    if (this.bwPolicy && prodByBase.has(chosen.stateIdx)) {
      const pList = prodByBase.get(chosen.stateIdx)!;
      this.currentProdIdx = pList[0]!;
      this.currentWinding = this.bwPolicy.prodStates[this.currentProdIdx]![1];
    } else {
      this.currentProdIdx = null;
      this.currentWinding = turnOfTriple(door, c1, c2);
    }
    this.windingAtBackbone.push(0, 0, this.currentWinding);
    this.lastVisitStep.set(tileKey(door), 0);
    this.lastVisitStep.set(tileKey(c1), 1);
    this.lastVisitStep.set(tileKey(c2), 2);
    return true;
  }

  /** Stream `steps` guaranteed-valid corridor tiles ahead of the frontier. */
  advanceFrontier(steps: number): number {
    if (this.finalized) return 0;
    if (this.currentStateIdx === null) {
      if (!this.startCorridor()) return 0;
    }

    let advanced = 0;
    for (let s = 0; s < steps; s++) {
      const next = this.sampleNextState();
      if (!next) break;
      this.appendStateTransition(next.nextBaseState, next.nextProdIdx, next.nextWinding);
      advanced++;
    }
    return advanced;
  }

  /**
   * Smoothly steer into and insert a rigid 2-exit pass-through room (zero dead ends).
   * Returns true if a valid room placement was inserted.
   */
  requestPassThroughRoom(size: RoomSize = { width: 2, height: 2 }): boolean {
    if (this.finalized || this.currentStateIdx === null) return false;
    const ra = this.getRoomAnalysis(size.width, size.height, true);
    if (ra.passthroughGadgets.length === 0) return false;

    const gadgetsByIn = new Map<number, PassThroughGadget[]>();
    for (const g of ra.passthroughGadgets) {
      let arr = gadgetsByIn.get(g.stateIn);
      if (!arr) {
        arr = [];
        gadgetsByIn.set(g.stateIn, arr);
      }
      arr.push(g);
    }

    // Check which pass-through entries have a valid winding-preserving exit
    const prodByBaseW = new Map<string, number>();
    if (this.bwPolicy) {
      for (let i = 0; i < this.bwPolicy.prodStates.length; i++) {
        const [bs, w] = this.bwPolicy.prodStates[i]!;
        prodByBaseW.set(`${bs}:${w}`, i);
      }
    }

    const domSet = new Set(this.domScc);
    const validEntryTargets = new Set<number>();
    for (const [sIn, list] of gadgetsByIn) {
      if (list.some((g) => domSet.has(g.stateOut))) validEntryTargets.add(sIn);
    }

    // Steer up to 8 steps toward a pass-through entry state
    if (this.bwPolicy && this.currentProdIdx !== null) {
      const steer = computeBoundedSteering(this.bwPolicy, validEntryTargets);
      let guard = 0;
      while (guard < 10 && !steer.targetProdIndices.has(this.currentProdIdx)) {
        const hop = steer.nextHop.get(this.currentProdIdx);
        if (hop === undefined) break;
        const [bs, nw] = this.bwPolicy.prodStates[hop]!;
        this.appendStateTransition(bs, hop, nw);
        guard++;
      }
    } else if (!validEntryTargets.has(this.currentStateIdx)) {
      // Short BFS steering inside dominant SCC
      const path = this.bfsInDominantScc(this.currentStateIdx, validEntryTargets, 10);
      if (!path) return false;
      for (const nextBase of path) {
        const nw = this.currentWinding + this.graph.turns[nextBase]!;
        this.appendStateTransition(nextBase, null, nw);
      }
    }

    const candidates = gadgetsByIn.get(this.currentStateIdx);
    if (!candidates || candidates.length === 0) return false;

    // Shuffle candidate gadgets deterministically and pick first that passes global verification
    const shuffled = [...candidates];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = shuffled[i]!;
      shuffled[i] = shuffled[j]!;
      shuffled[j] = tmp;
    }

    for (const g of shuffled) {
      if (!domSet.has(g.stateOut)) continue;
      let outProd: number | null = null;
      let outW = this.currentWinding + g.deltaW;
      if (this.bwPolicy) {
        const clamped = prodByBaseW.get(`${g.stateOut}:${outW}`);
        if (clamped === undefined) continue;
        outProd = clamped;
      }

      // Tentatively attach room + exit stub and verify exact floor-plan realizability
      const snapshotLen = this.nodes.length;
      const snapshotEdges = this.edges.length;
      const snapshotRooms = this.rooms.length;
      const snapshotBb = this.backboneIds.length;
      const snapshotTl = this.timeline.length;
      const snapshotWb = this.windingAtBackbone.length;

      const doorInNodeId = this.backboneIds[this.backboneIds.length - 1]!;
      const doorInVc = this.nodes[doorInNodeId]!.virtualCoord;
      const rTiles = roomTiles(g.origin, g.rw, g.rh);
      const roomId = this.rooms.length;
      const rNodeByTile = new Map<TileKey, number>();
      const roomNodeIds: number[] = [];

      // Upgrade doorInNode to room tile and create the remaining room tiles
      for (const rt of rTiles) {
        if (tileEq(rt, g.doorIn)) {
          rNodeByTile.set(tileKey(rt), doorInNodeId);
          roomNodeIds.push(doorInNodeId);
          this.nodes[doorInNodeId] = {
            ...this.nodes[doorInNodeId]!,
            kind: "room",
            roomId,
          };
        } else {
          const vc: Tile = [doorInVc[0] + (rt[0] - g.doorIn[0]), doorInVc[1] + (rt[1] - g.doorIn[1])];
          const nid = this.addNode(rt, vc, "room", roomId, null);
          rNodeByTile.set(tileKey(rt), nid);
          roomNodeIds.push(nid);
        }
      }

      for (let i = 0; i < rTiles.length; i++) {
        for (let j = i + 1; j < rTiles.length; j++) {
          if (d1(rTiles[i]!, rTiles[j]!) === 1) {
            const a = rNodeByTile.get(tileKey(rTiles[i]!))!;
            const b = rNodeByTile.get(tileKey(rTiles[j]!))!;
            this.addEdge(a, b);
          }
        }
      }

      const doorOutNodeId = rNodeByTile.get(tileKey(g.doorOut))!;
      const [, c1Out, c2Out] = this.graph.states[g.stateOut]!;
      const doorOutVc = this.nodes[doorOutNodeId]!.virtualCoord;
      const c1Id = this.addNode(
        c1Out,
        [doorOutVc[0] + (c1Out[0] - g.doorOut[0]), doorOutVc[1] + (c1Out[1] - g.doorOut[1])],
        "corridor",
        null,
        this.backboneIds.length + 1
      );
      const c2Id = this.addNode(
        c2Out,
        [doorOutVc[0] + (c2Out[0] - g.doorOut[0]), doorOutVc[1] + (c2Out[1] - g.doorOut[1])],
        "corridor",
        null,
        this.backboneIds.length + 2
      );
      this.addEdge(doorOutNodeId, c1Id);
      this.addEdge(c1Id, c2Id);

      // Verify exact realizability in O(1) via incremental local verifier
      const affected = [doorInNodeId];
      for (let nid = snapshotLen; nid < this.nodes.length; nid++) affected.push(nid);
      const check = checkFloorPlanLocal(
        this.playArea.width,
        this.playArea.height,
        this.nodePositions,
        this.adj,
        this.edgeSet,
        affected,
        "box"
      );
      if (!check.valid) {
        this.rollback(snapshotLen, snapshotEdges, snapshotRooms, snapshotBb, snapshotTl, snapshotWb, doorInNodeId);
        continue;
      }

      // Compute shortest internal walk inside room from doorIn -> doorOut for smooth timeline animation
      const internalPath = this.shortestPathInSubset(doorInNodeId, doorOutNodeId, new Set(roomNodeIds));
      for (let i = 1; i < internalPath.length; i++) {
        this.timeline.push(internalPath[i]!);
      }
      this.timeline.push(c1Id, c2Id);
      this.backboneIds.push(doorOutNodeId, c1Id, c2Id);
      this.windingAtBackbone.push(outW, outW, outW);

      this.rooms.push({
        id: roomId,
        origin: g.origin,
        width: g.rw,
        height: g.rh,
        role: "passthrough",
        nodeIds: roomNodeIds,
        doorNodeIds: [doorInNodeId, doorOutNodeId],
      });

      this.currentStateIdx = g.stateOut;
      this.currentProdIdx = outProd;
      this.currentWinding = outW;
      const stepNow = this.backboneIds.length;
      for (const rt of rTiles) this.lastVisitStep.set(tileKey(rt), stepNow - 2);
      this.lastVisitStep.set(tileKey(c1Out), stepNow - 1);
      this.lastVisitStep.set(tileKey(c2Out), stepNow);
      return true;
    }

    return false;
  }

  /**
   * Graft valid dead-end alcoves/spurs onto eligible corridor backbone vertices.
   * Verified against exact local realizability. Pass `minBackboneIndex` when streaming
   * ahead so spurs are never grafted onto already-visible or already-visited tiles.
   */
  attachDeadEndSpurs(
    maxCount = 4,
    minSpacing = 4,
    maxDepth = 2,
    minBackboneIndex = 2
  ): number {
    let grafted = 0;
    let lastBbIdx = -minSpacing;
    const nBb = this.backboneIds.length;
    const startIdx = Math.max(2, minBackboneIndex);

    for (let i = startIdx; i < nBb - 2 && grafted < maxCount; i++) {
      if (i - lastBbIdx < minSpacing) continue;
      const idM2 = this.backboneIds[i - 2]!;
      const idM1 = this.backboneIds[i - 1]!;
      const id0 = this.backboneIds[i]!;
      const idP1 = this.backboneIds[i + 1]!;
      const idP2 = this.backboneIds[i + 2]!;
      const n0 = this.nodes[id0]!;
      if (n0.kind !== "corridor") continue;
      if (this.nodes[idM1]!.kind !== "corridor" || this.nodes[idP1]!.kind !== "corridor") continue;
      // Skip if this vertex already has a branch
      if (this.adj[id0]!.length > 2) continue;

      const cands = validAlcoveCandidates(
        this.nodes[idM2]!.tile,
        this.nodes[idM1]!.tile,
        n0.tile,
        this.nodes[idP1]!.tile,
        this.nodes[idP2]!.tile,
        this.graph.walkable
      );
      if (cands.length === 0) continue;

      const u1 = cands[Math.floor(this.rng() * cands.length)]!;
      const snapNodes = this.nodes.length;
      const snapEdges = this.edges.length;
      const u1Vc: Tile = [n0.virtualCoord[0] + (u1[0] - n0.tile[0]), n0.virtualCoord[1] + (u1[1] - n0.tile[1])];
      const u1Id = this.addNode(u1, u1Vc, "spur", null, null);
      this.addEdge(id0, u1Id);

      if (
        !checkFloorPlanLocal(
          this.playArea.width,
          this.playArea.height,
          this.nodePositions,
          this.adj,
          this.edgeSet,
          [id0, u1Id],
          "box"
        ).valid
      ) {
        this.rollbackSpur(snapNodes, snapEdges);
        continue;
      }

      // Optionally deepen spur up to `maxDepth` tiles if valid.
      // Prefer 90-degree L-turns (especially onto outer-perimeter tiles!) so balcony spurs
      // naturally gain a dark stone entry vestibule hiding the open cliff from the corridor.
      let tipId = u1Id;
      let prevTile = n0.tile;
      for (let d = 1; d < maxDepth; d++) {
        const tipNode = this.nodes[tipId]!;
        const inDx = tipNode.tile[0] - prevTile[0];
        const inDy = tipNode.tile[1] - prevTile[1];
        const scoreDir = ([dx, dy]: readonly [number, number]): number => {
          const isTurn = dx * inDx + dy * inDy === 0 ? 2 : 0;
          const nx = tipNode.tile[0] + dx;
          const ny = tipNode.tile[1] + dy;
          const isPerimeter =
            nx === 0 || nx === this.playArea.width - 1 || ny === 0 || ny === this.playArea.height - 1 ? 1 : 0;
          return isTurn + isPerimeter;
        };
        const dirs = [...DIRS].sort((a, b) => scoreDir(b) - scoreDir(a));
        let extended = false;
        for (const [dx, dy] of dirs) {
          const nxt: Tile = [tipNode.tile[0] + dx, tipNode.tile[1] + dy];
          if (!this.graph.walkable.has(tileKey(nxt)) || tileEq(nxt, prevTile)) continue;
          const sN = this.nodes.length;
          const sE = this.edges.length;
          const nxtVc: Tile = [tipNode.virtualCoord[0] + dx, tipNode.virtualCoord[1] + dy];
          const nxtId = this.addNode(nxt, nxtVc, "spur", null, null);
          this.addEdge(tipId, nxtId);
          if (
            checkFloorPlanLocal(
              this.playArea.width,
              this.playArea.height,
              this.nodePositions,
              this.adj,
              this.edgeSet,
              [tipId, nxtId],
              "box"
            ).valid
          ) {
            prevTile = tipNode.tile;
            tipId = nxtId;
            extended = true;
            break;
          } else {
            this.rollbackSpur(sN, sE);
          }
        }
        if (!extended) break;
      }

      grafted++;
      lastBbIdx = i;
    }

    return grafted;
  }

  /**
   * Steer cleanly into a valid 1-exit final room via exact backward BFS
   * (guaranteed <= 4-5 steps on G_5/G_6 even inside the cable-safe winding cap!).
   * Returns `{ stepsTaken, room }` or null if unsupported on this play area.
   */
  steerToFinalRoom(size: RoomSize = { width: 2, height: 2 }): { stepsTaken: number; room: PlacedRoom } | null {
    if (this.finalized || this.currentStateIdx === null) return null;
    const ra = this.getRoomAnalysis(size.width, size.height, false);
    if (ra.oneExitFinals.length === 0) return null;

    let stepsTaken = 0;
    if (this.bwPolicy && this.currentProdIdx !== null) {
      const key = `${size.width}x${size.height}`;
      let bs = this.boundedSteerCache.get(key);
      if (!bs) {
        bs = computeBoundedSteering(this.bwPolicy, ra.oneExitRecEntryStates);
        this.boundedSteerCache.set(key, bs);
      }
      if (!bs.dist.has(this.currentProdIdx)) return null;
      while (!bs.targetProdIndices.has(this.currentProdIdx)) {
        const hop = bs.nextHop.get(this.currentProdIdx);
        if (hop === undefined) return null;
        const [bsIdx, nw] = this.bwPolicy.prodStates[hop]!;
        this.appendStateTransition(bsIdx, hop, nw);
        stepsTaken++;
      }
    } else {
      if (!ra.steerDist.has(this.currentStateIdx)) return null;
      while (!ra.oneExitRecEntryStates.has(this.currentStateIdx)) {
        const hop = ra.steerNextHop.get(this.currentStateIdx);
        if (hop === undefined) return null;
        const nw = this.currentWinding + this.graph.turns[hop]!;
        this.appendStateTransition(hop, null, nw);
        stepsTaken++;
      }
    }

    // Attach a valid 1-exit final room matching currentStateIdx
    const matching = ra.oneExitFinals.filter((f) => f.stateIdx === this.currentStateIdx);
    for (const f of matching) {
      const snapN = this.nodes.length;
      const snapE = this.edges.length;
      const snapR = this.rooms.length;
      const snapBb = this.backboneIds.length;
      const snapTl = this.timeline.length;
      const snapWb = this.windingAtBackbone.length;

      const doorNodeId = this.backboneIds[this.backboneIds.length - 1]!;
      const doorVc = this.nodes[doorNodeId]!.virtualCoord;
      const rTiles = roomTiles(f.origin, f.rw, f.rh);
      const roomId = this.rooms.length;
      const rNodeByTile = new Map<TileKey, number>();
      const roomNodeIds: number[] = [];

      for (const rt of rTiles) {
        if (tileEq(rt, f.door)) {
          rNodeByTile.set(tileKey(rt), doorNodeId);
          roomNodeIds.push(doorNodeId);
          this.nodes[doorNodeId] = { ...this.nodes[doorNodeId]!, kind: "room", roomId };
        } else {
          const vc: Tile = [doorVc[0] + (rt[0] - f.door[0]), doorVc[1] + (rt[1] - f.door[1])];
          const nid = this.addNode(rt, vc, "room", roomId, null);
          rNodeByTile.set(tileKey(rt), nid);
          roomNodeIds.push(nid);
        }
      }
      for (let i = 0; i < rTiles.length; i++) {
        for (let j = i + 1; j < rTiles.length; j++) {
          if (d1(rTiles[i]!, rTiles[j]!) === 1) {
            this.addEdge(rNodeByTile.get(tileKey(rTiles[i]!))!, rNodeByTile.get(tileKey(rTiles[j]!))!);
          }
        }
      }

      const affected = [doorNodeId];
      for (let nid = snapN; nid < this.nodes.length; nid++) affected.push(nid);
      if (
        !checkFloorPlanLocal(
          this.playArea.width,
          this.playArea.height,
          this.nodePositions,
          this.adj,
          this.edgeSet,
          affected,
          "box"
        ).valid
      ) {
        this.rollback(snapN, snapE, snapR, snapBb, snapTl, snapWb, doorNodeId);
        continue;
      }

      const room: PlacedRoom = {
        id: roomId,
        origin: f.origin,
        width: f.rw,
        height: f.rh,
        role: "final",
        nodeIds: roomNodeIds,
        doorNodeIds: [doorNodeId],
      };
      this.rooms.push(room);
      // Add one step inside the final room to the timeline so the player finishes inside the chamber
      const innerNode = roomNodeIds.find((id) => id !== doorNodeId && d1(this.nodes[id]!.tile, f.door) === 1);
      if (innerNode !== undefined) this.timeline.push(innerNode);
      this.finalized = true;
      return { stepsTaken, room };
    }

    return null;
  }

  // --- World Queries (Public Game & Explorer Rendering API) ---

  getNodes(): readonly VirtualNode[] {
    return this.nodes;
  }

  getEdges(): readonly (readonly [number, number])[] {
    return this.edges;
  }

  getRooms(): readonly PlacedRoom[] {
    return this.rooms;
  }

  getTimeline(): readonly number[] {
    return this.timeline;
  }

  getBackboneLength(): number {
    return this.backboneIds.length;
  }

  getNeighbors(nodeId: number): readonly number[] {
    return this.adj[nodeId] ?? [];
  }

  /** Monotonic version counter incremented whenever graph topology or node metadata changes. */
  getGraphVersion(): number {
    return this.graphVersion;
  }

  toFloorPlanGraph(): FloorPlanGraph {
    return {
      width: this.playArea.width,
      height: this.playArea.height,
      pos: this.nodePositions.slice(),
      edges: this.edges,
    };
  }

  /**
   * Primary 3D/VR & Player-View query: returns the exact solid world geometry
   * inside the player's 3x3 lantern box around `playerNodeId` in O(1) time.
   */
  getVisibleWorld(playerNodeId: number): VisibleWorld {
    const playerTile = this.nodes[playerNodeId]!.tile;
    const [px, py] = playerTile;

    // Local BFS inside Chebyshev radius 1 around playerTile using incremental `this.adj`
    const seen = new Set<number>([playerNodeId]);
    const comp: number[] = [playerNodeId];
    for (let head = 0; head < comp.length; head++) {
      const u = comp[head]!;
      for (const v of this.adj[u]!) {
        if (!seen.has(v)) {
          const vt = this.nodePositions[v]!;
          if (Math.abs(vt[0] - px) <= 1 && Math.abs(vt[1] - py) <= 1) {
            seen.add(v);
            comp.push(v);
          }
        }
      }
    }

    const nodeByTile = new Map<TileKey, number>();
    for (const nid of comp) {
      nodeByTile.set(tileKey(this.nodePositions[nid]!), nid);
    }

    const cells: VisibleTileCell[] = [];
    for (let dy = 1; dy >= -1; dy--) {
      for (let dx = -1; dx <= 1; dx++) {
        const t: Tile = [px + dx, py + dy];
        if (!inGrid(this.playArea.width, this.playArea.height, t)) continue;
        const k = tileKey(t);
        const nid = nodeByTile.get(k) ?? null;
        const node = nid !== null ? this.nodes[nid]! : null;

        // Compute walls from the node's INTRINSIC graph edges `this.adj[nid]` rather than
        // clipping against `V_box(playerNodeId)`. That guarantees a visible tile's walls
        // never flip when a tile 2 steps away enters or leaves V_box!
        const hasOpen = (nx: number, ny: number): boolean => {
          if (nid === null) return false;
          for (const nbId of this.adj[nid]!) {
            const nt = this.nodePositions[nbId]!;
            if (nt[0] === nx && nt[1] === ny) return true;
          }
          return false;
        };

        const walls: TileWalls = {
          N: !hasOpen(t[0], t[1] + 1),
          E: !hasOpen(t[0] + 1, t[1]),
          S: !hasOpen(t[0], t[1] - 1),
          W: !hasOpen(t[0] - 1, t[1]),
        };

        cells.push({
          tile: t,
          isFloor: nid !== null,
          isBlocked: this.blockedSet.has(k),
          virtualNodeId: nid,
          kind: node ? node.kind : null,
          roomId: node ? node.roomId : null,
          walls,
        });
      }
    }

    return {
      playerNodeId,
      playerTile,
      visibleNodeIds: comp,
      cells,
    };
  }

  /**
   * God-View & Explorer snapshot at `playerNodeId` (optionally comparing against `prevNodeId`
   * and computing out-of-view tile flips up to timeline index `timelineIdx`).
   */
  getPhysicalSnapshot(
    playerNodeId: number,
    prevNodeId: number | null = null,
    timelineIdx?: number
  ): PhysicalGridSnapshot {
    const fp = this.toFloorPlanGraph();
    const adj = this.adj;
    const vis = floorPlanVisibleSet(fp, adj, playerNodeId, "box");
    const comp = visibleComponent(fp, adj, playerNodeId, vis);
    const playerTile = this.nodes[playerNodeId]!.tile;

    const visibleBoxTiles: Tile[] = [];
    for (let x = 0; x < this.playArea.width; x++) {
      for (let y = 0; y < this.playArea.height; y++) {
        if (dInf(playerTile, [x, y]) <= 1) visibleBoxTiles.push([x, y]);
      }
    }

    const overlapTiles: Tile[] = [];
    if (prevNodeId !== null && prevNodeId < this.nodes.length) {
      const prevTile = this.nodes[prevNodeId]!.tile;
      for (const t of visibleBoxTiles) {
        if (dInf(prevTile, t) <= 1) overlapTiles.push(t);
      }
    }

    const visibleNodeByTile: Record<TileKey, number> = {};
    const visibleFloorTiles: Tile[] = [];
    const activeRooms = new Set<number>();
    for (const nid of comp) {
      const n = this.nodes[nid]!;
      visibleNodeByTile[tileKey(n.tile)] = nid;
      visibleFloorTiles.push(n.tile);
      if (n.roomId !== null) activeRooms.add(n.roomId);
    }

    // Detect tiles inside V_t whose Floor/Wall status flipped since last seen along timeline
    const flippedTiles: Tile[] = [];
    if (timelineIdx !== undefined && timelineIdx > 0) {
      const lastSeenState = new Map<TileKey, boolean>();
      const end = Math.min(timelineIdx, this.timeline.length - 1);
      for (let s = 0; s < end; s++) {
        const snid = this.timeline[s]!;
        const svis = floorPlanVisibleSet(fp, adj, snid, "box");
        const scomp = visibleComponent(fp, adj, snid, svis);
        const sfloors = new Set(scomp.map((id) => tileKey(this.nodes[id]!.tile)));
        for (const tk of svis) lastSeenState.set(tk, sfloors.has(tk));
      }
      const curFloors = new Set(visibleFloorTiles.map(tileKey));
      for (const t of visibleBoxTiles) {
        const tk = tileKey(t);
        const prev = lastSeenState.get(tk);
        if (prev !== undefined && prev !== curFloors.has(tk)) {
          flippedTiles.push(t);
        }
      }
    }

    return {
      width: this.playArea.width,
      height: this.playArea.height,
      playerNodeId,
      playerTile,
      visibleBoxTiles,
      overlapTiles,
      visibleFloorTiles,
      visibleNodeByTile,
      flippedTiles,
      activeRoomIds: [...activeRooms],
    };
  }

  /** Compute live summary metrics & exact verifier status for the active floor plan. */
  getTelemetry(upToTimelineIdx?: number): SessionTelemetry {
    const fp = this.toFloorPlanGraph();
    const checkBox = this.nodes.length > 0 ? checkFloorPlan(fp, "box").valid : true;
    const checkOcc = this.nodes.length > 0 ? checkFloorPlan(fp, "occ").valid : true;

    const end =
      upToTimelineIdx === undefined
        ? this.timeline.length - 1
        : Math.max(0, Math.min(upToTimelineIdx, this.timeline.length - 1));

    const uniqueTiles = new Set<TileKey>();
    const lastSeenTile = new Map<TileKey, number>();
    let minGap: number | null = null;
    let lastGap: number | null = null;

    const windingSeries: number[] = [];
    let accW = 0;
    for (let s = 0; s <= end && s < this.timeline.length; s++) {
      const t = this.nodes[this.timeline[s]!]!.tile;
      const tk = tileKey(t);
      uniqueTiles.add(tk);
      const prevStep = lastSeenTile.get(tk);
      if (prevStep !== undefined && s - prevStep > 1) {
        const g = s - prevStep;
        lastGap = g;
        if (minGap === null || g < minGap) minGap = g;
      }
      lastSeenTile.set(tk, s);

      if (s >= 2) {
        const t0 = this.nodes[this.timeline[s - 2]!]!.tile;
        const t1 = this.nodes[this.timeline[s - 1]!]!.tile;
        if (!tileEq(t0, t)) {
          accW += turnOfTriple(t0, t1, t);
        }
      }
      windingSeries.push(accW);
    }

    // Total wall flip events along timeline up to `end`
    const adj = this.adj;
    const lastState = new Map<TileKey, boolean>();
    let totalWallFlips = 0;
    for (let s = 0; s <= end && s < this.timeline.length; s++) {
      const nid = this.timeline[s]!;
      const vis = floorPlanVisibleSet(fp, adj, nid, "box");
      const comp = visibleComponent(fp, adj, nid, vis);
      const floors = new Set(comp.map((id) => tileKey(this.nodes[id]!.tile)));
      for (const tk of vis) {
        const isF = floors.has(tk);
        const prev = lastState.get(tk);
        if (prev !== undefined && prev !== isF) totalWallFlips++;
        lastState.set(tk, isF);
      }
    }

    let maxAbsW = 0;
    for (const w of windingSeries) if (Math.abs(w) > maxAbsW) maxAbsW = Math.abs(w);

    return {
      totalNodes: this.nodes.length,
      backboneLength: Math.max(0, this.timeline.length - 1),
      uniquePhysicalTilesVisited: uniqueTiles.size,
      windingSeries,
      currentWinding: windingSeries[windingSeries.length - 1] ?? 0,
      maxAbsWinding: maxAbsW,
      minRevisitGap: minGap,
      lastRevisitGap: lastGap,
      totalWallFlips,
      validBox: checkBox,
      validOcc: checkOcc,
    };
  }

  // --- Internal helpers ---

  private getRoomAnalysis(rw: number, rh: number, needPassthrough: boolean): RoomAnalysis {
    const key = `${rw}x${rh}`;
    const cached = this.roomAnalyses.get(key);
    if (cached && (!needPassthrough || cached.passthroughGadgets.length > 0)) {
      return cached;
    }
    const ra = analyzeRooms(this.graph, this.sccs, rw, rh, needPassthrough);
    this.roomAnalyses.set(key, ra);
    return ra;
  }

  private sampleNextState(): { nextBaseState: number; nextProdIdx: number | null; nextWinding: number } | null {
    const stepNow = this.backboneIds.length;
    const alpha = this.revisitAvoidance;

    if (this.bwPolicy && this.currentProdIdx !== null) {
      const nbrs = this.bwPolicy.nbrs[this.currentProdIdx]!;
      const baseProbs = this.bwPolicy.probs[this.currentProdIdx]!;
      if (nbrs.length === 0) return null;

      let total = 0;
      const weights: number[] = [];
      for (let i = 0; i < nbrs.length; i++) {
        const j = nbrs[i]!;
        const [baseState] = this.bwPolicy.prodStates[j]!;
        const nextTile = this.graph.states[baseState]![2];
        const prevStep = this.lastVisitStep.get(tileKey(nextTile));
        const factor =
          alpha > 0 && prevStep !== undefined ? Math.exp(-alpha / Math.max(1, stepNow - prevStep)) : 1.0;
        const w = baseProbs[i]! * factor;
        weights.push(w);
        total += w;
      }

      let r = this.rng() * total;
      let chosen = nbrs[nbrs.length - 1]!;
      for (let i = 0; i < nbrs.length; i++) {
        r -= weights[i]!;
        if (r <= 0) {
          chosen = nbrs[i]!;
          break;
        }
      }
      const [nextBase, nextW] = this.bwPolicy.prodStates[chosen]!;
      return { nextBaseState: nextBase, nextProdIdx: chosen, nextWinding: nextW };
    }

    if (!this.basePolicy || this.currentStateIdx === null) return null;
    const localIdx = this.basePolicy.comp.indexOf(this.currentStateIdx);
    if (localIdx < 0) return null;
    const nbrs = this.basePolicy.nbrs[localIdx]!;
    const baseProbs = this.basePolicy.probs[localIdx]!;
    if (nbrs.length === 0) return null;

    let total = 0;
    const weights: number[] = [];
    for (let i = 0; i < nbrs.length; i++) {
      const baseState = this.basePolicy.comp[nbrs[i]!]!;
      const nextTile = this.graph.states[baseState]![2];
      const prevStep = this.lastVisitStep.get(tileKey(nextTile));
      const factor =
        alpha > 0 && prevStep !== undefined ? Math.exp(-alpha / Math.max(1, stepNow - prevStep)) : 1.0;
      const w = baseProbs[i]! * factor;
      weights.push(w);
      total += w;
    }

    let r = this.rng() * total;
    let chosenLocal = nbrs[nbrs.length - 1]!;
    for (let i = 0; i < nbrs.length; i++) {
      r -= weights[i]!;
      if (r <= 0) {
        chosenLocal = nbrs[i]!;
        break;
      }
    }
    const nextBase = this.basePolicy.comp[chosenLocal]!;
    const nextW = this.currentWinding + this.graph.turns[nextBase]!;
    return { nextBaseState: nextBase, nextProdIdx: null, nextWinding: nextW };
  }

  private appendStateTransition(nextBaseState: number, nextProdIdx: number | null, nextWinding: number): void {
    const [, prevTile, nextTile] = this.graph.states[nextBaseState]!;
    const prevId = this.backboneIds[this.backboneIds.length - 1]!;
    const prevVc = this.nodes[prevId]!.virtualCoord;
    const vc: Tile = [prevVc[0] + (nextTile[0] - prevTile[0]), prevVc[1] + (nextTile[1] - prevTile[1])];
    const id = this.addNode(nextTile, vc, "corridor", null, this.backboneIds.length);
    this.addEdge(prevId, id);
    this.backboneIds.push(id);
    this.timeline.push(id);
    this.windingAtBackbone.push(nextWinding);
    this.lastVisitStep.set(tileKey(nextTile), this.backboneIds.length - 1);
    this.currentStateIdx = nextBaseState;
    this.currentProdIdx = nextProdIdx;
    this.currentWinding = nextWinding;
  }

  private bfsInDominantScc(
    start: number,
    targets: ReadonlySet<number>,
    maxSteps: number
  ): number[] | null {
    const domSet = new Set(this.domScc);
    const parent = new Map<number, number>();
    const depth = new Map<number, number>([[start, 0]]);
    const queue: number[] = [start];
    for (let h = 0; h < queue.length; h++) {
      const u = queue[h]!;
      const d = depth.get(u)!;
      if (d >= maxSteps) continue;
      for (const v of this.graph.adj[u]!) {
        if (!domSet.has(v) || depth.has(v)) continue;
        depth.set(v, d + 1);
        parent.set(v, u);
        if (targets.has(v)) {
          const path: number[] = [];
          let cur = v;
          while (cur !== start) {
            path.push(cur);
            cur = parent.get(cur)!;
          }
          path.reverse();
          return path;
        }
        queue.push(v);
      }
    }
    return null;
  }

  private shortestPathInSubset(start: number, goal: number, allowed: ReadonlySet<number>): number[] {
    if (start === goal) return [start];
    const parent = new Map<number, number>();
    const seen = new Set<number>([start]);
    const q: number[] = [start];
    for (let h = 0; h < q.length; h++) {
      const u = q[h]!;
      for (const v of this.adj[u]!) {
        if (!allowed.has(v) || seen.has(v)) continue;
        seen.add(v);
        parent.set(v, u);
        if (v === goal) {
          const path: number[] = [];
          let cur = goal;
          while (cur !== start) {
            path.push(cur);
            cur = parent.get(cur)!;
          }
          path.push(start);
          path.reverse();
          return path;
        }
        q.push(v);
      }
    }
    return [start, goal];
  }

  private resetGraph(): void {
    this.nodes = [];
    this.nodePositions = [];
    this.edges = [];
    this.edgeSet.clear();
    this.adj = [];
    this.rooms = [];
    this.backboneIds = [];
    this.timeline = [];
    this.windingAtBackbone = [];
    this.currentStateIdx = null;
    this.currentProdIdx = null;
    this.currentWinding = 0;
    this.lastVisitStep.clear();
    this.finalized = false;
    this.graphVersion++;
  }

  private addNode(
    tile: Tile,
    virtualCoord: Tile,
    kind: VirtualNode["kind"],
    roomId: number | null,
    backboneIndex: number | null
  ): number {
    const id = this.nodes.length;
    this.nodes.push({ id, tile, virtualCoord, kind, roomId, backboneIndex });
    this.nodePositions.push(tile);
    this.adj.push([]);
    this.graphVersion++;
    return id;
  }

  private addEdge(u: number, v: number): void {
    const ek = `${Math.min(u, v)}:${Math.max(u, v)}`;
    if (this.edgeSet.has(ek)) return;
    this.edgeSet.add(ek);
    this.edges.push([u, v]);
    this.adj[u]!.push(v);
    this.adj[v]!.push(u);
    this.graphVersion++;
  }

  private rollbackSpur(snapNodes: number, snapEdges: number): void {
    while (this.edges.length > snapEdges) {
      const [u, v] = this.edges.pop()!;
      this.edgeSet.delete(`${Math.min(u, v)}:${Math.max(u, v)}`);
      this.adj[u] = this.adj[u]!.filter((x) => x !== v);
      this.adj[v] = this.adj[v]!.filter((x) => x !== u);
    }
    this.nodes.length = snapNodes;
    this.nodePositions.length = snapNodes;
    this.adj.length = snapNodes;
    this.graphVersion++;
  }

  private rollback(
    snapNodes: number,
    snapEdges: number,
    snapRooms: number,
    snapBb: number,
    snapTl: number,
    snapWb: number,
    restoredDoorId: number
  ): void {
    this.rollbackSpur(snapNodes, snapEdges);
    this.rooms.length = snapRooms;
    this.backboneIds.length = snapBb;
    this.timeline.length = snapTl;
    this.windingAtBackbone.length = snapWb;
    this.nodes[restoredDoorId] = {
      ...this.nodes[restoredDoorId]!,
      kind: "corridor",
      roomId: null,
    };
    this.graphVersion++;
  }
}

/** Convenience factory for game and explorer consumers. */
export function createSpaceSession(config: SessionConfig): SpaceSession {
  return new SpaceSession(config);
}
