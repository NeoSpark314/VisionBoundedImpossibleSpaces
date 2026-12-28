# Tactile exploration

Every discovery is optional. A mechanism exposes a closed pocket inside the wall. No key, quest, compulsory sequence or traversal change is involved.

| Feature | Right-hand action in VR | Response |
| --- | --- | --- |
| Notched stone | Grip near the notch and draw the stone toward you about 12 cm. Release early to let it slide back. | The extracted stone transfers to the hand. Release to drop or throw it. |
| Fractured cache | Tap the face twice with a short inward motion, or press the trigger twice near it. | Two pairs of stone fragments disappear in stages. The second impact opens the pocket. |
| Windlass | Grip the rim or wooden knob and turn clockwise through a full revolution. Release and regrip as needed. | Ratchet clicks and pulses follow the stroke. The grille rises and latches. |
| Lever | Grip the oak knob and sweep it from upper right to upper left. | On three-tile installations the lever and crank drive the same grille. Two-tile installations have one control. |
| Chain | Brush, grip, swing and release the hanging links. | The pendulum follows the actual link spacing and gives contact sounds and pulses. |
| Coins | Touch them or aim and hold grip. | Three stamped coins appear on an opened shelf. Collected coins stay collected on return. |

In the desktop emulator aim at a control and hold F or the right mouse button. Trace a circle around the axle or follow the lever arc. Holding grip pulls a stone automatically. Left-click taps a fracture.

## What survives a return visit

The director owns mechanism progress for this run. Single-tile keys include the virtual node, face and action. Sliced machines share a span seed and face. Only the mounted gate slice owns its loot. The interaction controller releases stale grips and restores poses from progress. The prop manager owns the free stone and coins. Loose objects left behind can unload like other toys.

The fixed Rapier wall stays intact, including behind a raised grille. The hand operates the visual mechanism in its local frame. Lantern visibility and direct connectivity constrain contact. No mechanic extends sight distance.

## Proposed interaction pass

The table above describes current gestures. The following changes are planned. Test at 50 cm with the existing lantern cutoff, collision walls and streaming rules. Keep every discovery optional.

### 1. Make the highlighted object the one that arrives

- Resolve one target before grip in `WorldPropManager`. Give an existing hold priority, then direct contact with a mechanism, link or prop, then assisted aim. Use the same result for feedback and acquisition. Keep the last target through small tracking jitter until another clearly wins. Preserve coin sweeps by marking the eligible cluster together. A selected vessel takes the hand exclusively.
- Require the active visit or a directly connected neighbor, lantern visibility and an unobstructed approach. Check the visible shelf opening and gate pose for recessed items. A straight physics ray hits the intentional wall seal. Use a shelf-local path to the lip, then check the exposed segment against the world. Never bypass an unrelated wall. Suppress selection through grilles, in darkness, on pause or during tracking loss.
- Add a restrained warm edge on the selected object's lit surface. Preserve depth testing, fog and shadows. Avoid shared material changes that highlight every vase. Give one faint tick on stable acquisition and a distinct catch pulse. Coalesce coincident pulses per hand so a coin streak cannot swallow a heavier impact.
- Keep direct grabs immediate. For assisted grabs, ease a vessel out past the shelf lip, then arc it toward the moving palm over roughly 0.2–0.4 seconds. Keep it kinematic until caught, suppress throw velocity from the flight and hand over to normal grab physics. On early release settle back if inside the bay, otherwise drop at the last clear point. Cancel stale targets on unload. Keep the existing coin flight, stagger and arrival pling.
- Extract the glazed urn shapes in `vaultBays.ts` from the static batch. Emit stable shelf placements with dimensions, facing and finish, then spawn matching grabbable props in `ContentPlanner`. Keep preview dressing and gameplay placements aligned. Test all shelf variants, including paired vessels. Never duplicate a carried or broken item on remount.

### 2. Give the windlass weight

- Replace the permanent completion lock in `WallInteractions` for cranks and linked levers only. Track motion once per shared mechanism key, independent of how many slices are mounted. Separate gate position from discovery and reward state.
- Start with a 150 ms regrip grace period, then accelerate an unfinished crank back toward closed with damping. Regrabbing catches it at its current angle. Snap the last few degrees into the open stop with a heavy clunk and short double pulse. Hold there until a deliberate reverse turn disengages it. Allow repeated closing and reopening. Use a small deadband to prevent repeated latch events.
- Use lighter ticks by angle traveled, a descending rattle during rollback and a muted stop at closed. Only vibrate a hand in contact. Synchronize lever, wheel, grille and shelf access. Reopening restores uncollected loot only. Keep the fixed backing and prevent closing through a hand or an outgoing vessel.

### 3. Make chains interact with the room

- Feed nearby mounted wall faces and floor bounds into `PendulumChain`. Project link volumes out of those surfaces during each distance solve. Constrain the grabbed target to reachable length and clear space. Sweep fast movement, remove inward velocity and damp sliding. Refresh bounds when the layout changes. Keep the lightweight link solver.
- Drive separate sounds from relative link motion, tension changes and wall impacts. Layer short irregular iron clicks over a dull stone strike with a brief settling rattle. Vary pitch, pan from the contact and limit simultaneous voices. A resting chain stays quiet. Pulse the brushing hand once or transmit a muted knock through a held chain.
- Compare a slow brush, sudden tug, release into a corner, sustained wall pressure and a lantern strike. Check for stretched links, tunneling, chatter and vibration after release.

### 4. Small additions in priority order

1. Tap wood, iron, pottery and stone with a held object. Reuse contact strength for timbre and hand feedback. Let an unopened cache sound hollow on a gentle tap without spending a break hit.
2. Add a faint ceramic scrape as a vessel clears its shelf, a weight-dependent landing sound and a loose coin rattle when shaking a treasure pot.
3. Add a sliding oak bolt with two detents and a short travel stop. Reuse reversible mechanism state. Let it uncover a blind pocket without changing traversal.
4. Let a thrown stone deflect a chain or knock a reachable vessel from its perch. Budget this after stable chain contacts and shelf extraction.

## Acceptance checks

Build a repeatable small room with paired urns, a chain near a corner, a shared crank and lever, and coins behind the grille. Include a closed wall with an item on the opposite side as a negative test. Compare with shadows off and on. Record attempted versus correct grabs, unintended pickups, repeat rewards and frame time on headset. Automate target eligibility, canceled pulls, latch transitions, wall clearance and remounts in the interaction tests.

- Compare grip acquisition from seated and standing heights. Check wrist clearance in the smallest physical setup, using the trigger option for a gentle tap.
- Try releasing halfway through a pull, turning across the angle wrap, and returning with the gate slice streamed out. Listen for false clicks while holding still.
- Compare a gentle hollow knock with a breaking strike. Each should be recognizable by sound and touch alone.
