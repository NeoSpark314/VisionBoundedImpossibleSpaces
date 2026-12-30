# Quest performance investigations

**Start with the question.** A repeatable long frame calls for a frame-by-frame comparison. Sustained rendering headroom needs CPU and GPU timing over representative scenes. A Quest running at its refresh cap can still have almost no spare time.

| Question | Evidence to collect |
| --- | --- |
| Did the same interaction happen? | [Headless replay](test/recordingAndCourse.test.ts), node sequence, interaction totals and [visual replay](test/replay.html) at the recorded time |
| Did a hitch disappear? | Matched [immersive runs](test/xrBenchmark.ts), the target frame and its neighbours, first-use events and a separate diagnostic run |
| Did warmup cover the assets? | [GPU warmup check](art/ASSET_HANDOFF_CHECKLIST.md) plus a check for new shader programs and instance buffers during the actual interaction |
| Can we afford more rendering work? | Steady CPU and GPU distributions, refresh misses, quality and thermal conditions across multiple workloads, followed by live play |

## Run on a physical Quest

Use PowerShell from `web/apps/vr-game` with workspace dependencies installed and Node 22+ for the remote helper. The local Vite server supplies both the test pages and the recording endpoint. Keep it on loopback. ADB reverse makes the same loopback URL available on the headset.

1. In Meta Horizon MCP, use `metavr_device` with `action=list`. Select the authorized device in state `device` and pass its serial as `target` on later calls. Check battery and note the current `proximity_get` result. Never commit device IDs or local MCP settings.
2. Start a temporary server in its own terminal. Leave any existing HTTPS development server alone.

```powershell
node ../../node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5175
```

3. In a second terminal, set the serial and use the bundled ADB if it is absent from PATH. Inspect existing mappings first. Keep track of which ones this run creates.

```powershell
$adb = 'C:\Program Files\Meta VR Developer Hub\resources\bin\adb.exe'
$serial = '<serial from device list>'
& $adb -s $serial reverse --list
& $adb -s $serial reverse --no-rebind tcp:5175 tcp:5175
```

4. **Remote starts display recorded camera motion by default. Keep the headset off your head during unattended runs.** Leave it stationary with its tracking cameras unobstructed. If proximity sensing was enabled, temporarily use `proximity_set` with `enable=false`, verify with `proximity_get`, then use `wake`. This keeps the headset awake off-head. Check power and temperature between batches.
5. Use `open_url` with [the benchmark URL](http://127.0.0.1:5175/test/xrBenchmark.html?shadow=1024). Keep exactly one such tab open in Quest Browser. The URL selects the checked-in 3,575-frame Quest course and Ultra shadows. The page defaults to 90 Hz, 512 shadows and 0.78 strength without overrides. Use `hz=72` to reproduce older runs, `shadow` (0/256/512/1024), `strength` (0.6/0.78/1), or `clip=NAME.rec.json` for a [local Lab or Course recording](TESTING.md#manual-spot-checks) with head rotations.
6. Connect [the remote helper](test/questBenchmark.mjs) to the browser. This forward lets the host control the local benchmark tab.

```powershell
$port = & $adb -s $serial forward tcp:0 localabstract:chrome_devtools_remote
node test/questBenchmark.mjs $port status
$env:HZDB_ADB_PATH = $adb
$env:ANDROID_SERIAL = $serial
node test/questBenchmark.mjs $port run
```

Wait for a visible, enabled **Start benchmark** before starting. The helper activates the existing button, disconnects DevTools, and streams only Quest Browser's VrApi metrics via ADB. It cannot grant permissions. Use `start` instead of `run` for a clean replay without the host GPU collector. **Requesting VR** only means a request was sent. Check for **Measuring** if needed, then wait for the command to print the paired GPU summary (about a minute). Avoid polling DevTools during measurement. Run `node test/questBenchmark.mjs $port prepare` after completion, wait for the page to reload, and repeat `status` and `run`. Avoid editing files during a run because Vite can reload the page.

For a remote control run with the overlay, append `--masked` to `run` or `start`. The selection applies to one click only. For manual runs, stay seated and use **Start benchmark** on the page. The head-relative stereo bar masks recorded camera movement. The session exits automatically. Exit VR to cancel. A loss of visibility or stereo tracking during measurement invalidates the run.

**Cleanup even after errors.** Close only the test tab, remove only mappings created here, stop the temporary Vite process and restore the original proximity setting with `proximity_set` (`enable=true` if originally enabled). Verify with `proximity_get`. Leave the user's boundary settings unchanged.

```powershell
& $adb -s $serial forward --remove "tcp:$port"
& $adb -s $serial reverse --remove tcp:5175
```

### If startup stalls

- **ADB unavailable.** A sandboxed shell may fail to reach the host ADB daemon even when MCP can see the Quest. Use the authorized host environment. If the MCP profiler cannot locate ADB, set `HZDB_ADB_PATH` to the bundled executable in the MCP server environment and restart that process. The [trace command](#measure-sustained-headroom) below uses a temporary shell setting.
- **No tab.** Check the exact host, port and path, then inspect `Invoke-RestMethod "http://127.0.0.1:$port/json/list"` for the local test URL. The helper rejects duplicate benchmark tabs. If the socket is missing, verify that Quest Browser is running and check for `@chrome_devtools_remote` with `adb shell grep devtools_remote /proc/net/unix`. A successful `isSessionSupported` check alone does not establish an immersive session.
- **Requesting VR persists.** Inspect the focused activity with `metavr_run` → `adb shell` → `dumpsys window | grep mCurrentFocus`. Resolve Guardian or browser permission prompts on the headset before reloading. Developer Hub showed **Boundary Off** while MCP reported **Guardian enabled** in one session. Neither readout alone explains a blocked request. The proximity override is a separate setting.
- **NotSupportedError.** Check Quest Browser's DevTools log for the underlying reason. An interrupted request left an existing immersive session active across reloads in our tests. Exit the session and close the affected test tab. If restarting Quest Browser is necessary, get approval first because other tabs may have unsaved work. Reopen the URL and check the forwarding connection.
- **Black screen after session creation.** Keep the XR layer submitting frames while requesting a new refresh rate. Waiting for the change before submitting the first frame previously stalled startup. See the startup watchdog in [xrBenchmark.ts](test/xrBenchmark.ts).

## Compare equivalent runs

Record the Git revision, any local changes, clip, browser version, settings, power and thermal conditions alongside each result. Keep raw recordings and reports local. Use at least three fresh runs per revision where possible, alternate revisions to limit thermal bias, and report the median and spread. Separate first launch after a browser restart from subsequent reloads. A page reload resets the simulated world but may retain driver or browser caches.

```powershell
# Select only the files for the comparison. The helper warns about mismatches.
$files = Get-ChildItem recordings/*.benchmark.json | Sort-Object Name
node test/compareBenchmarks.mjs $files.FullName
node test/compareBenchmarks.mjs --gpu $files.FullName
$run = Get-Content -Raw -LiteralPath $files[-1].FullName | ConvertFrom-Json
$run.samples | Where-Object { $_.frame -ge 120 -and $_.frame -le 128 } |
    Format-Table frame, clipSeconds, node, intervalMs, simulationMs, submitMs, draws, triangles
```

Use unmasked reports for unattended baselines. Both reports record `display`. The comparison tool treats earlier reports as masked. To measure overlay cost, alternate both modes with identical settings, compare medians separately and check GPU clocks. Expect a settings warning when mixing modes.

Resolve [comparison warnings](test/compareBenchmarks.mjs) before attributing changes to an optimization. Verify the same recording, frame count, node timeline, interactions, two views, framebuffer, foveation and quality settings. For an intentional quality sweep, change one setting at a time and label each group.

- After 90 unmeasured stereo callbacks, [replay](src/development/replayRunner.ts) consumes one recorded input per callback at the recorded simulation delta. Slow runs take longer. Use the one-based frame number for alignment and `clipSeconds` for visual inspection.
- [Metrics](test/xrMetrics.ts) assign the interval until the next XR callback to the work just submitted. Estimated missed slots describe callback cadence. Only independent runtime data can establish compositor drops.
- `simulationMs` and `submitMs` are CPU wall times. Submission includes the overlay only in masked mode and can include driver waits. Draws and triangles include both eyes and shadows but exclude the overlay. Use the separate GPU measurements below for rendering cost.
- Keep frame 1 separate from steady play. Initial simulation work can still trigger first-use costs. Report startup and warmup duration separately when shifting work earlier. The silent fixture omits live input processing, audio, menus and passthrough. Confirm changes in live gameplay.

## Diagnose a repeatable hitch

1. Compare the same frame and several frames on either side. Check node transitions, interactions, CPU phases and workload counts. A spike in submission time with similar geometry warrants checking for new programs, allocations or driver waits.
2. In a separate diagnostic run, watch newly created `renderer.info.programs` entries and WebGL `bufferData` calls by frame. Check CPU profiles for simulation spikes. Remove instrumentation before comparing clean runs. Desktop or flat-browser replay can help isolate causes. Validate in stereo on the device.
3. Match [warmup](src/graphics/geometryWarmup.ts) to the real pass. Check output color space, tone mapping, lights, shadow type, instancing, transparency and shader cache keys. Use detached probes with the actual materials and buffers. Preserve them across seed and selection resets, dispose them with their owner, and check that loading still fits the [descent budget](ARCHITECTURE.md#streaming--gpu-warmup).
4. Add a regression test for the cause, rerun the device checks and confirm the stall did not move to a nearby frame or another phase.

The bundled clip provides useful landmarks. Frame 106 exposed prop highlights. Frame 124 exposed the lantern's separate brass and glass highlights. Frame 262 first mounted an instanced chain shadow, and frame 314 used potion splash and splat buffers. See [warmup tests](test/propWarmup.test.ts) and [recording tests](test/recordingAndCourse.test.ts). Treat these as investigation leads for this clip, not timing thresholds.

## Measure sustained headroom

The display budget is `1000 / Hz` milliseconds (13.89 at 72 Hz, 11.11 at 90 Hz). CPU and GPU work can overlap. Subtracting submission time from the display budget cannot establish GPU headroom.

### GPU timing sources

- **Quest runtime**. The [collector](test/questGpu.mjs) pairs each `*.benchmark.json` with `*.gpu.json` using a unique run ID. It filters by browser PID and refresh rate, and uses the headset clock to associate consecutive readings with approximate replay frame ranges. It drops incomplete windows and gaps. The raw device log stays in memory. Collect during replay because logcat history rolls over. Older reports alone cannot recover GPU timings.
- **Compact analysis**. Use `--gpu` above. The table shows coverage, application GPU milliseconds (p50, p95 and max), windows above the refresh budget, and the peak range with node IDs and GPU frequency. Inspect the paired `windows` only if needed. [Meta's logcat definitions](https://developers.meta.com/vr/documentation/native/android/ts-logcat-stats/) describe `App` (app GPU time), `TW` (timewarp) and `GPU%` (utilization). The runtime reports roughly once per second. Percentiles summarize these readings. A single-frame spike may be invisible. Do not equate the difference between the budget and app time to guaranteed spare capacity.
- **Optional WebGL queries**. Append `&gpu=1` for an instrumented pass. [XrGpuTimer](test/xrGpuTimer.ts) attempts a nonblocking query every tenth frame around the scene and any enabled mask, with at most one outstanding. Results attach to the submitting frame. Disjoint and unfinished samples are omitted. Inspect `webglTimer` and `summary.gpuMs` for availability and coverage. The tested Quest Browser did not expose the extension. Keep these samples separate from runtime data. The live [FrameMeter](src/graphics/frameMeter.ts) also samples where supported.
- **Trace analysis**. For separate profiling passes, target `com.oculus.browser` with MCP `perf_trace_capture` or the bundled CLI below. Capture while the replay is measuring. Verify that the trace actually contains relevant renderer threads, GPU counters and XR tracks before interpreting it. A sleeping-headset trace only validates connectivity.

```powershell
$env:HZDB_ADB_PATH = $adb
& (Join-Path (Split-Path $adb) 'metavr.exe') --device $serial perf capture --mode xr --duration 5000 --app com.oculus.browser
```

Pass the trace session ID and this bounded query to MCP `perf_trace_query_sql` to identify costly browser surfaces without dumping the trace. Match dimensions against the replay's framebuffer. A surface can have several slices per frame.

```sql
SELECT g.name, count(*) AS slices, round(avg(g.dur)/1e6, 3) AS mean_ms,
       round(max(g.dur)/1e6, 3) AS max_ms
FROM gpu_slice g JOIN track t ON t.id = g.track_id
WHERE t.name LIKE 'Gpu (com.oculus.browser%' AND g.name LIKE 'surface#%' AND g.dur > 0
GROUP BY g.name ORDER BY slices DESC LIMIT 5
```

**Future coverage.** Prioritize these extensions when the goal is more rendering capacity.

1. Correlate individual XR frames with Perfetto GPU render stages. Check the browser process and track names. Nested GPU slices overlap, so summing all durations double-counts work. Measure profiling overhead against clean runs.
2. Build fixed, named workloads for dense shadow casters, moving props and effects, streaming and backtracking. Extend beyond the current fixture for vistas, lifts and live gameplay. Include sustained sessions to reveal thermal degradation.
3. Compare equal-quality revisions first. Then vary shadows, supported refresh rates or controlled render resolution to identify sensitivity. Report each workload's CPU and GPU percentiles against its frame budget, missed slots and visual tradeoffs. Set regression limits only after measuring run-to-run variance.
