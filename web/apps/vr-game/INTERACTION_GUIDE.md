# Adding a physical interaction

Start with the [trace seal model](src/generators/walls/tracePanel.ts), its [local path](src/mechanisms/tracePath.ts) and its [gesture](src/mechanisms/trace.ts). The path contains metres relative to the centre of the plaque. Sharing those coordinates keeps the visible groove and the input test aligned.

## Add a wall control

1. Build a wall kit under [generators/walls](src/generators/walls/). Use `buildBay()` + `bay.solid()` for recessed alcoves so hollow cavity colliders and shelves are registered automatically. Batch fixed geometry. Put moving pieces under a root whose local +Z faces the player. Reserve masonry space with a slot. Emit contact boxes for solid surfaces, including raised panels.
2. Use [bindPose](src/generators/core/mechanismPose.ts) on each moving node, or `bindFragment()` for breakable wall pieces that should hide in previews and detach into falling Rapier bodies in live play. Compute absolute poses from progress in [0, 1]. Scrubbing backwards in the studio should restore the initial pose. Reuse geometry throughout the stroke.
3. Call `ctx.addMechanism?.(...)` with the root, virtual node ID, kind and a stable key. Include the wall direction in the key. Use a shared key only for linked slices like a windlass and grille. Pass `closures` for moving solid barriers (automatically mirrored as kinematic Rapier colliders) and `fragments` for breakable wall pieces. A grip socket can guide the glove. Optional local `touch` and `clearance` boxes describe hand contact and obstruction of returning parts. A clearance box tests hand and held-item points. It does not create a Rapier collider.
4. Implement [Mechanism](src/mechanisms/mechanism.ts) and add it to the [behavior registry](src/mechanisms/registry.ts). Return undefined from `begin` for a miss, a normalized number for an immediate action, or a gesture to own the hand. The first step runs in the same frame. Return undefined from `step` to release. Use `end` for cleanup, including interrupted audio. Do not retain frame vectors.
5. For a held control set `requiresGrip`. For direct touch set `fingertip` and define the allowed contact depth. The runtime supplies the index tip when tracked, the controller grip position otherwise, and a wall-plane intersection on desktop. Use the trigger for extra controller clearance. Check left and right hands separately.
6. Implement `idle` if a partial stroke should spring back or reset. The runtime steps it once per shared key, while released and between endpoints. Only numeric progress belongs to the visit. Keep temporary gesture state in the captured gesture. Use the supplied sound and pulse functions. A shelf grants pocket loot on completion. Extraction can hand a registered item to the player.
7. Register the art in [walls/index.ts](src/generators/walls/index.ts). Start with a fixture in [InteractionRoom](src/world/interactionRoom.ts). Omit passage weights to keep it out of ordinary exploration. Use [the tests](TESTING.md) to check interruption, pose restoration and cost.

The [controls](src/mechanisms/controls.ts) share mechanical detents and spring behavior. The [fractured cache](src/mechanisms/fracture.ts) demonstrates an instantaneous hit. The [runtime](src/world/wallInteractions.ts) owns input conversion, lantern and visit eligibility, capture, persistence and reward delivery.

**Traversable doors require coordinated passage gating.** Ordinary corridor/alcove controls leave passages sealed (the keyed door is a studio model). For a real traversable door, follow [balconyDoor.ts](src/generators/walls/balconyDoor.ts) (`balcony_door`): pair kinematic `closures` colliders with `DungeonDirector.setEdgeBlocked(...)` (and `VistaSystem` portal gating when opening onto a vista) so collision, visibility, lantern progression, and animation stay synchronized. Animating a panel alone cannot open a passage.

## Add a rigid toy

Create a generator with finite variants, a collider hint, local bounds and sockets. Register the model and its physical properties together in [items.ts](src/generators/props/items.ts). This one entry includes the model in the studio, lab spawn menu and elevator warmup. Standalone art goes in [props/index.ts](src/generators/props/index.ts). The studio marks physically spawnable items independently of their art status.

[LiveItems](src/world/liveItems.ts) owns rigid bodies and per-instance models. [PropTemplates](src/world/propTemplates.ts) owns shared geometry. For a new debris type, prepare reusable parts there and handle the effect in [BreakEffects](src/world/breakEffects.ts). Choose an existing effect when possible. Use the content planner or a fixture for placement.

### Dual-grip, heavy items, and grip commitment

- **Unified 1/2-hand carrying & automatic hand-over**: Every grabbable prop supports single-hand and two-hand holds via [PhysicalGrab](src/physics/physicalGrab.ts) (`hold` / `holdDual`). Grabbing a held object with your free hand enters dual-grip (`2.2×` lifting force, `2.5×` torque, two-hand span orientation steering, and per-hand surface glove anchoring); releasing either hand transitions seamlessly to a 1-hand hold with zero drop. Direct surface grabs and hand-over test distance against the prop's actual collider bounds.
- **Mass-driven heavy items**: Objects heavier than one hand's `49 N` lift limit (`massKg * 9.81 > singleHandForce`, such as the `7.4 kg` `heavy_stone` counterweight) automatically drag across the floor under one hand, disallow remote single-hand force-pulling, and lift cleanly once grasped with both hands (encouraging players to hang their lantern on a hook).
- **Per-hand `gripCommitted` invariant**: Once a grip squeeze engages a prop, mechanism, chain, or lantern, `PropHand.gripCommitted` stays `true` until the player opens that hand (`!gripDown`). A committed squeeze never falls back to coin force-collecting on slip, break, or throw.

## Add a new world subsystem

Keep [WorldPropManager](src/world/worldPropManager.ts) as a thin coordinator: build new mechanics as self-contained modules under `src/world/` (like `CoinSystem`, `ChainSystem`, `BreakEffects`, `WallInteractions`) or `src/mechanisms/` so parallel feature work stays conflict-free and [architecture.test.ts](test/architecture.test.ts) remains clean. Watch Quest 3 draw calls (batch/instance repeating meshes and avoid shadow casting on tiny transient debris) and keep simulation PRNGs deterministic so headless recordings replay reliably.

## Add or tune sound

Open the [sound workshop](http://localhost:5174/test/audio.html). Adjust material impacts, item sounds, lift or UI cues in [effects](src/audio/effects/). The [drone](src/audio/ambience/dungeonAmbience.ts) owns its fade independently of other voices. [SoundEngine](src/audio/soundEngine.ts) unlocks Web Audio on a user gesture and exposes named cues. Continuous cues should support intensity changes and idempotent stop. See [the trace scrape](src/audio/effects/scrape.ts).
