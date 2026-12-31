# Tactile Exploration — QA & Playtest Plan

Every discovery is optional except the barred gates on the main path, whose push stone always sits on the tile before them. Pockets remain sealed (even behind open grilles), and no control extends lantern visibility.

## Test Fixtures (`Lab` & `4×4 Test Course`)

Open developer mode via triple-tapping the version stamp in VR or **F2** on desktop (fit play space first). Direct entry skips the elevator and prewarms props + nearby tiles synchronously:
- **Lab** ([?lab=1&skip=1](http://localhost:5174/?lab=1&skip=1)): `3×2` backed room inside `5×4+` (falls back to `2×2` in `4×4`, `3×1` in `5×3`) for freeform carrying, stacking, spawning, alcoves, and wall controls.
- **4×4 Test Course** ([?course=1&skip=1](http://localhost:5174/?course=1&skip=1)): fixed 16-node impossible-space loop inside any `4×4` space with all interior-backed stations, chains, wall hook, props, and an out-of-view wall flip on revisit.

**Desktop controls**: Click to lock mouse, `WASD` + mouse look, hold `F` / RMB for right grip, LMB to tap/throw, `V` toggles left grip. On lift: `V` near lamp, hold mouse on wooden brake.

## Core VR & Hand Checks

- **Lift & brake**: Stand on the platform ring, hold lantern, pull brake ~21 cm (early release returns it). Check 2×2 diagonal posts and compact 1×1 posts; verify Adjust Space hides lobby furniture.
- **Lantern bail & recovery**: Hinged `socket_bail_pivot` hangs vertical through 0°–55° wrist tilt, rotates with yaw, engages cap stop past ~55°, and rests cleanly inside deep alcoves. Swap hands by gripping the ring; remote-pull across clear path within `1.65 m`; **Pause > Retrieve lantern** recovers unreachable lamps. Test 100 ms tracking dropout; loose lamps must never advance the active tile.
- **Hands, grip commitment & dual carry**: Native XR hands grip with middle/ring/little fingers, pinch menus with right thumb+index, pause with 0.7 s left palm-up pinch. Controllers extend index off-trigger to point/trace. Confirm free-palm spark trail stops at walls/closed barriers, `gripCommitted` never morphs into coin pulling until release, 1/2-hand carry + zero-drop hand-over work smoothly, and `7.4 kg` heavy stone drags with 1 hand / lifts with 2.
- **Chains & spill**: Test wall bracket + hooked J-chains (Lab NE; Course `#0, #2, #8, #14`): hang bail on J-hook (lift 4.5 cm or clear pull to free; plain links don't hold), shatter a pot near a shelf/corner, and verify obstructed coin pulls cancel without awarding gold.
- **Trace seal** (Lab East wall / Course `#10` classic M; live dungeon `trace_tablet` Tier 1–3 Eulerian one-stroke puzzles): Begin on a brass start stud, trace every groove once without lifting or retracing; verify turn ticks, speed-varying scrape, reset on early lift, and smooth shutter lift revealing the cut gem + coins pocket on completion.

## 3-Floor Expedition Loop (`v0.4-dev`)

- **Floors 1–2**: Coherent architectural zones (`dressed_quarry`, `timber_shoring`, `flooded_culvert`, `deep_masonry`), breakable clay urns & timber crates, skulls, wall lantern hooks, contextual chalked-slate notes (`delver_slate`, zero repeats within a run), tiered hidden wall caches (deeper `exclusive`-clearance bays + cut gems), and Tier 1–2 Eulerian `trace_tablet` vaults leading to the **Quarry Cableway**.
- **Floor 3 (The Deep Vault)**: Tier 3 Eulerian seals and rich gem pockets leading into the **Final Vault Chamber** (celebratory urn/crate + gem/coin hoard + recessed alcoves; increments `dungeons` on first entry). Pulling the iron brake rides the **Surface Return Lift** back to your passthrough Lobby with a fresh seed and updated Runs/Gold/Gems stone tablet.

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
| Chest (Course end; about every other floor has one at a dead end) | Throw both clamps down, one per hand if you like, then heave the lid by its grip or front edge | A clamped lid rattles. One hand lifts it slowly and loses it if it races ahead, two lift it easily. Let go too early and it slams, but never on a hand. Past the balance point it falls open and the hoard can be taken. |
| Barrel (dead ends) | Pull the far rim, or grip with both hands and lift | One hand tips and drags it, two lift its 9 kg. The lantern stands inside the raised rim. Coins lie in front. |
| Chain curtain (Course `#12`; straight passages) | Walk through, or part it by hand | Three long chains swing aside, clank, and settle quietly behind you. |
| Barred gate (Course `#13`; about two per floor) | Find the odd stone on a wall of the tile before the gate and shove it with a palm. Desktop: aim at it and hold `F` | It sticks, grinds in and clicks. A half push slides back. The gate then rises tooth by tooth and stays open. |
| Coins | Touch or aimed hold-grip | Staggered cluster flight with rising collection tones. |

## Tuning, Diagnostics & Quest 3 Replay

- **Pause (`M` / left face button)**: **Reset Room/Course** resets props/controls while keeping tuning (**Haptics** 0/50/100/140%, **Pull** 0.7×/1×/1.4×, **Prop catches** ratio). **Pause > Lab tools** toggles spawns, grip strength, studio light, and physics overlay (amber target/COM crosses; red impulse bars at 10 cm/N·s capped at 20 cm). Disable overlays during [rendering cost checks](ASSET_HANDOFF_CHECKLIST.md#compare-rendering-cost).
- See [recording controls](../TESTING.md#manual-spot-checks) and [Quest performance investigations](../PERFORMANCE.md) for replay and profiling.
