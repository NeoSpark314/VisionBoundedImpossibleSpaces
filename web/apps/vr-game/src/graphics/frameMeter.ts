import type * as THREE from "three";

/** Count complete frames, including shadow passes, every XR view and all studio
 * panels. Query GPU time asynchronously only where WebGL exposes timers. */
export class FrameMeter {
  private readonly gl: WebGL2RenderingContext;
  private readonly timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private query: WebGLQuery | null = null;
  private running = false;
  private gpuMs?: number;
  private start = 0;
  private previous = 0;
  private intervals: number[] = [];
  private frames = 0;
  private calls = 0;
  private triangles = 0;
  private skip = 5;
  text = "Sampling…";
  lastFrameMs = 0;
  lastDraws = 0;
  lastTris = 0;
  avgMs = 0;
  p95Ms = 0;
  lastGpuMs?: number;
  windowSeq = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.timer = this.gl.getExtension("EXT_disjoint_timer_query_webgl2");
    renderer.info.autoReset = false;
  }

  reset() {
    this.skip = 5;
    this.text = "Sampling…";
    this.gpuMs = undefined;
    this.lastFrameMs = 0;
    this.lastDraws = 0;
    this.lastTris = 0;
    this.avgMs = 0;
    this.p95Ms = 0;
    this.lastGpuMs = undefined;
    if (this.query) this.gl.deleteQuery(this.query);
    this.query = null;
  }

  begin() {
    this.renderer.info.reset();
    const { gl, timer } = this;
    if (!timer || this.skip) return;
    if (this.query && gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        this.gpuMs = gl.getQueryParameter(this.query, gl.QUERY_RESULT) / 1e6;
      } else this.gpuMs = undefined;
      gl.deleteQuery(this.query);
      this.query = null;
    }
    if (!this.query && this.frames % 10 === 0) {
      this.query = gl.createQuery();
      if (this.query) {
        gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query);
        this.running = true;
      }
    }
  }

  end(now: number) {
    if (this.running) {
      this.gl.endQuery(this.timer!.TIME_ELAPSED_EXT);
      this.running = false;
    }
    if (this.skip) {
      this.skip--;
      this.previous = this.start = now;
      this.intervals.length = 0;
      this.frames = this.calls = this.triangles = 0;
      return;
    }
    const frameMs = now - this.previous;
    this.lastFrameMs = frameMs;
    this.lastDraws = this.renderer.info.render.calls;
    this.lastTris = this.renderer.info.render.triangles;
    this.intervals.push(frameMs);
    this.previous = now;
    this.frames++;
    this.calls += this.lastDraws;
    this.triangles += this.lastTris;
    const elapsed = now - this.start;
    if (elapsed < 750) return;
    const ms = elapsed / this.frames;
    this.intervals.sort((a,b) => a-b);
    const p95 = this.intervals[Math.ceil(this.frames*.95)-1]!;
    this.intervals.length = 0;
    this.avgMs = ms;
    this.p95Ms = p95;
    this.lastGpuMs = this.gpuMs;
    this.windowSeq++;
    const gpu = this.gpuMs === undefined ? "" : ` · GPU ${this.gpuMs.toFixed(1)} ms`;
    this.text = `${Math.round(1000 / ms)} fps · ${ms.toFixed(1)} ms · p95 ${p95.toFixed(1)}${gpu} · ${Math.round(this.calls / this.frames)} draws · ${(this.triangles / this.frames / 1000).toFixed(1)}k tris`;
    this.frames = this.calls = this.triangles = 0;
    this.start = now;
  }
}
