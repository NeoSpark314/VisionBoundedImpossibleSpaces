"""Mix the final score and procedural effects."""
from pathlib import Path
import subprocess

import numpy as np

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output" / "animatic"
RATE = 48000


def ffmpeg(*args):
    return subprocess.check_output(["ffmpeg", "-v", "error", "-y", *args])


def read(path):
    raw = ffmpeg("-i", path, "-ar", str(RATE), "-ac", "2", "-f", "f32le", "-")
    return np.frombuffer(raw, "<f4").reshape(-1, 2)


def mix():
    score = read(ROOT / "music" / "score-v03.mp3")
    effects = read(OUT / "Gameplay-Effects.wav")
    music = np.zeros_like(effects)

    def place(start, end, at, fade_in, fade_out):
        part = score[round(start * RATE):round(end * RATE)]
        offset = round(at * RATE)
        target = music[offset:offset + len(part)]
        t = np.arange(len(target)) / RATE
        fade = np.minimum(t / fade_in, (len(target) / RATE - t) / fade_out)
        target += part[:len(target)] * np.sin(np.clip(fade, 0, 1) * np.pi / 2)[:, None] ** 2

    def ride(track, points):
        times, db = zip(*points)
        gains = np.interp(np.arange(len(track)) / RATE, times, db)
        return track * (10 ** (gains / 20))[:, None]

    # Keep the performance continuous. Dip the strings around the break,
    # then bring the existing piano cadence up under the daylight cut.
    place(0, 90, 0, .005, 1.2)
    bed = ride(music, [(0,-5), (8,-6), (14,-5), (20,-6), (26,-4),
                       (33,-5), (36,-7), (40,-6), (46,-5), (50,-7),
                       (53,-6), (56,-9), (59,-9), (61,-6), (65,-5),
                       (69,-7), (71,-8), (73,-9), (75,-7), (77,-8),
                       (77.75,-13), (78.55,-31), (79.8,-30), (80.8,-12),
                       (82.5,-5), (84,-4), (85.4,-5), (87,-3), (90,-3)])
    fx = ride(effects, [(0,1), (12,0), (32,-1), (36,-2), (42,0), (58,1),
                        (62,1), (64.9,-2), (65.5,-2), (66,0), (77,0),
                        (78.6,-1), (79.6,-1), (81,0), (90,1)])
    # Set the repeating footfalls behind the piano and cello. Restore
    # the effects for the hidden change, contact with the urn and return.
    fx = ride(fx, [(0,0), (1.3,0), (1.8,-3), (4,-3), (5,0),
                   (14,0), (15,-3), (20,-3), (21,0), (22,0),
                   (23,-3), (33,-3), (33.7,0), (36.8,0), (37.5,-3),
                   (39,-3), (40,0), (64,0), (65.4,-3), (71.8,-3),
                   (72.6,0), (81,0), (82.4,-2), (83.5,0)])
    dest = OUT / "Vision-Bounded-Score-v03"
    subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ar",str(RATE),
                    "-ac","2","-i","-", "-af","volume=2.5dB,alimiter=limit=0.79:level=0:latency=1",
                    "-c:a","pcm_s24le",dest.with_suffix(".wav")],
                   input=(bed + fx).astype("<f4").tobytes(), check=True)
    ffmpeg("-i", OUT / "Vision-Bounded-Gameplay.mp4", "-i", dest.with_suffix(".wav"),
           "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac",
           "-b:a", "320k", "-movflags", "+faststart", dest.with_suffix(".mp4"))


if __name__ == "__main__":
    mix()
