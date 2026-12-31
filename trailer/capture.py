"""Offline export from the built screening room. Only bind the static server to loopback."""
import argparse
import http.server
from pathlib import Path
import subprocess
import tempfile
import time

root = Path(__file__).parent / "output"
parser = argparse.ArgumentParser()
parser.add_argument("--start", type=int, default=0)
parser.add_argument("--end", type=int, default=5400, help="Exclusive frame")
parser.add_argument("--width", type=int, default=960, choices=[640, 960, 1280, 1920, 3840])
parser.add_argument("--sheet", action="store_true")
parser.add_argument("--animatic", action="store_true", help="Render the 90-second editorial cut")
parser.add_argument("--lights", type=int, default=32, choices=[4,8,16,32,48,64,96,128,192,256])
parser.add_argument("--still", choices=["room","portrait","lineup","detail","high","title","step"])
parser.add_argument("--actor", choices=["stride","arc","float"], default="arc")
parser.add_argument("--samples", type=int, default=128)
parser.add_argument("--audio", choices=["guide","effects"])
parser.add_argument("--stride", type=int, default=1, choices=[1, 2, 4])
parser.add_argument("--browser", default=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
args = parser.parse_args()
assert 0 <= args.start < args.end <= 5400
if args.still == "step" and args.actor != "arc":
    parser.error("The walking pose uses the selected Arc rig.")
if args.still and (args.sheet or args.audio or not 1 <= args.samples <= 1024):
    parser.error("Stills require 1–1024 samples and a separate capture.")
assert (root / "dist/index.html").exists(), "Build the screening room first"
dest = root / (str(args.width) if args.stride == 1 else f"{args.width}-{60//args.stride}fps")
if args.animatic:
    if args.still or args.audio=="guide":
        parser.error("Use --animatic alone or with --audio effects.")
    dest = root / "animatic" / dest.name
if args.still:
    dest = root / "stills"
dest.mkdir(exist_ok=True,parents=True)
if args.animatic and args.start % args.stride:
    parser.error("Choose an edit frame aligned to the capture stride.")
first = args.start // args.stride if args.animatic else args.start
frame = first
done = False
error = None
connected = False

class Sink(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def handle(self):
        try:
            super().handle()
        except ConnectionResetError:
            # Edge closes idle keep-alive sockets when its temporary profile exits.
            if not done:
                raise
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(root / "dist"), **kw)

    def log_message(self, *_):
        pass

    def do_POST(self):
        global frame, done, error, connected
        if self.headers.get("Origin") != origin:
            return self.send_error(403)
        if self.path == "/renderer":
            connected = True
            print(self.rfile.read(min(1024, int(self.headers["Content-Length"]))).decode(), flush=True)
        elif self.path == "/done":
            done = True
        elif self.path == "/error":
            error = self.rfile.read(int(self.headers["Content-Length"])).decode()
        elif self.path == "/frame":
            size = int(self.headers["Content-Length"])
            data = self.rfile.read(size)
            if len(data) != size:
                return
            index = first + int(self.headers.get("X-Frame-Index", "0"))
            if index == frame - 1 and index >= first:
                self.send_response(204)
                self.end_headers()
                return
            if index != frame or frame >= args.end:
                return self.send_error(409)
            if not data.startswith(b"RIFF" if args.audio else b"\x89PNG"):
                return self.send_error(400)
            target = dest / ("review.png" if args.sheet else f"{frame:05}.png")
            if args.audio:
                target = dest.parent / (args.audio+".wav")
            elif args.still:
                target = dest / f"{args.still}-{args.actor}-{args.width}.png"
            partial = target.with_suffix(target.suffix + ".part")
            partial.write_bytes(data)
            partial.replace(target)
            if frame % 60 == 0:
                print(target, flush=True)
            frame += 1
        else:
            return self.send_error(404)
        self.send_response(204)
        self.end_headers()

with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Sink) as server, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    origin = f"http://127.0.0.1:{server.server_port}"
    mode = args.audio or ("sheet" if args.sheet else "frames")
    url = f"{origin}/?batch={mode}&width={args.width}&start={args.start}&end={args.end}&stride={args.stride}"
    if args.still:
        url += f"&still={args.still}&actor={args.actor}&samples={args.samples}"
    url += f"&lights={args.lights}"
    if args.animatic:
        url += "&animatic=1"
    server.timeout = 1
    process = subprocess.Popen([args.browser, "--headless", "--enable-gpu", "--use-angle=d3d11",
                                "--no-first-run", "--disable-background-networking",
                                "--user-data-dir="+profile, url], stderr=(dest/"browser.log").open("w"))
    try:
        last, since = frame, time.monotonic()
        while not done and not error and process.poll() is None:
            server.handle_request()
            if frame != last:
                last, since = frame, time.monotonic()
            if not connected and time.monotonic()-since > 30:
                raise TimeoutError("Renderer did not connect in 30s. Check browser.log")
            if time.monotonic()-since > 110:
                raise TimeoutError("No frame in 110s. Check browser.log")
        expected = 1 if args.sheet or args.audio or args.still else len(range(args.start,args.end,args.stride))
        if error or not done or frame != first+expected:
            raise RuntimeError(error or "Incomplete capture. Check browser.log")
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait()
