# Tactile exploration

Every discovery is optional. Pockets remain sealed, including behind open grilles. No control changes traversal or extends lantern visibility.

## Test fixtures (`Lab` and `4×4 Test Course`)

Open the developer drawer by tapping the version stamp three times in VR or pressing **F2** on desktop. Fit the space first. Direct entry skips the elevator and prewarms props and nearby tiles before play starts.

- **Lab** (`?lab=1&skip=1`) fits a backed test room inside any 4 × 4+ grid (`2 × 2` interior on `4 × 4`, expanding to `3 × 2` on `5 × 4+`) with an outer backing ring for recessed stations. Use it for freeform carrying, stacking, spawning, alcove placement, and mechanism checks. [Desktop launch](http://localhost:5174/?lab=1&skip=1)
- **4×4 Test Course** (`?course=1&skip=1`) loads a fixed 16-node impossible-space corridor loop inside any 4 × 4 play area, exercising every interior-backed wall station, chains, wall hook, props, and an out-of-view wall flip on revisit. Use it for reproducible walks, Quest 3 performance profiling, and regression recordings. [Desktop launch](http://localhost:5174/?course=1&skip=1)

On desktop, click to lock the mouse, use WASD and mouse look, hold F or right mouse for the right grip and left click to tap or throw. **V** toggles the left grip. On the lift, press V near the stand and hold the mouse button on the wooden brake. Aim at a wheel rim and trace a circle, or follow the lever or bolt.

### Lantern and hands

Stand on the brass ring, take the lantern and keep holding it. Grip the wooden brake with the free hand and pull down about 21 cm. Early release returns the brake. On a 2 × 2 deck the posts sit across the diagonal, away from the ring. On a compact single-tile lift they stay on the adjoining landing as the cage descends. Try closing your hand just before reaching either end of the bar, then pulling down quickly. Adjust Space hides the furniture.

The lantern hangs from a separate hinged brass bail ring (`socket_bail_pivot`): at normal wrist angles (0°–55°) the ring pivots into your fist while the heavy body hangs vertical and swings freely as a gravity pendulum; twisting your wrist in yaw rotates the lantern smoothly, and tilting past ~55° engages the cap stop. You can rest the lantern inside deep wall alcoves without triggering off-path warnings.

With native WebXR hands, close the middle, ring and little fingers to grip. Open them to release. Use right thumb and index pinch on menus. To pause, hold a left palm-up pinch for 0.7 seconds. With controllers, lifting off the trigger extends the index finger to point and trace. For both controllers and tracked hands, turn the palm toward a distant object and look for the warm highlight before squeezing. A short trail of gold sparks follows the free palm in the dungeon and stops cleanly at solid walls, shelves, and closed barriers. Try pulling alcove coins with your hand low and to one side; coins are visible behind closed barriers and become extractable once the barrier opens past its threshold.

To swap hands, squeeze the receiving grip at the ring. Release to drop or place it. Aim at the ring and hold grip to pull it back across a clear path within 1.65 m. **Pause > Retrieve lantern** returns it to the active tile if it becomes unreachable.

Test a slow placement, a sideways drop, a direct handoff, a blocked pull and a tracking interruption. Optical poses freeze for up to 100 ms on occlusion. The carried lantern also tolerates 100 ms without a pose. A loose lamp must never advance the active tile. Any grabbable prop supports both single-hand and unified dual-hand holding: grab a held prop with your free hand to hold/steer with both hands, then release the first hand for a seamless zero-drop hand-over (grabbing the exact same palm spot on a tiny light prop swaps hands immediately). Chains and wall controls each allow a single active grasp, and any grip squeeze committed to a prop, mechanism, chain, or lantern never morphs into coin force-collecting until the hand opens.

### Hanging and spill tests

In the **Lab** (northeast corner) or **Test Course** (start tile `#0` and corners `#2`, `#8`, `#14`), test the wall lantern bracket and hooked chains. Brush the bottom of the J with a free palm and a carried object. Check that the hook swings, its mounting plate sits flush under the ceiling and the first link stays clear of timber. Release the lantern ring at the bottom of the J. The existing grip drive holds the bail while the lamp swings. Grasp and lift 4.5 cm to free it, or use a clear assisted pull. Check that the light stays put on a short regrip, follows a disturbed chain and drops when the hook unloads. Plain links cannot support it.

Break a pot against a corner and near a shelf edge. Spilled gold should bounce, tumble and settle. Coins from the same burst can overlap each other. Pull them past a jamb and interrupt the reach. Obstructed flights should cancel without awarding gold.

### Trace seal

On the east wall of the **Lab** (above the block gauge) or node `#10` of the **Test Course**, find the M-shaped channel. Hold the lantern nearby with the other hand. Start at the lower-left brass stud, go up, down to the centre, up and down to the diamond. Use a tracked index finger, a pointing controller (index extended or trigger held close to the tablet), or hold the left mouse button while aiming on desktop.

The gold line follows the stroke. Feel a tick at each turn and listen for the scrape to change with speed. Lift away or leave the groove to clear an unfinished stroke. A completed seal chimes once and stays filled until room reset.

### Lab stations

The full fixture uses a 3 × 2 tile room inside a clear 5 × 4 grid (falling back to 2 × 2 inside 4 × 4, or 3 × 1 inside 5 × 3). The surrounding cells provide backing for the recessed walls. The engine uses ordinary radius-one visibility, so walk the lantern up to each station. The room stays fixed across resets.

| Facing from the desktop start | Station | Try |
| --- | --- | --- |
| Ahead | Crank on the left, lever in the middle, grille on the right | Turn half a revolution and release. Finish a turn, collect the coins, then reverse and reopen. |
| Left wall | Shelves of glazed urns | Aim between two vessels. Cancel a pull, catch another, shake it and throw it. |
| Front right | Wall lantern hook + forged chain near corner + `7.4 kg` heavy quarry stone below | Hang the lantern on the wall hook or chain J-hook; try dragging the heavy stone with one hand, then lifting and steering it with both hands (and handing it off cleanly). |
| Right wall | Shuttered niche, `trace_gauge` and 13 × 14 cm clearance slot | Guide the little block through the opening; place the lantern or a prop inside a deep alcove. |
| Floor on left | Iron-bound blocks weighing 180 g, 550 g and 1.35 kg | Lift each quickly. Stack them largest first, push the top one off, then release a block against the wall. |
| Behind | Loose block, fractured cache and oak bolt | Compare a gentle knock with a breaking strike (watch physical stone shards detach and fall). Slide the bolt up and back. |
| Floor | Coins, glass vial, pot and loose stone | Compare the highlights, catch timing, two-body modal sounds and breakage. |

### Repeat a comparison

Open Pause with either left controller face button or **M** on desktop. **Reset Room** / **Reset Course** repopulates mechanisms, props and loot in place, clears the counters and keeps tuning.

- **Haptics** cycles 0%, 50%, 100% and 140% for world interactions. Menu and lantern-rig feedback are separate. The device caps pulse strength.
- **Pull** cycles 0.7×, 1× and 1.4× flight speed for props and coins.
- **Prop catches** counts completed assisted prop flights against launches, including canceled attempts.
- Use the [rendering controls](ASSET_HANDOFF_CHECKLIST.md#compare-rendering-cost) to compare shadows and frame times at the same station.

**Pause > Lab tools** offers independent prop and control resets, spawn selection, grip strength, studio light, controller status and a physics overlay. Amber crosses show tracked targets and item centers. Red bars show peak contact impulse at 10 cm per N·s, capped at 20 cm. Desktop also offers a glove preview. Disable diagnostics for timing comparisons. Studio light is limited to inspection.

### Server-backed Quest 3 recording & contact-sheet replay

In **Lab**, **Test Course**, or **Dungeon** (with dev mode active), choose **Pause > Record (90s)**. While recording, press **Left Thumbstick** on Quest 3 (**B** on desktop) to drop a timestamped bookmark with chime + haptic. Pause and choose **Save** to upload quantized v2 `.rec.json` + a compact `.summary.md` (~500 tokens: perf stats, top spikes, bookmarks, semantic events) directly into `web/apps/vr-game/recordings/` via `/__dev/recordings` (falling back to browser download only if offline).

- **Offline regression replay**: `replayClipHeadless(clip)` in [replayRunner.ts](../src/development/replayRunner.ts) steps the full deterministic simulation headlessly in Vitest (assert strict streaming/navigation invariants and broad open-loop physics counts — see [recordingAndCourse.test.ts](../test/recordingAndCourse.test.ts)).
- **Visual contact-sheet replay**: Open [test/replay.html](http://localhost:5174/test/replay.html) to render a single labeled `4 × 3` contact-sheet PNG of bookmarks, perf spikes, and key events (or zoom any exact timestamp with 1st/3rd-person camera, studio light, and physics wireframe) and save it beside the recording.

## Live gestures

| Feature | Free-hand action in VR | Response |
| --- | --- | --- |
| Vessel or loose object | Grip nearby, or aim and hold grip through the catch | A warm edge follows the target. An assisted pickup clears the shelf and arcs to the moving palm. Release to drop or throw. Trigger while holding launches it forward. |
| Treasure pot | Shake while held | The coins inside rattle. A hard impact shatters it into physical shards and releases loot. |
| Notched stone | Grip near the notch and draw the stone toward you about 12 cm | Early release slides it back. Extraction transfers it to the hand. |
| Fractured cache | Tap twice with a short inward motion or trigger twice close to the face | Stone pieces detach into falling physical rigidbodies in two stages with dust puffs. A gentle physical tap sounds hollow. |
| Windlass | Grip rim or knob and turn clockwise once | After 150 ms for regripping, an unfinished turn rolls back. The open stop latches with a double pulse. Reverse to release it. |
| Lever | Grip the knob and sweep it from upper right to upper left | On a three-tile installation both controls drive the same gate. |
| Bolt | Grip the oak crossbar and slide vertically | The nearer stop catches it after release. |
| Chain | Brush, grip, twist, swing and release | Contact, tension, metallic twist and settling links have distinct modal cues. |
| Coins | Touch or aim and hold grip | Nearby eligible coins fly in a staggered cluster with individual arrival sounds. |

## Implementation and verification

- `InteractionRoom` and `TestCourse` implement `AuthoredFixture` using the fitted mask. `TileReconciler` mounts ordinary wall kits and the director stores shared mechanism progress. Animated barriers (`closures`) emit kinematic Rapier boxes and breakable pieces (`fragments`) detach into falling rigidbodies automatically.
- `WorldPropManager` coordinates independent world subsystems (`CoinSystem`, `LiveItems`, `ChainSystem`, `BreakEffects`, `WallInteractions`, `PropHand`). New gameplay mechanics should follow this pattern as focused modules rather than growing `WorldPropManager` monolithically.
- `PhysicalGrab` drives single-hand holds (`49 N`, `2.8 N·m`, with off-center anchor support on heavy items) and unified dual-hand holds (`holdDual`/`followDual`: `2.2×` force, `2.5×` torque, two-hand span steering) at 120 Hz. Sustained single-hand separation above 30 cm for 120 ms breaks grip; dual-grip tolerates heavy-object inertia up to 45 cm / 350 ms and releases the secondary hand if stretched far apart. `BreakEffects` and `CoinSystem` (1-draw-call `InstancedMesh` batches with static resting stacks/leaners and top-down pull peeling) use deterministic PRNGs for reproducible headless replay.
- `PhysicalPalm` pushes when empty and waits for separation after release. Each free hand has a separate palm. The lantern hand follows the physical bail.
- `PendulumChainController` uses constrained link centers, decoupled 1D torsional twist, and nearby wall planes. Thrown props disturb links and can dislodge shelf vessels near the mouth.
- Run `python build.py check web` at the repository root to verify repo checks, typecheck, `engine` + `vr-game` tests (including `architecture.test.ts` and Quest 3 replay), and production builds.

## Retired / Future Exploration Concepts

- **Delver Lore Inscriptions (`delverLore.ts`, `lore_plate`)**: Retired from live dungeon walls for now because bright brass-framed museum plaques clashed with the raw flooded-quarry aesthetic and diluted gold as a loot cue. Keep the short arm's-length exploration notes in [delverLore.ts](../src/generators/core/delverLore.ts) (still previewable in Generator Studio) for a future visual pass — e.g., chalked surveyor scratches on dark slate, stamped lead tags wired to iron rings, or deeply carved stone ledger slabs.
