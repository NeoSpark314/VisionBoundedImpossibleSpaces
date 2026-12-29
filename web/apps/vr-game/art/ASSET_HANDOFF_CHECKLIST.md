# Reviewing the quarry

Run `npm run dev:game` in `web` and open [Generator Studio](http://localhost:5174/preview.html?mode=full&shot=winch). These links use the default development port.

| Inspect | What to check |
| --- | --- |
| [Mixed stone join](http://localhost:5174/preview.html?wall=irregular_stones&view=join&light=fog) | Join looks across two tiles. Check both lighting modes, sweep and jitter. Reject straight tile cuts through rocks, changed grain, bright backing or steps. On multi-tile kits Join inspects the first internal joint. |
| [Windlass room](http://localhost:5174/preview.html?mode=full&shot=winch) | Drag **Action** from closed to open. Check the grille, sockets, coins and moving shadows. |
| [Wall at hand distance](http://localhost:5174/preview.html?wall=winch_gate&span=3&view=left&light=studio) | Switch Left, Center and Right. Compare two and three tiles. Check measured inward projection at rest and recess in millimeters. |
| [Broken pocket](http://localhost:5174/preview.html?wall=fractured_cache&view=center&pose=1&light=fog) | Scrub both impacts. The back must remain solid at an oblique angle. |
| [Loose stone](http://localhost:5174/preview.html?wall=loose_stone&view=center&light=studio) | Verify the finger notch and the full pull. The studio hides the stone at handoff. |
| [Windlass in isolation](http://localhost:5174/preview.html?prop=wood_crank&scale=1&light=studio) | Compare the grip with the 8.5 cm palm and the footprint grid. Toggle sockets to inspect the pivot. |
| [Cutaways](http://localhost:5174/preview.html?mode=tiles&light=studio) | Vary seed and tile size. Check corners, open faces, plinths and ceiling returns. |

1. Begin at 50 cm. Repeat at 65, 80 and 100 cm. Use the same seed while comparing variants. Check **Normals**, **Sweep**, **Wire** and **Jitter**.
2. Check both the close view and the full composition. Studio lighting is for inspection. Use **Lantern + Fog** for cutoff checks. A full-room camera under fog can see very little by design.
3. In live play, test both directions of travel, pause, release, regrip and return visits. Verify that loot pays once and nothing opens a passage.
4. Run `python build.py check web` at the repository root. Check draw calls and triangles in the studio, then measure frame time on the target headset separately.

The catalog includes older experimental props and lobby tools. Only assets selected by the decoration, span and content planners belong to the live dungeon. A catalog entry alone does not imply a gameplay interaction.

## Compare rendering cost

1. Open the [50 cm mixed join](http://localhost:5174/preview.html?wall=irregular_stones&view=join&light=fog&shadow=1024). Keep the seed, panel count and camera fixed. Check the joint between wall kits with jitter and a sweeping lantern. Studio and Normals use inspection lighting. Selecting a lantern preset returns to lantern lighting.
2. In the dungeon open Pause with either left controller face button or **M** on desktop. Change one control at a time. Resume for several seconds, return to the same pose and pause again to read the last gameplay sample. Menu frames are excluded.
3. Take the full elevator ride, walk eight steps, then retrace the same route. Compare first arrival and return frame times. Repeat near the expanding frontier. Direct lab entry skips the ride and its preparation time.
4. Cycle **Performance** (off), **Balanced** (256), **Quality** (512) and **Ultra** (1024 pixels per cube face). Check moving chains, grazing light and contact shadows. Each lit shadow map needs six views. Strength controls attenuation at 60%, 78% or 100% without a second light. Start with Ultra on Quest 3.
5. Record frame interval, FPS, draws and submitted triangles. Counts include shadow passes, all visible studio panels or both XR eyes. GPU time is a separate periodic sample when the browser supports timer queries. Compare on the same device at the same refresh rate. Fewer draws alone do not establish a frame-time improvement.

The game and studio default to `?shadow=1024&strength=0.78` for the lantern. Use `shadow=0` to disable shadows, or `256` or `512` to reduce resolution.

## Check GPU uploads

With the Vite game server running, open the [WebGL2 warmup check](http://localhost:5174/test/gpuWarmup.html?full). It prepares the prop catalogue and nearby tiles, then renders a seeded route forward and back with 1024-pixel textures and shadows. A pass requires successful draws, zero WebGL or shader errors and zero additional WebGL buffer allocations via `bufferData` along the route. The check excludes hands, UI, frontier expansion and ordinary animation writes to existing buffers. Use the headset frame meter separately for timing.
