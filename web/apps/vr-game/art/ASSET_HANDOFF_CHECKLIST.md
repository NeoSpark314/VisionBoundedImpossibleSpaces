# Reviewing the Quarry — Visual & Perf Checklist

Run `npm run dev:game` in `web/` and pick the right viewer.

## Token-Efficient Visual Iteration (`lookdev.html` vs `preview.html`)

**Why `lookdev.html` first:** Single-frame interactive screenshots burn tokens and miss lighting/transition bugs. [test/lookdev.html](../test/lookdev.html) renders a fixed-camera **multi-panel contact sheet** (`~1800 × 920–960` PNG with `draws` & `tris` footers) in one load and auto-saves to `recordings/<name>.png` via `POST /__dev/recordings/sheet` — letting an agent inspect 6–12 angles, variants, or keyframes in **one `read_file` call** alongside reference images (`art/concepts/`).

**Sheet patterns** *(inspect `test/lookdev.html` for current `?mode=` presets)*:
- **Single-asset sweep**: `?prop=<id>&auto=1` or `?wall=<id>&auto=1` (`&span=2|3`) renders 6 standardized panels (studio elevations, grazing lantern + fog, 25 cm close-up, variants/poses, wide tile).
- **Curated & custom modes (`?mode=<name>&auto=1&name=<slug>`)**: Flexible `COLS × ROWS` grids inside the same `~1800×960` budget — **`3×2` (6 panels)** for hero angles, material sweeps, or 3rd-person cutaways; **`4×3` (12 panels)** for chronological first-person **sequence filmstrips** of animations, doors, or lifts. For broad reference-image art passes, add/adapt a `?mode=` sheet instead of ad-hoc screenshots.
- **Before / after**: Save `&name=<topic>_before` and `&name=<topic>_after`, then read reference art + sheets together.

**Capture rules:**
1. **Live-pipeline fidelity**: Gameplay/transition sheets must render real assembled tiles, dungeon lantern + horizontal fog (`FOG_NEAR_RATIO`/`FOG_FAR_RATIO`), and real runtime animation/fade states—never fake studio fill or hardcoded visibility.
2. **Local HTTPS vs. plain HTTP**: If `dev.bat` runs self-signed HTTPS on `https://localhost:5174/`, built-in browsers reject the cert (`ERR_CERT_AUTHORITY_INVALID`). Spin up a temporary plain-HTTP Vite server (`npm --prefix web --workspace @vision-spaces/vr-game exec -- vite --port 5175`), capture via `http://localhost:5175/test/lookdev.html?...`, and stop it afterward.
3. **Pair with automated geometry guards**: Back visual fixes with `test/coplanarCheck.ts` (Z-fighting) and 3D clearance/raycast assertions, then run [test/gpuWarmup.html?full](http://localhost:5174/test/gpuWarmup.html?full) (requires 0 WebGL/shader errors and 0 extra `bufferData` uploads along a prewarmed route).
4. **Interactive debugging**: Use [preview.html](http://localhost:5174/preview.html?mode=full&shot=winch) for free orbit, **Action** pose scrubbing (`?pose=`), **Normals / Wire / Sweep / Jitter / Volumes / Sockets**, and `50 / 65 / 80 / 100 cm` tile stepping.

## Studio Spot-Checks

- Test `50 -> 65 -> 80 -> 100 cm` with fixed seed under both **Studio** and **Lantern + Fog** (`?light=fog`, `?view=join` for mixed/multi-tile seams, `?view=left|center|right`, `?pose=0..1`).
- Reject straight tile cuts through stones, mismatched grain across seams, bright crevices, coplanar Z-fighting, or open recess backs at oblique angles.
- In live play, verify both travel directions, pause, regrip, single-pay loot, and that only passage-gated doors (`balcony_door`) open traversable thresholds. Finish with `python build.py check web`.

## Compare Rendering Cost

1. Use [50 cm mixed join](http://localhost:5174/preview.html?wall=irregular_stones&view=join&light=fog&shadow=1024) for fixed-camera comparisons; default lantern shadows are `?shadow=512&strength=0.78` (Quality on Quest 3).
2. In-game, open Pause (`M` / left face button), change one setting, resume for several seconds at the same pose, and re-pause to read the gameplay frame sample (menu frames excluded).
3. Cycle **Performance** (`0`), **Balanced** (`256`), **Quality** (`512`), **Ultra** (`1024`) and compare first-arrival vs. backtrack vs. frontier-expansion frame times on the target headset.

## Reference Dimensions and Lighting

See [PROCEDURAL_GENERATOR_GUIDE.md](PROCEDURAL_GENERATOR_GUIDE.md#3-geometric-contracts) for full generator bounds. Quick numbers at `50 cm` default tile:
- **Chest relief**: `<= 35 mm` (`0.07 * tileSize`). **Tapered quarry setback**: up to `48 mm` behind wall plane (`22 mm` proud stone = `70 mm` relief, tapered to 0 at tile cuts).
- **Blind alcoves**: interior-backed faces only (`recessHalfWidthRatio + recessDepthRatio <= 0.46`, or up to `0.29 / 0.42` when `backingClearance === "exclusive"`). E.g. shuttered niche = `220 mm` wide × `115 mm` deep, item center `52 mm` inside.
- **Lantern & fog**: Handheld lantern is the sole dungeon light (no emissive or interior fixtures; only distant Sunken Quarry Cistern vistas use baked chasm light). Horizontal fog starts at `18 cm` and hits pure black at `45 cm` (`0.90 * tileSize`) from clamped lantern center; shadows attenuate at `78%` strength.
