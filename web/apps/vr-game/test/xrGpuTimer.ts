import type { Sample } from "./xrMetrics.js";

interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** One asynchronous query at a time. Never block the XR callback waiting for a result. */
export class XrGpuTimer {
  private ext: TimerExtension | null;
  private pending?: { query: WebGLQuery; sample: Sample };
  private active = false;
  private issued = 0;
  private disjoint = 0;

  constructor(private gl: WebGL2RenderingContext, private stride: number) {
    this.ext = stride ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null;
  }

  poll() {
    const { gl, ext, pending } = this;
    if (!ext || !pending) return;
    if (!gl.getQueryParameter(pending.query, gl.QUERY_RESULT_AVAILABLE)) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      this.disjoint++;
    } else {
      const ns = gl.getQueryParameter(pending.query, gl.QUERY_RESULT);
      if (Number.isFinite(ns) && ns > 0) pending.sample.gpuMs = ns / 1e6;
    }
    gl.deleteQuery(pending.query);
    this.pending = undefined;
  }

  begin(sample: Sample) {
    const { gl, ext } = this;
    if (!ext || this.pending || (sample.frame - 1) % this.stride !== 0) return;
    const query = gl.createQuery();
    if (!query) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.pending = { query, sample };
    this.active = true;
    this.issued++;
  }

  end() {
    if (this.active) this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT);
    this.active = false;
  }

  report() {
    return { status: !this.stride ? "off" : this.ext ? "supported" : "unavailable",
      stride: this.stride, issued: this.issued, disjoint: this.disjoint };
  }

  dispose() {
    this.end();
    if (this.pending) this.gl.deleteQuery(this.pending.query);
    this.pending = undefined;
  }
}
