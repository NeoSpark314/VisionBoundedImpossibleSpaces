# VR Game Verification

Run `python build.py check web` from the repo root for sync checks, typechecking, tests, and production builds (`npm test` inside `web/apps/vr-game` for game tests; `npm run dev:game` in `web/` for dev server).

| Change | Automated checks | Manual check |
| --- | --- | --- |
| Kit / material | [generators.test.ts](test/generators.test.ts) (incl. [coplanarCheck.ts](test/coplanarCheck.ts)), [playtest.test.ts](test/playtest.test.ts) | [ASSET_HANDOFF_CHECKLIST.md](art/ASSET_HANDOFF_CHECKLIST.md) & [lookdev.html](http://localhost:5174/test/lookdev.html) (`?prop=<id>`, `?wall=<id>`, `?mode=<name>`) |
| Vistas & cableway | [vista.test.ts](test/vista.test.ts) (portals, balcony doors, 3D clearance, Z-fighting, occlusion) | Look-dev hero, 12-frame POV sequence & cutaway sheets in [lookdev.html](http://localhost:5174/test/lookdev.html); `?debug=1` **Depth lift** warp |
| Toy / debris | [propWarmup.test.ts](test/propWarmup.test.ts), [physicalHandling.test.ts](test/physicalHandling.test.ts) | [Lab](http://localhost:5174/?lab=1&skip=1) near walls & shelves |
| Wall control | [interactions.test.ts](test/interactions.test.ts) | [Lab](http://localhost:5174/?lab=1&skip=1), [4×4 Test Course](http://localhost:5174/?course=1&skip=1), [INTERACTIVE_WORLD_PLAN.md](art/INTERACTIVE_WORLD_PLAN.md) |
| UI / audio / hands | [menu.test.ts](test/menu.test.ts), [lobbyLayout.test.ts](test/lobbyLayout.test.ts), [audio.test.ts](test/audio.test.ts), [jointHand.test.ts](test/jointHand.test.ts) | Compact + wide lifts, pause, [audio.html](http://localhost:5174/test/audio.html) (`?render=potion\|impacts\|metal\|world&auto=1` -> `recordings/*.wav`) |
| Perf & replay | [renderQuality.test.ts](test/renderQuality.test.ts), [recordingAndCourse.test.ts](test/recordingAndCourse.test.ts) | [gpuWarmup.html?full](http://localhost:5174/test/gpuWarmup.html?full), [replay.html](http://localhost:5174/test/replay.html), headset frame meter |
| Boundaries | [architecture.test.ts](test/architecture.test.ts) | Verify game and studio separately |

## Quest stereo replay benchmark

1. With one authorized headset connected, run `npm run dev:game -- --host 127.0.0.1 --port 5175` from `web/` (plain HTTP). Use Developer Hub's ADB to run `adb reverse tcp:5175 tcp:5175`.
2. Open [the benchmark](http://127.0.0.1:5175/test/xrBenchmark.html?shadow=1024) in Quest Browser, for example via MCP device `open_url`. The default recording is the checked-in 3,575-frame Quest course. Use `&clip=NAME.rec.json` for a local Course or Lab clip with head rotations in `recordings/`. Pin the same `hz` (default 72), `shadow` (0/256/512/1024, default 512), and `strength` (default 0.78) across runs.
3. Stay seated, select **Start benchmark**, and grant VR access. A stationary progress bar covers the replay in both eyes. Keep the headset awake until automatic exit. Interrupted measurements are discarded. Select **Prepare another run** to reload a clean world. Remove the mapping with `adb reverse --remove tcp:5175` when done.
4. Compare at least three runs per revision at comparable headset temperature. Check clip creation time, settings, framebuffer, visited nodes, final node and interaction counts in `recordings/*.benchmark.json` before comparing median results. Record the Git revision alongside each file. Run traces separately to isolate profiler overhead.

After 90 unmeasured stereo callbacks, each XR callback consumes one input at the recorded simulation delta. Slow runs take longer and never skip input. Each sample records the interval to the **next** XR callback, including the last frame. FPS and estimated missed refresh slots describe callback cadence, not compositor drops. Simulation and render submission times are CPU wall times, not GPU timings. Draw and triangle counts include shadows and both eyes but exclude the progress overlay. Submission timing includes that overlay. This silent replay exercises fixture physics, interactions, fog, shadows, dust and drips. It excludes live input, audio, menus and passthrough. Use real gameplay to confirm optimizations.

From this directory, run `node test/compareBenchmarks.mjs (Get-ChildItem recordings/*.benchmark.json).FullName` in PowerShell, or pass specific files as arguments. The table shows milliseconds, FPS and estimated missed refresh slots. Check warnings for mismatched settings or replay divergence. The 90 warmup frames render the initial scene before input begins. The first simulation step can still incur shader compilation and other first-use costs, so the table separates it from the worst later frame.

### Remote Quest runs

After connecting the local server and opening the benchmark as above, leave the headset stationary with its tracking cameras unobstructed. In Developer Hub or the Meta Horizon MCP, record the current proximity setting, temporarily disable the proximity sensor and wake the headset. Keep the headset powered. Complete any boundary or browser permission prompts on the headset before continuing.

From `web/apps/vr-game` with Node 22+ and one authorized device, forward Quest Browser DevTools to a temporary localhost port. Use the printed port for the commands below. Keep exactly one local benchmark tab open.

```powershell
$port = adb forward tcp:0 localabstract:chrome_devtools_remote
node test/questBenchmark.mjs $port status
node test/questBenchmark.mjs $port start
```

The helper presses the existing button and disconnects. Check for the saved file on the host after about a minute. For another run, use `node test/questBenchmark.mjs $port prepare`, wait for the page to reload, then run `start` again. The helper does not grant permissions or change device settings. If a prompt blocks startup, resolve it before reloading. An interrupted request can leave Quest Browser reporting an existing immersive session until restarted.

When finished, close the test tab, run `adb forward --remove "tcp:$port"` and `adb reverse --remove tcp:5175`, and restore the original proximity setting. The helper leaves boundary settings unchanged. A system prompt may still require the wearer.

## Manual Spot-Checks

- **Lobby lift**: Desktop `?debug=1` -> **Go to lift** -> hold mouse on wooden handle (latches on pull, starts on release); check both piers recede, blackout reaches 100%, chime coincides with fade-in, `V` grabs lamp, and a second ride works cleanly. On Quest, test both hands, compact grids, stepping off before pulling, overhead passthrough aperture, and persisted totals across reload.
- **Mid-dungeon Quarry Cableway & balconies**: `?debug=1` -> **Depth lift** -> pull `depth_lift_brake` and verify all 3 acts (vertical breakout, overhead-cable glide into the vaulted Gatehouse, span-fitted dock apron, opening/closing oak-and-iron hatch, zero vista bleed through doorways). On a `balcony_door`, confirm zero vista leak while closed and 100% brightness once raised.
- **3-floor expedition & Surface Return**: Ride Quarry Cableway from Floor 1 → 2 → 3; confirm Floor 3 Final Vault spawns its celebratory hoard + votive alcoves, increments Runs on first entry, and pulling the iron brake ascends smoothly back into the Lobby with updated tablet counters and a fresh seed.
- **Eulerian trace seal & quarry slates**: `npm test -- test/interactions.test.ts -t "Eulerian|traces"`, [studio pose slider](http://localhost:5174/preview.html?mode=walls&wall=trace_tablet&pose=.95&volumes=1), and live check (start on a brass stud, fill every edge once without retracing; verify smooth stone shutter lift + gem/coin pocket). Inspect `delver_slate` and `roman_plaque` in `preview.html?mode=walls`.
- **Recording & replay**: In **Lab** (`?lab=1`) or **Test Course** (`?course=1`), use **Pause -> Record 90 s** (Left-Stick / `B` to bookmark) -> **Save** to write `.rec.json` + `.summary.md` to `recordings/`; inspect via [test/replay.html](http://localhost:5174/test/replay.html). Note: `gpuWarmup.html?full` verifies WebGL buffer allocation counts, not motion comfort or Quest frame timing.
