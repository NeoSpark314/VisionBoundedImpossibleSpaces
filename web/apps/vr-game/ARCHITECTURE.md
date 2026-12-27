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
  - Tile `(gx, gy)` center sits at grid-local `(lx, lz)` rotated counter-clockwise by `rotationYaw` around the physical room origin `(originOffsetX, originOffsetZ)`:
    - `lx = (gx - (width - 1) / 2) * tileSize`, `lz = -((gy - (height - 1) / 2) * tileSize)`
    - `x = originOffsetX + lx * cos(yaw) + lz * sin(yaw)`
    - `y = 0` (floor plane)
    - `z = originOffsetZ - lx * sin(yaw) + lz * cos(yaw)` (at `yaw = 0`, Grid North `+gy` maps to World `-Z`).
  - Grid walls map in grid-local coordinates (`N -> -Z`, `S -> +Z`, `E -> +X`, `W -> -X`) and rotate cleanly with `rotationYaw` across Three.js tiles, `ElevatorRig`, Rapier wall colliders, and `slideDesktopPosition`.
  - Default `tileSize = 0.50 m` (configurable `0.45 m .. 1.00 m` in the passthrough lobby).
  - Ceiling height defaults to `2.35 m`.
- **Persistence Key**: Every virtual tile has a permanent integer `virtualNodeId` from `@vision-spaces/engine`. All deterministic procedural variation (`nodeMetadata.ts`) and mutable gameplay state (`NodeGameplayState`) are keyed by `virtualNodeId` so backtracking is 100% consistent.

---

## 3. Module Map

| Folder / File | Responsibility |
|---|---|
| `src/core/types.ts` | Rotation-aware Grid $\leftrightarrow$ world coordinate transforms (`rotationYaw`, `gridBasisXZ`), unified `FrameInput`, and `IInteractable` contract. |
| `src/core/gameApp.ts` | Top-level application container & phase state machine owning shared services and dispatching `LobbyController`, `DescentController`, and `DungeonController`. |
| `src/core/phaseController.ts` | Shared `GameServices` dependency contract and `GamePhaseController` lifecycle interface. |
| `src/core/debugConfig.ts` | Permanent Debug/Sandbox config (`localStorage` + `?debug=1&skip=1&tier=...&showcase=1&light=1` URL params). |
| `src/core/playArea.ts` | Oriented auto-fit (`fitPlayAreaFromPolygon` edge-angle search), boundary fingerprinting, Desktop presets, and rotated manual `W × D` grids. |
| `src/core/playSpaceStorage.ts` | Three-tier `PlaySpaceManager` persistence: Tier 1 WebXR Persistent Anchor (`IXrAnchorService`) → Tier 2 Boundary-Fingerprinted `localStorage` → Tier 3 saved dimensions/prefs. |
| `src/world/dungeonDirector.ts` | Owns `SpaceSession`, streams corridors/spurs/rooms ahead of `activeNodeId`, and stores mutable per-node gameplay state (future locks/levers/items). |
| `src/world/nodeMetadata.ts` | Unified weathered-stone crypt depth progression (`upper` → `damp` → `deep` wear tiers) and deterministic per-`virtualNodeId` kit assignment (irregular stone, wall sconce, arched alcove, reinforced buttress, drainage grate & vent, timber bracing, Roman plaques, grates, shafts). |
| `src/world/interactables.ts` | Reusable physically-grounded 3D world interactables (`DiegeticPushButton` supporting direct VR hand proximity pressing + far-field ray/click activation). |
| `src/world/tileReconciler.ts` | Diffs `session.getVisibleWorld(activeNodeId)` and mounts/unmounts 3D tile meshes + doorway transitions + Rapier static colliders in lockstep. |
| `src/world/progressionGuard.ts` | Enforces linear lantern tile progression (with seam hysteresis), renders the diegetic return-tile beacon when off-path, drives head-in-wall fade-to-black, and provides Desktop wall-sliding (`slideDesktopPosition`). |
| `src/graphics/gpuTextureBaker.ts` | WebGL `WebGLRenderTarget` GLSL shader baker generating seamless periodic `1024 × 1024` albedo & pre-smoothed Sobel normal maps (plus `512 × 512` roughness maps) directly in VRAM in ~1–2 ms/material while preserving WebXR state. |
| `src/graphics/materialLibrary.ts` | Staged procedural PBR library (6 lean `1024 × 1024` GPU materials total): bakes ONLY the elevator shaft (`wallDamp`) at boot, then pre-bakes all 5 floor PBR materials (`stoneBlock`, `stoneMortarBed`, `trimStone`, `ceilingStone`, `timberWood`) + first 12 `512 × 512` Roman plaques at 1 task/frame during elevator descent (`stepFloorWarmup`) so zero textures are ever generated during active exploration (`prepareFloor(n)` ready for multi-floor descent). |
| `src/graphics/architecture/` | Composable 3D wall & floor pipeline decoupled from gameplay: `types.ts` (`WallSlot` keep-out contract), `geometryBatcher.ts` (per-material indexed `BufferGeometry` merger with baked vertex AO, organic corner-wobbled 3D stones, and 3D beveled floor flagstones), and `masonryRelief.ts` (irregular coursed stonework, corner quoins, and seamless cross-tile 3D flagstone floors). |
| `src/graphics/wallKits.ts` | Extensible `WallKitSpec` registry composing Shell + 3D Macro Relief + Trim + Slot Insert into a tile's shared `GeometryBatcher` (`sconce_wall`, arched `concave_niche` + corbeled shelf, `buttress_wall`, `drainage_vent`, `brick_plain`, `brick_cracked`, `irregular_stones`, `timber_braced`, `roman_plaque`), enforcing the corner-safe recess envelope (`recessHalfWidthRatio + recessDepthRatio <= 0.46`). |
| `src/graphics/assetRegistry.ts` | Pluggable mesh provider: returns procedural meshes by default, or drop-in `GLTFLoader` overrides registered by asset key (including `wall_kit:<id>`). |
| `src/graphics/tileBuilder.ts` | Watertight modular tile assembler: shared perimeter corner pilasters (never blocking interior room corners), wall kits, floor/grate pits, ceiling rafters/shafts/vaults, and doorway arch lintels. |
| `src/graphics/lighting.ts` | Warm left-hand `PointLight` + `tileSize`-coupled $r = 1$ darkness fog falloff. |
| `src/physics/physicsWorld.ts` | Rapier3D WASM world, static wall/floor collider registry, dynamic bodies, and contact-impulse callbacks. |
| `src/physics/lanternRig.ts` | Rapier3D spherical pendulum-joint lantern (`gripBody` bail hook + full-gravity dynamic lantern body); swings organically with inertia, tilts/clanks on wall & floor contact, and keeps its flame upright. |
| `src/audio/soundEngine.ts` | Procedural Web Audio synthesizer (velocity-scaled metallic clank, elevator descent rumble/chime, subtle stone ambience, UI clicks). |
| `src/ui/theme.ts` | Centralized Demeo-inspired visual design tokens (warm obsidian, burnished antique brass, parchment typography) and `MultiTapTrigger` for hidden version-stamp debug activation. |
| `src/ui/bootOverlay.ts` | Flat-screen Desktop VR Test Emulator banner, bottom-right antique-brass Enter VR button (when WebXR is detected), top-left Explorer link, and emulator-only HUD bar (auto-hidden inside WebXR). |
| `src/ui/spatialPanel.ts` | Carved dark-stone & brass-filigree 3D Spatial UI plaque (`layoutButtonRows`, status badges, subtle bottom-right version-stamp hotspot) intersected identically by VR controller rays and Desktop mouse rays. |
| `src/ui/debugPanel.ts` | Strictly isolated floating Dev Drawer (`SpatialPanel`) docked beside Lobby or Pause plaques ONLY when Debug Mode is active (`?debug=1`, `F2`/`` ` ``, or triple-tap version stamp). |
| `src/preview/tileStudio.ts` | Dev-only 4-panel Tile Preview Studio (`preview.html`): semi-open orthographic cutaways, grazing lantern close-up, normal-map inspector, z-fight jitter, and PNG export (excluded from prod game bundle). |
| `src/scenes/lobbyScene.ts` | Clean player-first passthrough Lobby (`Ready` + `Adjust Play Space` modes, zero math jargon/debug chrome), etched brass-and-slate floor blueprint, ornate Brass Lift Seal with directional chevron & grounded Lift Pedestal. |
| `src/scenes/elevatorPedestal.ts` | Grounded waist-high brass & carved-stone Lift Pedestal hosting a physically pushable `DiegeticPushButton` on the Brass Lift Seal. |
| `src/scenes/playSpaceHandles.ts` | Two tactile 3D brass floor handles (`Move Medallion` + `Rotation Compass Handle` with magnetic 90° snap) for effortless far-field VR laser & Desktop mouse play-space alignment. |
| `src/scenes/lobbyController.ts` | Lobby phase controller managing `Ready`/`Adjust` states, `PointerInteractionRouter` ray/drag dispatch, VR hand-push pedestal activation, and XR thumbstick fine-nudge. |
| `src/scenes/descentController.ts` | Elevator descent phase controller orchestrating `ElevatorRig`, GPU texture warmup, subtle winch haptics, and passthrough-preserving pit occlusion lighting. |
| `src/scenes/dungeonController.ts` | Exploration phase controller orchestrating `ProgressionGuard`, `TileReconciler`, player `PauseMenu`, and optional docked `DebugPanel`. |
| `src/scenes/pauseMenu.ts` | Clean player-first floating 3D Pause plaque (`Resume`, `Return to Lobby`, subtle version-stamp hotspot). |
| `src/scenes/elevatorRig.ts` | Slow-breakaway 7.6 s high-vection physical shaft descent aligned to `rotationYaw`: real-world pit collar rises with live passthrough overhead, rhythmic timber cross-beams, riveted corner guide rails/rungs, upward-drifting lantern dust motes, and seamless Start Chamber vault reveal. |
| `src/input/` | Unified VR-first runtime & interaction layer: `xrRuntime.ts` (`IXrRuntime` with `WebXrRuntime` for real headsets and `DesktopXrEmulator` for flat-screen testing), `xrInput.ts`, `desktopInput.ts`, `xrAnchorProvider.ts` (WebXR Persistent Anchors), and `interactionRouter.ts` (unified ray/drag router). |

---

## 4. Architectural Socket Contract & Extension Recipes

Every wall kit in `src/graphics/wallKits.ts` obeys four watertight geometric invariants verified by `test/playtest.test.ts`:
- **Corner-safe outward recess:** `recessHalfWidthRatio + recessDepthRatio <= 0.46` (guarantees perpendicular niches around a 90° corridor bend never intersect inside the shared solid tile $w$).
- **Walkway clearance:** Chest-height (`0.8–1.8 m`) inward protrusion $\le 0.07 \cdot \text{tileSize}$ (`\le 3.5 cm` at `50 cm` tiles); overhead arch/cornice relief above `2.0 m` may protrude deeper.
- **Zero-overlap FrontSide architectural shells, real 3D beveled masonry & per-material batching:** Visual wall mortar beds, niche cavities, floors, and ceilings are pure `FrontSide` shells at the exact tile boundary (`z = -s/2`, `y = 0`, `y = h`). Real 3D beveled stone courses (`masonryRelief.ts`) protrude strictly inward (`z ∈ [-s/2, -s/2 + 1.5 cm]`) with zero back faces, global world-U seam continuity, baked mortar-crevice vertex AO, and automatic keep-out framing around `WallSlot` inserts (niches, plaques, future levers). Inward trims (`PLINTH_HEIGHT = 0.08 m`, `CORNICE_HEIGHT = 0.095 m`, dado/curb/timber frames) are trimmed by `insetL` / `insetR` against sculpted corner quoins / pilasters (`CORNER_POST_SIZE = 0.056 m`), and `GeometryBatcher` merges each tile into ~3–7 draw calls while Rapier static colliders remain solid `WALL_THICKNESS = 0.08 m` cuboids behind `z = -s/2`.
- **World-metric UV continuity:** Masonry UVs phase-align to `(virtualCoord[0] + virtualCoord[1]) * tileSize` so mortar courses flow continuously across neighboring tiles.

1. **Swap a procedural mesh for a `.glb` model:** Register a loader callback in `AssetRegistry.registerOverride("wall_kit:timber_braced" | "lantern" | "room_pillar", mesh)` — `wallKits.ts` / `tileBuilder.ts` automatically prefer registered overrides and fall back to procedural geometry.
2. **Add new wall kits (e.g., unreachable stencil peek windows):** Add a `WallKitId` + `WallKitSpec` entry in `src/graphics/wallKits.ts` and wire its biome weight in `src/world/nodeMetadata.ts`. Keep any peek-window diorama strictly non-walkable and stencil-masked behind that wall face so it never reveals another live tile of $G_{N,M}$.
3. **Add levers, keys, barred gates, or throwable objects:**
   - Attach state to `DungeonDirector.getNodeState(virtualNodeId)`.
   - Implement `IInteractable` (collider + `onActivate` / `onGrab`).
   - To bar a passage, add a blocked edge `(u, v)` in `DungeonDirector.isEdgeBlocked(u, v)` — `ProgressionGuard` and `slideDesktopPosition` automatically enforce barred edges in lockstep until unlocked!

---

## 5. Codebase Robustness & Engineering Invariants

Follow these rules when extending `vr-game/` so the codebase stays principled, fast on standalone VR hardware (Quest), and free of fragile workarounds:

1. **Mathematically pop-free $r = 1$ visibility:** Keep `FOG_FAR_RATIO < 1.5 - (1 - SEAM_HYSTERESIS) - 0.04` (`0.90 < 0.93`) and clamp the horizontal XZ fog center within `0.54 * tileSize` of `activeNodeId`'s tile center. Never decouple fog radius from `tileSize` or reintroduce 3D camera Z-depth fog (which hides floors/ceilings at `50 cm` tiles).
2. **Explicit `fog: false` on every UI & diegetic guide:** Three.js `MeshBasicMaterial` and `LineBasicMaterial` default to `fog: true`. Any floating menu, laser pointer, return beacon, tether, or blackout sphere MUST set `fog: false` (verified by `test/playtest.test.ts`).
3. **Universal fog & world-metric UVs on all architectural meshes:**
   - All procedural box geometry MUST use `applyBoxWorldUvs(...)` (`1.0 m × 1.0 m` metric mapping, no stretched faces).
   - Any imported `.glb` or custom mesh added to the dungeon MUST be passed through `mats.applyDungeonFog(root)` so it obeys the exact same $r = 1$ horizontal lantern cutoff.
4. **AR-to-VR opacity without hacks:** In WebXR `immersive-ar` (`alpha-blend`), Three.js's `WebGLBackground` forces `clearAlpha = 0` every frame. Use `LightingRig.dungeonBackdrop` (a 12-triangle inverted cube rendered *after* opaque dungeon walls with `depthTest: true, depthWrite: false` for hardware early-Z culling) rather than fighting clear-color state.
5. **Distance-locked comfort blackout (no laggy binary timers):** Head-near-wall blackout must stay tied directly to physical wall clearance (`HEAD_FADE_START = 0.11 m` → `HEAD_FADE_FULL = 0.06 m`, strictly greater than `camera.near = 0.05 m`) so players hit 100% black before eyes can clip stone.
6. **Zero per-frame `O(|V|)` scans, zero mid-walk texture generation & strict GPU resource hygiene:**
   - Keep `SpaceSession.getVisibleWorld()` and incremental verification `O(1)` per frame/step, cached by `(activeNodeId, graphVersion)` in `DungeonDirector`.
   - Never generate procedural textures during active `phase === "dungeon"` exploration: bake Lobby/Elevator assets at boot, and pre-bake all floor textures + milestone plaques on GPU via `MaterialLibrary.stepFloorWarmup(1)` during the elevator descent (or `ensureFloorReady()` before instant-enter).
   - Never dispose shared template geometries (`userData.sharedGeometry = true` on `AssetRegistry` overrides), reuse materials across lobby rebuilds, and memoize DOM updates (`DebugMinimap`, `DesktopHud`).
7. **Single source of truth for gameplay state, UI layout & VR-first physicality:** Drive barred gates, Rapier colliders, VR progression, and emulator wall-sliding from `DungeonDirector` state; use `layoutButtonRows(...)` in `src/ui/spatialPanel.ts` when authoring new 3D menus; keep all gameplay phases talking strictly to `IXrRuntime` (never branching on VR vs. Desktop or teleporting the player's physical rig—desktop testing is encapsulated strictly inside `DesktopXrEmulator`, and warp shortcuts live only in emulator-gated Dev Drawer tools).
