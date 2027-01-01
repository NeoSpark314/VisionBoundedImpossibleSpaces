import { bindFragment, bindPose } from "../core/mechanismPose.js";
import { GeometryBatcher } from "../core/geometryBatcher.js";
import { hewnOak } from "../core/hewnOak.js";
import * as THREE from "three";
import type { MechanismClosure, MechanismFragment, MechanismPart } from "../core/types.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { buildGoldCoinProp } from "../props/collectibles/goldCoin.js";
import { buildPortcullisGateProp } from "../props/interactive/portcullisGate.js";
import { buildSecretBrickProp, stonePlug } from "../props/interactive/secretBrick.js";
import { buildWallLeverProp } from "../props/interactive/wallLever.js";
import { woodCrankSpec } from "../props/interactive/woodCrank.js";
import { buildBay, recess } from "./vaultBays.js";

/** Use the same socket for studio and live rewards. Coins sit visibly in the pocket even before opening. */
function mountPocket(ctx: WallBuildContext, part: MechanismPart) {
  if (ctx.addMechanism) {
    ctx.addMechanism(part);
    return;
  }
  if (!part.shelf) return;
  const treasure = new THREE.Group();
  treasure.name = "preview_loot";
  treasure.position.set(...part.shelf);
  for (const dx of [-0.044, 0, 0.044]) {
    const coin = buildGoldCoinProp(ctx.mats);
    coin.root.position.x = dx;
    treasure.add(coin.root);
  }
  part.root.add(treasure);
}

/** Only closed faces receive pockets. Back, sill and returns survive every pose. */
function cache(fractured: boolean): WallKitSpec {
  return {
    id: fractured ? "fractured_cache" : "loose_stone",
    label: fractured ? "Fractured coin cache" : "Loose handhold stone",
    artStatus: "polished", ...recess,
    emit(ctx, batch, host) {
      const y = 1.21 + Math.sin(ctx.faceSeed) * 0.065;
      const halfHeight = fractured ? 0.16 : 0.096;
      const bay = buildBay(ctx, batch, y - halfHeight, y + halfHeight);
      if (!bay) return;
      const { m, face, bottom, depth, r, solid } = bay;
      // Preserve hand-sized front plug while letting exclusive-backed pockets open wider/deeper inside!
      const deepPocket = ctx.backingClearance === "exclusive";
      const innerR = Math.min(r, 0.092);
      const cheekBack = deepPocket ? -Math.min(0.055, depth * 0.35) : -depth;
      for (const sign of [-1, 1]) {
        const a = sign * innerR, b = sign * r;
        if (Math.abs(b - a) > 0.002) {
          solid(m.trimStone, Math.min(a, b), Math.max(a, b), bottom, y + halfHeight, cheekBack, 0.014);
        }
      }
      const plug = new THREE.Group();
      plug.position.set(0, y, face);
      host.add(plug);
      const closures: MechanismClosure[] = [];
      const fragments: MechanismFragment[] = [];
      if (fractured) {
        const pieces = [
          [[-89,144], [7,144], [-19,64], [4,22], [-89,-15]],
          [[20,144], [89,144], [89,-68], [18,20], [-7,66]],
          [[-89,-30], [7,7], [-25,-144], [-89,-144]],
          [[18,-1], [89,-84], [89,-144], [-11,-144]],
        ];
        pieces.forEach((outline, i) => {
          const shard = new THREE.Group();
          shard.name = "cache_shard_" + i;
          const threshold = (i + 1) / 5;
          fragments.push(bindFragment(shard, threshold, "stone", 0.55));
          closures.push({ node: shard, material: "stone", openAt: threshold });
          shard.position.z = i * 0.003;
          stonePlug(m, outline.map(([x, v]) => [x! / 1000, v! / 1000]), shard, 0.004);
          plug.add(shard);
        });
      } else {
        const brick = buildSecretBrickProp(m);
        plug.add(brick.root);
        closures.push({ node: brick.sockets.plungerGroup, material: "stone", openAt: 1 });
      }
      mountPocket(ctx, {
        touch: new THREE.Box3(new THREE.Vector3(-.116,-.16,-.09), new THREE.Vector3(.116,.16,.09)),
        root: plug, kind: fractured ? "fracture" : "pull",
        shelf: [0, -halfHeight + 0.004, -Math.max(0.072, depth * (deepPocket ? 0.64 : 0.58))],
        lootTier: fractured ? "rich" : "common",
        deepPocket,
        openThreshold: fractured ? 0.85 : 0.95,
        closures,
        fragments: fragments.length ? fragments : undefined,
        nodeId: ctx.nodeId, key: ctx.nodeId + ":" + ctx.cardinal + (fractured ? ":fracture" : ":pull"),
      });
    },
  };
}

export const slidingBoltKit: WallKitSpec = {
  id: "sliding_bolt", label: "Oak sliding bolt", artStatus: "polished", ...recess,
  emit(ctx, batch, host) {
    const bay = buildBay(ctx, batch, 1.03, 1.38);
    if (!bay) return;
    const { m, face, depth, l, r, solid } = bay;
    const root = new THREE.Group(), slide = new THREE.Group();
    root.position.set(0, 1.125, face);
    slide.name = "socket_bolt";
    bindPose(slide, t => { slide.position.y = .155 * t; });
    root.add(slide);
    const grip = new THREE.Object3D();
    grip.name = "socket_grip";
    grip.position.z = .023;
    slide.add(grip);
    host.add(root);
    const trackW = 0.018;
    const trackOuter = Math.min(r, 0.112);
    const trackInner = trackOuter - trackW;
    for (const sign of [-1, 1]) {
      const a = sign * trackInner, b = sign * trackOuter;
      solid(m.ironGrate, Math.min(a, b), Math.max(a, b), 1.03, 1.38, -Math.min(depth, 0.11), .016);
      if (r > trackOuter + 0.002) {
        const c = sign * r;
        solid(m.trimStone, Math.min(b, c), Math.max(b, c), 1.03, 1.38, -depth, 0.014);
      }
    }
    const boltW = Math.max(0.12, trackInner * 2 - 0.004);
    const moving = new GeometryBatcher();
    hewnOak(moving, m.timberWood, { cx: 0, cy: 0, cz: -.027, sx: boltW, sy: .18, sz: .062 });
    moving.addBox(m.ironGrate, { cx: 0, cy: 0, cz: .009, sx: boltW - 0.016, sy: .057, sz: .018 });
    hewnOak(moving, m.timberWood, { cx: 0, cy: 0, cz: .023, sx: boltW - 0.044, sy: .043, sz: .024 });
    moving.flushToGroup(slide);
    void l;
    const deepPocket = ctx.backingClearance === "exclusive";
    mountPocket(ctx, { root, nodeId: ctx.nodeId, key: ctx.nodeId + ":" + ctx.cardinal + ":bolt",
      clearance: new THREE.Box3(new THREE.Vector3(-.14,-.14,-.14), new THREE.Vector3(.14,.064,.06)),
      allowDrivingHand: true,
      closures: [{ node: slide, material: "wood" }],
      lootTier: "common",
      deepPocket,
      openThreshold: 0.35,
      shelf: [0, -.091, -Math.max(0.088, depth * (deepPocket ? 0.72 : 0.68))], kind: "bolt", grip });
  },
};

export const looseStoneKit = cache(false);
export const fracturedCacheKit = cache(true);

/** Each moving part belongs to exactly one slice, even with its neighbors unloaded. */
export const winchGateKit: WallKitSpec = {
  id: "winch_gate", label: "Oak windlass and rusted sluice", artStatus: "polished",
  supportedSpanLengths: [2, 3], ...recess,
  emit(ctx, batch, host) {
    const bay = buildBay(ctx, batch, 0.82, 1.68);
    if (!bay) return;
    const { m, face, l, r, block, solid, depth, rand } = bay;
    const x = (l + r) / 2, w = r - l;
    const index = ctx.span?.index ?? 0, length = ctx.span?.length ?? 1;
    const gate = index === length - 1;
    // Keep the gate pocket deep while seating the winch controls at ergonomic reach.
    const backClear = gate ? Math.max(0.099, depth - 0.016) : 0.099;
    const count = Math.ceil(w / 0.14);
    for (let i = 0; i < count; i++) {
      hewnOak(batch, m.timberWood, {
        cx: l + (i + 0.5) * w / count, cy: 1.25, cz: face - (depth + backClear) / 2,
        sx: w / count - 0.002, sy: 0.86, sz: depth - backClear, omitBack: true,
        tone: [0.74 + rand(41 + i) * 0.34, 0.85, 0.89],
      });
    }
    if (ctx.contacts?.opening) {
      ctx.contacts.opening = {
        ...ctx.contacts.opening,
        bottom: 0.88,
        top: 1.61,
        depth: backClear,
        sillOut: 0.024,
      };
    }
    for (const cy of [0.85, 1.64]) {
      hewnOak(batch, m.timberWood, {
        cx: x, cy, cz: face - (backClear - 0.024) / 2, sx: w, sy: 0.06, sz: backClear + 0.024,
      });
      ctx.contacts?.boxes.push({ x0: l, x1: r, y0: cy - .03, y1: cy + .03,
        z0: -backClear, z1: .024, material: "wood" });
    }
    const key = "winch:" + ctx.span?.spanSeed + ":" + ctx.cardinal;
    if (gate) {
      solid(m.ironGrate, l, r, 1.318, 1.61, -0.006, 0.012, [0.61, 0.55, 0.48]);
      const bars = buildPortcullisGateProp(m, { width: w - 0.06, height: 0.47 });
      bars.root.position.set(x, 0.883, face - 0.031);
      host.add(bars.root);
      mountPocket(ctx, {
        clearance: new THREE.Box3(new THREE.Vector3(-.14,-.14,-.14), new THREE.Vector3(.14,.25,.06)),
        closures: [{ node: bars.sockets.gateLeaf, material: "iron" }],
        lootTier: "rich",
        deepPocket: ctx.backingClearance === "exclusive",
        openThreshold: 0.35,
        root: bars.root, nodeId: ctx.nodeId, key, kind: "gate",
        shelf: [0, 0.002, -Math.max(0.056, backClear - 0.06)],
      });
      for (const edge of [l, r - 0.033]) solid(m.ironGrate, edge, edge + 0.033, 0.88, 1.61, -backClear, 0.01);
    } else {
      const lever = index === 1 || (length === 2 && rand(13) < 0.5);
      if (!lever) block(m.ironGrate, x - 0.061, x + 0.061, 1.15, 1.31, -0.1, -0.088);
      const part = lever ? buildWallLeverProp(m) : woodCrankSpec.build(m);
      part.root.position.set(x, 1.23, face - (lever ? 0.098 : 0.061));
      host.add(part.root);
      ctx.addMechanism?.({ root: part.root, grip: part.sockets.grip, nodeId: ctx.nodeId, key, kind: lever ? "lever" : "crank", wakesWheel: !lever });
    }
  },
};
