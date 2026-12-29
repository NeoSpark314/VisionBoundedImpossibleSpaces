import { bindPose } from "../core/mechanismPose.js";
import { GeometryBatcher } from "../core/geometryBatcher.js";
import { hewnOak } from "../core/hewnOak.js";
import * as THREE from "three";
import type { WallMechanism } from "../core/types.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { buildGoldCoinProp } from "../props/collectibles/goldCoin.js";
import { buildPortcullisGateProp } from "../props/interactive/portcullisGate.js";
import { buildSecretBrickProp, stonePlug } from "../props/interactive/secretBrick.js";
import { buildWallLeverProp } from "../props/interactive/wallLever.js";
import { woodCrankSpec } from "../props/interactive/woodCrank.js";
import { buildBay, recess } from "./vaultBays.js";

/** Use the same socket for studio and live rewards. Only live pickups need bodies or IDs. */
function mountPocket(ctx: WallBuildContext, part: WallMechanism) {
  if (ctx.addMechanism) {
    ctx.addMechanism(part);
    return;
  }
  if (!part.shelf) return;
  const treasure = new THREE.Group();
  treasure.name = "preview_loot";
  treasure.visible = false;
  bindPose(treasure, t => { treasure.visible = t === 1; });
  treasure.position.set(...part.shelf);
  for (const dx of [-0.048, 0, 0.048]) {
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
      const halfHeight = fractured ? 0.15 : 0.096;
      const bay = buildBay(ctx, batch, y - halfHeight, y + halfHeight);
      if (!bay) return;
      const { m, face, bottom, depth, r, block } = bay;
      // Preserve hand scale on wider tiles with stone cheeks.
      for (const sign of [-1, 1]) {
        const a = sign * 0.114, b = sign * r;
        block(m.trimStone, Math.min(a,b), Math.max(a,b), bottom, y + halfHeight, -depth, 0.014);
      }
      const plug = new THREE.Group();
      plug.position.set(0, y, face);
      host.add(plug);
      if (fractured) {
        const pieces = [
          [[-101,138], [8,138], [-22,61], [4,21], [-101,-14]],
          [[23,138], [101,138], [101,-66], [20,19], [-8,63]],
          [[-101,-29], [8,7], [-28,-138], [-101,-138]],
          [[20,-1], [101,-82], [101,-138], [-13,-138]],
        ];
        pieces.forEach((outline, i) => {
          const shard = new THREE.Group();
          shard.name = "cache_shard_" + i;
          bindPose(shard, t => { shard.visible = t < (i + 1) / 5; });
          shard.position.z = i * 0.003;
          stonePlug(m, outline.map(([x, v]) => [x! / 1000, v! / 1000]), shard, 0.004);
          plug.add(shard);
        });
      } else {
        plug.add(buildSecretBrickProp(m).root);
      }
      mountPocket(ctx, {
        touch: new THREE.Box3(new THREE.Vector3(-.116,-.15,-.09), new THREE.Vector3(.116,.15,.09)),
        root: plug, kind: fractured ? "fracture" : "pull", shelf: [0, -halfHeight, -0.059],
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
    const { m, face, block } = bay;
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
    for (const x of [-.099, .099]) {
      block(m.ironGrate, x - .014, x + .014, 1.03, 1.38, -.095, .016);
    }
    const moving = new GeometryBatcher();
    hewnOak(moving, m.timberWood, { cx: 0, cy: 0, cz: -.027, sx: .166, sy: .18, sz: .062 });
    moving.addBox(m.ironGrate, { cx: 0, cy: 0, cz: .009, sx: .148, sy: .057, sz: .018 });
    hewnOak(moving, m.timberWood, { cx: 0, cy: 0, cz: .023, sx: .115, sy: .043, sz: .024 });
    moving.flushToGroup(slide);
    mountPocket(ctx, { root, nodeId: ctx.nodeId, key: ctx.nodeId + ":" + ctx.cardinal + ":bolt",
      clearance: new THREE.Box3(new THREE.Vector3(-.14,-.14,-.14), new THREE.Vector3(.14,.064,.06)),
      allowDrivingHand: true,
      shelf: [0, -.093, -.078], kind: "bolt", grip });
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
    const { m, face, l, r, block, depth, rand } = bay;
    const x = (l + r) / 2, w = r - l;
    const index = ctx.span?.index ?? 0, length = ctx.span?.length ?? 1;
    const gate = index === length - 1;
    for (const cy of [.85, 1.64]) ctx.contacts?.boxes.push({ x0: l, x1: r, y0: cy-.03, y1: cy+.03,
      z0: 0, z1: .024, material: "wood" });
    const count = Math.ceil(w / 0.14);
    for (let i = 0; i < count; i++) {
      hewnOak(batch, m.timberWood, {
        cx: l + (i + 0.5) * w / count, cy: 1.25, cz: face - (depth + 0.099) / 2,
        sx: w / count - 0.002, sy: 0.86, sz: depth - 0.099, omitBack: true,
        tone: [0.74 + rand(41 + i) * 0.34, 0.85, 0.89],
      });
    }
    for (const y of [0.85, 1.64]) hewnOak(batch, m.timberWood, {
      cx: x, cy: y, cz: face - 0.037, sx: w, sy: 0.06, sz: 0.122,
    });
    const key = "winch:" + ctx.span?.spanSeed + ":" + ctx.cardinal;
    if (gate) {
      block(m.ironGrate, l, r, 1.318, 1.61, -0.006, 0.012, [0.61, 0.55, 0.48]);
      const bars = buildPortcullisGateProp(m, { width: w - 0.06, height: 0.47 });
      bars.root.position.set(x, 0.883, face - 0.031);
      host.add(bars.root);
      mountPocket(ctx, {
        clearance: new THREE.Box3(new THREE.Vector3(-.14,-.14,-.14), new THREE.Vector3(.14,.25,.06)),
        root: bars.root, nodeId: ctx.nodeId, key, kind: "gate", shelf: [0, -0.003, -0.04],
      });
      for (const edge of [l, r-0.033]) block(m.ironGrate, edge, edge+0.033, 0.88, 1.61, -0.098, 0.01);
    } else {
      const lever = index === 1 || (length === 2 && rand(13) < 0.5);
      if (!lever) block(m.ironGrate, x - 0.061, x + 0.061, 1.15, 1.31, -0.1, -0.088);
      const part = lever ? buildWallLeverProp(m) : woodCrankSpec.build(m);
      part.root.position.set(x, 1.23, face - (lever ? 0.098 : 0.061));
      host.add(part.root);
      ctx.addMechanism?.({ root: part.root, grip: part.sockets.grip, nodeId: ctx.nodeId, key, kind: lever ? "lever" : "crank" });
    }
  },
};
