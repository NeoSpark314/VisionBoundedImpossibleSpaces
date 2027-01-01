# Vision-Bounded Impossible Spaces

**Final trailer · revision 2 · 2026**

4K master · 90 seconds · 3840 × 2160 · 60 fps · Rec. 709 · stereo 48 kHz

The picture for each version update is a separate small tool, described in [news](news/README.md).

Use `git log -1 --format=%H -- trailer/FINAL.sha256` to find the source revision for the current manifest. Preserve the original MP4 for distribution. A new render may differ at the pixel or byte level across GPUs, browser versions and encoders.

## Preserve and verify

[FINAL.sha256](FINAL.sha256) lists the master and six local media inputs relative to this directory. These files are ignored by Git. Back them up alongside the repository. Run from the repository root in PowerShell.

```powershell
Get-Content trailer/FINAL.sha256 | ForEach-Object {
    $expected, $file = $_ -split '  ', 2
    $path = Join-Path trailer $file
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256 -ErrorAction Stop).Hash -ne $expected) {
        throw "Checksum mismatch for $file"
    }
}
```

The v03 MP4 (`output/animatic/Vision-Bounded-Score-v03.mp4`) supplies the locked AAC stream. The stereo WAV (`output/animatic/Vision-Bounded-Score-v03.wav`) preserves the mix before AAC encoding. The mixer uses the gameplay cut (`output/animatic/Vision-Bounded-Gameplay.mp4`), prepared effects (`output/animatic/Gameplay-Effects.wav`) and original score (`music/score-v03.mp3`). The raw effects (`output/animatic/effects.wav`) precede the 16 dB gain applied for mixing.

## Reproduce the final cut

The `--animatic` option selects the complete 90-second edit. Use a separate checkout of the release source. Copy the local inputs into their listed paths. Run from the repository root on Windows with Python 3.11, Node, FFmpeg with libx264, and GPU-enabled Edge. The original render used an RTX 6000 Ada and FFmpeg 8.0. Allow at least 25 GB for the frame cache and encode.

```powershell
npm ci --prefix web
python -m trailer.examples
python -m trailer.verify
node web/node_modules/vite-node/vite-node.mjs --config trailer/vite.config.mjs trailer/verify.mjs
node web/node_modules/vite/bin/vite.js build --config trailer/vite.config.mjs
python trailer/capture.py --animatic --width 3840 --lights 96
python trailer/encode.py --animatic --width 3840 --stride 1 --locked-mix --name Vision-Bounded-Rebuild
```

The capture covers frames 0 through 5399. Resume with `--start` at the first missing frame. An optional `--end` is exclusive. Encode only after every PNG is present. For a music rebuild in the separate checkout, install NumPy and run `python -m trailer.mix`. This replaces the v03 WAV and MP4 in that checkout. The normal picture export simply copies the locked audio.

## Start another video from Git alone

Use the current checkout for new edits. Install dependencies, run the checks and build Vite as above. The geometry, choreography and procedural sound effects are all in Git. These commands produce a five-second test with sound and no external music.

```powershell
python trailer/capture.py --animatic --audio effects
python trailer/capture.py --animatic --width 960 --lights 16 --end 300
python trailer/encode.py --animatic --width 960 --stride 1 --end 300 --gain 16 --name New-Opening
```

Generate effects in a fresh checkout to avoid replacing the archived `effects.wav`. Browser audio rounding can differ by one PCM step. For a new edit, start with the cut map in `edit.js`, shot selection and text in `main.js`, and procedural cues in `sound.js`. For a different duration, also update the 90-second audio buffer, frame limits and timeline checks. Preview locally with `node web/node_modules/vite/bin/vite.js --config trailer/vite.config.mjs --port 5180` and open [the editorial cut](http://127.0.0.1:5180/?animatic=1).

## Research and replay

The rising route in `research.js` separates visits by order. Its counter measures the physical walk along the floor. The diagram in `branching.js` traces a gold route through successive forks on 5 × 3 physical tiles. Run `python -m trailer.examples` to validate the floor plan and regenerate its corridor data. The diagram adapts the length and bends of these corridors for readability. Height separates branches and has no physical scale. The counter advances when a full generation reaches its junctions. Eight choices give 256 routes. The unfinished tips draw on a verified ninth generation. The gold line matches the entrance of a separately labeled 6 × 6 room example.

The room model follows the incoming corridor around the turn. At the return tile (2, 0) stays open and (4, 0) stays closed, as checked against the engine in `verify.mjs`. The staged 120 Hz replay drives both hands and the breakable shelf urn. `performance.js` uses source time for grip and release. `edit.js` slows the drop to half speed and shortens the following pause. For the film, `gameplay.js` adds shadows from the shelf urn, reflected light and a lens shift that follows the fall. The lantern still drives the game's horizontal visibility limit.
