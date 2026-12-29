# Procedural 3D Asset Generator & Verification Guide

This guide is the technical contract for humans and coding agents authoring procedural 3D architecture and props in `web/apps/vr-game/`. Read [ART_DIRECTION.md](./ART_DIRECTION.md) for visual style and [ARCHITECTURE.md](../ARCHITECTURE.md) for overall game architecture.

---

## 1. Strict Architectural Rules

1. **100% Procedural & Strictly Pure**:
   - All procedural geometry lives under `src/generators/`.
   - Generators may compose other generators and import `three`, `src/generators/core/*`, `src/graphics/materialLibrary.ts` (read-only material palette), and `src/ui/theme.ts` (design tokens).
   - **NEVER** import `src/world/`, `src/physics/`, `src/input/`, `src/scenes/`, Rapier, or WebXR inside `src/generators/`.
2. **Never Build Colliders or Gameplay State Inside Generators**:
   - Emit wall-local opening and support intervals through `ctx.contacts`. The physics layer converts them into fixed colliders in `src/physics/tileColliders.ts`.
   - Dynamic/interactive props return a pure data **`colliderHint`** (`box | cylinder | sphere`) and **named `sockets`** (`Object3D` pivots/mounts) so `src/physics/` and `src/world/` attach rigidbodies, hinges, and triggers cleanly without coupling to mesh internals.
3. **One Self-Contained File Per Prop (or Focused Kit Group)**:
   - Place new props in `src/generators/props/` by archetype:
     - `hero/` — core player/focal props (`lantern.ts`, `elevatorPedestal.ts`)
     - `interactive/` — moving controls and closures such as `woodCrank.ts`, `wallLever.ts`, `secretBrick.ts` and `portcullisGate.ts`
     - `dynamic/` — breakables and throwables such as `clayVase.ts`, `rubbleStone.ts` and articulated `hangingChain.ts`
     - `collectibles/` — pickups such as `goldCoin.ts`
     - `decor/` — ambient dressing such as `drippingWater.ts` and `cobweb.ts`
   - Place new architectural kits in `src/generators/walls/`, `floors/`, `ceilings/`, or `structures/`.

---

## 2. How to Optimize for Standalone VR (Quest) Without Complexity

1. **Batch Every Static Part Into `GeometryBatcher`**:
   - Use `batcher.addBox(...)`, `batcher.addBeveledStone(...)`, `batcher.addBeveledFloorSlab(...)`, `batcher.addQuad(...)`, and **`batcher.addBufferGeometry(mat, geo, { matrix, tone, ao })`** (which merges any `CylinderGeometry`, `LatheGeometry`, `TorusGeometry`, `ExtrudeGeometry`, or `OctahedronGeometry` into 1 shared draw call per material and disposes the temp geometry automatically!).
   - Keep **only moving/animated parts** (e.g., `plungerGroup`, `lidPivot`, `handlePivot`, `flameMesh`, articulated chain links) as separate child meshes/groups attached to named `sockets`.
2. **Bake Weight & Depth With Vertex AO + 3D Chamfers**:
   - Give quarry blocks a broken crown, two chipped edge rings and dark roots. Use 13–22 mm crowns on shallow walls. For deep quarry walls, use the shared tapered profile and closed lining in `masonryRelief.ts` to pull the roots back by up to 48 mm. Omit the original flat shell on those faces. Use lengthwise grain and hewn edges on oak. Keep fasteners large enough to catch grazing light.
   - Use wall-line coordinates for courses. Build whole rocks and floor slabs before clipping with `GeometryBatcher.withClipWindows`. Carry UVs, colors and normals across the cut. Only apply local shape changes to stones wholly inside the tile.
3. **Reuse Shared Materials (Zero Ad-Hoc Material Leaks)**:
   - For dungeon assets: draw from `MaterialLibrary` (`mats.stoneBlock`, `mats.stoneMortarBed`, `mats.trimStone`, `mats.timberWood`, `mats.ironGrate`, `mats.brass`, `mats.collectibleMetal`, `mats.firedClay`, `mats.glazedClay`, `mats.agedBone`, `mats.pitDarkStone`, `mats.ceilingStone`, `mats.lanternGlass`) so every mesh automatically obeys horizontal $r = 1$ lantern fog.
   - Tile batches merge stone, mortar, trim and ceiling via a per-vertex layer index. Keep repeating albedo and normal/roughness array layers aligned. Pass the material library to the tile batcher so it writes the layer index as it emits each vertex. Leave timber, metals and moving parts separate.
   - For Lobby/un-fogged assets: share module-scoped materials with `fog: false` (or dispose any per-instance animated material inside `result.dispose()`).
4. **Advisory VR Performance Guidelines** *(soft targets displayed in `preview.html`, not hard build failures)*:

| Category | Draw-Call Guideline | Triangle Guideline |
|---|---|---|
| Wall | 0 extra, batched into tile | 4,000 triangles |
| Floor or ceiling | 0 extra, batched into tile | 1,400 triangles each |
| Full tile | 8 | 12,000 triangles |
| Hero Prop (`hero/`) | `<= 6` draw calls | `<= 6,000` tris |
| Interactive Mechanism (`interactive/`) | `<= 5` draw calls | `<= 2,800` tris |
| Dynamic Toy (`dynamic/`) | `<= 3` draw calls | `<= 2,000` tris |
| Collectible (`collectibles/`) | `<= 2` draw calls | `<= 1,200` tris |
| Static Decor (`decor/`) | `<= 3` draw calls | `<= 2,000` tris |

---

These are asset review targets. Profile frame times in stereo on the target headset during streaming, close inspection and a densely dressed room before raising them again. Check draw calls independently of triangles.

## 3. Hard Safety Invariants (Enforced Automatically by `test/generators.test.ts`)

1. **Strict $r = 1$ Vision-Bounded Lighting (Zero Self-Illuminating Walls / Zero Extra Lights)**:
   - **NEVER** spawn a `THREE.Light` inside any wall kit, floor kit, ceiling kit, or dungeon prop. The player's lantern is the **only** dynamic light in the dungeon.
   - **NEVER** put emissive / self-illuminating materials (`emissive != 0`) on any wall kit, floor kit, or ceiling kit or dungeon prop.
   - **EVERY** dungeon wall, floor, ceiling, and prop material MUST come from `MaterialLibrary` with `fog: true` and `userData.hasLanternXzFog === true`.
2. **Wall Kits (Single-Tile & Multi-Tile Spans)**:
   - In live play, pass the physical mask to the tile builder. Check the backing cell of every span slice using `hasInteriorBacking`. Replace an excluded span as a unit. Standalone previews intentionally allow all kits.
   - For rectangular bays, keep `recessHalfWidthRatio + recessDepthRatio <= 0.46`. Also check mixed corners against the widest and deepest neighbors. Current maxima are 0.23 each. A new kit that trades width for depth must still pass the mixed checks.
   - Keep a continuous opaque back and the lantern seal. Restrict shelf props to the open footprint. Match contact boxes to the shelf surface and leave clearance around each dynamic body. Confirm the player can collect them from the passage.
   - **Chest-height walkway clearance**: `maxChestProtrusionRatio <= 0.07` (`<= 3.5 cm` at `50 cm` tiles).
   - **Tapered quarry walls** use a separate profile. On each side the setback starts 4% of a tile from the cut and reaches 48 mm at 18%. Preserve the undeformed outer strip, a setback smaller than the distance to the nearest end, and closed top and bottom returns. Use the shallow profile on perimeter faces and around slots.
   - **Non-recessed walls**: strictly inside `[-tileSize/2, +tileSize/2]^2` (zero outward backing slabs poking into neighbor tiles → zero convex-corner z-fighting).
   - **Multi-tile slicing (`ctx.span`)**: Multi-tile wall kits declare `supportedSpanLengths: [2]` or `[2, 3]` and emit ONLY their own `[-tileSize/2, +tileSize/2]` slice for `ctx.span.index` (`0` = Left Cap, `length - 1` = Right Cap, ordered along local `+X`). Never overhang geometry onto neighbor tiles—`TileReconciler` mounts tiles individually as they enter $V_\square$.
   - **Geometric mount anchors (`ctx.addMountAnchor`)**: When a wall kit builds a shelf or recessed niche surface (e.g., `concave_niche`, `grand_arch_alcove`), call `ctx.addMountAnchor?.({ kind: "alcove_shelf", faceX, faceY, faceZ, width, depth })` so gameplay props snap flush automatically even if art changes shelf heights or depths!
   - Publish moving parts with `ctx.addMechanism` and provide any reward shelf in the fixed housing’s local coordinates. Share `poseMechanisms` between the studio and live game. Keep IDs stable across streaming.
   - **Universal `WallSlot` keep-outs**: always call `collectWallKeepOuts(ctx, ...)` and pass it into `emitMasonryRelief(...)` so gameplay can mount wall buttons/levers/plaques cleanly on any wall kit.
   - **Vertex AO**: every batched mesh must carry a `color` attribute.
3. **Prop Generators**:
   - Must return a valid `PropBuildResult<TSockets>` with non-empty `root`, finite `bounds`, accurate `stats`, `artStatus` (`"placeholder" | "polished"`), and safe `dispose()` (disposing only owned geometries via `disposeOwnedGeometries(root)`—never shared materials).
   - **Auto-scaling physics**: `WorldPropManager` reads `colliderHint` + `sockets.centerOfMass`, and `PendulumChainController` auto-measures rest link lengths from `sockets.links[i].position`—so art can freely iterate on scale and chunkiness without touching physics code.
   - For grabbable items with seeded geometry, declare the integer seed period in `variantCount` on the generator. The default is one. The elevator prepares each variant registered in the item behavior list. Give each socket its own node under the model root so instances can remap it independently. Keep transforms mutable and shared geometry immutable.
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

## 5. Verify changes

Follow the [studio checks](ASSET_HANDOFF_CHECKLIST.md). Run `python build.py check web` from the repository root. Generator tests cover mesh envelopes, fog and pivots. Interaction tests drive tracked poses, collection and remounts. Check headset performance and comfort separately.
