# VR game verification

Run `python build.py check web` from the repository root for consistency checks, workspace typechecking, tests and production builds. Use `npm test` from this app for the game suite. Start the development server from `web/` with `npm run dev:game`.

| Change | Automated checks | Manual check |
| --- | --- | --- |
| New kit or material | [Generator contracts](test/generators.test.ts) (incl. automated Z-fighting check [coplanarCheck.ts](test/coplanarCheck.ts)) and [corner and streaming checks](test/playtest.test.ts) | [Art checklist](art/ASSET_HANDOFF_CHECKLIST.md) and 6-panel look-dev sheet ([curated](http://localhost:5174/test/lookdev.html), `?mode=ceilings\|quarry\|vista\|cableway`, `?prop=<id>`, `?wall=<id>`) |
| Vistas & cableway lift | [Vista portals, balcony doors & 3D cableway clearance](test/vista.test.ts) | Look-dev sheets ([?mode=vista](http://localhost:5174/test/lookdev.html?mode=vista), [?mode=cableway](http://localhost:5174/test/lookdev.html?mode=cableway)) and `?debug=1` **Depth lift** warp |
| Toy or debris | [Template ownership, bounds and warmup](test/propWarmup.test.ts) and [physical handling](test/physicalHandling.test.ts) | Spawn in the [Lab](http://localhost:5174/?lab=1&skip=1) and test near walls |
| Wall control | [Interaction and lifecycle tests](test/interactions.test.ts) | [Lab](http://localhost:5174/?lab=1&skip=1), [4×4 Test course](http://localhost:5174/?course=1&skip=1) and [headset checklist](art/INTERACTIVE_WORLD_PLAN.md) |
| Presentation | [Menus](test/menu.test.ts), [layout](test/lobbyLayout.test.ts), [audio](test/audio.test.ts) and [hand tracking](test/jointHand.test.ts) | Check compact and wide lifts, pause, and [sound workshop](http://localhost:5174/test/audio.html) (or offline WAV export via `?render=potion|impacts|metal|world&auto=1` saved to `recordings/` for direct listening) |
| Frame cost & replay | [Quality settings](test/renderQuality.test.ts) and [4×4 course / replay](test/recordingAndCourse.test.ts) | [Full WebGL upload check](http://localhost:5174/test/gpuWarmup.html?full), [contact-sheet replay](http://localhost:5174/test/replay.html) and headset frame timing |
| Dependencies | [Import boundaries](test/architecture.test.ts) | Verify the game and studio separately |

## Lift and landing

On desktop open `?debug=1`, select **Go to lift** and hold the mouse button on the wooden handle. Verify the brake latches without starting the ride until release. Both piers should recede together. Check that the floor stays stable, the shaft rises, the view goes fully black and the chime coincides with the return of light. Press V to retrieve the lamp. Check a second ride after returning to the lobby.

On Quest, check both hands separately. Compare the first ride after a reload with a second ride. Check for stalls at handle release and while the shaft is visible. The view must stay black until the room is ready, with the arrival chime at the start of the fade back in. Step off the lift and try the locked brake, then step back on and pull. Look up during the ride to check the receding passthrough aperture in both eyes. Look down at the landing and aim a grip at the lantern. Check that the guard stays put until pickup and that the oak floor and iron straps return when you backtrack. In the lobby check that adjusting the grid hides both piers and that gold and gem totals survive a reload. Repeat on a compact grid.

For the **mid-dungeon Quarry Cableway**, open `?debug=1` and click **Depth lift** (or walk to a Floor *d* depth-lift shaft), pull the `depth_lift_brake` lever, and ride all 3 acts (vertical breakout from the Upper Bastion, diagonal overhead-cable glide across the Sunken Cistern, and vertical docking inside the Lower Gatehouse onto Floor *d+1*). Also inspect a `balcony_door` shutter: confirm zero vista bleed while closed and full non-fading cavern illumination once lifted open.

## Trace seal regression

Run `npm test -- test/interactions.test.ts -t traces` in the game folder. This drives a rotated wall with recorded-style fingertip, controller and desktop poses. Check the [studio pose slider](http://localhost:5174/preview.html?mode=walls&wall=trace_gauge&pose=.7) in both directions. Add `&volumes=1` for mint touch boxes and orange obstruction boxes. Disable overlays before measuring cost.

In the room, bring the lantern close, trace the M from the brass stud and lift midway. Check that the sound ends and the path clears. Finish it, walk away, return and reset the room. Test both hands, tracking loss and pause. The [headset checklist](art/INTERACTIVE_WORLD_PLAN.md) covers the other stations.

The upload check counts WebGL buffer allocations along a prewarmed route. It does not measure motion comfort, controller clearance, shader compilation, physics costs or headset frame timing.

## Recording and contact-sheet replay

Use **Lab** (`?lab=1`) for freeform toy/mechanism sandbox checks or **Test course** (`?course=1`) for the fixed 4×4 impossible-space loop. Open Pause → **Record 90 s**, press Left-Stick on Quest (`B` on desktop) to flag moments of interest, then **Save** to write `.rec.json` and a compact `.summary.md` directly to `recordings/` via the dev server. Open [test/replay.html](http://localhost:5174/test/replay.html) to render a labeled contact-sheet PNG (or zoom any timestamp with 3rd-person camera / physics wireframe) and save it beside the recording.
