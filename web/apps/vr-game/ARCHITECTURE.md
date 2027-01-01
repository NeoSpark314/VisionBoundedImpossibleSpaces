# VR Game Contributor Map

Paths are relative to [src](src/). Coordinate shared types, generator IDs, and persisted state with consumers; isolate new features in focused modules with tests under [test](test/). See [INTERACTION_GUIDE.md](INTERACTION_GUIDE.md) for mechanics, [ART_DIRECTION.md](art/ART_DIRECTION.md) + [PROCEDURAL_GENERATOR_GUIDE.md](art/PROCEDURAL_GENERATOR_GUIDE.md) for art, and [TESTING.md](TESTING.md) for verification.

## Ownership

| Area | Files | Boundary |
| --- | --- | --- |
| Browser entry | [main.ts](src/main.ts), [browserEntry.ts](src/core/browserEntry.ts), [bootOverlay.ts](src/ui/bootOverlay.ts), [WelcomeLift](src/scenes/welcomeLift.ts) | Probe XR alongside engine startup. The title camera renders a separate lift with shared materials. Only the title draw is rate-limited while visible. Warmup runs independently. Dispose title resources on entry and recreate them on XR exit. Keep session requests in the click gesture. The lobby menu switches between passthrough and VR by ending one session and requesting the other when the trigger is released, and [viewPreference.ts](src/core/viewPreference.ts) remembers VR for the next start. |
| App & phases | [core/gameApp.ts](src/core/gameApp.ts), `core/phaseController.ts` | Wires services; `scenes/` owns lobby, descent, and dungeon phases. |
| Input | [input/xrRuntime.ts](src/input/xrRuntime.ts), `input/{desktopInput,xrInput,jointHand}.ts` | Produces `FrameInput` / `HandState` ([core/types.ts](src/core/types.ts)). Keep palm pickup direction separate from UI aim, and pinch separate from grip. |
| Lifts | `scenes/{liftLayout,elevatorPedestal,elevatorRig,openAirLiftRig}.ts`, `graphics/vista/liftCableway.ts`, `generators/{props/hero/liftDeck,props/hero/elevatorPedestal,walls/depthLiftWall}.ts` | Lobby lift: enclosed shaft, raised curb on `lobby.piers`, brake latches at full stroke and starts on release. Mid-dungeon Quarry Cableway (Floors 1→2→3): 3-act vertical -> diagonal cable glide -> vertical docking with span-fitted dock apron and closing overhead hatch. Floor 3 Final Vault Return Lift: `ElevatorRig.startAscent` glides upward through the shaft back to the Lobby with a fresh seed and updated Runs/Gold/Gems tablet. |
| Play space | `core/{playArea,playSpaceStorage}.ts`, `scenes/playSpaceHandles.ts`, `input/xrAnchorProvider.ts` | Single `GridTransform` with persisted `ceilingHeight` (2.2 m default, 1.9–3.0 m strict cap). Use `gridToWorld` / `rotateLocalXZ` for rotated rooms. |
| Layout & safety | [world/dungeonDirector.ts](src/world/dungeonDirector.ts), `world/progressionGuard.ts` | [Engine](../../packages/engine/) computes valid layouts and $V_\square$ cells. Key progress by virtual node ID; 3-floor expeditions (`EXPEDITION_FLOORS = 3`) end in the Floor 3 Final Vault & Surface Return Lift and track non-repeating quarry slates across strata. |
| Placement & puzzles | [world/placementPlanner.ts](src/world/placementPlanner.ts), `world/{puzzlePlanner,gateOpener}.ts` | `PlacementPlanner` decides which tile gets a big object: gate, balcony, barrel, chest, curtain or a hidden part. Tile building, content and safety all ask it, so no tile is claimed twice. Add a new kind here first. `PuzzlePlanner` decides where gates stand, what opens each one and where its parts, keys and wardens go. `GateOpeners` leaves out a gate that nothing could open. |
| Dressing & fixtures | `graphics/{biomeGrammar,wallSpanPlanner}.ts`, [world/contentPlanner.ts](src/world/contentPlanner.ts), `world/{interactionRoom,testCourse,worksWalk}.ts` | Coherent ~7-tile architectural zones (`dressed_quarry`, `timber_shoring`, `flooded_culvert`, `deep_masonry`), contextual quarry slates (`delver_slate`), depth-scaled Eulerian `trace_tablet` seals, tiered hidden wall loot, and Final Vault hoards. Fixtures supply the Lab, the 4×4 Test Course and the machine walk ([when to use which](TESTING.md#places-to-test-in)). |
| Tile & prop art | [generators](src/generators/), [graphics/tileBuilder.ts](src/graphics/tileBuilder.ts) | Pure geometry, sockets, mount anchors, and contact intervals per [PROCEDURAL_GENERATOR_GUIDE.md](art/PROCEDURAL_GENERATOR_GUIDE.md). |
| Rendering & vistas | `graphics/{materialLibrary,gpuTextureBaker,lighting,renderQuality,atmosphere,frameMeter}.ts`, `graphics/vista/{vistaMaterials,sunkenCisternDiorama,greatWheel,liftCableway,vistaSystem}.ts` | Shared 512-shadow defaults. Stone and iron textures are `normal`, or `high` with double size and a fine detail tile. `core/texturePreference.ts` remembers the choice, and `DescentController` replaces the textures while the next lift from the lobby is black. 1-draw `InstancedMesh` dust/drips, GPU-animated `flowingWater`. `VistaSystem` renders the 5-draw Sunken Quarry Cistern (reusing `MaterialLibrary`'s baked stone maps) via stencil portals (`quarry_window`, `cliff_parapet` gated by `balcony_door`) and open 360° cableway mode. |
| Preview & embed | [preview/tileStudio.ts](src/preview/tileStudio.ts), `preview/{dioramas,showcase,fixtures,inspection}.ts`, [embed/walkPreview.ts](src/embed/walkPreview.ts) | Only studio code imports `preview/`. `embed.html` stays Rapier-free. |
| Lab & replay | [development/labTools.ts](src/development/labTools.ts), `development/{physicsInspector,inputRecording,replayRunner}.ts` | Opt-in diagnostics, Lab/Test Course toggles, and `/__dev/recordings` Quest/desktop capture + `test/replay.html` contact sheets. `test/perf/` plays scripted cases through `replayRunner` and a whole expedition through `GameApp` with a `GameHost` ([PERFORMANCE.md](PERFORMANCE.md)). |
| Hands & lantern | [world/propHand.ts](src/world/propHand.ts), `hands/{glove,handVisual}.ts`, [world/lanternCarry.ts](src/world/lanternCarry.ts), `physics/lanternRig.ts` | Reserve lantern hand before props. Physical lantern advances the guard regardless of carry state; unowned lantern resets to landing on blackout. |
| Physics & props | [physics/physicsWorld.ts](src/physics/physicsWorld.ts), `physics/{tileColliders,poseDrive,physicalGrab,physicalPalm,lanternRig}.ts`, [world/worldPropManager.ts](src/world/worldPropManager.ts), `world/{contactSpace,liveItems,itemHomes,coinSystem,breakEffects,potionSplash}.ts` | Rapier owns transforms at 120 Hz. `PhysicalGrab` handles 1/2-hand carry; `WorldPropManager` enforces per-hand `gripCommitted`; `CoinSystem` instances all coins/gems; [items.ts](src/generators/props/items.ts) binds models to physics. |
| Chains & controls | `world/chainSystem.ts`, `physics/pendulumChain.ts`, [world/mechanismSystem.ts](src/world/mechanismSystem.ts), `world/{pocketLoot,looseParts,wardens,gripTouch,chalk}.ts`, [mechanisms](src/mechanisms/) | `MechanismSystem` runs every fixed moving part, on walls or standing free, with one hold per hand and shared two-hand parts. Ceiling kits supply mount points; link solver stays separate from input/audio. `LooseParts` lets gears, weights and keys meet their machine or hang below the lantern, `Wardens` turns the eyes of the stone faces, and `GripTouch` answers a fist on anything that cannot be used right now. `mechanisms/eulerGraph.ts` generates verified Tier 1–3 one-stroke trace puzzles. |
| Audio & haptics | [SoundEngine](src/audio/soundEngine.ts), `audio/{materials,mixer}.ts`, [effects](src/audio/effects/), [ambience](src/audio/ambience/) | Two-body modal impacts (with `ContactBox.material` overrides), prewarmed directional ambience, shared noise and one stone reverb bus, compressor and soft peak ceiling; strongest haptic pulse per hand per frame. |
| UI & menus | [lobbyLayout.ts](src/scenes/lobbyLayout.ts), [lobbyMenu.ts](src/ui/lobbyMenu.ts), [theme.ts](src/ui/theme.ts), [pauseMenu.ts](src/scenes/pauseMenu.ts), [SpatialPanel](src/ui/spatialPanel.ts) | Browser-local totals count dungeon pickups (gold, gems) and first walked Floor 3 Final Vault entry per expedition. |

## Runtime Invariants

1. **Frame order**: Sample input -> resolve lantern -> step physics -> run guard -> `TileReconciler` mounts visuals + colliders -> `WorldPropManager` binds anchors and updates targets. Unmount drops unheld bodies; held items survive streaming.
2. **Coordinates**: Grid North = local `-Z`, `+Y` up, metres, minimum tile `0.50 m`. Wall contacts use face-local `X`, floor-relative `Y`, `+Z` toward passage. Alcoves emit `contacts.opening` via `buildBay()` and keep opaque backs; `ProgressionGuard` permits resting props/lantern inside mounted alcoves.
3. **Visibility & fog**: Preserve $r = 1$ visibility, lantern-only lighting, horizontal `0.90`-tile fog cutoff, seam hysteresis, opaque AR backdrop, and zero player-rig collision teleports. Dungeon meshes use `fog: true`; UI/guides use `fog: false`.

## Streaming & GPU Warmup

- Single seeded tileset keeps local art stable on backtracking; each tile batches stone/mortar/trim/ceiling into one layered draw per pass.
- Three.js recompiles every lit material when the number of visible lights changes. Keep `ElevatorRig.skylight` lit at zero intensity in the lobby (`holdSkylight()`), and switch lights on or off only behind the blackout veil.
- Under the lobby blackout veil, finish pending texture bakes, upload the prop catalogue (`PropTemplates`), and prepare up to 64 nearby tiles (<= 3 batches / 3 ms CPU per frame) via [GeometryWarmup](src/graphics/geometryWarmup.ts) (1×1 render target, XR paused, detached groups). Direct Lab/Course entry prewarms synchronously.
- Only visible tiles mount colliders and mechanisms. After each step, check the nearest 12 visits; retain detached assemblies in a 64-entry cache keyed by virtual visit + wall layout, disposing on eviction or room change.

### Audio scheduling

The shared chamber impulse covers ordinary contacts. At unlock, `AudioMixer` bakes a dark return
for moderate landings and full-weight catches. Heavy drops instead select one of two precomputed
chain and masonry sequences. One short chain reader stays near the gate, one off-axis reader carries
the distant debris, and the draft briefly recedes. Overlapping hits share the same response budget.
The listener update follows the return through head turns and checks the next distant masonry fall.
For the separation between the handle, moving gate and room, see [Passage gate sound](#passage-gate-sound).

`SoundEngine.unlock` builds the continuous graph and shared buffers once per context. Use the dry master
for menus, `AudioMixer.roomOutput` for centered or positioned cues, and `AudioMixer.atPosition` for
events with a material-specific send. `MechanismSystem` samples the grip or root on each sound.
Sustained traces follow listener turns. Vista direction and volume share the nearest visible portal. Reuse a single bus for all parts of a breakage. Contact synthesis reserves two of 14
ringing events for strong hits and accepts up to three new events per 10 ms window. These limits count
contacts, not individual oscillators. Schedule secondary details with `AudioMixer.later` and snapshot
mutable positions first. Live playback drops details more than 45 ms late.

End every source with `AudioMixer.stop(source, bus, at)`, never with `source.stop`, and give each event its own bus.
The bus leaves the graph when its last source ends. Browsers keep computing finished voices that are still
connected until the next garbage collection, and on a headset they pile up until the sound breaks up.

### Hanging chain sound

[PendulumChainController](src/physics/pendulumChain.ts) reports which links brushed, moved fastest
relative to their neighbours and struck masonry. [ChainSystem](src/world/chainSystem.ts) samples
those positions when each cue fires. Closing the hand damps the links. Only reaching tension
plays the stronger pull. Keep quiet movement on a separate cooldown so a swing cannot mask a wall hit.

[Hanging links](src/audio/effects/hangingChain.ts) share the gate's damped resonator, with shorter
decays and no gate frame. Each gesture uses one baked reader. A wall hit adds an iron-on-stone
impact, then loose links bounce at increasing intervals. Check the [chains preset](TESTING.md#listening-to-the-dungeon)
for quiet holds and a clean return to the room tone.

### Passage gate sound

The reference is the **upward pull**. With eyes closed, listen for the first link snapping taut,
individual clanks over a continuous scrape, then the whole frame ringing as the catch takes the weight.
The hand should still be able to stop the sound of motion halfway up and hear the last link decay.

- **Motion.** [MechanismSystem](src/world/mechanismSystem.ts) passes signed speed and actual leaf
  progress to [Scrape](src/audio/effects/scrape.ts). The axle and rails have separate positions.
  [GateChain.track](src/audio/effects/gateChain.ts) places the chain above the gate's floor root.
  Unevenly spaced link crossings follow the leaf even when it reverses. A timer or a click per crank
  tooth would keep the wrong rhythm when the load lags, binds or stops. Only reaching the top calls
  `stop(true)`. Cancellation and an ordinary hold must leave the top clank silent.
- **Metal.** In `forgeLink`, a short grainy strike excites many inharmonic modes. The next link
  hits a little later. Low frame modes give the blow weight and closely spaced upper modes beat
  against one another as they fade. Keep the frame tuning stable across variants. A few clean
  pitches made the prototype sound like a row of bells. Friction alone sounded like rubbing.
- **Cost.** Bake four mono clanks at unlock. Each hit plays one buffer through the shared room send.
  Seven slots cover overlapping decays, with one reserved for take-up or the top stop. The small
  pocket grille uses only friction. The falling gate has its own [landing response](src/audio/effects/gateDebris.ts).

For future machinery, start with the changing load and the materials that meet. Keep hand detail close,
let the moving structure sound from its own position, and leave gaps for distant responses after major
impacts. Compare [isolated travel and the Works crank](TESTING.md#listening-to-the-dungeon) at the same
volume before tuning the room. Check the hold, reversal and release separately on a headset.
