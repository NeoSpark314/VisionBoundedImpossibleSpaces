# Adding a Physical Interaction

Interaction and puzzles are the game, so real behaviour wins over VR convenience. This is the one list of rules for everything that a hand can touch. Check every new object against it. Lines marked (T) are tested by themselves.

**Two layers.** What touches the hand is shared by all objects: grip, pulse, sound, follow, let go and resistance. A part only brings a few numbers, such as `latch`, `play` or a top speed. A machine is guided: one track or axis, clear states, one progress number, driven by hand, load and friction. It is never a free rigid body, because those jam. Loose items are real physics.

**The hand**
- (T) Every grip answers with a sound and a pulse, also on something locked, finished or fixed. `needs` rattles at every tug (`Stuck`), and [GripTouch](src/world/gripTouch.ts) answers for everything else.
- (T) The fist decides. What it holds stays held until it opens or is clearly far away. A real hand meets no wall and no weight, so it runs ahead and sinks into stone.
- (T) With hand tracking, a fist opens only when two of its three gripping fingers clearly open and stay open: 0.03 s for a flat hand, so dropping and throwing feel immediate, and 0.12 s for a half open one. A fist out of sight keeps its place for 0.5 s, and when it comes back within 2 s it still counts as closed. After a gap the hand glides to its new place, and a hand that comes back open drops things where they were, never thrown. Hidden fingertips keep their last bend. This is decided once, in `FIST` and `LOST` of [jointHand.ts](src/input/jointHand.ts). Nothing that can be held may add its own rule, and controllers are not affected.
- [HandVisual](src/hands/handVisual.ts) poses controller fingers after physics. Use the solved anchor and contact type for grips. Keep optical curls, free pointing, fingertip input and grip ownership independent of the displayed pose.
- (T) The glove never jumps. It is at its own place from the first frame on and glides to and from what it holds. This includes the second hand.
- (T) Touch works in the dark, because people put the lantern down anywhere. Only what is chosen from afar has to be lit.
- (T) The closest thing wins: handle, chain or loose item. No kind of object goes first.
- (T) Whatever fits into an opening can be taken out again. Declare the opening in `contacts.opening`.
- A hand stops where the thing stops, such as a chain at its wheel.

**The thing**
- Connected parts move together from every place a hand can hold. What opens can be closed or caught midway.
- A load that nobody holds runs back. Only a visible catch keeps it. Set `latch`, and the runtime adds (T) the sound and the pulse.
- A hand does what a weight does, as far as its strength goes.
- Heavy means sound, pulses, strain and a hard landing, not lag. Only a load on a chain or gear train may trail.
- (T) Soft things give way to lantern, items, hands and body. Chains of a machine are [SlackChain](src/mechanisms/slackChain.ts)s in `chains`. They never act on the machine.
- A gate follows its machine directly, slams when let go, and stops above anything under it. Nobody passes before the machine has locked.
- (T) Whoever stands in front of it sees where to take hold, at any height. Nothing that a hand must find hides behind a lip or deep in a hole.
- It calls without text. After ten seconds without a touch, the load jerks at its machine: it moves, and iron knocks from that place. Set `stir` for a machine that `opens` something. A warden looks down at its bar in that moment.
- (T) It stands where a player who faces the closed gate finds it at the side, never at the back.
- (T) Nothing may trap the player. A passage is only closed when its opener is really built and everything it needs lies in front of it. Name those things in `opensGate` of the wall kit, and set `needsDepth` if it works only on an exclusive wall. [GateOpeners](src/world/gateOpener.ts) checks both, and a gate without an opener is left out. What a gate needs must not break, and comes back when it falls out of the world. [solvable.test.ts](test/solvable.test.ts) walks whole expeditions in eleven rooms. Give any new way to close a passage the same check.
- Place a hook, alcove or shelf only where a task needs both hands, within 0.2 m of the work.

**Before anyone puts on a headset:** give a new kind its hand movement in `STROKES` ([handwork.ts](test/perf/handwork.ts), it does not compile without) and run `npx vitest run test/handsOn.test.ts test/reach.test.ts`. They play every kind with exact, clumsy and deep hands, in the dark and with a second hand, and drop every item into every opening. They print one line when all is well. They cannot judge feel, weight, looks or sound. Collect those questions and ask them in one session.

Reference implementation: [tracePanel.ts](src/generators/walls/tracePanel.ts) (art + sliding reward shutter), [eulerGraph.ts](src/mechanisms/eulerGraph.ts) (auto-generated Eulerian puzzles), and [trace.ts](src/mechanisms/trace.ts) (free-order one-stroke gesture).

## Controls

1. **Art (`src/generators/walls/`)**: Use `buildBay()` + `bay.solid()` for recessed alcoves so cavities/shelves emit Rapier colliders automatically. Batch static parts; place moving nodes under a root with local `+Z` facing the player; reserve masonry via a slot and emit contact boxes for raised panels.
2. **Poses & breakables**: Use [bindPose](src/generators/core/mechanismPose.ts) for absolute `progress ∈ [0, 1]` poses (reversible for studio scrubbing) or `bindFragment()` for breakable pieces that hide in previews and detach into falling rigidbodies in live play.
3. **Register mechanism**: Call `ctx.addMechanism?.(...)` with root, virtual node ID, kind, and a stable key (include wall direction; share keys only across linked slices like windlass + grille). Supply `closures` (kinematic Rapier barriers), `fragments`, optional `grip` socket, and optional `touch` / `clearance` boxes (`clearance` tests hands/held items without adding colliders).
4. **Behavior (`src/mechanisms/`)**: Implement `Mechanism` and register in [registry.ts](src/mechanisms/registry.ts). `begin` returns `undefined` (miss), a normalized number (immediate), or a captured gesture (first `step` runs same frame; return `undefined` to release; clean up audio in `end`; avoid retaining frame vectors). Set `requiresGrip` for held controls or `fingertip` + contact depth for direct touch; implement `idle` for spring-back between endpoints.
5. **Runtime & fixtures**: Persist only numeric progress on the visit. Register art in [walls/index.ts](src/generators/walls/index.ts) (omit `passage` weights for special fixtures) and stage in [InteractionRoom](src/world/interactionRoom.ts), or in [WorksWalk](src/world/worksWalk.ts) if it opens a gate. [controls.ts](src/mechanisms/controls.ts) shares detents/springs; [fracture.ts](src/mechanisms/fracture.ts) shows instantaneous hits; [mechanismSystem.ts](src/world/mechanismSystem.ts) owns capture, persistence, and reward delivery.
6. **Free-standing objects**: Follow [oakChest.ts](src/generators/props/interactive/oakChest.ts). Return one `MechanismPart` per moving piece, each with its own fixed `root` at the hinge, its own key and a `reach` box around it. Use `needs` for parts that lock it, `twoHanded` + `gripAt` where a second hand adds strength, and `closures` for the solid body. `WorldPropManager` mounts it for a planned prop role, and `PropTemplates.warmup()` must yield its model.
7. **Placement**: Big objects claim their tile in [placementPlanner.ts](src/world/placementPlanner.ts). Gates, their openers and the parts they need come from [puzzlePlanner.ts](src/world/puzzlePlanner.ts). [contentPlanner.ts](src/world/contentPlanner.ts) then lays small loot around them.
8. **Machines that drive a gate**: [works.ts](src/generators/walls/works.ts) gives each machine its own key, `machineKey(node)`, and `opens: gateKey(node)`. `lift` says how far the gate rises while the machine works. Hoist and crank raise it all the way, and it falls shut with a slam when they are let go. The basket lifts it by a hand's width, because a gate that stands half open without a hand on it invites crawling. The passage stays closed until the machine latches. `drop` stops the falling leaf above heads, hands, the lantern and loose items. `seats` names the loose part a socket takes, `lockedBy` holds a control until that part is in, and `pan` marks a basket that weighs what lies in it. [LooseParts](src/world/looseParts.ts) moves parts between hand, socket and lantern hook. Deep machine bays need `backingClearance === "exclusive"`, so check the walk when you stage one.
9. **Traversable doors**: Ordinary controls keep passages sealed. Traversable doors must follow [balconyDoor.ts](src/generators/walls/balconyDoor.ts) (`balcony_door`): synchronize kinematic `closures`, `DungeonDirector.setEdgeBlocked(...)`, and `VistaSystem` portal gating so physics, visibility, and lantern progression match.

## Rigid Toys & Carrying

- Register model geometry (with finite `variantCount`, `colliderHint`, bounds, and per-instance socket nodes) together with physical properties in [items.ts](src/generators/props/items.ts) — this wires studio, lab spawning, and elevator warmup automatically. Studio-only models go in [props/index.ts](src/generators/props/index.ts).
- [LiveItems](src/world/liveItems.ts) owns rigidbodies, [PropTemplates](src/world/propTemplates.ts) owns shared templates/debris, and [BreakEffects](src/world/breakEffects.ts) handles breakage. [PotionSplash](src/world/potionSplash.ts) sends drops through Rapier rays and leaves marks cut from the visible stone by [projectDecal](src/graphics/surfaceDecal.ts). Each tile stores its own part. Call `excludeFromDecals()` on any tile geometry that moves without being a `MechanismPart`.
- **Unified 1/2-hand carry**: [PhysicalGrab](src/physics/physicalGrab.ts) drives single-hand (`49 N`, `2.8 N·m`, 120 Hz) and dual-hand (`holdDual`: `2.2×` force, `2.5×` torque, two-hand span steering) holds with zero-drop hand-over. Heavy props (`massKg * 9.81 > singleHandForce`, e.g. `7.4 kg` `heavy_stone`) drag under one hand, reject remote single-hand pull, and lift cleanly with two.
- **`gripCommitted` invariant**: Once a grip squeeze engages a prop, mechanism, chain, or lantern, `PropHand.gripCommitted` stays `true` until `!gripDown` — never morphing into coin force-collect on slip, break, or throw.

## Subsystems & Audio

For a heavy moving mechanism, follow the [passage gate sound](ARCHITECTURE.md#passage-gate-sound)
example. Drive friction from speed, discrete contacts from displacement, and the final catch from
the actual endpoint. Add a listening scene that exercises both a partial return and a complete pull.

- Keep [WorldPropManager](src/world/worldPropManager.ts) thin; add new mechanics as focused modules under `src/world/` or `src/mechanisms/` with deterministic PRNGs and batched/instanced repeating meshes.
- Tune cues in [sound workshop](http://localhost:5174/test/audio.html) (or export offline WAVs via `?render=<preset|cues>&auto=1`). Route impacts through `SoundEngine.playImpact`; keep continuous cues idempotent on stop and [drone](src/audio/ambience/dungeonAmbience.ts) fade independent.
