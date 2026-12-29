import type { SpaceSession } from "@vision-spaces/engine";
import { PROJECT_LINKS } from "./config.js";

export interface EmbedHostCallbacks {
  readonly onCameraPose?: (angleDeg: number, nodeId: number) => void;
  readonly onError?: (message: string) => void;
}

interface PendingStep {
  readonly nodeId: number;
  readonly timelineIdx: number;
  readonly playing: boolean;
  readonly stepDurationMs: number;
}

/**
 * Lightweight iframe + typed `postMessage` host connecting the landing page or
 * 2D Interactive Explorer to `vr-game`'s Rapier-free `embed.html` 3D walk preview.
 */
export class EmbedPreviewHost {
  private readonly iframe: HTMLIFrameElement;
  private readonly statusOverlay: HTMLDivElement;
  private readonly observer: IntersectionObserver | null;
  private readonly callbacks: EmbedHostCallbacks;

  private ready = false;
  private visible = true;
  private pendingSession: unknown = null;
  private pendingStep: PendingStep | null = null;
  private fallbackTimer: number | null = null;
  private disposed = false;

  constructor(private readonly container: HTMLElement, callbacks: EmbedHostCallbacks = {}) {
    this.callbacks = callbacks;
    this.container.classList.add("embed-3d-host");
    this.container.innerHTML = "";

    this.iframe = document.createElement("iframe");
    this.iframe.className = "embed-3d-frame";
    this.iframe.src = `${PROJECT_LINKS.game}embed.html`;
    this.iframe.title = "First-Person 3D Impossible Space Preview";
    this.iframe.setAttribute("allow", "fullscreen");

    this.statusOverlay = document.createElement("div");
    this.statusOverlay.className = "embed-3d-status";
    this.statusOverlay.textContent = "Loading 3D preview…";

    this.container.appendChild(this.iframe);
    this.container.appendChild(this.statusOverlay);

    window.addEventListener("message", this.onMessage);

    if (typeof IntersectionObserver !== "undefined") {
      this.observer = new IntersectionObserver(
        (entries) => {
          const isVis = entries.some((e) => e.isIntersecting);
          if (isVis !== this.visible) {
            this.visible = isVis;
            this.post({ type: "set_visible", visible: isVis });
          }
        },
        { threshold: 0.05 }
      );
      this.observer.observe(this.container);
    } else {
      this.observer = null;
    }

    // Graceful notice if dev game server (:5174) is not running or WebGL fails silently
    this.fallbackTimer = window.setTimeout(() => {
      if (!this.ready && !this.disposed) {
        this.statusOverlay.textContent = import.meta.env.DEV
          ? "3D preview offline — run npm run dev:all"
          : "3D preview unavailable in this browser";
      }
    }, 6500);
  }

  syncSession(session: SpaceSession, seed: number): void {
    const snapshot = {
      playArea: session.playArea,
      nodes: session.getNodes(),
      edges: session.getEdges(),
      rooms: session.getRooms(),
      timeline: session.getTimeline(),
      seed,
      tileSize: 0.5,
    };
    this.pendingSession = snapshot;
    if (this.ready) {
      this.post({ type: "load_session", snapshot });
    }
  }

  syncStep(
    nodeId: number,
    timelineIdx: number,
    playing: boolean,
    stepDurationMs: number
  ): void {
    this.pendingStep = { nodeId, timelineIdx, playing, stepDurationMs };
    if (this.ready) {
      this.post({
        type: "set_step",
        nodeId,
        timelineIdx,
        playing,
        stepDurationMs,
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    window.removeEventListener("message", this.onMessage);
    this.observer?.disconnect();
    this.container.innerHTML = "";
  }

  private post(msg: Record<string, unknown>): void {
    if (this.disposed) return;
    this.iframe.contentWindow?.postMessage(msg, "*");
  }

  private readonly onMessage = (event: MessageEvent): void => {
    if (this.disposed || event.source !== this.iframe.contentWindow) return;
    const data = event.data as {
      type?: string;
      angleDeg?: number;
      nodeId?: number;
      message?: string;
    } | null;
    if (!data || typeof data !== "object") return;

    if (data.type === "embed_ready") {
      this.ready = true;
      if (this.fallbackTimer !== null) {
        window.clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      this.statusOverlay.classList.add("hidden");
      this.post({ type: "set_visible", visible: this.visible });
      if (this.pendingSession) {
        this.post({ type: "load_session", snapshot: this.pendingSession });
      }
      if (this.pendingStep) {
        this.post({ type: "set_step", ...this.pendingStep });
      }
    } else if (data.type === "embed_error") {
      this.statusOverlay.classList.remove("hidden");
      this.statusOverlay.textContent = "WebGL 3D preview unavailable";
      this.callbacks.onError?.(data.message ?? "WebGL error");
    } else if (
      data.type === "camera_pose" &&
      typeof data.angleDeg === "number" &&
      typeof data.nodeId === "number"
    ) {
      this.callbacks.onCameraPose?.(data.angleDeg, data.nodeId);
    }
  };
}
