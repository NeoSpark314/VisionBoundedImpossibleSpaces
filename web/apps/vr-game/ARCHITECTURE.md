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
| `src/core/playArea.ts` | Converts WebXR `XRBoundedReferenceSpace` polygons (or Desktop simulated rooms) into a `WalkableMask` at `tileSize`. |
| `src/world/dungeonDirector.ts` | Owns `SpaceSession`, streams corridors/spurs/rooms ahead of `activeNodeId`, and stores mutable per-node gameplay state (future locks/levers/items). |
| `src/world/nodeMetadata.ts` | Deterministic hash-based tile decorator (moss level, concave niches, Roman numeral milestone plaques, floor grates, ceiling shafts, room pillars). |
| `src/world/tileReconciler.ts` | Diffs `session.getVisibleWorld(activeNodeId)` and mounts/unmounts 3D tile meshes + Rapier static colliders in lockstep. |
| `src/world/progressionGuard.ts` | Enforces linear lantern tile progression (with seam hysteresis), renders the diegetic return-tile beacon when off-path, and drives head-in-wall fade-to-black. |
| `src/graphics/materialLibrary.ts` | Procedural PBR `CanvasTexture` generator (albedo + Sobel normal map + roughness map for masonry stone, lower moss skirt, iron grates, brass, Roman plaques). |
| `src/graphics/assetRegistry.ts` | Pluggable mesh provider: returns procedural meshes by default, or drop-in `GLTFLoader` overrides registered by asset key. |
| `src/graphics/tileBuilder.ts` | Builds complete modular tile assemblies (floor/grate pit, ceiling/shaft, solid/niche/plaque walls, room pillars) scaled cleanly to `tileSize`. |
| `src/graphics/lighting.ts` | Warm left-hand `PointLight` + `tileSize`-coupled $r = 1$ darkness fog falloff. |
| `src/physics/physicsWorld.ts` | Rapier3D WASM world, static wall/floor collider registry, dynamic bodies, and contact-impulse callbacks. |
| `src/physics/lanternRig.ts` | Spring-damped dynamic rigid-body lantern tracking the left hand; collides solidly with stone walls and emits impact impulses for clank audio + haptics. |
| `src/audio/soundEngine.ts` | Procedural Web Audio synthesizer (velocity-scaled metallic clank, elevator descent rumble/chime, subtle stone ambience, UI clicks). |
| `src/ui/spatialPanel.ts` | Unified 3D Canvas UI quad intersected identically by VR controller rays and Desktop mouse rays. |
| `src/scenes/lobbyScene.ts` | Passthrough main menu (`immersive-ar` / fallback grid room): live tiled floor preview, `tileSize` & play-area controls, glowing Elevator Tile. |
| `src/scenes/elevatorRig.ts` | Physical elevator cage descent animation cleanly transitioning passthrough lobby $\to$ dark stone start chamber. |
| `src/input/` | Unified input controller (`desktopInput.ts` WASD + mouse + lantern reach + optional `G` god-view debug overlay; `xrInput.ts` WebXR controllers + haptics + bounds). |

---

## 4. Extension Recipes (for Future Milestones)

1. **Swap a procedural mesh for a `.glb` model:** Register a loader callback in `AssetRegistry.registerOverride("wall_niche" | "lantern" | "pillar", mesh)` — `tileBuilder.ts` automatically prefers registered overrides and falls back to procedural geometry.
2. **Add new wall/floor/ceiling variations (e.g., unreachable peek windows):** Add a variant tag in `nodeMetadata.ts` and a corresponding builder branch in `tileBuilder.ts`. Keep any peek-window diorama strictly non-walkable and self-contained behind that wall face so it never reveals another live tile of $G_{N,M}$.
3. **Add levers, keys, barred gates, or throwable objects:**
   - Attach state to `DungeonDirector.getNodeState(virtualNodeId)`.
   - Implement `IInteractable` (collider + `onActivate` / `onGrab`).
   - To bar a passage, add a blocked edge `(u, v)` in `DungeonDirector.isEdgeBlocked(u, v)` — `ProgressionGuard` automatically prevents advancing across barred edges until unlocked!
