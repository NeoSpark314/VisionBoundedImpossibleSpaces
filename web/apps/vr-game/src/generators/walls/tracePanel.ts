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

const BASE_QUAD_SIZE = 0.032;
const LOCKED_ARC_WIDTH = 0.025;
const LIVE_ARC_WIDTH = 0.028;

function createElectricOverlay(
  mats: WallBuildContext["mats"],
  puzzle: EulerPuzzle,
  idleShimmer: boolean
): {
  mesh: THREE.InstancedMesh;
  applyLive: (state: TraceVisualState | null) => void;
  applyCanonicalProgress: (t: number, cap: number) => void;
} {
  // Compact centered quad (`[-16mm, +16mm]^2`) used for all locked edges, live fingertip tether,
  // energized stud coronas, and live fingertip spark in ONE draw call.
  const geo = new THREE.PlaneGeometry(BASE_QUAD_SIZE, BASE_QUAD_SIZE);
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));

  const edgeCount = puzzle.edges.length;
  const vertCount = puzzle.vertices.length;
  const tetherSlot = edgeCount;
  const nodeOffset = edgeCount + 1;
  const tipSparkSlot = nodeOffset + vertCount;
  const totalSlots = tipSparkSlot + 1;

  const arcParamsData = new Float32Array(totalSlots * 4);
  const arcParamsAttr = new THREE.InstancedBufferAttribute(arcParamsData, 4);
  arcParamsAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aArcParams", arcParamsAttr);

  const mesh = new THREE.InstancedMesh(geo, mats.traceArc, totalSlots);
  mesh.name = "trace_electric_arcs";
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;

  const mat4 = new THREE.Matrix4();
  const xAxis = new THREE.Vector3();
  const yAxis = new THREE.Vector3();
  const zAxis = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const forwardZ = new THREE.Vector3(0, 0, 1);
  const hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);

  const writeParams = (slot: number, phase: number, intensity: number, tension: number, kind: number) => {
    const o = slot * 4;
    arcParamsData[o] = phase;
    arcParamsData[o + 1] = intensity;
    arcParamsData[o + 2] = tension;
    arcParamsData[o + 3] = kind;
  };

  const clearAll = () => {
    for (let i = 0; i < totalSlots; i++) {
      mesh.setMatrixAt(i, hiddenMat);
      writeParams(i, 0, 0, 0, 0);
    }
  };

  const setArcSegment = (
    slot: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    width: number,
    phase: number,
    intensity: number,
    tension: number,
    kind: number
  ) => {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.002 || intensity <= 0.001) {
      mesh.setMatrixAt(slot, hiddenMat);
      writeParams(slot, 0, 0, 0, 0);
      return;
    }
    xAxis.set(dx / len, dy / len, dz / len);
    yAxis.crossVectors(forwardZ, xAxis);
    if (yAxis.lengthSq() < 1e-4) {
      yAxis.set(1, 0, 0);
    } else {
      yAxis.normalize();
    }
    zAxis.crossVectors(xAxis, yAxis).normalize();
    xAxis.multiplyScalar(len / BASE_QUAD_SIZE);
    yAxis.multiplyScalar(width / BASE_QUAD_SIZE);
    mid.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    mat4.makeBasis(xAxis, yAxis, zAxis).setPosition(mid);
    mesh.setMatrixAt(slot, mat4);
    writeParams(slot, phase, intensity, tension, kind);
  };

  const setCorona = (
    slot: number,
    x: number,
    y: number,
    z: number,
    diameter: number,
    phase: number,
    intensity: number,
    tension: number
  ) => {
    if (intensity <= 0.001) {
      mesh.setMatrixAt(slot, hiddenMat);
      writeParams(slot, 0, 0, 0, 2);
      return;
    }
    const s = diameter / BASE_QUAD_SIZE;
    mat4.makeScale(s, s, 1).setPosition(x, y, z);
    mesh.setMatrixAt(slot, mat4);
    writeParams(slot, phase, intensity, tension, 2);
  };

  const applyIdle = () => {
    clearAll();
    if (!idleShimmer) {
      mesh.instanceMatrix.needsUpdate = true;
      arcParamsAttr.needsUpdate = true;
      mesh.visible = false;
      return;
    }
    // Subtle, calm electric glint on each brass terminal so unsolved dungeon puzzle boxes invite touch
    for (let v = 0; v < vertCount; v++) {
      const [vx, vy] = puzzle.vertices[v]!;
      setCorona(nodeOffset + v, vx, vy, 0.0074, 0.030, v * 0.83 + 1.1, 0.42, 0);
    }
    mesh.instanceMatrix.needsUpdate = true;
    arcParamsAttr.needsUpdate = true;
    mesh.visible = true;
  };

  applyIdle();

  const visited = new Uint8Array(vertCount);

  const applyLive = (state: TraceVisualState | null) => {
    if (!state) {
      applyIdle();
      return;
    }
    clearAll();

    visited.fill(0);
    visited[state.currentVertex] = 1;
    const lockedTension = state.deadEnd ? 0.52 : 0;

    for (let i = 0; i < edgeCount; i++) {
      if (!state.usedEdges.has(i)) continue;
      const e = puzzle.edges[i]!;
      const [ax, ay] = puzzle.vertices[e.a]!;
      const [bx, by] = puzzle.vertices[e.b]!;
      const z = 0.0056 + (i % 4) * 0.00045;
      setArcSegment(i, ax, ay, z, bx, by, z, LOCKED_ARC_WIDTH, i * 0.37, 1.15, lockedTension, 0);
      visited[e.a] = 1;
      visited[e.b] = 1;
    }

    // Live crackling electric tether from current anchor stud directly to the fingertip
    const [cx, cy] = puzzle.vertices[state.currentVertex]!;
    const [tx, ty, tz] = state.tip;
    setArcSegment(
      tetherSlot,
      cx,
      cy,
      0.0068,
      tx,
      ty,
      tz,
      LIVE_ARC_WIDTH + 0.006 * state.tension,
      7.13,
      1.35,
      state.tension,
      1
    );

    // Energized node coronas (visited nodes, active anchor, snap flash, magnetic target)
    for (let v = 0; v < vertCount; v++) {
      const [vx, vy] = puzzle.vertices[v]!;
      const isCurrent = v === state.currentVertex;
      const isMagnet = state.magnetVertex === v;
      const isSnap = state.snapVertex === v && (state.snapFlash ?? 0) > 0.02;
      if (!visited[v] && !isMagnet && !isSnap) continue;

      let diam = 0.032;
      let intensity = 0.62;
      let tension = lockedTension;
      if (isCurrent) {
        diam = 0.044;
        intensity = 1.15;
        tension = state.deadEnd ? 0.92 : state.tension * 0.45;
      }
      if (isMagnet) {
        diam = Math.max(diam, 0.050);
        intensity = Math.max(intensity, 1.05);
        tension = 0;
      }
      if (isSnap) {
        const f = state.snapFlash ?? 0;
        diam = Math.max(diam, 0.044 + 0.028 * f);
        intensity = Math.max(intensity, 1.05 + 0.95 * f);
      }
      setCorona(nodeOffset + v, vx, vy, 0.0074, diam, v * 0.61 + 2.3, intensity, tension);
    }

    // Live spark corona right at the fingertip
    setCorona(tipSparkSlot, tx, ty, tz + 0.0008, 0.034, 11.7, 1.28, state.tension);

    mesh.instanceMatrix.needsUpdate = true;
    arcParamsAttr.needsUpdate = true;
    mesh.visible = true;
  };

  const applyCanonicalProgress = (t: number, cap: number) => {
    if (t <= 0.0001) {
      applyIdle();
      return;
    }
    clearAll();

    const u = Math.min(1, t / cap);
    const total = puzzle.canonicalEdges.length;
    const scaled = u * total;
    visited.fill(0);

    let tipX = 0;
    let tipY = 0;
    let hasPartial = false;

    for (let step = 0; step < total; step++) {
      const edgeIdx = puzzle.canonicalEdges[step]!;
      const fromIdx = puzzle.canonicalTrail[step]!;
      const toIdx = puzzle.canonicalTrail[step + 1]!;
      const frac = Math.max(0, Math.min(1, scaled - step));
      if (frac <= 0.001) continue;
      const [ax, ay] = puzzle.vertices[fromIdx]!;
      const [bx, by] = puzzle.vertices[toIdx]!;
      const z = 0.0056 + (edgeIdx % 4) * 0.00045;
      visited[fromIdx] = 1;

      if (frac >= 0.999) {
        setArcSegment(edgeIdx, ax, ay, z, bx, by, z, LOCKED_ARC_WIDTH, edgeIdx * 0.37, 1.18, 0, 0);
        visited[toIdx] = 1;
      } else {
        tipX = ax + (bx - ax) * frac;
        tipY = ay + (by - ay) * frac;
        hasPartial = true;
        setArcSegment(tetherSlot, ax, ay, 0.0068, tipX, tipY, 0.012, LIVE_ARC_WIDTH, 7.13, 1.35, 0, 1);
      }
    }

    for (let v = 0; v < vertCount; v++) {
      if (!visited[v] && u < 0.999) continue;
      const [vx, vy] = puzzle.vertices[v]!;
      setCorona(nodeOffset + v, vx, vy, 0.0074, u >= 0.999 ? 0.038 : 0.034, v * 0.61 + 2.3, u >= 0.999 ? 0.85 : 0.72, 0);
    }

    if (hasPartial) {
      setCorona(tipSparkSlot, tipX, tipY, 0.013, 0.036, 11.7, 1.28, 0);
    }

    mesh.instanceMatrix.needsUpdate = true;
    arcParamsAttr.needsUpdate = true;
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

  // Vertex studs: uniform conductive brass terminals collared in forged iron (every node is startable)
  for (let i = 0; i < puzzle.vertices.length; i++) {
    const [x, y] = puzzle.vertices[i]!;
    const collar = new THREE.CylinderGeometry(0.0155, 0.0170, 0.0036, 12)
      .rotateX(Math.PI / 2)
      .translate(x, cy + y, face + 0.0212);
    batch.addBufferGeometry(m.ironGrate, collar);
    const stud = new THREE.CylinderGeometry(0.0108, 0.0124, 0.0056, 12)
      .rotateX(Math.PI / 2)
      .translate(x, cy + y, face + 0.0238);
    batch.addBufferGeometry(m.brass, stud);
  }

  const root = new THREE.Group();
  root.name = "trace_mechanism_root";
  root.position.set(0, cy, face + 0.022);
  host.add(root);

  const overlay = createElectricOverlay(m, puzzle, hasDrawer);
  const cap = hasDrawer ? TRACE_DRAWER_START : 1;
  let liveActive = false;
  bindPose(overlay.mesh, (t) => {
    if (liveActive && t < cap) return;
    liveActive = false;
    overlay.applyCanonicalProgress(t, cap);
  });
  root.add(overlay.mesh);

  if (drawerGroup) {
    root.add(drawerGroup);
  }

  const onTrace = (state: TraceVisualState | null) => {
    liveActive = state !== null;
    overlay.applyLive(state);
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
