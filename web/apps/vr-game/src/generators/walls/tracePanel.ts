import * as THREE from "three";
import {
  CLASSIC_M_PUZZLE,
  generateEulerPuzzle,
  type EulerPuzzle,
  type TraceDifficulty,
  type TraceVisualState,
} from "../../mechanisms/eulerGraph.js";
import { TRACE_DRAWER_START } from "../../mechanisms/trace.js";
import { GeometryBatcher } from "../core/geometryBatcher.js";
import { bindPose } from "../core/mechanismPose.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import type { MechanismClosure } from "../core/types.js";
import { buildCutGem, buildGoldCoinProp } from "../props/collectibles/goldCoin.js";
import { irregularStonesKit } from "./stoneWalls.js";
import { buildBay, clearanceSlotKit, recess } from "./vaultBays.js";

const EDGE_STRIP_THICKNESS = 0.0086;

function createEdgeInlayMesh(mats: WallBuildContext["mats"], puzzle: EulerPuzzle): {
  mesh: THREE.InstancedMesh;
  applyLive: (state: TraceVisualState | null) => void;
  applyCanonicalProgress: (t: number, cap: number) => void;
} {
  // Unit-length quad of physical strip height (`y in [-4.3mm, +4.3mm]`), scaled along X per edge (1 draw call)
  const geo = new THREE.PlaneGeometry(1, EDGE_STRIP_THICKNESS);
  geo.translate(0.5, 0, 0);
  const count = Math.max(1, puzzle.edges.length);
  const mesh = new THREE.InstancedMesh(geo, mats.collectibleMetal, count);
  mesh.name = "trace_gold_inlay";
  mesh.frustumCulled = false;
  mesh.visible = false;

  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);

  const setEdgeBar = (edgeIdx: number, fromIdx: number, toIdx: number, frac: number) => {
    if (frac <= 0.001) {
      mesh.setMatrixAt(edgeIdx, hiddenMat);
      return;
    }
    const [ax, ay] = puzzle.vertices[fromIdx]!;
    const [bx, by] = puzzle.vertices[toIdx]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) * Math.min(1, frac);
    const angle = Math.atan2(dy, dx);
    // Tiny deterministic Z layer per edge avoids any crossing coplanarity
    pos.set(ax, ay, 0.0052 + (edgeIdx % 4) * 0.00045);
    quat.setFromAxisAngle(zAxis, angle);
    scl.set(Math.max(0.001, len), 1, 1);
    mat4.compose(pos, quat, scl);
    mesh.setMatrixAt(edgeIdx, mat4);
  };

  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, hiddenMat);
  mesh.instanceMatrix.needsUpdate = true;

  const applyLive = (state: TraceVisualState | null) => {
    if (!state || (state.usedEdges.size === 0 && state.activeEdge === null)) {
      for (let i = 0; i < count; i++) mesh.setMatrixAt(i, hiddenMat);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = false;
      return;
    }
    for (let i = 0; i < puzzle.edges.length; i++) {
      const e = puzzle.edges[i]!;
      if (state.usedEdges.has(i)) {
        setEdgeBar(i, e.a, e.b, 1);
      } else if (state.activeEdge === i && state.activeFrac > 0.001) {
        const to = e.a === state.activeFrom ? e.b : e.a;
        setEdgeBar(i, state.activeFrom, to, state.activeFrac);
      } else {
        mesh.setMatrixAt(i, hiddenMat);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = true;
  };

  const applyCanonicalProgress = (t: number, cap: number) => {
    if (t <= 0.0001) {
      for (let i = 0; i < count; i++) mesh.setMatrixAt(i, hiddenMat);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = false;
      return;
    }
    const u = Math.min(1, t / cap);
    const total = puzzle.canonicalEdges.length;
    const scaled = u * total;
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, hiddenMat);
    for (let step = 0; step < total; step++) {
      const edgeIdx = puzzle.canonicalEdges[step]!;
      const fromIdx = puzzle.canonicalTrail[step]!;
      const toIdx = puzzle.canonicalTrail[step + 1]!;
      const frac = Math.max(0, Math.min(1, scaled - step));
      if (frac > 0.001) setEdgeBar(edgeIdx, fromIdx, toIdx, frac);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = true;
  };

  return { mesh, applyLive, applyCanonicalProgress };
}

function emitTabletFace(
  ctx: WallBuildContext,
  batch: GeometryBatcher,
  host: THREE.Group,
  cy: number,
  puzzle: EulerPuzzle,
  hasDrawer: boolean,
  drawerGroup?: THREE.Group,
  drawerShelf?: readonly [number, number, number],
  drawerClosures?: readonly MechanismClosure[]
): void {
  const face = -ctx.tileSize / 2;
  const m = ctx.mats;

  // Rough dressed limestone surround + wet dark slate face (strictly proud of masonry, zero Z-fighting)
  batch.addBeveledStone(m.trimStone, {
    x0: -0.146, x1: 0.146, y0: cy - 0.144, y1: cy + 0.144, zBase: face, depth: 0.018,
    uvPhaseX: 0, uvPhaseY: 0, bevel: 0.009, tone: [0.58, 0.58, 0.55],
  });
  ctx.contacts?.boxes.push({ x0: -0.146, x1: 0.146, y0: cy - 0.144, y1: cy + 0.144, z0: 0, z1: 0.023, material: "stone" });

  // Subtle corner forged-iron pins anchoring the slate slab
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      batch.addBox(m.ironGrate, {
        cx: sx * 0.128, cy: cy + sy * 0.126, cz: face + 0.0195,
        sx: 0.012, sy: 0.012, sz: 0.005, omitBack: true, tone: [0.88, 0.84, 0.78],
      });
    }
  }

  // Carved dark grooves for every puzzle edge (staggered Z by edge%4 avoids crossing coplanarity)
  for (let i = 0; i < puzzle.edges.length; i++) {
    const e = puzzle.edges[i]!;
    const [ax, ay] = puzzle.vertices[e.a]!;
    const [bx, by] = puzzle.vertices[e.b]!;
    const angle = Math.atan2(by - ay, bx - ax);
    const length = Math.hypot(bx - ax, by - ay);
    batch.addBufferGeometry(
      m.pitDarkStone,
      new THREE.BoxGeometry(length, 0.020, 0.0024)
        .translate(length / 2, 0, 0)
        .rotateZ(angle)
        .translate(ax, cy + ay, face + 0.0193 + (i % 4) * 0.00045)
    );
  }

  // Vertex studs: brass circular studs mark valid start endpoints; forged iron studs mark other nodes
  const brassSet = new Set(puzzle.brassStuds);
  for (let i = 0; i < puzzle.vertices.length; i++) {
    const [x, y] = puzzle.vertices[i]!;
    const isStart = brassSet.has(i);
    const stud = new THREE.CylinderGeometry(isStart ? 0.0135 : 0.0115, isStart ? 0.0155 : 0.0135, 0.006, isStart ? 12 : 6)
      .rotateX(Math.PI / 2)
      .translate(x, cy + y, face + 0.0235);
    batch.addBufferGeometry(isStart ? m.brass : m.ironGrate, stud);
  }

  const root = new THREE.Group();
  root.name = "trace_mechanism_root";
  root.position.set(0, cy, face + 0.022);
  host.add(root);

  const inlay = createEdgeInlayMesh(m, puzzle);
  const cap = hasDrawer ? TRACE_DRAWER_START : 1;
  let liveActive = false;
  bindPose(inlay.mesh, (t) => {
    if (liveActive && t > 0 && t < cap) return;
    liveActive = false;
    inlay.applyCanonicalProgress(t, cap);
  });
  root.add(inlay.mesh);

  if (drawerGroup) {
    root.add(drawerGroup);
  }

  const onTrace = (state: TraceVisualState | null) => {
    liveActive = state !== null;
    inlay.applyLive(state);
  };

  if (ctx.addMechanism) {
    ctx.addMechanism({
      root,
      kind: "trace",
      nodeId: ctx.nodeId,
      key: ctx.nodeId + ":" + ctx.cardinal + ":trace",
      touch: new THREE.Box3(new THREE.Vector3(-0.122, -0.114, -0.022), new THREE.Vector3(0.122, 0.114, 0.037)),
      tracePuzzle: puzzle,
      onTrace,
      shelf: drawerShelf,
      lootTier: drawerShelf ? "puzzle" : undefined,
      deepPocket: drawerShelf ? ctx.backingClearance === "exclusive" : undefined,
      openThreshold: drawerShelf ? 0.92 : undefined,
      closures: drawerClosures,
    });
  } else if (drawerShelf) {
    // Studio preview loot visible inside the recessed drawer pocket when scrubbing pose -> 1
    const treasure = new THREE.Group();
    treasure.name = "preview_loot";
    treasure.position.set(...drawerShelf);
    const gem = buildCutGem(m);
    gem.position.set(0, 0.008, 0);
    treasure.add(gem);
    for (const dx of [-0.042, 0.042]) {
      const coin = buildGoldCoinProp(m);
      coin.root.position.set(dx, 0, 0.006);
      treasure.add(coin.root);
    }
    root.add(treasure);
  }
}

/**
 * Live dungeon Eulerian one-stroke puzzle tablet (`trace_tablet`):
 * - Procedurally generates a verified Eulerian graph scaled by `ctx.floorDepth` (Tier 1..3).
 * - Solving all edges without retracing slides open a recessed secret stone shutter below the
 *   tablet, revealing a gem & gold vault pocket.
 */
export const traceTablet: WallKitSpec = {
  id: "trace_tablet",
  label: "Eulerian trace seal & vault",
  artStatus: "polished",
  ...recess,
  emit(ctx, batch, host) {
    const cy = 1.46;
    const slot = { kind: "interactable_mount", id: "trace_tablet", centerY: cy, width: 0.293, height: 0.288 } as const;
    const difficulty = Math.max(1, Math.min(3, ctx.floorDepth ?? 1)) as TraceDifficulty;
    const puzzle = generateEulerPuzzle(ctx.faceSeed, difficulty);

    // Lower recessed secret pocket (`y = 0.95 .. 1.16`), sealed by a lifting stone slab until solved
    const bay = buildBay({ ...ctx, slot }, batch, 0.95, 1.16);
    if (!bay) {
      irregularStonesKit.emit({ ...ctx, slot }, batch, host);
      emitTabletFace(ctx, batch, host, cy, puzzle, false);
      return;
    }

    const { m, depth, r, solid } = bay;
    const innerR = Math.min(r, 0.098);
    for (const sign of [-1, 1]) {
      const a = sign * innerR;
      const b = sign * r;
      if (Math.abs(b - a) > 0.002) {
        solid(m.trimStone, Math.min(a, b), Math.max(a, b), 0.95, 1.16, -depth, 0.012);
      }
    }

    // Moving stone shutter slab mounted inside the recess (`z = face - 0.024 .. face - 0.004`),
    // lifting cleanly up behind the slate tablet when `progress` glides from `0.85 -> 1.0`.
    const shutter = new THREE.Group();
    shutter.name = "socket_trace_shutter";
    const shutterBaseY = 1.055 - cy;
    shutter.position.set(0, shutterBaseY, -0.022);
    const sb = new GeometryBatcher();
    sb.addBeveledStone(m.trimStone, {
      x0: -(innerR - 0.002),
      x1: innerR - 0.002,
      y0: -0.102,
      y1: 0.102,
      zBase: -0.024,
      depth: 0.020,
      bevel: 0.004,
      uvPhaseX: 0,
      uvPhaseY: 0,
      tone: [0.76, 0.74, 0.70],
      aoBase: 0.40,
      aoFace: 0.86,
    });
    // Forged iron seam bar across shutter face so it reads as a lockable masonry hatch
    sb.addBox(m.ironGrate, {
      cx: 0, cy: 0, cz: -0.002,
      sx: (innerR - 0.010) * 2, sy: 0.016, sz: 0.003, omitBack: true, tone: [0.85, 0.80, 0.74],
    });
    sb.flushToGroup(shutter);

    bindPose(shutter, (t) => {
      const openT = Math.max(0, Math.min(1, (t - TRACE_DRAWER_START) / (1 - TRACE_DRAWER_START)));
      // Smooth ease-out lift tucking cleanly behind the masonry above the opening
      const eased = openT * openT * (3 - 2 * openT);
      shutter.position.y = shutterBaseY + eased * 0.215;
      shutter.visible = openT < 0.99;
    });

    const drawerShelf: readonly [number, number, number] = [
      0,
      0.954 - cy,
      -0.022 - Math.max(0.068, depth * 0.56),
    ];
    const closures: MechanismClosure[] = [{ node: shutter, material: "stone", openAt: 0.92 }];

    emitTabletFace(ctx, batch, host, cy, puzzle, true, shutter, drawerShelf, closures);
  },
};

/** Fixed classic M trace seal paired with the metric clearance slot for Lab / 4x4 Test Course. */
export const traceGauge: WallKitSpec = {
  ...clearanceSlotKit,
  id: "trace_gauge",
  label: "Trace seal and clearance gauge",
  maxChestProtrusionRatio: 0.07,
  emit(ctx, batch, host) {
    const cy = 1.38;
    const slot = { kind: "interactable_mount", id: "trace_gauge", centerY: cy, width: 0.293, height: 0.288 } as const;
    clearanceSlotKit.emit({ ...ctx, slot }, batch, host);
    emitTabletFace(ctx, batch, host, cy, CLASSIC_M_PUZZLE, false);
  },
};
