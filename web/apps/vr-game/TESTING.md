# VR game verification

Run `python build.py check web` from the repository root for consistency checks, workspace typechecking, tests and production builds. Use `npm test` from this app for the game suite. Start the development server from `web/` with `npm run dev:game`.

| Change | Automated checks | Manual check |
| --- | --- | --- |
| New kit or material | [Generator contracts](test/generators.test.ts) and [corner and streaming checks](test/playtest.test.ts) | [Art checklist](art/ASSET_HANDOFF_CHECKLIST.md) |
| Toy or debris | [Template ownership, bounds and warmup](test/propWarmup.test.ts) and [physical handling](test/physicalHandling.test.ts) | Spawn in the [open lab](http://localhost:5174/?lab=open&skip=1) and test near walls |
| Wall control | [Interaction and lifecycle tests](test/interactions.test.ts) | [Shelf lab](http://localhost:5174/?lab=1&skip=1) and [headset checklist](art/INTERACTIVE_WORLD_PLAN.md) |
| Presentation | [Layout](test/lobbyLayout.test.ts), [audio](test/audio.test.ts) and [hand tracking](test/jointHand.test.ts) | Check compact and wide lifts, pause and [sound workshop](http://localhost:5174/test/audio.html) |
| Frame cost | [Quality settings](test/renderQuality.test.ts) | [Full WebGL upload check](http://localhost:5174/test/gpuWarmup.html?full) and headset frame timing |
| Dependencies | [Import boundaries](test/architecture.test.ts) | Verify the game and studio separately |

## Trace seal regression

Run `npm test -- test/interactions.test.ts -t traces` in the game folder. This drives a rotated wall with recorded-style fingertip, controller and desktop poses. Check the [studio pose slider](http://localhost:5174/preview.html?mode=walls&wall=trace_gauge&pose=.7) in both directions. Add `&volumes=1` for mint touch boxes and orange obstruction boxes. Disable overlays before measuring cost.

In the room, bring the lantern close, trace the M from the brass stud and lift midway. Check that the sound ends and the path clears. Finish it, walk away, return and reset the room. Test both hands, tracking loss and pause. The [headset checklist](art/INTERACTIVE_WORLD_PLAN.md) covers the other stations.

The upload check counts WebGL buffer allocations along a prewarmed route. It does not measure motion comfort, controller clearance, shader compilation, physics costs or headset frame timing.
