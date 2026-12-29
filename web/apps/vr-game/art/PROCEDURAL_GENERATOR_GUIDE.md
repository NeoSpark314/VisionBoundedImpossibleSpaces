# Procedural 3D Asset Generator & Verification Guide

This guide is the technical contract for humans and coding agents authoring procedural 3D architecture and props in `web/apps/vr-game/`. Read [ART_DIRECTION.md](./ART_DIRECTION.md) for visual style and [ARCHITECTURE.md](../ARCHITECTURE.md) for overall game architecture.

---

## 1. Asset ownership

For a decorative passage wall use [stoneWalls.ts](../src/generators/walls/stoneWalls.ts) as a starting point. Add the kit to [walls/index.ts](../src/generators/walls/index.ts). The optional passage metadata sets relative weight and stable selection order. Omit it for a fixture or a special wall. Span lengths and recess dimensions determine where a kit fits. Ceiling kits supply a mount function that resolves planned suspension points against actual beams or stone.

For a new mechanism follow the [interaction guide](../INTERACTION_GUIDE.md). Art and behavior may share data such as the trace path. Keep the gesture implementation outside the generator.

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
   - For dungeon assets: draw from `MaterialLibrary` (`mats.stoneBlock`, `mats.stoneMortarBed`, `mats.trimStone`, `mats.timberWood`, `mats.ironGrate`, `mats.brass`, `mats.collectibleMetal`, `mats.firedClay`, `mats.glazedClay`, `mats.agedBone`, `mats.pitDarkStone`, `mats.ceilingStone`, `mats.flowingWater`, `mats.lanternGlass`) so every mesh automatically obeys horizontal $r = 1$ lantern fog.
   - Tile batches merge stone, mortar, trim and ceiling via a per-vertex layer index. Keep repeating albedo and normal/roughness array layers aligned. Pass the material library to the tile batcher so it writes the layer index as it emits each vertex. Leave timber, metals and moving parts separate.
   - For Lobby/un-fogged assets: share module-scoped materials with `fog: false` (or dispose any per-instance animated material inside `result.dispose()`).
4. **Advisory VR Performance Guidelines** *(soft targets displayed in `preview.html`, not hard build failures)*:

See [GENERATOR_BUDGET_GUIDELINES](../src/generators/core/types.ts) for the targets used in the studio and tests. Profile frame times in stereo on the target headset during streaming, close inspection and a densely dressed room before raising them again. Check draw calls independently of triangles.

## 3. Geometry and lighting checks

1. **Strict $r = 1$ Vision-Bounded Lighting (Zero Self-Illuminating Walls / Zero Extra Lights)**:
   - **NEVER** spawn a `THREE.Light` inside any wall kit, floor kit, ceiling kit, or dungeon prop. The player's lantern is the **only** dynamic light in the dungeon.
   - **NEVER** put emissive / self-illuminating materials (`emissive != 0`) on any wall kit, floor kit, or ceiling kit or dungeon prop.
   - **EVERY** dungeon wall, floor, ceiling, and prop material MUST come from `MaterialLibrary` with `fog: true` and `userData.hasLanternXzFog === true`.
2. **Wall Kits (Single-Tile & Multi-Tile Spans)**:
   - In live play, pass the physical mask to the tile builder. Check the backing cell of every span slice using `hasInteriorBacking`. Replace an excluded span as a unit. Standalone previews intentionally allow all kits.
   - For rectangular bays on `corner_shared` / `one_sided` faces, keep `recessHalfWidthRatio + recessDepthRatio <= 0.46` (current maxima `0.19` width and `0.27` depth). When `ctx.backingClearance === "exclusive"` (proven by `computeWallBackingClearance` via Condition (C2) so no other visible tile in any $V_\square$ can share that backing cell, and subject to `hasInteriorBacking`), `buildBay()` automatically unlocks deeper sculpted alcoves up to `0.29` half-width and `0.42` depth.
   - Keep a continuous opaque back sealing the recess. Restrict shelf props to the open footprint. Use `buildBay()` + `bay.solid()` so cavity and shelf contact boxes stay aligned automatically, and leave clearance around each dynamic body. Confirm the player can collect them from the passage.
   - **Chest-height walkway clearance**: `maxChestProtrusionRatio <= 0.07` (`<= 3.5 cm` at `50 cm` tiles).
   - **Tapered quarry walls** use a separate profile (`emitWallMasonryShell`). On each side the setback starts 4% of a tile from the cut and reaches 48 mm at 18%, skipping the edge taper symmetrically when both sides of a straight seam are `exclusive` (`deepEdgeL` / `deepEdgeR`). Purely visual mortar setback applies on perimeter faces and feature walls too (leaving physical reach checks strictly for recessed bays), while falling back to flat shells around `ctx.slot` mounts.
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

## 4. Adding a prop

Start with the [small crate](../src/generators/props/dynamic/smallCrate.ts) for a rigid model or the [vase](../src/generators/props/dynamic/clayVase.ts) for a shaped vessel. Use the actual implementations as examples so the recipe tracks the current API. Register studio-only models in the [catalogue](../src/generators/props/index.ts). For a rigid toy, register its model directly in [items.ts](../src/generators/props/items.ts). The catalogue picks it up automatically.

## 5. Verify changes

Follow the [studio checks](ASSET_HANDOFF_CHECKLIST.md). Run `python build.py check web` from the repository root. Generator tests cover mesh envelopes, fog and pivots. Interaction tests drive tracked poses, collection and remounts. Check headset performance and comfort separately.
