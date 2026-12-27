# Procedural 3D Asset Generator & Verification Guide

This guide is the technical contract for humans and coding agents authoring procedural 3D architecture and props in `web/apps/vr-game/`. Read [ART_DIRECTION.md](./ART_DIRECTION.md) for visual style and [ARCHITECTURE.md](../ARCHITECTURE.md) for overall game architecture.

---

## 1. Strict Architectural Rules

1. **100% Procedural & Strictly Pure**:
   - All procedural geometry lives under `src/generators/`.
   - Files in `src/generators/` may import **ONLY** `three`, `src/generators/core/*`, `src/graphics/materialLibrary.ts` (read-only material palette), and `src/ui/theme.ts` (design tokens).
   - **NEVER** import `src/world/`, `src/physics/`, `src/input/`, `src/scenes/`, Rapier, or WebXR inside `src/generators/`.
2. **Never Build Colliders or Gameplay State Inside Generators**:
   - Tile static Rapier colliders are generated independently in `src/physics/tileColliders.ts`.
   - Dynamic/interactive props return a pure data **`colliderHint`** (`box | cylinder | sphere`) and **named `sockets`** (`Object3D` pivots/mounts) so `src/physics/` and `src/world/` attach rigidbodies, hinges, and triggers cleanly without coupling to mesh internals.
3. **One Self-Contained File Per Prop (or Focused Kit Group)**:
   - Place new props in `src/generators/props/` by archetype:
     - `hero/` — core player/focal props (`lantern.ts`, `elevatorPedestal.ts`)
     - `interactive/` — mechanisms (`pushButton.ts`, `floorHandles.ts`, future `wallLever.ts`, `keyedDoor.ts`, `treasureChest.ts`, `pressurePlate.ts`, `portcullis.ts`)
     - `dynamic/` — breakables & throwables (future `clayVase.ts`, `skull.ts`, `rubbleStone.ts`, `crate.ts`, `hangingChain.ts`)
     - `collectibles/` — pickups (future `goldCoin.ts`, `dungeonKey.ts`, `cryptRelic.ts`)
     - `decor/` — static/ambient dressing (future `alcoveCandle.ts`, `waterDrip.ts`, `cobweb.ts`, `chamberBrazier.ts`)
   - Place new architectural kits in `src/generators/walls/`, `floors/`, `ceilings/`, or `structures/`.

---

## 2. How to Optimize for Standalone VR (Quest) Without Complexity

1. **Batch Every Static Part Into `GeometryBatcher`**:
   - Use `batcher.addBox(...)`, `batcher.addBeveledStone(...)`, `batcher.addBeveledFloorSlab(...)`, `batcher.addQuad(...)`, and **`batcher.addBufferGeometry(mat, geo, { matrix, tone, ao })`** (which merges any `CylinderGeometry`, `LatheGeometry`, `TorusGeometry`, `ExtrudeGeometry`, or `OctahedronGeometry` into 1 shared draw call per material and disposes the temp geometry automatically!).
   - Keep **only moving/animated parts** (e.g., `plungerGroup`, `lidPivot`, `handlePivot`, `flameMesh`, articulated chain links) as separate child meshes/groups attached to named `sockets`.
2. **Bake Weight & Depth With Vertex AO + 3D Chamfers**:
   - Every stone, beam, strap, and prop rim should have chunky `4–10 mm` 3D relief/bevels and darker crevice vertex AO (`0.45–0.65` in mortar/recesses, `0.95–1.0` on proud faces) so grazing lantern light creates deep physical solidity.
   - Use world-metric UVs (`applyBoxWorldUvs` / `wallWorldUOrigin`) so masonry courses align seamlessly across neighboring tiles.
3. **Reuse Shared Materials (Zero Ad-Hoc Material Leaks)**:
   - For dungeon assets: draw from `MaterialLibrary` (`mats.stoneBlock`, `mats.stoneMortarBed`, `mats.trimStone`, `mats.timberWood`, `mats.ironGrate`, `mats.brass`, `mats.collectibleMetal`, `mats.firedClay`, `mats.glazedClay`, `mats.agedBone`, `mats.pitDarkStone`, `mats.ceilingStone`, `mats.lanternGlass`) so every mesh automatically obeys horizontal $r = 1$ lantern fog.
   - For Lobby/un-fogged assets: share module-scoped materials with `fog: false` (or dispose any per-instance animated material inside `result.dispose()`).
4. **Advisory VR Performance Guidelines** *(soft targets displayed in `preview.html`, not hard build failures)*:

| Category | Draw-Call Guideline | Triangle Guideline |
|---|---|---|
| Wall / Floor / Ceiling Kit | `0` extra (batched into tile) | `<= 1,400–1,600` tris (`<= 6,000` tris / `<= 8` draws per full tile) |
| Hero Prop (`hero/`) | `<= 6` draw calls | `<= 4,000` tris |
| Interactive Mechanism (`interactive/`) | `<= 5` draw calls | `<= 2,800` tris |
| Dynamic Toy (`dynamic/`) | `<= 3` draw calls | `<= 2,000` tris |
| Collectible (`collectibles/`) | `<= 2` draw calls | `<= 1,200` tris |
| Static Decor (`decor/`) | `<= 3` draw calls | `<= 2,000` tris |

---

## 3. Hard Safety Invariants (Enforced Automatically by `test/generators.test.ts`)

1. **Strict $r = 1$ Vision-Bounded Lighting (Zero Self-Illuminating Walls / Zero Extra Lights)**:
   - **NEVER** spawn a `THREE.Light` inside any wall kit, floor kit, ceiling kit, or dungeon prop. The player's lantern is the **only** dynamic light in the dungeon.
   - **NEVER** put emissive / self-illuminating materials (`emissive != 0`) on any wall kit, floor kit, or ceiling kit (wall candles MUST remain unlit—the glowing candle in concept art `A1`/`B1` is mood-only!).
   - **EVERY** dungeon wall, floor, ceiling, and prop material MUST come from `MaterialLibrary` with `fog: true` and `userData.hasLanternXzFog === true` (so even subtle fog-bounded embers or crystal cores fade 100% to pure `#000000` black before `FOG_FAR_RATIO × tileSize`).
2. **Wall Kits (Single-Tile & Multi-Tile Spans)**:
   - **Corner-safe outward recess**: `recessHalfWidthRatio + recessDepthRatio <= 0.46` (guarantees perpendicular niches around a 90° bend never intersect inside the shared solid tile).
   - **Chest-height walkway clearance**: `maxChestProtrusionRatio <= 0.07` (`<= 3.5 cm` at `50 cm` tiles).
   - **Non-recessed walls**: strictly inside `[-tileSize/2, +tileSize/2]^2` (zero outward backing slabs poking into neighbor tiles → zero convex-corner z-fighting).
   - **Multi-tile slicing (`ctx.span`)**: Multi-tile wall kits declare `supportedSpanLengths: [2]` or `[2, 3]` and emit ONLY their own `[-tileSize/2, +tileSize/2]` slice for `ctx.span.index` (`0` = Left Cap, `length - 1` = Right Cap, ordered along local `+X`). Never overhang geometry onto neighbor tiles—`TileReconciler` mounts tiles individually as they enter $V_\square$.
   - **Geometric mount anchors (`ctx.addMountAnchor`)**: When a wall kit builds a shelf or recessed niche surface (e.g., `concave_niche`, `grand_arch_alcove`), call `ctx.addMountAnchor?.({ kind: "alcove_shelf", faceX, faceY, faceZ, width, depth })` so gameplay props snap flush automatically even if art changes shelf heights or depths!
   - **Universal `WallSlot` keep-outs**: always call `collectWallKeepOuts(ctx, ...)` and pass it into `emitMasonryRelief(...)` so gameplay can mount wall buttons/levers/plaques cleanly on any wall kit.
   - **Vertex AO**: every batched mesh must carry a `color` attribute.
3. **Prop Generators**:
   - Must return a valid `PropBuildResult<TSockets>` with non-empty `root`, finite `bounds`, accurate `stats`, `artStatus` (`"placeholder" | "polished"`), and safe `dispose()` (disposing only owned geometries via `disposeOwnedGeometries(root)`—never shared materials).
   - **Auto-scaling physics**: `WorldPropManager` reads `colliderHint` + `sockets.centerOfMass`, and `PendulumChainController` auto-measures rest link lengths from `sockets.links[i].position`—so art can freely iterate on scale and chunkiness without touching physics code.
   - Every key listed in `spec.requiredSockets` must be defined on `result.sockets`.
   - Must be **deterministic**: calling `spec.build(mats, params, seed)` twice with the same seed produces identical triangle counts.

---

## 4. Minimal Recipe: Adding a New Procedural Prop

```ts
// src/generators/props/dynamic/clayVase.ts
import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ClayVaseSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

export function buildClayVaseProp(mats: MaterialLibrary, seed = 1): PropBuildResult<ClayVaseSockets> {
  const root = new THREE.Group();
  root.name = "prop_clay_vase";

  const batcher = new GeometryBatcher();
  // Lathe profile for a chunky medieval terracotta amphora (12 radial segments = crisp & VR-fast)
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.055, 0.0),
    new THREE.Vector2(0.085, 0.11),
    new THREE.Vector2(0.078, 0.19),
    new THREE.Vector2(0.042, 0.24),
    new THREE.Vector2(0.054, 0.28),
  ];
  const lathe = new THREE.LatheGeometry(profile, 12);
  batcher.addBufferGeometry(mats.trimStone, lathe, { tone: [0.88, 0.56, 0.42], ao: 0.94 });

  const stats = batcher.flushToGroup(root);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.position.set(0, 0.13, 0);
  root.add(centerOfMass);

  return {
    root,
    sockets: { centerOfMass },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.14, 0], radius: 0.085, halfHeight: 0.14 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const clayVasePropSpec: PropGeneratorSpec<ClayVaseSockets> = {
  id: "clay_vase",
  label: "Terracotta Clay Amphora",
  category: "dynamic",
  requiredSockets: ["centerOfMass"],
  build: (mats, _params, seed) => buildClayVaseProp(mats, seed),
};
```

Then register it with **one line** in `src/generators/props/index.ts`:
```ts
registerPropGenerator(clayVasePropSpec);
```

---

## 5. Upgrading a Placeholder & Verifying Changes

For the live asset tracker and 4-step placeholder replacement checklist, see [ASSET_HANDOFF_CHECKLIST.md](./ASSET_HANDOFF_CHECKLIST.md). After **every** generator edit:

1. **Automated Contract & Playtest Suite** (`test/generators.test.ts` auto-validates all 28 props, 13 wall kits incl. multi-tile spans, 3 floor kits, 4 ceiling kits, and the zero-lights / zero-self-illuminating-walls $r = 1$ fog contract):
   ```powershell
   Set-Location web\apps\vr-game
   npm run typecheck
   npm test
   npm run build
   ```
2. **Visual & Lighting Inspection in Generator Studio (`preview.html`)**:
   - `preview.html?mode=props` (or `?mode=props&prop=treasure_chest&scale=1`) — test **Seed**, **Sockets**, **Scale** (`50 cm` tile grid + `18 cm` lantern silhouette + `8.5 cm` VR palm sphere + live `W×H×D cm` readout), **Lantern / Fog / Studio / Normals / Wire / Sweep**, and advisory Quest budget badges.
   - `preview.html?mode=walls` — inspect single-tile and assembled `2–3`-tile wall spans across `Upper` / `Damp` / `Deep` wear tiers (`45–80 cm`).
   - `preview.html?mode=tiles` — inspect 4-panel corridor/chamber cutaways with `Jitter` enabled.
3. **Repo Hygiene & Local Commit**: run `python build.py check` from the repository root and commit locally.
