# Adding a Physical Interaction

**Core principle — Physical & reversible affordances**: Everything that looks interactive must respond physically with motion, weight, clearance, and sound—never silent teleports or dead end-states. Reversible mechanisms stay operable in every state and from every reachable side (what opens can be closed or caught mid-motion; automated returns animate with audio rather than snapping).

**Real before convenient**: Interaction and puzzles are the game, so parts behave as they would in the world. What is connected moves together from every place a hand can hold it. A load that nobody holds runs back. A hand can do what a weight can, as far as its strength goes.

**Two layers**: Everything that touches the hand is shared by all objects: grip, pulse, sound, how the hand follows and lets go, and resistance. A part only brings a few numbers, such as `latch`, `play` or a top speed. Machines are never free rigid bodies. Each has one track or axis, a few clear states and one progress number, driven by hand, load and friction. Loose items stay real physics.

**Heavy is not late**: A part that a hand holds stays with the hand. Weight comes from sound, pulses, strain and the way a part falls. Only a load on a chain or a gear train may trail.

**Every catch is heard**: A part that locks at 1 sets `latch`, and the runtime adds the sound and the pulse in every hand on it.

**Every grip answers**: A fist that closes on anything solid gets a haptic pulse and a sound, also when the thing is locked, finished or not usable yet. `needs` holds the hand on the part and rattles with every tug (`Stuck`). [GripTouch](src/world/gripTouch.ts) answers for everything else, so a new part needs no extra code.

**Light where the hands are**: The lantern lights about 0.9 of a tile. A hand can use whatever it touches, also in the dark, because people put the lantern down anywhere. Only what is chosen from afar (pulling, the desktop ray) has to be lit. Place a hook, or an alcove or shelf, only where a task needs both hands, and within about 0.2 m of the work.

**The fist decides**: Something that a closed fist holds stays held until the hand opens or is clearly far away. A real hand meets no wall and no weight, so it gets ahead of what it holds and sinks into stone. Only a hand that just touches has to stay near the surface.

**Chains give way**: Loaded chains of a machine are [SlackChain](src/mechanisms/slackChain.ts)s, listed in `chains` of the part. They bend around the lantern, items, hands and body, but never act on the machine, so nothing can jam it.

**The closest thing wins**: A closing fist takes what it is closest to: a handle, a chain, or something loose beside it. Never let one kind of object always go first.

**Nothing gets lost in a wall**: Whatever fits into an opening can be taken out again. Declare every opening in `contacts.opening`, and [ContactSpace](src/world/contactSpace.ts) lets hands through it for all items. [reach.test.ts](test/reach.test.ts) drops every item into every opening and works every gripped part in the dark, so new ones are covered without a new test.

Reference implementation: [tracePanel.ts](src/generators/walls/tracePanel.ts) (art + sliding reward shutter), [eulerGraph.ts](src/mechanisms/eulerGraph.ts) (auto-generated Eulerian puzzles), and [trace.ts](src/mechanisms/trace.ts) (free-order one-stroke gesture).

## Controls

1. **Art (`src/generators/walls/`)**: Use `buildBay()` + `bay.solid()` for recessed alcoves so cavities/shelves emit Rapier colliders automatically. Batch static parts; place moving nodes under a root with local `+Z` facing the player; reserve masonry via a slot and emit contact boxes for raised panels.
2. **Poses & breakables**: Use [bindPose](src/generators/core/mechanismPose.ts) for absolute `progress ∈ [0, 1]` poses (reversible for studio scrubbing) or `bindFragment()` for breakable pieces that hide in previews and detach into falling rigidbodies in live play.
3. **Register mechanism**: Call `ctx.addMechanism?.(...)` with root, virtual node ID, kind, and a stable key (include wall direction; share keys only across linked slices like windlass + grille). Supply `closures` (kinematic Rapier barriers), `fragments`, optional `grip` socket, and optional `touch` / `clearance` boxes (`clearance` tests hands/held items without adding colliders).
4. **Behavior (`src/mechanisms/`)**: Implement `Mechanism` and register in [registry.ts](src/mechanisms/registry.ts). `begin` returns `undefined` (miss), a normalized number (immediate), or a captured gesture (first `step` runs same frame; return `undefined` to release; clean up audio in `end`; avoid retaining frame vectors). Set `requiresGrip` for held controls or `fingertip` + contact depth for direct touch; implement `idle` for spring-back between endpoints.
5. **Runtime & fixtures**: Persist only numeric progress on the visit. Register art in [walls/index.ts](src/generators/walls/index.ts) (omit `passage` weights for special fixtures) and stage in [InteractionRoom](src/world/interactionRoom.ts). [controls.ts](src/mechanisms/controls.ts) shares detents/springs; [fracture.ts](src/mechanisms/fracture.ts) shows instantaneous hits; [mechanismSystem.ts](src/world/mechanismSystem.ts) owns capture, persistence, and reward delivery.
6. **Free-standing objects**: Follow [oakChest.ts](src/generators/props/interactive/oakChest.ts). Return one `MechanismPart` per moving piece, each with its own fixed `root` at the hinge, its own key and a `reach` box around it. Use `needs` for parts that lock it, `twoHanded` + `gripAt` where a second hand adds strength, and `closures` for the solid body. `WorldPropManager` mounts it for a planned prop role, and `PropTemplates.warmup()` must yield its model.
7. **Placement**: Big objects claim their tile in [placementPlanner.ts](src/world/placementPlanner.ts). [contentPlanner.ts](src/world/contentPlanner.ts) then lays small loot around them.
8. **Machines that drive a gate**: [works.ts](src/generators/walls/works.ts) gives each machine its own key, `machineKey(node)`, and `opens: gateKey(node)`. `lift` says how far the gate rises while the machine works. Hoist and crank raise it all the way, and it falls shut with a slam when they are let go. The basket lifts it by a hand's width, because a gate that stands half open without a hand on it invites crawling. The passage stays closed until the machine latches. `drop` stops the falling leaf above heads, hands, the lantern and loose items. `seats` names the loose part a socket takes, `lockedBy` holds a control until that part is in, and `pan` marks a basket that weighs what lies in it. [LooseParts](src/world/looseParts.ts) moves parts between hand, socket and lantern hook. Deep machine bays need `backingClearance === "exclusive"`, so check the walk when you stage one.
9. **Traversable doors**: Ordinary controls keep passages sealed. Traversable doors must follow [balconyDoor.ts](src/generators/walls/balconyDoor.ts) (`balcony_door`): synchronize kinematic `closures`, `DungeonDirector.setEdgeBlocked(...)`, and `VistaSystem` portal gating so physics, visibility, and lantern progression match.

## Rigid Toys & Carrying

- Register model geometry (with finite `variantCount`, `colliderHint`, bounds, and per-instance socket nodes) together with physical properties in [items.ts](src/generators/props/items.ts) — this wires studio, lab spawning, and elevator warmup automatically. Studio-only models go in [props/index.ts](src/generators/props/index.ts).
- [LiveItems](src/world/liveItems.ts) owns rigidbodies, [PropTemplates](src/world/propTemplates.ts) owns shared templates/debris, and [BreakEffects](src/world/breakEffects.ts) handles breakage. [PotionSplash](src/world/potionSplash.ts) sends drops through Rapier rays and leaves marks cut from the visible stone by [projectDecal](src/graphics/surfaceDecal.ts). Each tile stores its own part. Call `excludeFromDecals()` on any tile geometry that moves without being a `MechanismPart`.
- **Unified 1/2-hand carry**: [PhysicalGrab](src/physics/physicalGrab.ts) drives single-hand (`49 N`, `2.8 N·m`, 120 Hz) and dual-hand (`holdDual`: `2.2×` force, `2.5×` torque, two-hand span steering) holds with zero-drop hand-over. Heavy props (`massKg * 9.81 > singleHandForce`, e.g. `7.4 kg` `heavy_stone`) drag under one hand, reject remote single-hand pull, and lift cleanly with two.
- **`gripCommitted` invariant**: Once a grip squeeze engages a prop, mechanism, chain, or lantern, `PropHand.gripCommitted` stays `true` until `!gripDown` — never morphing into coin force-collect on slip, break, or throw.

## Subsystems & Audio

- Keep [WorldPropManager](src/world/worldPropManager.ts) thin; add new mechanics as focused modules under `src/world/` or `src/mechanisms/` with deterministic PRNGs and batched/instanced repeating meshes.
- Tune cues in [sound workshop](http://localhost:5174/test/audio.html) (or export offline WAVs via `?render=<preset|cues>&auto=1`). Route impacts through `SoundEngine.playImpact`; keep continuous cues idempotent on stop and [drone](src/audio/ambience/dungeonAmbience.ts) fade independent.
