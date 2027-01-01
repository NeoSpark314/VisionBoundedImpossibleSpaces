# Quest performance

One command measures the game on a real Quest 3 and says what got slower. It works without Claude or any other tool.

```powershell
npm run quest -- quick
```

Run it from `web/apps/vr-game` with Node 22+. `npm run quest` alone lists everything it can do.

| Command | What it plays |
| --- | --- |
| `quick` | Heavy moments, every interaction played by hand, and the recorded walk, about 4 minutes. For every session |
| `new` | Whatever has no baseline yet, such as the object you just added |
| `objects` | Every wall, floor, ceiling, item and big object, about 6 minutes, usually in two parts because of the heat. For a new baseline or before a release |
| `expedition` | The real game from the lobby through two floors, about 4 minutes. For the same occasions |
| `wall/winch_gate`, `hand`, `walk` … | Single cases or groups, about 10 seconds each. `list` prints all names |
| `check` | Looks at the headset and changes nothing |
| `restore` | Puts headset settings back after a run that was cut off |

## Before a run

1. Connect the Quest by USB and accept USB debugging in the headset. Charge it to at least 25%.
2. Start the browser once in the headset, and answer any question about entering VR and AR. The runner pauses the boundary during a run, except with `--worn`.
3. Take the headset off and leave it still, with its cameras free. **The picture moves on its own during a run, so nobody should wear it.** With `--worn` the wearer sees a calm screen, which costs some GPU time.
4. Close other heavy apps. Do not open the test page in a second tab.

The runner then starts its own server on port 5175, opens the page in Quest Browser, starts it, and closes it at the end. If several devices are connected, set `ANDROID_SERIAL`. If ADB is not found, set `HZDB_ADB_PATH`.

**Mind the heat.** Play warms the battery by 2 to 3 °C a minute, and a sleeping headset needs about two minutes to lose one. That is why there is no single run for everything. The runner starts below 39 °C and stops at 45 °C. A stopped run still reports what it measured. Let the headset rest, and play the remaining cases with `new`.

## What makes runs comparable

- **Headset settings.** The runner fixes the CPU at level 4 and the GPU at level 4 (545 MHz), turns off dynamic foveation and the extra speed a charger allows, keeps the headset awake and pauses the boundary. It writes the old values to `recordings/` first, and puts them back afterwards, also after errors and Ctrl+C. If it could not, the next run or `restore` does. See [headset.mjs](test/perf/headset.mjs).
- **Same clock.** Only GPU readings at that clock count. If the browser ignores the fixed level, the report says so and uses the clock seen most often.
- **Same play.** Every case is scripted input at a fixed simulation step, so a slow frame makes a run longer but never different. The first two seconds of a case do not count.
- **Same view without the object.** Cases run in a shuffled but repeatable order, after the plain passage. A long run plays that again at the end. **Over plain** in the report is what the object itself costs. If the plain passage drifts, the headset got warmer and the report warns.
- **Known noise.** Once is enough. Averages of two runs of one build differed by about 0.1 ms, at most 0.23 ms, so a case counts as slower from 0.3 ms GPU or 0.5 ms CPU time on. Repeat a case only when its result surprises you.

## What players get

The fixed clocks are for comparing builds. They are faster than real play, so they hide hitches. The game runs in a passthrough session, and while that is open [Quest 3 allows at most CPU level 3 and GPU level 2](https://developers.meta.com/vr/documentation/native/android/os-cpu-gpu-levels), 1.65 GHz and 456 MHz, also in the dungeon where no passthrough is visible. The fixed level overrides that limit.

```powershell
npm run quest -- expedition --passes 0 --live
```

`--live` plays with passthrough and the headset's own clocks, without the charger's extra speed. With `--passes 0` only that is played. Judge with it whether a hitch is really gone, by **Missed per s**.

| Walk, one run each, January 2027 | Fixed clocks, 1920/545 MHz | Real play, GPU at 456 MHz | The same in an `immersive-vr` session, GPU at 456 to 545 MHz | Real play with cheaper shadow edges |
| --- | --- | --- | --- | --- |
| Floor 1, 34 to 37 s | 100 missed | 376 missed | 118 missed | 79 missed |
| Floor 2, 37 to 39 s | 123 missed | 358 missed | 154 missed | 134 missed |
| GPU time of the game, on average | – | 8.2 ms | 7.0 ms | 6.0 ms |
| GPU time of the headset's own compositor | 1.8 ms | 2.1 ms | 0.8 ms | – |

Missed frames follow the GPU time. At the fixed clocks, seconds below 8 ms missed 1 to 2 frames, and seconds above that 7 to 11, because the headset needs GPU time for every picture too. Aim for a peak below 8 ms, not 11.

### Version 0.5.0

Measured on 2027-01-01 at commit `c3ef499`. The headset lay at an open window in cool air, so its temperatures do not compare with other runs. The walk is not the one in the table above, because its seed now passes the hoist, the basket and the gear machine.

| Real play, 1382 to 1651/456 MHz | Missed | Missed per s | GPU ms | Highest second |
| --- | --- | --- | --- | --- |
| Floor 1, started at 36 °C | 143 in 34 s | 4.2 | 6.43 | 8.17 |
| Floor 1, started at 33 °C | 115 in 33 s | 3.5 | 6.68 | 8.96 |
| Floor 2, same run as the line above | 260 in 53 s | 4.9 | 6.82 | 10.26 |

The first run got too hot on floor 2 and stopped there. The second reached the third floor with the battery at 41 °C.

**Where the missed frames come from.** Floor 1 misses them at the same places in both runs, and 16 late frames have the same number in both. They also appear on the cool headset.

- **Seconds in which the picture needs more than 7 ms of GPU time.** They are a third of floor 1 and hold 63% of its missed frames. On floor 2 they hold 56%.
- **Entering a tile.** About 10 ms of our own time in one frame, up to 15 ms. This is the most common late frame on floor 1, with 11 of 29 and 13 of 31.
- **Building the next tiles ahead.** The most common one on floor 2, with 30 of 77. Most steps need 8 to 20 ms, and a single one needed 43 ms.
- **Single events.** Building the next lift (17 to 27 ms, once per floor), an item that breaks (12 to 16 ms, twice) and the start of the lift (12 to 26 ms).
- **Not the cause:** shaders. None is compiled while walking. One is compiled when the lift of floor 2 starts.

The walk always plays the same frames, also on the computer. Timers around the parts of the game there show what happens in a frame that was late on the headset.

| Single cases, one pass, 1920/545 MHz | GPU ms | Peak | Earlier that day |
| --- | --- | --- | --- |
| `hand/basket` | 8.06 | 8.12 | 6.92 |
| `hand/gears` | 8.02 | 8.29 | 6.73 |
| `wall/quarry_window` | 7.63 | 8.73 | 6.46 |
| `moment/balcony_view` | 7.52 | 7.91 | 7.12 |
| `hand/hoist` | 7.26 | 7.33 | 6.39 |
| `hand/chest` | 7.20 | 7.33 | – |
| `hand/chalk` | 6.59 | 6.77 | 5.61 |
| `wall/gear_machine` | 6.54 | 7.86 | – |
| `wall/warden` | 6.40 | 7.71 | 5.12, 5.40 |
| `wall/gate_lever` | 6.33 | 7.74 | – |
| `plain/wall` | 6.22 | 7.67 | 4.82, 4.76 |
| `wall/chain_hoist` | 6.20 | 7.38 | 4.97 |
| `moment/audio` | 6.09 | 6.88 | – |
| `wall/weigh_basket` | 6.02 | 7.30 | – |

None of them missed more than 0.2 frames per second, except `moment/audio` with 1.3.

Everything got slower, also the plain wall, so the machines are not the reason. Runs of four versions within 20 minutes show what is:

| GPU ms | Now | Now, without the fine layer on stone | `926cc93`, before the sharper textures | `06e9419`, the earlier numbers |
| --- | --- | --- | --- | --- |
| `plain/wall` | 6.01, 5.78 | 5.59 | 5.31 | 5.11 |
| `plain/ahead` | 5.83, 6.29 | 5.42 | 5.08 | 4.80 |
| `hand/chest` | 7.28, 7.20 | 6.60 | 6.24 | 6.20 |

The sharper stone and iron cost 0.6 to 1 ms, and about half of that or more is the fine layer. Since then they are a choice in the pause menu, **Textures · High**. **Normal** is the default and has the earlier resolution and no fine layer in its shaders. Measure the other one with `--textures high`, or both in one run with `--try highTextures`. The headset itself was up to 0.35 ms slower than earlier that day with the same version.

### What the picture costs

`--try` takes one thing out at a time. The plain wall on 2027-01-01, at 545 MHz, in two runs that needed 7.25 and 7.02 ms themselves. Differences below 0.3 ms are noise.

| Without, or with less | GPU ms saved |
| --- | --- |
| Everything, an empty picture | 6.6 |
| All shading and shadows, only geometry in one color | 5.9 |
| Shadows | 2.9 |
| Smooth shadow edges, as they were until then | 2.1 |
| 80% / 90% of the resolution per axis | 1.6 / 0.8 |
| Glossy highlights | 0.8 |
| Shadow map 256 instead of 512 | 0.6 |
| The stone's normal map, ground mist | 0.25, 0.2 |
| Antialiasing | none, it got 0.6 slower |

The cost is in shading pixels, not in triangles. Nearly all of the price of shadows was the smoothing of their edges: nine samples, each of which looked for the cube face again. [lanternShadow.ts](src/graphics/lanternShadow.ts) now blends four neighboring texels instead, which looks the same and saves 2.2 ms. The numbers for shadows above are from before that.

### Full VR, a choice in the lobby

The game starts in passthrough, which costs performance in the whole dungeon. Players can switch to VR in the lobby menu, and the game remembers it. In one run each, the same walk in an `immersive-vr` session missed 69% fewer frames on floor 1 and 57% fewer on floor 2, with the same picture. That was before the cheaper shadow edges, which gained more in passthrough than this.

- **Switching in the dark lift shows.** WebXR [allows one immersive session at a time](https://www.w3.org/TR/webxr/#dom-xrsystem-requestsession), so passthrough has to end first. Quest Browser then starts VR without another button press, if the last one is less than 5 seconds old, and the position in the room stays the same. But about 5.4 seconds pass until the first VR picture, and the player sees the real room and the browser window meanwhile. Waiting before the request did not change that. Tried on 2027-01-01 with Quest Browser 158. The test is on the branch `test/passthrough-to-vr` and can be repeated after a browser update.
- **No way was found to turn passthrough off** inside a running session, neither in the standard nor in Meta's documentation.
- **Not tried:** giving the dungeon its own page and moving there while immersed (`sessiongranted`). It is unknown whether that can go from passthrough to VR and what the player sees. Two pages are too risky for now.

## Reports and the baseline

Each run writes a readable `.perf.md` and a `.perf.json` with all readings to `recordings/`, which Git ignores. Read **What stands out** first. It lists failures, slower cases, cases whose worst second does not fit into a frame, and shaders or buffers that were created during play instead of while loading.

With `--save-baseline` the result also goes to `test/perf/baseline.json`. That needs committed code. Runs of a few cases update only those cases, so `new --save-baseline` completes it. Commit the file, which holds nothing about the device. Make a new baseline after a browser update or an intended change of quality.

GPU times come from the headset's own log, about one reading per second. A single long frame is invisible there. Look at **Missed per s** for those. The headset counts there how often it had to show a picture twice, and one long frame often costs several. **Late frames** and **Worst ms** are our own estimate from the time between two frames, which overlooks many. The `.perf.json` lists every late frame with the time our code took in it. At 90 Hz a frame has 11.1 ms, but the difference to the GPU time is not all free, because the headset also needs the GPU to correct each picture.

## After working on features

1. `npx vitest run test/perfCases.test.ts`. It names objects and mechanisms that have no case yet.
2. `npm run quest -- hand moment --desktop`. Check the pictures, and look for shaders or buffers that are created during play.
3. `npm run quest -- quick`. Read **What stands out**, and **Missed per s** of the `hand` cases. A hitch while touching something breaks the illusion more than a slightly lower frame rate.
4. `npm run quest -- new --save-baseline`, and commit the baseline.
5. Before a release also `expedition --live`, for hitches while walking, and `objects`.

## New objects and features

| You add | You do |
| --- | --- |
| Wall, floor or ceiling kit, or an item | Nothing. It gets a case from the registry |
| A new role for planned props, a kind of big object or a break effect | The code does not compile until [cases.ts](test/perf/cases.ts) has an entry for it |
| Another model | [perfCases.test.ts](test/perfCases.test.ts) fails until `MODEL_CASES` says where it is seen |
| A new kind of mechanism | The code does not compile until `HAND_CASES` in [cases.ts](test/perf/cases.ts) names its case and `STROKES` in [handwork.ts](test/perf/handwork.ts) says how a hand moves it. A test checks that the hand really completes it |
| Another effect that is expensive only while it happens | Add a heavy moment to [cases.ts](test/perf/cases.ts). `act` triggers things that no hand causes |

Check a new case on the computer before connecting the headset. `npm run quest -- moment --desktop` prints an address for a browser on this computer. It saves one picture per case to `recordings/perf_replays.png` and reports draws, triangles and late loading, but no GPU times.

The expedition is played by a script through the real game ([expedition.ts](test/perf/expedition.ts)). Its seed passes every kind of big object, which a test checks. The game loads while the lift is completely dark. Slow frames of that part count as `lift/in_the_dark` and do not matter to the player. For a recording of your own, use `npm run quest -- recorded/NAME.rec.json` ([how to record](TESTING.md#manual-spot-checks)).

## Find the cause of a slow case

1. Repeat only that case, such as `npm run quest -- wall/winch_gate --passes 3`.
2. **GPU time is up.** Compare draws and triangles with the baseline. If they are the same, look at shader cost, overlapping transparent surfaces and shadows. `--try shadow0,noRelief` plays the case again without shadows, and again without the stone's normal map. `tries` lists everything that can be taken out. Combine with `+`.
3. **Something loads during play.** Compare the `cacheKey` of the new entry in `renderer.info.programs` with the older ones to see which shader it is. Things outside the view are not drawn while loading, and the headset sees other things than the computer. Match [warmup](src/graphics/geometryWarmup.ts) to the real pass: output color space, tone mapping, lights, shadow type, instancing, transparency and shader cache keys. Use detached probes with the actual materials and buffers, and check that loading still fits the [descent budget](ARCHITECTURE.md#streaming--gpu-warmup). `test/gpuWarmup.html?full` checks the same on the computer.
4. **Single long frames.** Play the same case in a desktop browser with its profiler. For recordings, [replay.html](test/replay.html) shows the moment. In the bundled walk, frame 106 first showed prop highlights, frame 124 the lantern's brass and glass highlights, frame 262 a chain shadow, and frame 314 the buffers of a potion splash. Usual causes are work that can be split over several frames (`TileReconciler.stream`), sounds that create many voices at once (`AudioMixer.later`), and rays against drawn triangles instead of physics shapes.
5. **Still unclear.** Record a trace while the case runs, in a separate run, because tracing costs time itself.

```powershell
& 'C:\Program Files\Meta VR Developer Hub\resources\bin\metavr.exe' perf capture --mode xr --duration 5000 --app com.oculus.browser
```

With the Meta Horizon MCP server, Claude can record and read traces with `perf_trace_capture` and `perf_trace_query_sql`. This query finds the costly surfaces of the browser. Slices can overlap, so do not add them up.

```sql
SELECT g.name, count(*) AS slices, round(avg(g.dur)/1e6, 3) AS mean_ms,
       round(max(g.dur)/1e6, 3) AS max_ms
FROM gpu_slice g JOIN track t ON t.id = g.track_id
WHERE t.name LIKE 'Gpu (com.oculus.browser%' AND g.name LIKE 'surface#%' AND g.dur > 0
GROUP BY g.name ORDER BY slices DESC LIMIT 5
```

## If a run does not start

- **No page.** Put the headset on and look for a question from the browser or the boundary. Close old test tabs.
- **The session never delivers frames.** An earlier immersive session may still be open. Leave it in the headset and close its tab. Restart Quest Browser only if nobody has unsaved work in it.
- **Settings of an earlier run were never restored.** Connect the same headset and run `npm run quest -- restore`. Restarting the headset also clears the clock settings.

Never commit device IDs or local MCP settings.
