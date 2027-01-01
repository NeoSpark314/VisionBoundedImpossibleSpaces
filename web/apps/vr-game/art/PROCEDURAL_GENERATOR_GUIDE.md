# Procedural 3D Asset Generator Guide

Technical contract for procedural architecture and props under `src/generators/`. See [ART_DIRECTION.md](ART_DIRECTION.md) for style and [ARCHITECTURE.md](../ARCHITECTURE.md) for runtime boundaries.

## 1. Purity & Ownership

- **Strictly pure**: Generators may import `three`, `src/generators/core/*`, `src/graphics/materialLibrary.ts` (read-only), and `src/ui/theme.ts`. **Never** import `src/world/`, `src/physics/`, `src/input/`, `src/scenes/`, Rapier, or WebXR (`test/architecture.test.ts`).
- **No colliders or state in generators**: Wall kits publish opening/support intervals via `ctx.contacts` (converted in `src/physics/tileColliders.ts`); props return `colliderHint` (`box | cylinder | sphere`) and named `sockets` (`Object3D` pivots/mounts).
- **Layout**:
  - Architectural kits: `src/generators/{walls,floors,ceilings,structures}/` (register in category `index.ts`; include optional `passage` weight only for ordinary corridor/room walls; ceiling kits provide a `mount` function for chains/drips).
  - Props: `src/generators/props/{hero,interactive,dynamic,collectibles,decor}/` (register spawnable rigid toys in `props/items.ts`—this wires studio, lab spawn menu, and warmup automatically; studio-only art in `props/index.ts`).

## 2. Quest 3 Batching & Materials

- **Batch all static parts** into `GeometryBatcher` (`addBox`, `addBeveledStone`, `addQuad`, `addMesh` for indexed shapes with shared vertices, `addBufferGeometry`—auto-disposes temp geo). Keep only moving parts as child nodes under named `sockets`.
- **Vertex AO & wall-line relief**: Every batched mesh must carry a `color` attribute. Build whole rocks/slabs in wall-line coordinates before clipping with `GeometryBatcher.withClipWindows`; keep local detail inside tile bounds. Quarry blocks use 13–22 mm crowns with cleaved faces up to 30 mm; deep quarry faces pull roots/mortar back up to 48 mm via `masonryRelief.ts` (78 mm total relief), omitting the flat shell.
- **Worn edges, moss & rubble**: `addBox` bevels its front and back edges by `userData.chamfer` of the material and brightens them by `edgeShade` (pass `chamfer: false` where a face must meet a lining flush). Stone vertices carry `moss` and `wear` (0–1) in the spare bytes of `stoneLayer`. Place both roughly per vertex with `mossField` and let the grain in the stone alpha break them up in the shader; never paint moss into vertex colors. Use `emitWornBlock` for free-standing masonry, `emitChip` for debris, and `clearFoot: true` on wall kits whose water or machinery reaches the floor. Unroll UVs over stone sides (`unrolledDepth`) instead of projecting them flat.
- **Shared materials only**: Dungeon assets must draw from `MaterialLibrary` (`fog: true`, `userData.hasLanternXzFog === true`, **zero `THREE.Light`s**, **zero emissive**). Pass `MaterialLibrary` to the tile batcher so stone/mortar/trim/ceiling merge into 1 layered draw; keep timber/metals/moving parts separate. Un-fogged lobby assets share module-scoped materials (or dispose per-instance materials in `result.dispose()`).
- **Iron texture coordinates**: All iron shares one texture (`mats.ironGrate`). Batch each part through `GeometryBatcher` and leave its coordinates alone: the batcher sets true scale without seams on boxes and round shapes, and gives every part another patch of the texture.
- **Adding a new custom shader**: Any new `onBeforeCompile` dungeon material in `MaterialLibrary` MUST (1) set a unique `customProgramCacheKey`, (2) preserve horizontal $r = 1$ lantern fog (`applyHorizontalLanternFog`), (3) register a matching detached warmup probe in `MaterialLibrary.createShaderWarmupProbes()` (matching runtime `Mesh` vs `InstancedMesh`, `vertexColors`, and custom vertex/instance attributes—never relying on random tile placement in the 64-tile warmup window), and (4) pass `test/propWarmup.test.ts` and `test/gpuWarmup.html?full` with `extraPrograms === 0`.
- **Budgets**: Advisory targets live in `GENERATOR_BUDGET_GUIDELINES` ([types.ts](../src/generators/core/types.ts)). Profile stereo frame time on Quest 3 independently of triangle counts.

## 3. Geometric Contracts

- **Wall kits (single & multi-tile)**:
  - Check backing cells via `hasInteriorBacking`; replace excluded spans as a unit in live play.
  - **Recess bounds**: `corner_shared`/`one_sided` bays obey `recessHalfWidthRatio + recessDepthRatio <= 0.46` (max `0.19` half-width, `0.27` depth). When Condition (C2) proves `ctx.backingClearance === "exclusive"` (and `hasInteriorBacking`), `buildBay()` unlocks deeper alcoves up to `0.29` half-width / `0.42` depth. Always keep a continuous opaque back wall and use `buildBay()` + `bay.solid()` so cavity/shelf colliders stay aligned.
  - **Clearance & bounds**: Chest protrusion (`0.8–1.8 m`) `<= 0.07 * tileSize` (`<= 35 mm` at 50 cm). Non-recessed walls stay strictly inside `[-tileSize/2, +tileSize/2]^2`. Tapered mortar setback starts at 4% from tile cuts and reaches 48 mm at 18% (skipping taper across `deepEdgeL`/`deepEdgeR` exclusive straight seams; flat around `ctx.slot`).
  - **Outside corners (inner side of a turn)**: Three tiles meet at the edge: a wall on each side and the turn tile between them. `computeTileCorners` finds the edge, and [wallCorners.ts](../src/generators/core/wallCorners.ts) derives one stone silhouette per course from the shared corner seed. `emitMasonryRelief` runs each wall's last stone flush to the edge, and `emitOutsideCorner` lets the turn tile close it. Keep posts, beams and jambs clear of these stones with `cornerLegs(ctx)`. Bed joints depend only on the dungeon seed so courses line up around corners. [wallCorners.test.ts](../test/wallCorners.test.ts) checks the shared vertices.
  - **Multi-tile spans (`ctx.span`)**: Declare `supportedSpanLengths` (`[2]`, `[2, 3]`) and emit only the local `[-tileSize/2, +tileSize/2]` slice (never overhang neighbors).
  - **Fittings set into stone**: Stones cut by a keep-out get closed end faces automatically; mark a rect `filled: true` when the kit covers it up to its edge. Seat plates, vents and similar parts with `emitMortarBed(...)` so no gap shows the wall behind them.
  - **Hooks & keep-outs**: Publish shelf surfaces with `ctx.addMountAnchor?.(...)`, moving controls with `ctx.addMechanism?.(...)` (stable IDs across streaming, shared `poseMechanisms`), and always pass `collectWallKeepOuts(ctx, ...)` into `emitMasonryRelief(...)`.
- **Prop generators**:
  - Return valid `PropBuildResult<TSockets>` with finite `bounds`, `stats`, `artStatus`, `variantCount` (default `1`), all `requiredSockets`, per-instance socket nodes, deterministic output per seed, and `dispose()` releasing only owned geometries (`disposeOwnedGeometries(root)`).
  - `WorldPropManager` reads `colliderHint` + `sockets.centerOfMass`; `PendulumChainController` auto-measures link pitch from `sockets.links[i].position`.

Verify via [ASSET_HANDOFF_CHECKLIST.md](ASSET_HANDOFF_CHECKLIST.md) and `python build.py check web`.
