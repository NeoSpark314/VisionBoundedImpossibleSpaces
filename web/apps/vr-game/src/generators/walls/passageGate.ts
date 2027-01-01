import * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import type { WallKitSpec } from "../core/registry.js";
import type { MechanismPart } from "../core/types.js";
import { hashInt } from "../core/uvTools.js";
import { buildGateLeaf, emitGateFrame, GATE_DEPTH } from "../props/interactive/barredGate.js";
import { buildPushStoneProp } from "../props/interactive/pushStone.js";
import { buildBay } from "./vaultBays.js";

/** Progress of the gate behind the tile that holds its push stone. */
export const gateKey = (stoneNode: number) => `barred_gate:${stoneNode}`;
/** Progress of the machine that opens the gate behind its tile. */
export const machineKey = (node: number) => `machine:${node}`;
/** How far a working machine lifts its gate before it is done, as a share of the whole way. Nobody can crawl through that. */
const SLACK = 0.05;
/** From here on the lantern fits under the rising feet. */
export const GATE_PASSABLE = 0.72;

/**
 * The slightly odd stone that opens a barred gate. It works on outer walls too,
 * because it ends flush and no hand has to go in.
 */
export const pushStoneKit: WallKitSpec = {
  id: "push_stone", label: "Odd push stone", artStatus: "polished",
  recessHalfWidthRatio: 0.19, recessDepthRatio: 0.15, maxChestProtrusionRatio: 0.07,
  allowOuterPerimeter: true,
  emit(ctx, batch, host) {
    // Anywhere from hip to eye height, so the player has to look around.
    const y = 0.86 + hashInt(ctx.faceSeed, ctx.nodeId, 401) * 0.6, half = 0.095;
    const bay = buildBay(ctx, batch, y - half, y + half, false,
      { recessHalfWidthRatio: half / ctx.tileSize, recessDepthRatio: 0.075 / ctx.tileSize, maxChestProtrusionRatio: 0.07 }, true);
    if (!bay) return;
    const stone = buildPushStoneProp(ctx.mats, ctx.faceSeed % 97);
    stone.root.position.set(0, y, bay.face);
    host.add(stone.root);
    ctx.addMechanism?.({
      root: stone.root, kind: "push", nodeId: ctx.nodeId, key: `push_stone:${ctx.nodeId}`, opens: gateKey(ctx.nodeId),
      closures: [{ node: stone.sockets.plunger, material: "stone" }],
    });
  },
};

/** Close the open face at `angleY`. The whole gate stands inside this tile, between its side walls. */
export function emitPassageGate(mats: MaterialLibrary, tileSize: number, height: number, nodeId: number, stoneNode: number,
                                angleY: number, batcher: GeometryBatcher, parent: THREE.Group, driven = false,
                                addMechanism?: (part: MechanismPart) => void) {
  const z = (GATE_DEPTH - tileSize) / 2 + 0.004;
  batcher.withTransform(angleY, z * Math.sin(angleY), 0, z * Math.cos(angleY), () => emitGateFrame(batcher, mats, tileSize, height));
  const root = new THREE.Group();
  root.name = `barred_gate_root_${nodeId}`;
  root.position.set(z * Math.sin(angleY), 0, z * Math.cos(angleY));
  root.rotation.y = angleY;
  const { leaf, box } = buildGateLeaf(mats, tileSize, height);
  root.add(leaf);
  parent.add(root);
  const post = (s: number) => new THREE.Box3(
    new THREE.Vector3(Math.min(s * tileSize / 2, s * box.max.x), 0, -0.06),
    new THREE.Vector3(Math.max(s * tileSize / 2, s * box.max.x), height, 0.06));
  addMechanism?.({
    root, kind: "rising_gate", nodeId, key: gateKey(stoneNode),
    follows: driven ? { key: machineKey(stoneNode), share: SLACK } : undefined,
    closures: [{ node: leaf, box, material: "iron" }, ...[-1, 1].map(s => ({ node: root, box: post(s), material: "wood" as const }))],
  });
}
