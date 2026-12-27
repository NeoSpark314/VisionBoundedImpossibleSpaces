# Impossible Descent — Architecture & Extension Guide (`web/apps/vr-game/`)

This document defines the module boundaries, coordinate conventions, and extension points for **Impossible Descent** so humans and future coding agents can extend graphics, physics, puzzles, or rooms without touching the core mathematical theory.

> **Art, Interactive Scope & Procedural Asset Authoring:** See [`art/ART_DIRECTION.md`](./art/ART_DIRECTION.md) for the *"Sculpted Tabletop Realism"* visual direction, [`art/INTERACTIVE_WORLD_PLAN.md`](./art/INTERACTIVE_WORLD_PLAN.md) for the locked-in interactive object roster, VR primitives & diegetic guidance plan, [`art/ASSET_HANDOFF_CHECKLIST.md`](./art/ASSET_HANDOFF_CHECKLIST.md) for the 27-prop placeholder-to-polished art checklist, [`art/PROCEDURAL_GENERATOR_GUIDE.md`](./art/PROCEDURAL_GENERATOR_GUIDE.md) for the procedural geometry & verification playbook, and [`art/concepts/PROMPTS.md`](./art/concepts/PROMPTS.md) for the style-locked concept sheet prompts.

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
| `src/world/interactables.ts` | Reusable physically-grounded 3D world interactables (`DiegeticPushButton` driving `push_button` generator sockets for direct VR hand pressing + far-field ray activation). |
| `src/world/tileReconciler.ts` | Diffs `session.getVisibleWorld(activeNodeId)` and mounts/unmounts visual tile meshes (`tileBuilder.ts`) and independent Rapier static colliders (`tileColliders.ts`) in lockstep. |
| `src/world/worldPropManager.ts` | Milestone 1 dynamic VR toybox & prop lifecycle manager: deterministic per-tile spawning synced to `V_box` & `NodeGameplayState`, Dungeons-of-Eternity magnetic coin force-pull, grab/throw with held-item carry-over across tiles, clay vase shattering (`buildClayVaseShards`) + bonus coin drops, glass vial pops, and articulated clanking chains (`PendulumChainController`). |
| `src/world/progressionGuard.ts` | Enforces linear lantern progression, calm wall-lean comfort blackout, fixed tile-center lantern Return Marker, and Desktop Emulator wall-sliding (`slideDesktopPosition`). |
| `src/graphics/biomeGrammar.ts` | Deterministic visual style grammar mapping engine semantics (`worldSeed`, `virtualNodeId`, `kind`, `backboneIndex`, `walls`) to registered procedural generator IDs & depth wear tiers. |
| `src/graphics/wallSpanPlanner.ts` | Pure, frontier-safe multi-tile wall span planner detecting contiguous `2–3`-tile collinear wall runs on rooms and corridors and freezing sliced `WallSpanAssignment`s per `(virtualNodeId, cardinal)` for pop-free $V_\square$ streaming. |
| `src/graphics/gpuTextureBaker.ts` | WebGL `WebGLRenderTarget` GLSL shader baker generating seamless periodic `1024 × 1024` albedo & pre-smoothed Sobel normal maps (plus `512 × 512` roughness maps) directly in VRAM in ~1–2 ms/material while preserving WebXR state. |
| `src/graphics/materialLibrary.ts` | Staged procedural PBR library (6 lean `1024 × 1024` GPU materials total): bakes ONLY the elevator shaft (`wallDamp`) at boot, then pre-bakes all 5 floor PBR materials + first 12 `512 × 512` Roman plaques at 1 task/frame during elevator descent (`stepFloorWarmup`). |
| `src/graphics/tileBuilder.ts` | Slim registry-driven visual tile composer merging registered floor, ceiling, wall, corner pilaster, and doorway arch generators into ~3–6 draw calls per tile via `GeometryBatcher`. |
| `src/graphics/lighting.ts` | Warm left-hand `PointLight`, `tileSize`-coupled $r = 1$ horizontal lantern fog falloff, and live passthrough pit occlusion blending. |
| `src/generators/core/` | 100% procedural geometry engine (`types.ts`, `geometryBatcher.ts` with `addBufferGeometry()`, `uvTools.ts`, `masonryRelief.ts`, `registry.ts` self-registering catalogs). Zero imports from `world/`, `physics/`, `input/`, or `scenes/`. |
| `src/generators/walls/` | Modular self-registered wall kits (`shared.ts`, `stoneWalls.ts`, `featureWalls.ts`, `slotWalls.ts`, `multiTileWalls.ts`, `vaultBays.ts`) with universal `WallSlot` keep-outs, `2–3`-tile sliced span support (`ctx.span`), zero self-illumination (`emissive = 0`), and corner-safe recess bounds (`<= 0.46`). |
| `src/generators/floors/` | Modular self-registered floor kits (`stoneFloors.ts`: `flagstone`/`cobble`, `ironGrateFloor.ts`: `iron_grate`). |
| `src/generators/ceilings/` | Modular self-registered ceiling kits (`ceilingKits.ts`: `slab`, `timber_rafters`, `room_vault`, `shaft`). |
| `src/generators/structures/` | Reusable architectural structures (`cornerPilasters.ts`, `doorwayArches.ts`). |
| `src/generators/props/` | Archetype-organized one-file-per-prop procedural generators (`hero/lantern.ts`, `hero/elevatorPedestal.ts`, `interactive/pushButton.ts`, `interactive/floorHandles.ts`, plus ready slots for `dynamic/`, `collectibles/`, `decor/`), returning batched meshes + named `sockets` + pure data `colliderHint`. |
| `src/physics/physicsWorld.ts` | Rapier3D WASM world, static wall/floor collider registry, dynamic bodies, and contact-impulse callbacks. |
| `src/physics/tileColliders.ts` | Pure static Rapier wall/floor collider builder derived strictly from `VisibleTileCell` + `GridTransform` (decoupled from visual tile generators). |
| `src/physics/lanternRig.ts` | Rapier3D spherical pendulum-joint lantern binding physics & flame lighting strictly to `lantern` prop generator sockets. |
| `src/physics/pendulumChain.ts` | Zero-jitter local-space constrained Verlet pendulum solver driving `hanging_chain`'s instanced link pivots with hand/lantern brushing impulses and direct link grabbing. |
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

## 4. Procedural Generator Contract & Agent Extension Recipes

All 3D geometry is **100% procedural** and lives strictly inside `src/generators/`, with **zero imports** from `src/world/`, `src/physics/`, `src/input/`, or `src/scenes/`. Every registered generator is automatically validated by `test/generators.test.ts` and inspectable in `preview.html` (`Generator Studio` → `Tiles` / `Props` / `Wall Kits`).

### Hard Architectural Invariants (Enforced by `test/generators.test.ts`)
- **Corner-safe outward recess:** `recessHalfWidthRatio + recessDepthRatio <= 0.46` (guarantees perpendicular recesses around a 90° corridor bend never intersect inside solid tile $w$).
- **Walkway clearance:** Chest-height (`0.8–1.8 m`) inward protrusion $\le 0.07 \cdot \text{tileSize}$ (`\le 3.5 cm` at `50 cm` tiles).
- **Zero-overlap FrontSide shells & universal `WallSlot` keep-outs:** Visual wall mortar beds, cavities, floors, and ceilings are pure `FrontSide` shells; every wall kit passes `collectWallKeepOuts(ctx, ...)` into `emitMasonryRelief` so gameplay can mount wall buttons, levers, or plaques cleanly on any wall kit.
- **Named Sockets + Pure Data `colliderHint`:** Every prop generator returns `PropBuildResult<TSockets>` (`{ root, sockets, bounds, colliderHint, stats, dispose }`) so physics/gameplay bind strictly to named `Object3D` sockets (e.g. `lidPivot`, `handlePivot`, `flameOrigin`, `buttonMount`) and pure data collider shapes without generators ever importing Rapier.

### Advisory Quest VR Performance Guidelines (Soft Telemetry, Not Hard Build Failures)
- **Wall / Floor / Ceiling Kit**: `0` extra draw calls (batched via shared `GeometryBatcher`), target `<= 1,400–1,600` tris (`<= 6,000` tris / `<= 8` draw calls per full tile).
- **Props**: Use `GeometryBatcher.addBufferGeometry(...)` to merge sculpted primitives (`CylinderGeometry`, `LatheGeometry`, `TorusGeometry`, `ExtrudeGeometry`) per shared material. Target guidelines: Hero props `<= 6` draws / `4,000` tris; Interactive mechanisms `<= 5` draws / `2,800` tris; Dynamic throwables/breakables `<= 3` draws / `2,000` tris; Collectibles `<= 2` draws / `1,200` tris.

### Extension Recipes for Geometry & Gameplay Agents
1. **Add a new Wall / Floor / Ceiling Kit**: Create or extend a module in `src/generators/walls/`, `floors/`, or `ceilings/`, register it in that folder's `index.ts` (`registerWallKit(...)`), and optionally add it to `src/graphics/biomeGrammar.ts`. Zero edits to `tileBuilder.ts`, `tileReconciler.ts`, or `preview.html`!
2. **Add a new Procedural Prop (1 file per prop by archetype)**:
   - Place it in `src/generators/props/` under `hero/`, `interactive/` (chests, keyed doors, levers, wall buttons, pressure plates), `dynamic/` (breakable vases, skulls, throwable stones), `collectibles/` (coins, keys, relics), or `decor/` (sconces, candles, chains).
   - Export a `PropGeneratorSpec` returning `{ root, sockets, bounds, colliderHint, stats, dispose }` and register it with 1 line in `src/generators/props/index.ts`.
   - Inspect immediately in `preview.html?mode=props` (with live socket axes & advisory budget badge) and run `npm test`.
3. **Wire Gameplay Mechanics (levers, keys, barred gates, breakables)**:
   - Store mutable state in `DungeonDirector.getNodeState(virtualNodeId)`.
   - Instantiate the prop generator, bind interaction logic (`IInteractable` / `DiegeticPushButton`) to its `sockets`, and create Rapier bodies from `colliderHint` in `src/physics/`.
   - To bar a passage, toggle `DungeonDirector.setEdgeBlocked(u, v, true)` — `ProgressionGuard` and `slideDesktopPosition` enforce barred edges automatically.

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
