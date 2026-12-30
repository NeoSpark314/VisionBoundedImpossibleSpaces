# VR Game Contributor Map

Paths are relative to [src](src/). Coordinate shared types, generator IDs, and persisted state with consumers; isolate new features in focused modules with tests under [test](test/). See [INTERACTION_GUIDE.md](INTERACTION_GUIDE.md) for mechanics, [ART_DIRECTION.md](art/ART_DIRECTION.md) + [PROCEDURAL_GENERATOR_GUIDE.md](art/PROCEDURAL_GENERATOR_GUIDE.md) for art, and [TESTING.md](TESTING.md) for verification.

## Ownership

| Area | Files | Boundary |
| --- | --- | --- |
| App & phases | [core/gameApp.ts](src/core/gameApp.ts), `core/phaseController.ts` | Wires services; `scenes/` owns lobby, descent, and dungeon phases. |
| Input | [input/xrRuntime.ts](src/input/xrRuntime.ts), `input/{desktopInput,xrInput,jointHand}.ts` | Produces `FrameInput` / `HandState` ([core/types.ts](src/core/types.ts)). Keep palm pickup direction separate from UI aim, and pinch separate from grip. |
| Lifts | `scenes/{liftLayout,elevatorPedestal,elevatorRig,openAirLiftRig}.ts`, `graphics/vista/liftCableway.ts`, `generators/{props/hero/liftDeck,props/hero/elevatorPedestal,walls/depthLiftWall}.ts` | Lobby lift: enclosed shaft, raised curb on `lobby.piers`, brake latches at full stroke and starts on release. Mid-dungeon Quarry Cableway: 3-act vertical -> diagonal cable glide -> vertical docking with span-fitted dock apron, closing overhead hatch, and subterranean corridor occluders; zero blackout or rotation. |
| Play space | `core/{playArea,playSpaceStorage}.ts`, `scenes/playSpaceHandles.ts`, `input/xrAnchorProvider.ts` | Single `GridTransform` with persisted `ceilingHeight` (2.2 m default, 1.9–3.0 m strict cap). Use `gridToWorld` / `rotateLocalXZ` for rotated rooms. |
| Layout & safety | [world/dungeonDirector.ts](src/world/dungeonDirector.ts), `world/progressionGuard.ts` | [Engine](../../packages/engine/) computes valid layouts and $V_\square$ cells. Key progress by virtual node ID. |
| Dressing & fixtures | `graphics/{biomeGrammar,wallSpanPlanner}.ts`, [world/contentPlanner.ts](src/world/contentPlanner.ts), `world/{interactionRoom,testCourse}.ts` | Grammar picks kits; plans place items on geometric anchors. Fixtures supply Lab and 4×4 Test Course. |
| Tile & prop art | [generators](src/generators/), [graphics/tileBuilder.ts](src/graphics/tileBuilder.ts) | Pure geometry, sockets, mount anchors, and contact intervals per [PROCEDURAL_GENERATOR_GUIDE.md](art/PROCEDURAL_GENERATOR_GUIDE.md). |
| Rendering & vistas | `graphics/{materialLibrary,gpuTextureBaker,lighting,renderQuality,atmosphere,frameMeter}.ts`, `graphics/vista/{vistaMaterials,sunkenCisternDiorama,liftCableway,vistaSystem}.ts` | Shared 512-shadow defaults, 1-draw `InstancedMesh` dust/drips, GPU-animated `flowingWater`. `VistaSystem` renders the 5-draw Sunken Quarry Cistern (reusing `MaterialLibrary`'s baked 1024² stone maps) via stencil portals (`quarry_window`, `cliff_parapet` gated by `balcony_door`) and open 360° cableway mode. |
| Preview & embed | [preview/tileStudio.ts](src/preview/tileStudio.ts), `preview/{dioramas,showcase,fixtures,inspection}.ts`, [embed/walkPreview.ts](src/embed/walkPreview.ts) | Only studio code imports `preview/`. `embed.html` stays Rapier-free. |
| Lab & replay | [development/labTools.ts](src/development/labTools.ts), `development/{physicsInspector,inputRecording,replayRunner}.ts` | Opt-in diagnostics, Lab/Test Course toggles, and `/__dev/recordings` Quest/desktop capture + `test/replay.html` contact sheets. |
| Hands & lantern | [world/propHand.ts](src/world/propHand.ts), `hands/{glove,handVisual}.ts`, [world/lanternCarry.ts](src/world/lanternCarry.ts), `physics/lanternRig.ts` | Reserve lantern hand before props. Physical lantern advances the guard regardless of carry state; unowned lantern resets to landing on blackout. |
| Physics & props | [physics/physicsWorld.ts](src/physics/physicsWorld.ts), `physics/{tileColliders,poseDrive,physicalGrab,physicalPalm,lanternRig}.ts`, [world/worldPropManager.ts](src/world/worldPropManager.ts), `world/{contactSpace,liveItems,coinSystem,breakEffects}.ts` | Rapier owns transforms at 120 Hz. `PhysicalGrab` handles 1/2-hand carry; `WorldPropManager` enforces per-hand `gripCommitted`; `CoinSystem` instances all coins/gems; [items.ts](src/generators/props/items.ts) binds models to physics. |
| Chains & controls | `world/chainSystem.ts`, `physics/pendulumChain.ts`, [world/wallInteractions.ts](src/world/wallInteractions.ts), [mechanisms](src/mechanisms/) | Ceiling kits supply mount points; link solver stays separate from input/audio. |
| Audio & haptics | [SoundEngine](src/audio/soundEngine.ts), `audio/{materials,mixer}.ts`, [effects](src/audio/effects/), [ambience](src/audio/ambience/) | Two-body modal impacts (with `ContactBox.material` overrides), culvert/cavern ambience, shared noise buffers + single stone reverb bus; strongest haptic pulse per hand per frame. |
| UI & menus | [lobbyLayout.ts](src/scenes/lobbyLayout.ts), [lobbyMenu.ts](src/ui/lobbyMenu.ts), [theme.ts](src/ui/theme.ts), [pauseMenu.ts](src/scenes/pauseMenu.ts), [SpatialPanel](src/ui/spatialPanel.ts) | Browser-local totals count only dungeon pickups and first walked final-room entry per run. |

## Runtime Invariants

1. **Frame order**: Sample input -> resolve lantern -> step physics -> run guard -> `TileReconciler` mounts visuals + colliders -> `WorldPropManager` binds anchors and updates targets. Unmount drops unheld bodies; held items survive streaming.
2. **Coordinates**: Grid North = local `-Z`, `+Y` up, metres, minimum tile `0.50 m`. Wall contacts use face-local `X`, floor-relative `Y`, `+Z` toward passage. Alcoves emit `contacts.opening` via `buildBay()` and keep opaque backs; `ProgressionGuard` permits resting props/lantern inside mounted alcoves.
3. **Visibility & fog**: Preserve $r = 1$ visibility, lantern-only lighting, horizontal `0.90`-tile fog cutoff, seam hysteresis, opaque AR backdrop, and zero player-rig collision teleports. Dungeon meshes use `fog: true`; UI/guides use `fog: false`.

## Streaming & GPU Warmup

- Single seeded tileset keeps local art stable on backtracking; each tile batches stone/mortar/trim/ceiling into one layered draw per pass.
- Under the lobby blackout veil, finish pending texture bakes, upload the prop catalogue (`PropTemplates`), and prepare up to 64 nearby tiles (<= 3 batches / 3 ms CPU per frame) via [GeometryWarmup](src/graphics/geometryWarmup.ts) (1×1 render target, XR paused, detached groups). Direct Lab/Course entry prewarms synchronously.
- Only visible tiles mount colliders and mechanisms. After each step, check the nearest 12 visits; retain detached assemblies in a 64-entry cache keyed by virtual visit + wall layout, disposing on eviction or room change.
