# VR Game Verification

Run `python build.py check web` from the repo root for sync checks, typechecking, tests, and production builds (`npm test` inside `web/apps/vr-game` for game tests; `npm run dev:game` in `web/` for dev server).

## Places to test in

Triple-tap the version stamp in VR, or press **F2** on desktop, and pick one in the debug panel. The links skip the lift on desktop.

| Place | Good for |
| --- | --- |
| [Lab](http://localhost:5174/?lab=1&skip=1), one room that needs a clear 4×4 or 5×3 area | Trying one thing for long: carrying, stacking, throwing, spawning any item, winch and lever, bolt, loose stone, cache, trace seal |
| [4×4 Test Course](http://localhost:5174/?course=1&skip=1), 16 fixed tiles | The same walk every time, for recordings and replays. Chains, hook, chest, chain curtain, push stone with its gate, and a wall that changes behind you |
| [Machine walk](http://localhost:5174/?mode=works&skip=1), 19 fixed tiles in a clear 4×4 area | Hoist, gear machine, basket, warden, key chest, chalk and great wheel, each with its gate |
| A normal run | How gates, hidden parts and rooms come together |

**Desktop controls**: click to lock the mouse, `WASD` and mouse to walk and look, hold `F` or the right button to grip, left button to tap or throw, `V` for the left grip, `M` to pause.

**Pause**: **Reset room** or **Reset course** puts everything back and keeps your tuning. **Haptics** and **Pull** change the feel. **Lab tools** spawns items, changes the grip strength and shows the studio light and the physics shapes. Switch those off before you [compare rendering cost](art/ASSET_HANDOFF_CHECKLIST.md#compare-rendering-cost).

## Title and lobby entry

Run `npm run test:browser` in `web/apps/vr-game` for the local Vite smoke suite. It uses isolated headless Chrome, Chromium or Edge profiles. Set `TEST_BROWSER` to an executable path if needed. The suite exercises real WebGL, startup errors, hidden and reduced-motion rendering, desktop shortcuts, permission retry, VR fallback, switching between passthrough and VR, interrupted anchor restoration and repeated lift disposal. It simulates XR sessions. Verify tracking and passthrough on a headset separately.

- On Quest over HTTPS, check the lantern and brake framing, choose **Enter VR**, and confirm passthrough, hand input and the play area. Exit XR and re-enter twice. Deny access once and retry. If VR is available, also try **Enter in VR without passthrough**. A VR-only device should offer VR setup.
- In the Quest lobby, press **Switch to VR** and later **Switch to mixed reality**, both in the lower left margin of the menu. The real room and the browser show for about five seconds, then the lobby must be back in the same place. Reload after switching to VR: the title should say that it starts in VR. The pause menu in the dungeon has no such button.
- On desktop, check narrow and wide layouts and reduced motion. Choose **Desktop emulator** or use `?desktop=1`. Debug and fixture links bypass the title on desktop. Check `?course=1&skip=1` enters the dungeon and `?debug=1` on Quest keeps XR entry available.
- Compare the title, lobby and pause stamps. Vite reads the game package version and short Git revision, adding `+local` for a dirty checkout or showing `unversioned` without Git. Reload after a commit. Triple-tap the in-game stamp to check the debug controls.

## Regression checks

| Change | Automated checks | Manual check |
| --- | --- | --- |
| Kit / material | [generators.test.ts](test/generators.test.ts) (incl. [coplanarCheck.ts](test/coplanarCheck.ts)), [playtest.test.ts](test/playtest.test.ts) | [ASSET_HANDOFF_CHECKLIST.md](art/ASSET_HANDOFF_CHECKLIST.md) & [lookdev.html](http://localhost:5174/test/lookdev.html) (`?prop=<id>`, `?wall=<id>`, `?mode=<name>`) |
| Vistas & cableway | [vista.test.ts](test/vista.test.ts) (portals, balcony doors, 3D clearance, Z-fighting, occlusion) | Look-dev hero, 12-frame POV sequence & cutaway sheets in [lookdev.html](http://localhost:5174/test/lookdev.html); `?debug=1` **Depth lift** warp |
| Toy / debris | [propWarmup.test.ts](test/propWarmup.test.ts), [physicalHandling.test.ts](test/physicalHandling.test.ts) | [Lab](http://localhost:5174/?lab=1&skip=1) near walls & shelves |
| Control | [handsOn.test.ts](test/handsOn.test.ts) and [reach.test.ts](test/reach.test.ts) for every kind, then the test of that object, such as [works.test.ts](test/works.test.ts), [toys.test.ts](test/toys.test.ts), [oakChest.test.ts](test/oakChest.test.ts) or [interactions.test.ts](test/interactions.test.ts) | [What each thing should do](#what-each-thing-should-do), in [one of the test places](#places-to-test-in) |
| Gates, hidden parts & placement | [solvable.test.ts](test/solvable.test.ts), [passageGate.test.ts](test/passageGate.test.ts), [barrelAndCurtain.test.ts](test/barrelAndCurtain.test.ts) | A normal run |
| UI / audio / hands | [menu.test.ts](test/menu.test.ts), [lobbyLayout.test.ts](test/lobbyLayout.test.ts), [audio.test.ts](test/audio.test.ts), [jointHand.test.ts](test/jointHand.test.ts) | Compact + wide lifts, pause, [audio.html](http://localhost:5174/test/audio.html) (`?render=all&auto=1` -> `recordings/*.wav`) |
| [Quest performance & replay](PERFORMANCE.md) | [perfCases.test.ts](test/perfCases.test.ts), [perfRunner.test.mjs](test/perfRunner.test.mjs), [renderQuality.test.ts](test/renderQuality.test.ts), [recordingAndCourse.test.ts](test/recordingAndCourse.test.ts) | [gpuWarmup.html?full](http://localhost:5174/test/gpuWarmup.html?full) (also with `&textures=high`, and with `&switch` for a change between rides), [replay.html](http://localhost:5174/test/replay.html), [`npm run quest`](PERFORMANCE.md) with a headset |
| Boundaries | [architecture.test.ts](test/architecture.test.ts) | Verify game and studio separately |

## Manual Spot-Checks

- **Shelf urns** — [Terracotta](http://localhost:5174/test/lookdev.html?prop=shelf_urn&seed=42) and [jade](http://localhost:5174/test/lookdev.html?prop=shelf_urn&seed=43) use the shelf builder. The last panel compares both sizes and glazes. Use [Gallery of Ashes](http://localhost:5174/test/lookdev.html?wall=urn_gallery) to inspect shelf placement.

- **Stone, floor, oak & iron surfaces** — [Surface sheet](http://localhost:5174/test/lookdev.html?mode=surfaces&seed=5) shows six arm's-length views. Look for smeared texture on stone sides, moss that ignores joints, and chips that float or cross a wall.
- **Plates, vents & grates** — [Fittings sheet](http://localhost:5174/test/lookdev.html?mode=fittings&seed=5) shows parts set into the masonry. There must be no black gap around them, and cut stones must show closed end faces.
- **Potion splashes** — [Splash sheet](http://localhost:5174/test/lookdev.html?mode=splash&seed=5) throws vials through the real physics. Liquid must follow the stones, run down walls and collect at their foot. The caption gives the drop count, mark triangles and slowest effect update.
- **Things to work with** — [Workshop sheet](http://localhost:5174/test/lookdev.html?mode=workshop) shows the chest, barrel, push stone, chain curtain, gate and wall lever by lantern. They must look like the work of one smith and one carpenter, and every grip must stand out first. Placement: [barrelAndCurtain.test.ts](test/barrelAndCurtain.test.ts). [courseHarness.ts](test/courseHarness.ts) puts a player with hands on any course tile.
- **Machines and their parts** — [Machine sheet](http://localhost:5174/test/lookdev.html?mode=works) shows the hoist, gears, basket, warden, levers and loose parts by lantern. All of them use the shared stone, oak and iron textures. Build new parts with `addBar`, `addRound` and `cutPiece` from [workshop.ts](src/generators/core/workshop.ts): they keep the texture at its true scale, show another patch on every part and leave no seam.
- **Every mechanism, without a headset** — [handsOn.test.ts](test/handsOn.test.ts) plays all kinds with good and bad simulated hands. Run it after every change to hands or mechanisms.
- **Hoist, gear machine & basket** — [Machine walk](http://localhost:5174/?mode=works&skip=1) needs a clear 4×4 area. Each machine must raise its own gate, and nothing else may open it. The hoist runs back when no hand holds the chain. A hand can push the basket down but not open its gate. The gate of the hoist and the crank rises with the hand, falls shut when let go and stops above anything below it. The crank spins freely without the gear. Carry the gear and the weight across tiles in the hand and on the lantern hook. Turn the crank to the end in big, careless circles. Push the lantern into the chain: it must bend around it. Pull the chain up past its wheel: the hand must stop there. Put the lantern on the floor and take the chain with both hands. Drop the gear below the crank and take it back. Tests: [works.test.ts](test/works.test.ts), [reach.test.ts](test/reach.test.ts).
- **Puzzles in the generated dungeon** — [solvable.test.ts](test/solvable.test.ts) walks expeditions in eleven rooms and fails if a gate closes without its opener, a part is missing or a lift is out of reach. In the headset, play a normal run: floor 1 has a push stone and then the hoist, floor 2 the basket, the gear machine and a locked chest, floor 3 a mix. Rooms four tiles wide have fewer walls deep enough for machines, and get the flat gate lever or a push stone there.
- **Key, warden, chalk & great wheel** — later in the same walk (`?mode=works`). Chalk lies at the start, the key one step before the warden, the locked chest two steps behind its gate, and the lever one step before the window. Its machines must stand on walls inside the four by four tiles, because a wall on the edge of the play area has no hollow. The tests play it in the smallest room. [toys.test.ts](test/toys.test.ts) covers what they do.
- **Outside wall corners** — [Corner sheet](http://localhost:5174/test/lookdev.html?mode=corners&seed=5) shows the inner side of an L-turn from six views. Add `&kit=<wall id>` for another wall kit. Stones must wrap the edge with matching courses, and no post or beam may cut through them.

- **Gloves** — [Hand contact sheet](http://localhost:5174/test/lookdev.html?mode=hands) renders both runtime gloves from the back, palm and wrist. Check the recessed cuff for flicker and the curled fingers for clipping. [glove.test.ts](test/glove.test.ts) checks both cuffs for coplanar faces.

- **Lobby lift**: Desktop `?debug=1` -> **Go to lift** -> hold mouse on wooden handle (latches on pull, starts on release); check both piers recede, blackout reaches 100%, chime coincides with fade-in, `V` grabs lamp, and a second ride works cleanly. On Quest, test both hands, compact grids, stepping off before pulling, overhead passthrough aperture, and persisted totals across reload.
- **Mid-dungeon Quarry Cableway & balconies**: `?debug=1` -> **Depth lift** -> pull `depth_lift_brake` and verify all 3 acts (vertical breakout, overhead-cable glide into the vaulted Gatehouse, span-fitted dock apron, opening/closing oak-and-iron hatch, zero vista bleed through doorways). On a `balcony_door`, confirm zero vista leak while closed and 100% brightness once raised.
- **3-floor expedition & Surface Return**: Ride Quarry Cableway from Floor 1 → 2 → 3; confirm Floor 3 Final Vault spawns its celebratory hoard + votive alcoves, increments Runs on first entry, and pulling the iron brake ascends smoothly back into the Lobby with updated tablet counters and a fresh seed.
- **Eulerian trace seal & quarry slates**: `npm test -- test/interactions.test.ts -t "Eulerian|traces"`, [studio pose slider](http://localhost:5174/preview.html?mode=walls&wall=trace_tablet&pose=.95&volumes=1), and live check (start on a brass stud, fill every edge once without retracing; verify smooth stone shutter lift + gem/coin pocket). Inspect `delver_slate` and `roman_plaque` in `preview.html?mode=walls`.
- **Lantern**: The bail hangs upright while the wrist tilts, and only tips beyond about 55°. Swap hands by gripping the ring, pull the lantern up from the floor, hang it on a hook, and rest it in an alcove. A lantern that lies around never moves the dungeon on. **Pause > Retrieve lantern** brings back one that is out of reach.
- **Hands**: Bare hands grip with middle, ring and little finger, pinch menus with thumb and index finger, and pause with a pinch of the left hand, palm up, held for 0.7 s. Controllers stretch the index finger when it leaves the trigger. The trail of sparks from an open palm stops at walls and closed barriers.
- **Carrying**: One or two hands, with a hand-over that never drops the item. The 7.4 kg stone in the Lab drags with one hand and lifts with two.
- **Recording & replay**: In **Lab** (`?lab=1`) or **Test Course** (`?course=1`), use **Pause -> Record 90 s** (Left-Stick / `B` to bookmark) -> **Save** to write `.rec.json` + `.summary.md` to `recordings/`; inspect via [test/replay.html](http://localhost:5174/test/replay.html).

## What each thing should do

| Thing | Do this | It should |
| --- | --- | --- |
| Vessel or item | Grip it nearby, or aim and hold the grip | Glow, clear the edge of its shelf and come to the palm. Letting go drops or throws it |
| Treasure pot | Shake it, then hit something hard | Rattle, then break into shards and coins |
| Coins | Touch them, or aim and hold the grip | Fly over one after the other with rising tones, never through a wall or closed bars |
| Loose stone | Grip the notch and pull about 12 cm | Slide back if let go early, otherwise end in the hand |
| Cracked wall | Strike it twice | Sound hollow at a gentle tap, then lose pieces at each strike |
| Winch and lever | Turn the wheel once, or sweep the lever from right to left | Roll back if let go early, latch at the end, and work in reverse |
| Bolt | Slide it up or down | Snap to the nearer end |
| Trace seal | Start on a brass stud and trace every groove once | Tick at turns, reset when the finger lifts early, and open a shutter with gems and coins |
| Chain | Brush, grip, twist and swing it | Sound different each time, then settle |
| Chest | Throw both clamps down, then heave the lid | Rattle while a clamp bites. The lid slams if let go too early, but never on a hand |
| Barrel | Pull the far rim, or lift with both hands | Tip and drag with one hand, lift with two, and carry the lantern on top |
| Chain curtain | Walk through it | Swing aside, clank and settle |
| Barred gate | Find what opens it on the tile before: a push stone, a lever, a machine or a warden | Stay shut until that has locked, then stay open. A push stone slides back after half a push |

## Listening to the dungeon

Run `npm run test:audio` from `web/apps/vr-game` to render the full catalogue in a headless browser.
Set `AUDIO_BROWSER` to your Chrome, Chromium or Edge executable if it is outside the detected locations.
The command checks each cue before encoding and again in the stereo WAV. It fails on silence, invalid
samples or clipping and leaves your saved recordings alone. The regular Vitest suite also feeds the
encoder deliberately silent, clipped and truncated examples.

Open [the sound workshop](http://localhost:5174/test/audio.html). The buttons use the live engine.
Use headphones to compare the same material pair at different masses and pans. Start at a low volume
for the stress test. To audition a recording, choose a preset, give it a filename and use **Render & Save WAV**.
The player previews the stereo 48 kHz file saved in `recordings/`. A query such as
`?render=passage&name=wet&reverb=0.24&auto=1` runs the same export. Use a different name and
`reverb=0` for the dry comparison.

- `npm run test:audio -- chains iron_take1` drives nine hanging links with a simulated hand at 72 Hz.
  Listen for a brush at 0.94 s, the muffled grip at 3 s, tension taking up at 3.68 s and silence
  under steady load. The hand swings and releases the chain at 6 s. The wall should answer just
  after release, followed by progressively lighter rebounds. Isolated brush, tug and strike follow
  at the same input strength. Use `hanging_chain` for the ten-second scene alone and `hand/chain` on Quest.
- `npm run test:audio -- gate_only,lift_gate chain_take1` starts with nine seconds of isolated
  passage gate travel and the top stop. The second scene uses the real Works crank, gate and
  room, with the hand starting about 10.35 s into the file. Listen for slack taking up, separate
  links over the continuous rub and a longer ring at the catch. Use `tension` for holds and reversal.
  Compare against the [passage gate design](ARCHITECTURE.md#passage-gate-sound). In the headset,
  turn away during the pull, then hold still. The crank should stay by your hand, the chain by
  the gate, and fresh link hits should cease as soon as the leaf stops. Let the last ring die away.
- `npm run test:audio -- landing drop_take1` drives a real gear train, releases at 5.5 s, lands near
  6 s, then leaves over four seconds for the room to settle. Listen for nearby bar chatter, slack
  links, a separate low blow across the passage and quieter debris before the draft returns.
  The reported late windows include ambience. They describe the mix, not an isolated decay time.
  Only the turn and initial slam must clear the room level. The secondary events can move or be absent.
- `npm run test:audio -- listening depth_take1` exports a 45 s listening pass. Compare two takes
  on headphones at a fixed volume, eyes closed. Use the same quiet bed and direct gate hit to
  check playback level. Avoid normalizing the individual scenes, which hides balance changes.
  - `still` (0 s) turns the listener between two drips at the same pool. Does the pool change sides?
    Listen for distant grit, the slowly shifting fifth and the spaces between sounds.
  - `tension` (18.35 s) drives the Works fixture. Listen for slow take-up, the hold at 5 s into
    the scene, reverse at 6 s, release at 7.5 s, and the complete pull from 9 s. Can you tell the
    fall from hand-driven lowering, and the catch from the floor impact?
  - `salvage` (35.70 s) puts dry clay on the left, wet glass on the right, then coins on the left.
  - `hall` (41.05 s) isolates a rightward slam and a darker return from the left. Compare
    `?render=hall&reverb=0` with `?render=hall&reverb=0.24` for direct versus full room sound.
    The early room is shared. Only a heavy slam or full-weight catch triggers the longer answer.
  These are scripted listening references. Use the hand and room cases on Quest to check the live cost.
- `npm run test:audio -- gameplay works_take1` saves a checked stereo reference in
  `recordings/works_take1.wav`. Use a fresh name for the next mix and compare at the same playback volume.
  At 1 and 2 s listen for dry clay versus wet glass (scripted break calls without loose shards).
  At 3 s the hand turns the loaded crank, releases at 5.5 s, then turns again from 7 s until it locks.
  Listen for the gate accelerating into the slam, a different final catch and the return to room tone.
  The Works fixture uses real physics, a seated gear, a stationary listener and the shared 72 Hz hand stroke.
  For a new interaction, follow `audioGameplay.ts` with `place` and `STROKES`, check the motion endpoints
  and register the scene in `CUE_CATALOG` with a quiet `room` window and foreground windows in seconds.
  The full audit includes new entries and checks that each foreground window clears the room by 1 dB.
- `passage` starts in a quiet corridor, approaches water on the left and a chain on the right,
  turns toward the vista, breaks a potion and fades back to silence.
- `mechanisms` runs the two cache strikes, a dropped chest lid, a returning oak shutter, brick extraction
  and the trace reward drawer. These fixed 72 Hz gestures use the mechanism code without secondary physics
  collisions. Listen for the quiet hold before the lid drops and the difference between the two cache strikes.
- `metal` includes the latch, a lift-hold-drop sequence (`gate_travel`) and the isolated gate slam. Compare the chain against the heavier gate and listen for the rebound.
- `stress` requests 40 simultaneous heavy impacts plus glass, clay and a chain strike.
  The contact budget should thin out excess hits. Check the report for zero clipped frames.
- `all` covers the catalogue including those scenes. For shorter auditions use `controls`, `metal`,
  `trace`, `potion`, `impacts`, `world` or comma-separated cue IDs.

Each entry starts with fresh seeded audio variation and a trimmed 0.8 s pre-roll for the room and
compressor. Silent or non-finite output fails the export. Peak and RMS are measured before PCM encoding.
Offline rendering schedules all details in advance. It cannot reveal real-time stalls or headset speaker balance.
Follow [Quest performance](PERFORMANCE.md) and run `npm run quest -- moment/hall --live` for heavy returns,
`hand/gears` and `hand/winch` for moving mechanisms, and `npm run quest -- moment/audio --live` for dense contacts
over moving ambience, then `quick` and `expedition` for interaction and exploration. Compare missed frames
with `plain/ahead` and listen separately during normal headset play.
