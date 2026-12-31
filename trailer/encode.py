"""Encode a preview or a selected range from the 60 fps timeline."""
import argparse
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument("--width", type=int, default=960)
parser.add_argument("--stride", type=int, choices=[1, 2, 4], default=2)
parser.add_argument("--start", type=int, default=0)
parser.add_argument("--end", type=int, default=5400)
parser.add_argument("--name", default="Return-review")
parser.add_argument("--animatic",action="store_true")
parser.add_argument("--locked-mix", action="store_true", help="Copy the approved v03 audio into a full editorial cut")
parser.add_argument("--audio", default="guide.wav", help="WAV filename under output/")
parser.add_argument("--gain", type=float, default=10, help="Gain in dB for the guide track")
args = parser.parse_args()
if args.locked_mix and (not args.animatic or args.start != 0 or args.end != 5400):
    parser.error("The locked mix requires a full 90-second --animatic cut.")
if not 0 <= args.start < args.end <= 5400 or (args.end-args.start) % args.stride:
    parser.error("Provide a whole number of frames within the cut.")
root = Path(__file__).parent / "output"
if args.animatic:
    root = root / "animatic"
    args.audio = "effects.wav"
fps = 60 // args.stride
folder = root / (str(args.width) if args.stride == 1 else f"{args.width}-{fps}fps")
count = (args.end-args.start)//args.stride
first = args.start // args.stride if args.animatic else args.start
target = root / (args.name + ".mp4")
release = Path(__file__).parent / "output" / "animatic" / "Vision-Bounded-Impossible-Spaces-2026-4K60-r2.mp4"
if release.exists() and target.exists() and release.samefile(target):
    parser.error("Revision 2 is locked. Choose a different --name for the new render.")
for index in range(first, first+count):
    if not (folder / f"{index:05}.png").is_file():
        raise FileNotFoundError(f"Missing frame {index} in {folder}")
audio = root / args.audio
audio_options = ["-af", f"volume={args.gain}dB", "-c:a", "aac", "-b:a", "192k"]
if args.locked_mix:
    audio = root / "Vision-Bounded-Score-v03.mp4"
    audio_options = ["-c:a", "copy"]
subprocess.run([
    "ffmpeg", "-v", "error", "-y", "-framerate", str(fps), "-start_number", str(first),
    "-i", str(folder / "%05d.png"), "-ss", str(args.start/60), "-i", str(audio),
    "-map", "0:v:0", "-map", "1:a:0",
    "-t", str(count/fps), "-c:v", "libx264", "-preset", "fast", "-crf", "16",
    "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-pix_fmt", "yuv420p",
    "-color_primaries:v", "bt709", "-color_trc:v", "bt709", "-colorspace:v", "bt709",
    "-x264-params", "colorprim=bt709:transfer=bt709:colormatrix=bt709",
    *audio_options,
    "-movflags", "+faststart", str(target)
], check=True)
print(target)
