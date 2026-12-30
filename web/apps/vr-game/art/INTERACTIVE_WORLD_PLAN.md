# Tactile Exploration — QA & Playtest Plan

Every discovery is optional; pockets remain sealed (even behind open grilles) and ordinary controls never change traversal or extend lantern visibility.

## Test Fixtures (`Lab` & `4×4 Test Course`)

Open developer mode via triple-tapping the version stamp in VR or **F2** on desktop (fit play space first). Direct entry skips the elevator and prewarms props + nearby tiles synchronously:
- **Lab** ([?lab=1&skip=1](http://localhost:5174/?lab=1&skip=1)): `3×2` backed room inside `5×4+` (falls back to `2×2` in `4×4`, `3×1` in `5×3`) for freeform carrying, stacking, spawning, alcoves, and wall controls.
- **4×4 Test Course** ([?course=1&skip=1](http://localhost:5174/?course=1&skip=1)): fixed 16-node impossible-space loop inside any `4×4` space with all interior-backed stations, chains, wall hook, props, and an out-of-view wall flip on revisit.

**Desktop controls**: Click to lock mouse, `WASD` + mouse look, hold `F` / RMB for right grip, LMB to tap/throw, `V` toggles left grip. On lift: `V` near lamp, hold mouse on wooden brake.

## Core VR & Hand Checks

- **Lift & brake**: Stand on brass ring, hold lantern, pull brake ~21 cm (early release returns it). Check 2×2 diagonal posts and compact 1×1 posts; verify Adjust Space hides lobby furniture.
- **Lantern bail & recovery**: Hinged `socket_bail_pivot` hangs vertical through 0°–55° wrist tilt, rotates with yaw, engages cap stop past ~55°, and rests cleanly inside deep alcoves. Swap hands by gripping the ring; remote-pull across clear path within `1.65 m`; **Pause > Retrieve lantern** recovers unreachable lamps. Test 100 ms tracking dropout; loose lamps must never advance the active tile.
- **Hands, grip commitment & dual carry**: Native XR hands grip with middle/ring/little fingers, pinch menus with right thumb+index, pause with 0.7 s left palm-up pinch. Controllers extend index off-trigger to point/trace. Confirm free-palm spark trail stops at walls/closed barriers, `gripCommitted` never morphs into coin pulling until release, 1/2-hand carry + zero-drop hand-over work smoothly, and `7.4 kg` heavy stone drags with 1 hand / lifts with 2.
- **Chains & spill**: Test wall bracket + hooked J-chains (Lab NE; Course `#0, #2, #8, #14`): hang bail on J-hook (lift 4.5 cm or clear pull to free; plain links don't hold), shatter a pot near a shelf/corner, and verify obstructed coin pulls cancel without awarding gold.
- **Trace seal** (Lab East wall / Course `#10`): Trace M from lower-left brass stud to iron diamond with lantern nearby; verify turn ticks, speed-varying scrape, reset on early lift, and persistent chime/fill on completion.

## Lab Stations (from Desktop Start)

| Direction | Station | Check |
| --- | --- | --- |
| Ahead | Windlass (L), lever (M), grille (R) | Partial release rolls back; full turn latches, collects coins, reverses cleanly. |
| Left wall | Glazed urn gallery | Aim between vessels, cancel pull, catch, shake, throw. |
| Front right | Wall hook + chain + `7.4 kg` heavy stone | Hang lamp; 1-hand drag vs. 2-hand lift & steer + clean hand-over. |
| Right wall | Shuttered niche, `trace_gauge`, 13×14 cm slot | Pass small block through slot; rest lantern/prop inside alcove. |
| Floor left | 180 g / 550 g / 1.35 kg iron-bound blocks | Fast lift, stack largest-first, knock top off, release against wall. |
| Behind | Loose stone, fractured cache, oak bolt | Gentle hollow tap vs. 2-stage breaking strike (falling shards); slide bolt up/down. |
| Floor | Coins, potion vial, pot, loose stone | Highlights, catch timing, modal impacts, breakage & potion splats. |

## Live Gestures

| Feature | VR Action | Expected Response |
| --- | --- | --- |
| Vessel / prop | Nearby grip or aimed hold-grip | Warm highlight, shelf-clearing arc to palm; release drops/throws, trigger launches. |
| Treasure pot | Shake / hard impact | Coins rattle; hard hit shatters into physical shards + loot. |
| Notched stone | Grip notch, pull ~12 cm | Early release retracts; full pull hands stone to palm. |
| Fractured cache | 2× inward tap or close trigger | 2-stage detaching stone rigidbodies + dust puffs; gentle tap sounds hollow. |
| Windlass | Grip rim/knob, turn 1 rev CW | Rolls back after 150 ms if incomplete; open stop latches with double pulse. |
| Lever | Sweep upper-right -> upper-left | Linked 3-tile controls drive shared gate. |
| Bolt | Grip crossbar, slide vertically | Snaps to nearer stop on release. |
| Chain | Brush, grip, twist, swing | Distinct contact, tension, twist, and settling cues. |
| Coins | Touch or aimed hold-grip | Staggered cluster flight with rising collection tones. |

## Tuning, Diagnostics & Quest 3 Replay

- **Pause (`M` / left face button)**: **Reset Room/Course** resets props/controls while keeping tuning (**Haptics** 0/50/100/140%, **Pull** 0.7×/1×/1.4×, **Prop catches** ratio). **Pause > Lab tools** toggles spawns, grip strength, studio light, and physics overlay (amber target/COM crosses; red impulse bars at 10 cm/N·s capped at 20 cm). Disable overlays during [rendering cost checks](ASSET_HANDOFF_CHECKLIST.md#compare-rendering-cost).
- **Recording & replay**: **Pause > Record (90s)** -> Left Thumbstick (`B` desktop) bookmarks -> **Save** writes `.rec.json` + `.summary.md` to `recordings/` via `/__dev/recordings`. Run headless regression via `replayClipHeadless` ([recordingAndCourse.test.ts](../test/recordingAndCourse.test.ts)) and visual `4×3` contact sheets via [test/replay.html](http://localhost:5174/test/replay.html).

## Retired / Future Concepts

- **Delver Lore Inscriptions (`delverLore.ts`, `lore_plate`)**: Retired from live dungeon walls (brass museum plaques clashed with the flooded quarry and diluted gold as a loot cue). Kept in [delverLore.ts](../src/generators/core/delverLore.ts) and Generator Studio for a future quarry-native pass (chalked slate scratches, wired lead tags, or carved stone ledgers).
