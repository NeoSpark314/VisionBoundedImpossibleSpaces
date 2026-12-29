# Reviewing the quarry

Run `npm run dev:game` in `web` and choose the right viewer for the task:

### Visual Iteration Workflow (`lookdev.html` vs `preview.html`)

- **Use [Look-Dev Contact Sheet](http://localhost:5174/test/lookdev.html) for fast, low-token visual iteration and before/after comparisons.** One page load renders 6 fixed-camera captioned panels (`1800 × 920` PNG with `draws` & `tris` footers) and auto-saves to `recordings/` via `POST /__dev/recordings/sheet` so an agent can inspect 6 angles/variants with a single `read_file` call:
  - **Any single prop**: `test/lookdev.html?prop=<id>&auto=1` (e.g. `?prop=potion_vial` — front/rear/top studio, grazing lantern+fog, 25 cm close-up, and all seeded variants or tilted view).
  - **Any wall kit (single or multi-tile)**: `test/lookdev.html?wall=<id>&auto=1` (optional `&span=2|3` — 25 cm close-up, full elevation, left/right 45° grazing, exclusive-backing/open-pose/join check, and `100 cm` wide-tile check).
  - **Curated dungeon sheets**: `?mode=default` (masonry relief, deep alcoves, culvert water/drips), `?mode=ceilings` (all 4 ceiling kits + setup handles), `?mode=quarry` (wet gloss, tally milestones, quarry spans), `?mode=vista` (Sunken Quarry Cistern sectors, `abyss_grate`, `quarry_window`, corner `cliff_parapet`), `?mode=cableway` (3-act Quarry Cableway stations/ride, `balcony_door` closed/open, potion splat & slosh shaders). Pass `&name=before` / `&name=after` to save side-by-side sheets.
- **Use [Generator Studio](http://localhost:5174/preview.html?mode=full&shot=winch) for targeted interactive debugging**: orbiting freely, scrubbing mechanism **Action** sliders (`?pose=`), toggling **Normals / Wire / Sweep / Jitter / Volumes / Sockets**, and stepping across `50 / 65 / 80 / 100 cm` tile sizes.
- **Always finish with [WebGL2 warmup check](http://localhost:5174/test/gpuWarmup.html?full)** to verify zero WebGL/shader errors and zero unexpected buffer uploads along a live route.

| Inspect in Studio | What to check |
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
3. In live play, test both directions of travel, pause, release, regrip and return visits. Verify that loot pays once and that ordinary wall controls keep passages sealed (only explicitly passage-gated doors like `balcony_door` may open a traversable threshold).
4. Run `python build.py check web` at the repository root. Check draw calls and triangles in the studio, then measure frame time on the target headset separately.

The catalog includes older experimental props and lobby tools. Only assets selected by the decoration, span and content planners belong to the live dungeon. A catalog entry alone does not imply a gameplay interaction.

## Compare rendering cost

1. Open the [50 cm mixed join](http://localhost:5174/preview.html?wall=irregular_stones&view=join&light=fog&shadow=1024). Keep the seed, panel count and camera fixed. Check the joint between wall kits with jitter and a sweeping lantern. Studio and Normals use inspection lighting. Selecting a lantern preset returns to lantern lighting.
2. In the dungeon open Pause with either left controller face button or **M** on desktop. Change one control at a time. Resume for several seconds, return to the same pose and pause again to read the last gameplay sample. Menu frames are excluded.
3. Take the full elevator ride, walk eight steps, then retrace the same route. Compare first arrival and return frame times. Repeat near the expanding frontier. Direct lab entry skips the ride and its preparation time.
4. Cycle **Performance** (off), **Balanced** (256), **Quality** (512) and **Ultra** (1024 pixels per cube face). Check moving chains, grazing light and contact shadows. Each lit shadow map needs six views. Strength controls attenuation at 60%, 78% or 100% without a second light. Default is **Quality (512)** on Quest 3.
5. Record frame interval, FPS, draws and submitted triangles. Counts include shadow passes, all visible studio panels or both XR eyes. GPU time is a separate periodic sample when the browser supports timer queries. Compare on the same device at the same refresh rate. Fewer draws alone do not establish a frame-time improvement.

The game and studio default to `?shadow=512&strength=0.78` for the lantern. Use `shadow=0` to disable shadows, `256` for lower cost, or `1024` for Ultra comparison.

## Check GPU uploads

With the Vite game server running, open the [WebGL2 warmup check](http://localhost:5174/test/gpuWarmup.html?full). It prepares the prop catalogue and nearby tiles, then renders a seeded route forward and back with 1024-pixel textures and shadows. A pass requires successful draws, zero WebGL or shader errors and zero additional WebGL buffer allocations via `bufferData` along the route. The check excludes hands, UI, frontier expansion and ordinary animation writes to existing buffers. Use the headset frame meter separately for timing.

## Reference dimensions and lighting

Use 50 cm as the minimum and default. Keep the resting chest-height relief at or below 35 mm on that tile. A 105 mm blind recess can house a 93 mm crank grip. A pulled stone can travel with the hand. It must leave an opaque, closed back when removed.

On uninterrupted interior quarry walls, let chipped roots and mortar recede up to 48 mm behind the boundary. Keep the proudest stone within 22 mm of the passage side. Use the resulting 70 mm range for uneven crowns and deep joints. Taper the setback to zero before the tile cut so a shallow neighbor can share the same edge. Keep these crevices sealed and purely visual.

Classify a wall by the fitted physical grid each time it mounts. If any slice faces the perimeter or an excluded cell, use solid masonry or a continuous relief. Put blind shelves on interior faces only. The fitted grid cannot certify that the player's hand or controller has a clear path. Keep the pickup near the lip and allow aim-assisted collection from the passage. See the [Meta Quest activity space guidance](https://www.meta.com/quest/safety-center/).

At 50 cm the shuttered niche has a 220 mm opening and a 115 mm return. The item center sits about 52 mm inside. Make the back read deeper with dark returns and a broad shelf. Preserve the full collision wall, the closed back and the lantern cutoff. Give extra triangles to chips, rounded grips and iron collars before adding more objects.

Two or three connected wall slices can carry a larger composition. Each slice owns its geometry. A neighboring slice can disappear without taking a control or its state with it. Never cut a view through to another virtual visit.

The player lantern is the only light during dungeon exploration. No interior fixtures, flames, embers, glowing loot, baked light pools or emissive hints inside dungeon tiles (only the distant exterior Sunken Quarry Cistern diorama rendered beyond hardware stencil portals or during the open-air Quarry Cableway uses baked vertex-color cavern light). At 50 cm the horizontal fade starts at 18 cm and reaches black at 45 cm from the clamped lantern center. Default lantern shadows attenuate that same source. Use 78% strength to leave a little reflected-looking light in shadow. Review the asset under neutral light too, then check it again with **Lantern + Fog**.
