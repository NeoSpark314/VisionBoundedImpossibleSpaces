# VR game contributor map

Start with the row for your change. Paths are relative to [src](src/). Coordinate changes to shared types, generator IDs and persisted state with their consumers. Give independent features their own files and focused tests under [test](test/).

For a new mechanic or physical item, start with the [interaction guide](INTERACTION_GUIDE.md). For new art, read [art direction](art/ART_DIRECTION.md) and the [generator guide](art/PROCEDURAL_GENERATOR_GUIDE.md). Use the [test map](TESTING.md) to choose checks.

## Where to work

| Task | Owner | Boundary |
| --- | --- | --- |
| Startup, phases and frame order | [core/gameApp.ts](src/core/gameApp.ts), `core/phaseController.ts` | The app wires services. Controllers in `scenes/` own lobby, descent and dungeon transitions. |
| Desktop and headset input | [input/xrRuntime.ts](src/input/xrRuntime.ts), `input/{desktopInput,xrInput,jointHand}.ts` | Both produce `FrameInput` and `HandState` from [core/types.ts](src/core/types.ts). Device access stays in input. Keep palm pickup direction separate from UI aim and pinch separate from grip. |
| Lift | `scenes/{liftLayout,elevatorPedestal,elevatorRig}.ts`, `generators/props/hero/{liftDeck,elevatorPedestal}.ts` | Read the placed start room. The handle latches at full stroke. Release starts travel. Both piers stay with the shaft rim. The lobby and ride share the oak deck generator with the individually clipped landing tiles. Only the moving assembly has chains. |
| Room fit and alignment | `core/{playArea,playSpaceStorage}.ts`, `input/xrAnchorProvider.ts` | Share one `GridTransform`. Use `gridToWorld` and `rotateLocalXZ` for rotated rooms. |
| Layout, visits and safety | [world/dungeonDirector.ts](src/world/dungeonDirector.ts), `world/progressionGuard.ts` | The public [engine](../../packages/engine/) computes valid layouts and visible cells. Key progress by virtual node ID. |
| Dressing and placement | `graphics/{biomeGrammar,wallSpanPlanner}.ts`, [world/contentPlanner.ts](src/world/contentPlanner.ts) | Grammar selects kits. Plans name items and use geometric anchors. `world/{interactionRoom,testCourse}.ts` supply the Lab and 4×4 Test Course fixtures. |
| Tile and prop art | [generators](src/generators/), [graphics/tileBuilder.ts](src/graphics/tileBuilder.ts) | Register kits in their category. Emit geometry, sockets, anchors and collision data per the [generator guide](art/PROCEDURAL_GENERATOR_GUIDE.md). |
| Materials, lantern shading and cost | `graphics/{materialLibrary,gpuTextureBaker,lighting,renderQuality,frameMeter}.ts` | Share materials and renderer settings with the studio. Warm textures before exploration. |
| Preview & landing embed | [preview/tileStudio.ts](src/preview/tileStudio.ts), `preview/{dioramas,showcase,fixtures,inspection}.ts`, [embed/walkPreview.ts](src/embed/walkPreview.ts) | Edit layouts independently of controls. Only studio code imports `preview/`. `embed.html` renders the landing page's 3D walk preview and must stay Rapier/physics-free. |
| Lab & recording tools | [development/labTools.ts](src/development/labTools.ts), `development/{physicsInspector,inputRecording,replayRunner}.ts` | Developer tools select `Lab` or `Test course`. Pause hosts lab tools and server-backed Quest/desktop recordings (`.rec.json` + `.summary.md` via `/__dev/recordings`); `test/replay.html` renders contact-sheet PNGs. Keep diagnostics opt-in. |
| Hands and gloves | [world/propHand.ts](src/world/propHand.ts), `hands/{glove,handVisual}.ts` | Each hand owns a palm, drive, feedback and visual. Supply tracking source, palm pose, independent aim and optional finger curls in `HandState`. |
| Lantern ownership | [world/lanternCarry.ts](src/world/lanternCarry.ts), `physics/lanternRig.ts` | Reserve the pulling hand before prop input. The physical lantern advances the guard whether carried, thrown, or resting; carried status only separates wall-walk blackout from open-darkness viewing. The brake accepts either hand. During blackout the carry service places the unowned lantern on the landing. Hook saddles come from `world/chainSystem.ts` and mounted decor. A socket supports the bail through its existing physical drive. |
| Physics and carrying | [physics/physicsWorld.ts](src/physics/physicsWorld.ts), `physics/{tileColliders,poseDrive,physicalGrab,physicalPalm,lanternRig}.ts` | Rapier owns transforms. Drives apply bounded impulses at 120 Hz. Keep tracked poses independent of contact. |
| Pickups and loot | [world/worldPropManager.ts](src/world/worldPropManager.ts), `world/{contactSpace,liveItems,coinSystem,breakEffects}.ts` | [Item definitions](src/generators/props/items.ts) pair models with behavior. The manager arbitrates hand use and streams bodies. Spills use CCD bodies with the loot mask. CoinSystem suspends the body during assisted flight and owns cleanup. |
| Chains and controls | `world/chainSystem.ts`, `physics/pendulumChain.ts`, [world/wallInteractions.ts](src/world/wallInteractions.ts) | Ceiling kits provide suspension points to the tile reconciler. The hook curve drives both the link solver and the moving Rapier capsules. Chain input and sound live separately from link solving. [Mechanisms](src/mechanisms/) implement local gestures and model-bound poses.
| Audio and haptics | [SoundEngine](src/audio/soundEngine.ts), `audio/{materials,mixer}.ts`, [effects](src/audio/effects/), [ambience](src/audio/ambience/) | Two-body modal impacts route through shared noise buffers, stereo panning and one stone-crypt reverb bus. Each hand receives its strongest prop pulse per frame. Tune continuous scraping independently from material impacts. |
| Lobby and menus | [Lobby layout](src/scenes/lobbyLayout.ts), [lobby menu](src/ui/lobbyMenu.ts), [theme](src/ui/theme.ts), [pause menu](src/scenes/pauseMenu.ts) | Layout places the deck, tablet, plaque and brake. The tablet reads browser-local expedition totals. Only dungeon pickups and the first walked entry into a final room per run count. Menu callbacks connect to the controller. Shared panel rendering lives in [SpatialPanel](src/ui/spatialPanel.ts). |

## Runtime rules

1. The app samples input, resolves lantern ownership and steps physics before the dungeon controller runs the guard. On a visit change, [tileReconciler.ts](src/world/tileReconciler.ts) mounts visuals and colliders together, then the prop manager binds anchors. Its update reads simulated poses and sets targets for subsequent steps. Unmount releases colliders and unheld bodies. Held items survive streaming. The prop manager owns the shared templates across visits. Only dispose them when the manager shuts down.
2. Grid north maps to local -Z. Y is up, distances are metres and the minimum tile is 0.50 m. [Wall contacts](src/generators/core/contactGeometry.ts) use face-local X, floor-relative Y and positive Z toward the passage. Recesses emit `contacts.opening` automatically via `buildBay()`, keep an opaque solid back wall, and allow props and the lantern to rest safely inside mounted alcove volumes recognized by `ProgressionGuard`.
3. Preserve radius-one visibility, lantern-only dungeon lighting and horizontal fog. Test the 0.90-tile cutoff, seam hysteresis and head fade together. Dungeon meshes need fog. Guides and UI use `fog: false`. Keep the opaque AR backdrop. Never move the tracked player to resolve a collision.

## Geometry and GPU preparation

The game uses a single seeded tileset. Local wall, floor and stone choices remain stable on backtracking. The route index supplies milestone numerals and the explicit debug showcase. Quarry blocks use the deep lining wherever the fit and wall openings permit it.

Each tile owns its static batches. Stone, mortar, trim and ceiling share one draw per tile per pass. The lobby bakes shared textures and prepares the lift. The ride reuses the parked deck. After full blackout, the game finishes pending textures, uploads the prop catalogue and prepares up to 64 nearby tiles in graph order. It submits up to three batches per frame with a 3 ms CPU budget. The veil stays closed until the first room can render with shadows. Only visible tiles register colliders and mechanisms. After a step the game checks the nearest 12 visits for missing geometry. Detached assemblies are retained in a 64-entry cache, keyed by virtual visit and wall layout. Eviction and room changes release their geometry.

[PropTemplates](src/world/propTemplates.ts) owns reusable models, ceramic fragments and oak splinters. Shelf dimensions scale the jar, shards and collision hints. The metal band keeps its thickness. Chains share bracket and link geometry and lease separate instance buffers. Only live objects have physics bodies. Direct lab/course entry prewarms both the prop catalogue and nearby tiles synchronously.

[GeometryWarmup](src/graphics/geometryWarmup.ts) draws detached groups to a one-pixel target with XR temporarily disabled. Hidden mechanisms participate. The draw submits buffer and texture uploads without a blocking GPU fence. The first visible tile set and the lantern shadow map render under an opaque fade before the arrival chime. New frontier tiles, physics bodies, per-object transforms and shader variants can still cost frame time.

## Verify

Use the [test map](TESTING.md) for automated checks, WebGL tests and headset routes.
