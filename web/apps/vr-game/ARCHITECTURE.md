# Impossible Descent — Architecture & Extension Guide (`web/apps/vr-game/`)

This document defines the module boundaries, coordinate conventions, and extension points for **Impossible Descent** so humans and future coding agents can extend graphics, physics, puzzles, or rooms without touching the core mathematical theory.

---

## 1. Strict Boundary to the Mathematical Theory

- **`@vision-spaces/engine` (`web/packages/engine/`)** is the **sole source of truth** for valid $r = 1$ corridor/room/spur generation, bounded winding, and visibility calculation (`getVisibleWorld()`).
- `web/apps/vr-game/` imports **only** the public spatial facade (`createSpaceSession`, `SpaceSession`, `makeRectMask`, `tileKey`, `d1`, and spatial types).
- Never duplicate SFT automaton, SCC, Perron–Frobenius, or visibility-set math inside `vr-game/`.
- Conversely, never put game branding, Three.js, Rapier3D, or gameplay logic inside `packages/engine/`, `apps/explorer/`, `docs/`, `lean/`, or `src/`.

---

## 2. Coordinate Conventions

- **Engine Grid Coordinates `(gx, gy)`**: integers with `0 <= gx < width`, `0 <= gy < height`.
- **Three.js / WebXR World Coordinates `(x, y, z)`** (right-handed, Y-up, meters):
  - Tile `(gx, gy)` center sits at:
    - `x = (gx - (width - 1) / 2) * tileSize`
    - `y = 0` (floor plane)
    - `z = -((gy - (height - 1) / 2) * tileSize)` (so Grid North `+gy` maps to World `-Z`, standard forward in Three.js/WebXR).
  - Grid walls map directly: `N -> -Z`, `S -> +Z`, `E -> +X`, `W -> -X`.
  - Default `tileSize = 0.50 m` (configurable `0.45 m .. 1.00 m` in the passthrough lobby).
  - Ceiling height defaults to `2.35 m`.
- **Persistence Key**: Every virtual tile has a permanent integer `virtualNodeId` from `@vision-spaces/engine`. All deterministic procedural variation (`nodeMetadata.ts`) and mutable gameplay state (`NodeGameplayState`) are keyed by `virtualNodeId` so backtracking is 100% consistent.

---

## 3. Module Map

| Folder / File | Responsibility |
|---|---|
| `src/core/types.ts` | Grid $\leftrightarrow$ world coordinate transforms, shared state & interactable interfaces. |
| `src/core/debugConfig.ts` | Permanent Debug/Sandbox config (`localStorage` + `?debug=1&skip=1&biome=...&showcase=1&light=1` URL params). |
| `src/core/playArea.ts` | Converts WebXR `XRBoundedReferenceSpace` polygons (or Desktop simulated rooms) into a `WalkableMask` at `tileSize`. |
| `src/world/dungeonDirector.ts` | Owns `SpaceSession`, streams corridors/spurs/rooms ahead of `activeNodeId`, and stores mutable per-node gameplay state (future locks/levers/items). |
| `src/world/nodeMetadata.ts` | Depth-based biome progression (`hewn_crypt`, `timber_catacombs`, `mossy_cistern`, `ancient_sanctum`) and deterministic per-`virtualNodeId` kit assignment (bricks, cracks, irregular stones, timber beams, niches, Roman plaques, grates, shafts). |
| `src/world/tileReconciler.ts` | Diffs `session.getVisibleWorld(activeNodeId)` and mounts/unmounts 3D tile meshes + doorway transitions + Rapier static colliders in lockstep. |
| `src/world/progressionGuard.ts` | Enforces linear lantern tile progression (with seam hysteresis), renders the diegetic return-tile beacon when off-path, drives head-in-wall fade-to-black, and provides Desktop wall-sliding (`slideDesktopPosition`). |
| `src/graphics/materialLibrary.ts` | Procedural PBR `CanvasTexture` generator (albedo + Sobel normal map + roughness map for bricks, cracked masonry, Voronoi irregular stone, moss skirts, timber wood grain, cobble, iron grates, brass, Roman plaques). |
| `src/graphics/wallKits.ts` | Extensible `WallKitSpec` registry enforcing the Architectural Socket Contract & corner-safe recess envelope (`recessHalfWidthRatio + recessDepthRatio <= 0.46`). |
| `src/graphics/assetRegistry.ts` | Pluggable mesh provider: returns procedural meshes by default, or drop-in `GLTFLoader` overrides registered by asset key (including `wall_kit:<id>`). |
| `src/graphics/tileBuilder.ts` | Watertight modular tile assembler: shared perimeter corner pilasters (never blocking interior room corners), wall kits, floor/grate pits, ceiling rafters/shafts/vaults, and doorway arch lintels. |
| `src/graphics/lighting.ts` | Warm left-hand `PointLight` + `tileSize`-coupled $r = 1$ darkness fog falloff. |
| `src/physics/physicsWorld.ts` | Rapier3D WASM world, static wall/floor collider registry, dynamic bodies, and contact-impulse callbacks. |
| `src/physics/lanternRig.ts` | Spring-damped dynamic rigid-body lantern tracking the left hand; collides solidly with stone walls and emits impact impulses for clank audio + haptics. |
| `src/audio/soundEngine.ts` | Procedural Web Audio synthesizer (velocity-scaled metallic clank, elevator descent rumble/chime, subtle stone ambience, UI clicks). |
| `src/ui/spatialPanel.ts` | Unified 3D Canvas UI quad intersected identically by VR controller rays and Desktop mouse rays. |
| `src/scenes/lobbyScene.ts` | Passthrough main menu (`immersive-ar` / fallback grid room): live tiled floor preview, `tileSize`, Debug Mode drawer, and Brass Elevator Tile. |
| `src/scenes/pauseMenu.ts` | Floating 3D Pause & Debug Sandbox menu (`SpatialPanel`): Biome Override, Kit Showcase, Inspector Light, Jump +10 / Next Room / Spur / Final, Replay Lift. |
| `src/scenes/elevatorRig.ts` | Physical elevator cage descent animation cleanly transitioning passthrough lobby $\to$ dark stone start chamber. |
| `src/input/` | Unified input controller (`desktopInput.ts` WASD + mouse + lantern reach + optional `G` god-view debug overlay; `xrInput.ts` WebXR controllers + haptics + bounds). |

---

## 4. Architectural Socket Contract & Extension Recipes

Every wall kit in `src/graphics/wallKits.ts` obeys four watertight geometric invariants verified by `test/playtest.test.ts`:
- **Corner-safe outward recess:** `recessHalfWidthRatio + recessDepthRatio <= 0.46` (guarantees perpendicular niches around a 90° corridor bend never intersect inside the shared solid tile $w$).
- **Walkway clearance:** Chest-height (`0.8–1.8 m`) inward protrusion $\le 0.07 \cdot \text{tileSize}$ (`\le 3.5 cm` at `50 cm` tiles); overhead arch/cornice relief above `2.0 m` may protrude deeper.
- **Shared corner pilasters & trim bands:** Backing slabs extend `s + 2 * WALL_THICKNESS` while front trim (`PLINTH_HEIGHT = 0.08 m`, `CORNICE_HEIGHT = 0.10 m`) mates cleanly into standardized corner pilasters (`CORNER_POST_SIZE = 0.056 m`), sealing every wall/floor/ceiling joint with zero gaps or z-fighting.
- **World-metric UV continuity:** Masonry UVs phase-align to `(virtualCoord[0] + virtualCoord[1]) * tileSize` so mortar courses flow continuously across neighboring tiles.

1. **Swap a procedural mesh for a `.glb` model:** Register a loader callback in `AssetRegistry.registerOverride("wall_kit:timber_braced" | "lantern" | "room_pillar", mesh)` — `wallKits.ts` / `tileBuilder.ts` automatically prefer registered overrides and fall back to procedural geometry.
2. **Add new wall kits (e.g., unreachable stencil peek windows):** Add a `WallKitId` + `WallKitSpec` entry in `src/graphics/wallKits.ts` and wire its biome weight in `src/world/nodeMetadata.ts`. Keep any peek-window diorama strictly non-walkable and stencil-masked behind that wall face so it never reveals another live tile of $G_{N,M}$.
3. **Add levers, keys, barred gates, or throwable objects:**
   - Attach state to `DungeonDirector.getNodeState(virtualNodeId)`.
   - Implement `IInteractable` (collider + `onActivate` / `onGrab`).
   - To bar a passage, add a blocked edge `(u, v)` in `DungeonDirector.isEdgeBlocked(u, v)` — `ProgressionGuard` automatically prevents advancing across barred edges until unlocked!
