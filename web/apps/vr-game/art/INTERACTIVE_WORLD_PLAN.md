# Tactile exploration

Every discovery is optional. Pockets remain sealed, including behind open grilles. No control changes traversal or extends lantern visibility.

## Interaction test room

Open the developer drawer by tapping the version stamp three times in VR or pressing **F2** on desktop. Fit the space first. Lab entry skips the elevator and uses the current tracked tile in VR. Stand inside the selected footprint.

- **Interaction Lab** uses the entire rectangular grid, or the largest clear rectangle when tiles are blocked. Its outer walls have no reachable recesses. Use this for carrying, walking, dropping and handoffs. [Desktop launch](http://localhost:5174/?lab=open&skip=1)
- **Shelf Lab** reserves an outer ring for the stations below. Use this for precision pickups, mechanisms and extraction tests. [Desktop launch](http://localhost:5174/?lab=1&skip=1)

On desktop, click to lock the mouse, use WASD and mouse look, hold F or right mouse for the right grip and left click to tap or throw. **V** toggles the left grip. On the lift, press V near the stand and hold the mouse button on the wooden brake. Aim at a wheel rim and trace a circle, or follow the lever or bolt.

### Lantern and hands

Stand on the brass ring, take the lantern and keep holding it. Grip the wooden brake with the free hand and pull down about 21 cm. Early release returns the brake. On a 2 × 2 deck the posts sit across the diagonal, away from the ring. On a compact single-tile lift they stay on the adjoining landing as the cage descends. Try closing your hand just before reaching either end of the bar, then pulling down quickly. Adjust Space hides the furniture. Direct lab entry bypasses the lift and leaves the lamp on the entry tile unless a grip is already held.

With native WebXR hands, close the middle, ring and little fingers to grip. Open them to release. Use right thumb and index pinch on menus. To pause, hold a left palm-up pinch for 0.7 seconds. For both controllers and tracked hands, turn the palm toward a distant object and look for the warm highlight before squeezing. A short trail of gold sparks follows the free palm in the dungeon. Point down to check where the sparks land on the floor, then aim past a shelf to check that the stone blocks them. Try pulling alcove coins with your hand low and to one side. Both coins should clear the lip before turning toward you.

To swap hands, squeeze the receiving grip at the ring. Release to drop or place it. Aim at the ring and hold grip to pull it back across a clear path within 1.65 m. **Pause > Recover light** returns it to the active tile if it becomes unreachable.

Test a slow placement, a sideways drop, a direct handoff, a blocked pull and a tracking interruption. Optical poses freeze for up to 100 ms on occlusion. The carried lantern also tolerates 100 ms without a pose. A loose lamp must never advance the active tile. Each hand can carry one item. Try swapping a vase while holding the other grip. Chains and wall controls each allow a single active grasp.

### Hanging and spill tests

In the open lab, find the fixed bracket at the northwest wall and the hooked chain in the northeast corner. Brush the bottom of the J with a free palm and a carried object. Check that the hook swings, its mounting plate sits flush under the ceiling and the first link stays clear of timber. Release the lantern ring at the bottom of the J. The existing grip drive holds the bail while the lamp swings. Grasp and lift 4.5 cm to free it, or use a clear assisted pull. Check that the light stays put on a short regrip, follows a disturbed chain and drops when the hook unloads. Plain links cannot support it.

Break a pot against a corner and near a shelf edge. Spilled gold should bounce, tumble and settle. Coins from the same burst can overlap each other. Pull them past a jamb and interrupt the reach. Obstructed flights should cancel without awarding gold.

### Trace seal in both labs

On the east wall, find the M-shaped channel. In the shelf lab it sits above the block gauge. In the open lab it sits at the southern end of the east wall. Hold the lantern nearby with the other hand. Start at the lower-left brass stud, go up, down to the centre, up and down to the diamond. Use a tracked index finger, hold the controller trigger close to the tablet, or hold the left mouse button while aiming on desktop.

The gold line follows the stroke. Feel a tick at each turn and listen for the scrape to change with speed. Lift away or leave the groove to clear an unfinished stroke. A completed seal chimes once and stays filled until room reset. This lab puzzle awards no coins.

### Shelf lab stations

The full fixture uses a 3 × 2 tile room inside a clear 5 × 4 grid. The surrounding cells provide backing for the recessed walls. At 50 cm this gives 1.5 × 1 m of floor. The engine uses ordinary radius-one visibility, so walk the lantern up to each station. The room stays fixed across resets.

| Facing from the desktop start | Station | Try |
| --- | --- | --- |
| Ahead | Crank on the left, lever in the middle, grille on the right | Turn half a revolution and release. Finish a turn, collect the coins, then reverse and reopen. |
| Left wall | Shelves of glazed urns | Aim between two vessels. Cancel a pull, catch another, shake it and throw it. |
| Front right | Forged chain near a corner | Brush it slowly, grab a lower link, tug, swing into the wall and release. |
| Right wall | Shuttered niche and 13 × 14 cm clearance slot | Guide the little block through the opening. The large block should stop at the jambs. |
| Floor on left | Iron-bound blocks weighing 180 g, 550 g and 1.35 kg | Lift each quickly. Stack them largest first, push the top one off, then release a block against the wall. |
| Behind | Loose block, fractured cache and oak bolt | Compare a gentle knock with a breaking strike. Slide the bolt up and back. |
| Floor | Coins, glass vial, pot and loose stone | Compare the highlights, catch timing, sounds and breakage. |

A 5 × 3 fit uses one row and a smaller shelf display. A 4 × 4 fit uses a 2 × 2 floor with one windlass control. If none fit, the lobby reports the fallback to normal generation. The fitted grid does not certify hand clearance. Keep pickups accessible by aim from the passage.

### Repeat a comparison

Open Pause with either left controller face button or **M** on desktop. **Reset Room** repopulates mechanisms, props and loot in place, clears the counters and keeps tuning. The settings last until the app reloads and also apply to subsequent dungeon visits.

- **Haptics** cycles 0%, 50%, 100% and 140% for world interactions. Menu and lantern-rig feedback are separate. The device caps pulse strength.
- **Pull** cycles 0.7×, 1× and 1.4× flight speed for props and coins.
- **Prop catches** counts completed assisted prop flights against launches, including canceled attempts. It excludes direct grabs and gold. Record wrong-target catches separately.
- Use the [rendering controls](ASSET_HANDOFF_CHECKLIST.md#compare-rendering-cost) to compare shadows and frame times at the same station.

**Pause > Lab tools** offers independent prop and control resets, spawn selection, grip strength, studio light, controller status and a physics overlay. Amber crosses show tracked targets and item centers. Red bars show peak contact impulse at 10 cm per N s, capped at 20 cm. Desktop also offers a glove preview. Disable diagnostics for timing comparisons. Studio light is limited to inspection.

### Recording repeatable reaches

Choose **Pause > Lab tools > Record input**. Perform one action, then pause and choose **Save JSON** in Lab tools. The recorder keeps up to 20 seconds or 2,880 gameplay frames in memory. Pause suspends sampling. Discard or exit the room to clear the clip. Exports contain motion data relative to the starting tile, including head position, hand poses, curls, input edges, aim and frame intervals. Keep personal clips local.

For an offline test, reset the matching fixture, parse the JSON as `InputClip` and iterate `replayInputs(clip, tileCenter, yaw)` from `src/development/inputRecording.ts`. Feed each returned input and dt through the normal simulation order. Shift the origin to reuse a reach at another fixture. The clip starts after gesture recognition and omits the physics snapshot. Recreate the initial prop state in the test. See the brake replay in `test/interactions.test.ts`.

For timing, discard the clip, resume and repeat the same route at each quality setting. Pause to compare average and p95 frame intervals in milliseconds, draws, triangles and GPU time where available. Compare the same headset refresh rate and input source.

## Live gestures

| Feature | Free-hand action in VR | Response |
| --- | --- | --- |
| Vessel or loose object | Grip nearby, or aim and hold grip through the catch | A warm edge follows the target. An assisted pickup clears the shelf and arcs to the moving palm. Release to drop or throw. Trigger while holding launches it forward. |
| Treasure pot | Shake while held | The coins inside rattle. A hard impact releases loot. |
| Notched stone | Grip near the notch and draw the stone toward you about 12 cm | Early release slides it back. Extraction transfers it to the hand. |
| Fractured cache | Tap twice with a short inward motion or trigger twice close to the face | Fragments disappear in two stages. A gentle physical tap sounds hollow. |
| Windlass | Grip rim or knob and turn clockwise once | After 150 ms for regripping, an unfinished turn rolls back. The open stop latches with a double pulse. Reverse to release it. |
| Lever | Grip the knob and sweep it from upper right to upper left | On a three-tile installation both controls drive the same gate. |
| Bolt | Grip the oak crossbar and slide vertically | The nearer stop catches it after release. |
| Chain | Brush, grip, swing and release | Contact, tension and settling links have distinct cues. |
| Coins | Touch or aim and hold grip | Nearby eligible coins fly in a staggered cluster with individual arrival sounds. |

## Implementation and verification

- `InteractionRoom` selects a fixed room using the physical mask. `TileReconciler` mounts ordinary wall kits and the director stores shared mechanism progress. A span advances once per frame. The gate slice owns the shelf. Reopening restores uncollected rewards only.
- `WorldPropManager` places dynamic props at generated shelf anchors. `ContactSpace` tests visit adjacency, lantern range and mounted wall segments. Recesses use a local exit to the lip. The Rapier seal only blocks the lantern. Other bodies meet the shelf, jambs and back. The lit highlight retains fog and depth testing.
- `PhysicalGrab` follows a center-of-mass target at 120 Hz. The hand can outrun a heavy body. Sustained separation above 30 cm for 120 ms breaks grip. Tracking loss drops it immediately. Canceled pulls keep momentum, so cancel early to leave a jar on the shelf.
- `PhysicalPalm` pushes when empty and waits for separation after release. Each free hand has a separate palm. The lantern hand follows the physical bail. Check that stationary pressure stays quiet and that neither hand can push objects through a wall.
- `PendulumChainController` uses constrained link centers and nearby wall planes. Contacts approximate the visible masonry. Thrown props disturb links and can dislodge shelf vessels near the mouth. This is a lightweight contact response, with no rigid body per iron link.
- Run `python build.py check web` at the repository root. Interaction tests cover blocked targets, canceled and completed pulls, shared gate motion, rollback and remounts, rotated chain contacts, breakage and the fitted room.
- On headset check seated and standing reach, tracking interruptions, false pulses at rest, wall clearance, wrong-target grabs and shadowed frame time. Compare an ordinary stone, a hollow cache, timber and iron by sound and touch alone.
