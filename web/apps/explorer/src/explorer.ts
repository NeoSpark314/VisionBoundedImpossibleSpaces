import {
  EXPLORER_PRESETS,
  SpaceSession,
  makeRectMask,
  tileKey,
  type RoomSize,
  type Tile,
} from "@vision-spaces/engine";
import { EmbedPreviewHost } from "./embedBridge.js";
import {
  renderGodViewSvg,
  renderPlayerViewSvg,
  renderVirtualMapSvg,
  renderWindingSparklineSvg,
  updateSvgViewCones,
} from "./renderSvg.js";

export interface ExplorerState {
  presetId: string;
  width: number;
  height: number;
  blocked: Tile[];
  maxWinding: number | null;
  straightness: number;
  revisitAvoidance: number;
  seed: number;
  startRoomSize: "none" | "2x2" | "3x3";
  showOverlap: boolean;
  editObstacles: boolean;
  show3dPreview: boolean;
}

function parseRoomSize(s: "2x2" | "3x3"): RoomSize {
  return s === "3x3" ? { width: 3, height: 3 } : { width: 2, height: 2 };
}

export function mountExplorer(
  container: HTMLElement,
  initialPresetId = "g5-floorplan"
): () => void {
  const state: ExplorerState = {
    presetId: initialPresetId,
    width: 5,
    height: 5,
    blocked: [],
    maxWinding: 4,
    straightness: 0.2,
    revisitAvoidance: 12,
    seed: 7,
    startRoomSize: "2x2",
    showOverlap: true,
    editObstacles: false,
    show3dPreview: false,
  };

  let session: SpaceSession = buildFromPresetOrCustom();
  let timelineIdx = 0;
  let activeNodeId = session.getTimeline()[0] ?? 0;
  let prevActiveNodeId: number | null = null;
  let onBackbone = true;
  let timer: number | null = null;
  let statusMsg = "Click adjacent blue dots in Player View or use Arrow/WASD keys to walk & backtrack.";
  let embed3d: EmbedPreviewHost | null = null;
  let lastSyncedGraphVersion = -1;
  let viewAngleDeg: number | null = null;
  const PLAY_STEP_MS = 560;

  function buildFromPresetOrCustom(): SpaceSession {
    if (state.presetId !== "custom") {
      const preset = EXPLORER_PRESETS.find((p) => p.id === state.presetId);
      if (preset) {
        const s = preset.build(state.seed);
        state.width = s.playArea.width;
        state.height = s.playArea.height;
        state.blocked = [...s.playArea.blocked];
        state.maxWinding = s.capabilities.boundedWindingSccSize !== null ? 4 : null;
        const startRoom = s.getRooms().find((r) => r.role === "start");
        state.startRoomSize = startRoom
          ? startRoom.width === 3 && startRoom.height === 3
            ? "3x3"
            : "2x2"
          : "none";
        return s;
      }
    }
    const s = new SpaceSession({
      playArea: makeRectMask(state.width, state.height, state.blocked),
      maxWinding: state.maxWinding,
      straightness: state.straightness,
      revisitAvoidance: state.revisitAvoidance,
      seed: state.seed,
    });
    if (state.startRoomSize !== "none") {
      const ok = s.startInRoom(parseRoomSize(state.startRoomSize));
      if (!ok) s.startCorridor();
    } else {
      s.startCorridor();
    }
    s.advanceFrontier(24);
    return s;
  }

  container.innerHTML = `
    <div class="explorer-shell">
      <div class="explorer-main">
        <div class="explorer-header">
          <div style="display:flex; align-items:baseline; gap:12px; flex-wrap:wrap;">
            <h1>2D Interactive Explorer</h1>
            <span class="explorer-sub" id="exp-preset-desc"></span>
          </div>
          <button class="btn btn-sm btn-subtle" id="btn-toggle-3d">Show 3D View</button>
        </div>

        <div class="canvas-grid" id="exp-canvas-grid">
          <div class="svg-panel">
            <div class="svg-panel-title">
              <span>1. Player View <span class="mono">V<sub>□</sub>(v<sub>t</sub>)</span></span>
              <span class="svg-panel-hint">Click adjacent floor to walk</span>
            </div>
            <div class="svg-stage" id="panel-player"></div>
          </div>

          <div class="svg-panel">
            <div class="svg-panel-title">
              <span>2. Physical Room <span class="mono" id="god-grid-label">G<sub>5</sub></span></span>
              <span class="svg-panel-hint" id="god-hint">God view + flips</span>
            </div>
            <div class="svg-stage" id="panel-god"></div>
          </div>

          <div class="svg-panel">
            <div class="svg-panel-title">
              <span>3. Unfolded Virtual Map</span>
              <span class="svg-panel-hint">Click tile to inspect</span>
            </div>
            <div class="svg-stage" id="panel-virtual"></div>
          </div>

          <div class="svg-panel panel-3d-wrap" id="panel-3d-wrap" hidden>
            <div class="svg-panel-title">
              <span>4. First-Person 3D</span>
              <span class="svg-panel-hint">Drag to look</span>
            </div>
            <div class="embed-3d-stage" id="panel-3d"></div>
          </div>
        </div>

        <div class="legend-strip">
          <span class="legend-item"><span class="swatch" style="background:#ffffff"></span> Floor</span>
          <span class="legend-item"><span class="swatch" style="background:#8c8c8c"></span> Wall</span>
          <span class="legend-item"><span class="swatch" style="background:#dcdcdc"></span> Fog (out of view)</span>
          <span class="legend-item"><span class="swatch" style="background:#eef3fb; border-color:#1e40af; border-width:1.6px"></span> Rigid Room</span>
          <span class="legend-item"><span class="swatch" style="background:#fff8f0; border-color:#c26200; border-width:1.6px"></span> Dead-End Spur</span>
          <span class="legend-item"><span class="swatch" style="background:#ffffff; border-color:#c26200; border-style:dashed; border-width:1.6px"></span> Δ Out-of-view flip</span>
          <span class="legend-item"><span class="swatch" style="background:#ffffff; border-color:#0f766e; border-style:dashed"></span> V<sub>t</sub> ∩ V<sub>t+1</sub> overlap</span>
        </div>

        <div class="playback-bar">
          <button class="btn btn-sm" id="btn-prev" title="Previous step ([)">← Prev</button>
          <button class="btn btn-sm btn-primary" id="btn-play" title="Play / Pause (Space)">Play</button>
          <button class="btn btn-sm" id="btn-next" title="Next step (])">Next →</button>
          <input type="range" id="timeline-slider" min="0" max="1" value="0" />
          <span class="mono" style="font-size:12px; min-width:86px; text-align:right;" id="step-readout">t = 0 / 0</span>
        </div>

        <div class="telemetry-strip">
          <div class="metric-cell">
            <span class="metric-label">Virtual Nodes</span>
            <span class="metric-value" id="m-nodes">0</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Winding W(t)</span>
            <span class="metric-value" id="m-winding">0</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Min Revisit Gap</span>
            <span class="metric-value" id="m-revisit">—</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Wall Flips</span>
            <span class="metric-value" id="m-flips">0</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Exact Verifier</span>
            <span class="metric-value" id="m-valid">✓ Valid</span>
          </div>
        </div>

        <div class="sparkline-row">
          <div>
            <div class="metric-label">Cumulative Winding Trajectory W(0…t)</div>
            <div style="font-size:12px; color:var(--ink-muted);" id="winding-cap-note"></div>
          </div>
          <div id="winding-sparkline"></div>
        </div>

        <div class="status-note" id="status-note"></div>
      </div>

      <aside class="sidebar">
        <div class="ctrl-group">
          <h3>Presets &amp; Mode</h3>
          <div class="ctrl-row">
            <select id="sel-preset">
              ${EXPLORER_PRESETS.map((p) => `<option value="${p.id}">${p.label}</option>`).join("")}
              <option value="custom">Custom Play Area &amp; Parameters</option>
            </select>
          </div>
          <div class="ctrl-inline">
            <button class="btn btn-sm" id="btn-regen">Regenerate</button>
            <button class="btn btn-sm btn-subtle" id="btn-new-seed">New Seed</button>
          </div>
        </div>

        <div class="ctrl-group">
          <h3>Play Area &amp; Policy</h3>
          <div class="ctrl-inline ctrl-row">
            <div>
              <div class="ctrl-label"><span>Width N</span><span class="mono" id="val-w">5</span></div>
              <input type="range" id="rng-w" min="3" max="10" value="5" />
            </div>
            <div>
              <div class="ctrl-label"><span>Height M</span><span class="mono" id="val-h">5</span></div>
              <input type="range" id="rng-h" min="3" max="10" value="5" />
            </div>
          </div>

          <div class="ctrl-row">
            <div class="ctrl-label"><span>Winding Cap W<sub>max</sub></span></div>
            <select id="sel-wmax">
              <option value="none">Unbounded (Off)</option>
              <option value="2">±2 (±180° — minimal)</option>
              <option value="4" selected>±4 (±360° — cable-safe)</option>
              <option value="8">±8 (±720°)</option>
            </select>
          </div>

          <div class="ctrl-row">
            <div class="ctrl-label"><span>Straightness Tilt β</span><span class="mono" id="val-beta">0.20</span></div>
            <input type="range" id="rng-beta" min="-1.0" max="1.5" step="0.1" value="0.2" />
          </div>

          <div class="ctrl-row">
            <div class="ctrl-label"><span>Revisit Repulsion α</span><span class="mono" id="val-alpha">12</span></div>
            <input type="range" id="rng-alpha" min="0" max="40" step="2" value="12" />
          </div>

          <div class="ctrl-row">
            <div class="ctrl-label"><span>Start Chamber</span></div>
            <select id="sel-start-room">
              <option value="none">Corridor Only</option>
              <option value="2x2" selected>1-Exit 2×2 Start Room</option>
              <option value="3x3">1-Exit 3×3 Start Room</option>
            </select>
          </div>

          <label class="ctrl-check">
            <input type="checkbox" id="chk-overlap" checked />
            Show step overlap V<sub>t</sub> ∩ V<sub>t+1</sub>
          </label>
          <label class="ctrl-check">
            <input type="checkbox" id="chk-obstacles" />
            Edit obstacles (click tiles in Physical Room)
          </label>
          <label class="ctrl-check">
            <input type="checkbox" id="chk-3d" />
            Show First-Person 3D View (WebGL)
          </label>
        </div>

        <div class="ctrl-group">
          <h3>Floor-Plan Director</h3>
          <div class="director-grid">
            <button class="btn btn-sm" id="dir-step10">+10 Steps</button>
            <button class="btn btn-sm" id="dir-spurs">+ Graft Spurs</button>
            <button class="btn btn-sm" id="dir-room22">+ 2×2 Room</button>
            <button class="btn btn-sm" id="dir-room33">+ 3×3 Room</button>
            <button class="btn btn-sm" id="dir-final22">Final 2×2</button>
            <button class="btn btn-sm" id="dir-final33">Final 3×3</button>
          </div>
        </div>

        <div class="ctrl-group">
          <h3>Play-Area Capabilities</h3>
          <div class="cap-list" id="cap-readout"></div>
        </div>
      </aside>
    </div>
  `;

  // Grab DOM refs
  const canvasGrid = container.querySelector<HTMLElement>("#exp-canvas-grid")!;
  const panelPlayer = container.querySelector<HTMLElement>("#panel-player")!;
  const panelGod = container.querySelector<HTMLElement>("#panel-god")!;
  const panelVirtual = container.querySelector<HTMLElement>("#panel-virtual")!;
  const panel3dWrap = container.querySelector<HTMLElement>("#panel-3d-wrap")!;
  const panel3dStage = container.querySelector<HTMLElement>("#panel-3d")!;
  const btnToggle3d = container.querySelector<HTMLButtonElement>("#btn-toggle-3d")!;
  const sliderEl = container.querySelector<HTMLInputElement>("#timeline-slider")!;
  const stepReadout = container.querySelector<HTMLElement>("#step-readout")!;
  const btnPlay = container.querySelector<HTMLButtonElement>("#btn-play")!;
  const presetDesc = container.querySelector<HTMLElement>("#exp-preset-desc")!;
  const godGridLabel = container.querySelector<HTMLElement>("#god-grid-label")!;
  const godHint = container.querySelector<HTMLElement>("#god-hint")!;
  const statusEl = container.querySelector<HTMLElement>("#status-note")!;
  const capReadout = container.querySelector<HTMLElement>("#cap-readout")!;

  const selPreset = container.querySelector<HTMLSelectElement>("#sel-preset")!;
  const rngW = container.querySelector<HTMLInputElement>("#rng-w")!;
  const rngH = container.querySelector<HTMLInputElement>("#rng-h")!;
  const valW = container.querySelector<HTMLElement>("#val-w")!;
  const valH = container.querySelector<HTMLElement>("#val-h")!;
  const selWmax = container.querySelector<HTMLSelectElement>("#sel-wmax")!;
  const rngBeta = container.querySelector<HTMLInputElement>("#rng-beta")!;
  const valBeta = container.querySelector<HTMLElement>("#val-beta")!;
  const rngAlpha = container.querySelector<HTMLInputElement>("#rng-alpha")!;
  const valAlpha = container.querySelector<HTMLElement>("#val-alpha")!;
  const selStartRoom = container.querySelector<HTMLSelectElement>("#sel-start-room")!;
  const chkOverlap = container.querySelector<HTMLInputElement>("#chk-overlap")!;
  const chkObstacles = container.querySelector<HTMLInputElement>("#chk-obstacles")!;
  const chk3d = container.querySelector<HTMLInputElement>("#chk-3d")!;

  selPreset.value = state.presetId;

  function set3dEnabled(enabled: boolean): void {
    state.show3dPreview = enabled;
    chk3d.checked = enabled;
    btnToggle3d.textContent = enabled ? "Hide 3D View" : "Show 3D View";
    btnToggle3d.className = `btn btn-sm ${enabled ? "btn-primary" : "btn-subtle"}`;
    panel3dWrap.hidden = !enabled;
    canvasGrid.classList.toggle("with-3d", enabled);
    if (enabled && !embed3d) {
      embed3d = new EmbedPreviewHost(panel3dStage, {
        onCameraPose: (angleDeg) => {
          viewAngleDeg = angleDeg;
          updateSvgViewCones(canvasGrid, angleDeg);
        },
      });
      lastSyncedGraphVersion = -1;
      sync3d();
    } else if (!enabled && embed3d) {
      embed3d.dispose();
      embed3d = null;
      viewAngleDeg = null;
      lastSyncedGraphVersion = -1;
    }
    renderAll();
  }

  function sync3d(forceReload = false): void {
    if (!embed3d || session.getNodes().length === 0) return;
    const ver = session.getGraphVersion();
    if (forceReload || ver !== lastSyncedGraphVersion) {
      embed3d.syncSession(session, state.seed);
      lastSyncedGraphVersion = ver;
    }
    embed3d.syncStep(activeNodeId, timelineIdx, timer !== null, PLAY_STEP_MS);
  }

  function stopAuto(): void {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
      btnPlay.textContent = "Play";
      sync3d();
    }
  }

  function syncControls(): void {
    rngW.value = String(state.width);
    rngH.value = String(state.height);
    valW.textContent = String(state.width);
    valH.textContent = String(state.height);
    selWmax.value = state.maxWinding === null ? "none" : String(state.maxWinding);
    rngBeta.value = String(state.straightness);
    valBeta.textContent = state.straightness.toFixed(2);
    rngAlpha.value = String(state.revisitAvoidance);
    valAlpha.textContent = String(state.revisitAvoidance);
    selStartRoom.value = state.startRoomSize;
    selPreset.value = state.presetId;
  }

  function rebuildSession(msg?: string): void {
    stopAuto();
    session = buildFromPresetOrCustom();
    timelineIdx = 0;
    activeNodeId = session.getTimeline()[0] ?? 0;
    prevActiveNodeId = null;
    onBackbone = true;
    lastSyncedGraphVersion = -1;
    if (msg) statusMsg = msg;
    syncControls();
    renderAll();
  }

  function wireObstacleToggleListeners(): void {
    panelGod.querySelectorAll<SVGElement>("[data-toggle-tile]").forEach((el) => {
      el.addEventListener("click", () => {
        const [xs, ys] = el.dataset.toggleTile!.split(",");
        const tx = Number(xs);
        const ty = Number(ys);
        const key = `${tx},${ty}`;
        const exists = state.blocked.some((b) => tileKey(b) === key);
        state.blocked = exists
          ? state.blocked.filter((b) => tileKey(b) !== key)
          : [...state.blocked, [tx, ty]];
        state.presetId = "custom";
        rebuildSession(`Toggled obstacle at (${tx}, ${ty}); re-solved automaton dynamically.`);
      });
    });
  }

  function walkToNode(targetId: number): void {
    prevActiveNodeId = activeNodeId;
    activeNodeId = targetId;
    let tl = session.getTimeline();
    const foundTl = tl.indexOf(targetId);
    if (foundTl >= 0) {
      timelineIdx = foundTl;
      onBackbone = true;
      // Auto-stream ahead when manually walking near the frontier so 2D exploration feels infinite
      let autoNote = "";
      if (timelineIdx >= tl.length - 4) {
        const added = session.advanceFrontier(6);
        if (added > 0) {
          tl = session.getTimeline();
          autoNote = ` (+${added} steps streamed ahead)`;
        }
      }
      const node = session.getNodes()[targetId]!;
      statusMsg = `Walked to virtual node #${targetId} (${node.kind}) at physical (${node.tile[0]}, ${node.tile[1]})${autoNote}.`;
    } else {
      onBackbone = false;
      const node = session.getNodes()[targetId]!;
      statusMsg = `Exploring off-backbone ${node.kind} node #${targetId} at physical (${node.tile[0]}, ${node.tile[1]}).`;
    }
    renderAll();
  }

  function renderAll(): void {
    const tl = session.getTimeline();
    const maxStep = Math.max(0, tl.length - 1);
    timelineIdx = Math.max(0, Math.min(timelineIdx, maxStep));
    if (session.getNodes().length === 0) {
      panelPlayer.innerHTML = `<div style="font-size:13px; color:var(--ink-muted); text-align:center;">No infinite valid walks on this play area.<br/>Click gray obstacles in Physical Room to unblock, or increase size.</div>`;
      panelGod.innerHTML = renderGodViewEmpty();
      panelVirtual.innerHTML = "";
      wireObstacleToggleListeners();
      capReadout.innerHTML = formatCapabilities();
      statusEl.textContent = "Play area has zero nontrivial SCCs — click blocked tiles in Physical Room to remove obstacles.";
      return;
    }

    sliderEl.max = String(maxStep);
    sliderEl.value = String(timelineIdx);
    stepReadout.textContent = onBackbone ? `t = ${timelineIdx} / ${maxStep}` : `spur/room`;

    const preset = EXPLORER_PRESETS.find((p) => p.id === state.presetId);
    presetDesc.textContent = preset
      ? `${preset.paperRef} — ${preset.summary}`
      : `Custom ${state.width}×${state.height} play area (${state.blocked.length} blocked tile${state.blocked.length === 1 ? "" : "s"}, seed ${state.seed})`;

    godGridLabel.innerHTML =
      state.width === state.height ? `G<sub>${state.width}</sub>` : `G<sub>${state.width},${state.height}</sub>`;
    godHint.textContent = state.editObstacles
      ? "Click any tile to toggle obstacle"
      : "God view + flips";

    panelPlayer.innerHTML = renderPlayerViewSvg(
      session,
      activeNodeId,
      "epv",
      state.show3dPreview ? viewAngleDeg : null
    );
    panelGod.innerHTML = renderGodViewSvg(session, activeNodeId, timelineIdx, {
      showOverlap: state.showOverlap,
      editObstacles: state.editObstacles,
      svgIdPrefix: "egv",
      compareNodeId: onBackbone ? undefined : prevActiveNodeId,
      viewAngleDeg: state.show3dPreview ? viewAngleDeg : null,
    });
    panelVirtual.innerHTML = renderVirtualMapSvg(session, activeNodeId);
    sync3d();

    // Wire click-to-walk on adjacent tiles in Player View
    panelPlayer.querySelectorAll<SVGElement>("[data-walk-node]").forEach((el) => {
      el.addEventListener("click", () => {
        stopAuto();
        walkToNode(Number(el.dataset.walkNode));
      });
    });

    // Wire click-to-jump on Unfolded Virtual Map
    panelVirtual.querySelectorAll<SVGElement>("[data-jump-node]").forEach((el) => {
      el.addEventListener("click", () => {
        stopAuto();
        const targetId = Number(el.dataset.jumpNode);
        prevActiveNodeId = activeNodeId;
        activeNodeId = targetId;
        const foundTl = session.getTimeline().indexOf(targetId);
        if (foundTl >= 0) {
          timelineIdx = foundTl;
          onBackbone = true;
        } else {
          onBackbone = false;
        }
        const node = session.getNodes()[targetId]!;
        statusMsg = `Inspecting virtual node #${targetId} (${node.kind}) at physical (${node.tile[0]}, ${node.tile[1]}).`;
        renderAll();
      });
    });

    // Wire obstacle editing on Physical Room God View
    if (state.editObstacles) {
      wireObstacleToggleListeners();
    }

    // Telemetry
    const tel = session.getTelemetry(timelineIdx);
    container.querySelector("#m-nodes")!.textContent = `${tel.totalNodes} (${session.getRooms().length}R)`;
    container.querySelector("#m-winding")!.textContent = `${tel.currentWinding >= 0 ? "+" : ""}${tel.currentWinding} (${tel.currentWinding * 90}°)`;
    container.querySelector("#m-revisit")!.textContent =
      tel.minRevisitGap === null ? "—" : `${tel.minRevisitGap} steps`;
    container.querySelector("#m-flips")!.textContent = String(tel.totalWallFlips);

    const validEl = container.querySelector<HTMLElement>("#m-valid")!;
    const ok = tel.validBox && tel.validOcc;
    validEl.textContent = ok ? "✓ V□ = Vocc" : "✕ Invalid";
    validEl.className = `metric-value ${ok ? "metric-valid" : "metric-invalid"}`;

    const wNote = container.querySelector<HTMLElement>("#winding-cap-note")!;
    wNote.textContent =
      state.maxWinding !== null && session.capabilities.boundedWindingSccSize !== null
        ? `Cap ±${state.maxWinding} (±${state.maxWinding * 90}°) · max |W| = ${tel.maxAbsWinding}`
        : `Unbounded winding · max |W| = ${tel.maxAbsWinding}`;

    container.querySelector("#winding-sparkline")!.innerHTML = renderWindingSparklineSvg(
      tel.windingSeries,
      session.capabilities.boundedWindingSccSize !== null ? state.maxWinding : null
    );

    capReadout.innerHTML = formatCapabilities();
    statusEl.textContent = statusMsg;
  }

  function renderGodViewEmpty(): string {
    const cell = Math.floor(260 / Math.max(state.width, state.height));
    const parts: string[] = [];
    const blockedSet = new Set(state.blocked.map(tileKey));
    for (let x = 0; x < state.width; x++) {
      for (let y = 0; y < state.height; y++) {
        const rx = 24 + x * cell;
        const ry = 10 + (state.height - 1 - y) * cell;
        const isB = blockedSet.has(`${x},${y}`);
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cell}" height="${cell}" fill="${isB ? "#8c8c8c" : "#ffffff"}" stroke="#4d4d4d" style="cursor:pointer" data-toggle-tile="${x},${y}" />`
        );
      }
    }
    const vw = 34 + state.width * cell;
    const vh = 32 + state.height * cell;
    return `<svg viewBox="0 0 ${vw} ${vh}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
  }

  function formatCapabilities(): string {
    const c = session.capabilities;
    const roomStr =
      c.supportedRoomSizes.length > 0
        ? c.supportedRoomSizes.map((r) => `${r.width}×${r.height}`).join(", ")
        : "none";
    const steer22 = c.finalRoomMaxSteer["2x2"];
    const steer33 = c.finalRoomMaxSteer["3x3"];
    return [
      `Walkable: ${c.walkableTiles} / ${c.width * c.height} tiles`,
      `Automaton: ${c.numStates} states, ${c.numEdges} edges`,
      `SCCs: [${c.sccSizes.join(", ") || "none"}]`,
      `Growth λ: ${c.parryLambda.toFixed(4)} (${c.parryEntropyBits.toFixed(3)} b/step)`,
      `Cable-safe: ${c.canUnwind ? `yes (${c.boundedWindingSccSize ?? "—"} bw states)` : "no (forced spin)"}`,
      `Rigid rooms: ${roomStr}`,
      `Final steer: 2×2=${steer22 ?? "—"}, 3×3=${steer33 ?? "—"} steps`,
    ].join("<br/>");
  }

  // --- Event wiring ---

  selPreset.addEventListener("change", () => {
    state.presetId = selPreset.value;
    if (state.presetId === "custom") state.blocked = [];
    rebuildSession("Switched preset.");
  });

  container.querySelector("#btn-regen")?.addEventListener("click", () => {
    rebuildSession(`Regenerated with seed ${state.seed}.`);
  });

  container.querySelector("#btn-new-seed")?.addEventListener("click", () => {
    state.seed = ((state.seed * 1103515245 + 12345) >>> 0) % 9973 + 1;
    if (state.presetId === "g4-fig8" || state.presetId === "g5-sloop") {
      state.presetId = "custom";
    }
    rebuildSession(`Generated fresh run with seed ${state.seed}.`);
  });

  rngW.addEventListener("input", () => {
    state.width = Number(rngW.value);
    state.blocked = state.blocked.filter(([x, y]) => x < state.width && y < state.height);
    state.presetId = "custom";
    rebuildSession(`Solved dynamic automaton for ${state.width}×${state.height} play area.`);
  });

  rngH.addEventListener("input", () => {
    state.height = Number(rngH.value);
    state.blocked = state.blocked.filter(([x, y]) => x < state.width && y < state.height);
    state.presetId = "custom";
    rebuildSession(`Solved dynamic automaton for ${state.width}×${state.height} play area.`);
  });

  selWmax.addEventListener("change", () => {
    state.maxWinding = selWmax.value === "none" ? null : Number(selWmax.value);
    state.presetId = "custom";
    rebuildSession(`Updated winding cap to ${state.maxWinding === null ? "unbounded" : `±${state.maxWinding}`}.`);
  });

  rngBeta.addEventListener("input", () => {
    state.straightness = Number(rngBeta.value);
    state.presetId = "custom";
    rebuildSession(`Updated straightness tilt β = ${state.straightness.toFixed(2)}.`);
  });

  rngAlpha.addEventListener("input", () => {
    state.revisitAvoidance = Number(rngAlpha.value);
    state.presetId = "custom";
    rebuildSession(`Updated revisit repulsion α = ${state.revisitAvoidance}.`);
  });

  selStartRoom.addEventListener("change", () => {
    state.startRoomSize = selStartRoom.value as ExplorerState["startRoomSize"];
    state.presetId = "custom";
    rebuildSession(`Updated start chamber to ${state.startRoomSize}.`);
  });

  chkOverlap.addEventListener("change", () => {
    state.showOverlap = chkOverlap.checked;
    renderAll();
  });

  chkObstacles.addEventListener("change", () => {
    state.editObstacles = chkObstacles.checked;
    statusMsg = state.editObstacles
      ? "Obstacle editor active: click any tile in Physical Room to block/unblock furniture."
      : "Obstacle editor off.";
    renderAll();
  });

  chk3d.addEventListener("change", () => set3dEnabled(chk3d.checked));
  btnToggle3d.addEventListener("click", () => set3dEnabled(!state.show3dPreview));

  // Playback
  container.querySelector("#btn-prev")?.addEventListener("click", () => {
    stopAuto();
    prevActiveNodeId = activeNodeId;
    timelineIdx = Math.max(0, timelineIdx - 1);
    activeNodeId = session.getTimeline()[timelineIdx] ?? 0;
    onBackbone = true;
    renderAll();
  });

  container.querySelector("#btn-next")?.addEventListener("click", () => {
    stopAuto();
    prevActiveNodeId = activeNodeId;
    const maxStep = Math.max(0, session.getTimeline().length - 1);
    timelineIdx = Math.min(maxStep, timelineIdx + 1);
    activeNodeId = session.getTimeline()[timelineIdx] ?? 0;
    onBackbone = true;
    renderAll();
  });

  btnPlay.addEventListener("click", () => {
    if (timer !== null) {
      stopAuto();
      return;
    }
    btnPlay.textContent = "Pause";
    timer = window.setInterval(() => {
      const tl = session.getTimeline();
      const maxStep = Math.max(0, tl.length - 1);
      prevActiveNodeId = activeNodeId;
      timelineIdx = timelineIdx >= maxStep ? 0 : timelineIdx + 1;
      activeNodeId = tl[timelineIdx] ?? 0;
      onBackbone = true;
      renderAll();
    }, PLAY_STEP_MS);
    sync3d();
  });

  sliderEl.addEventListener("input", () => {
    stopAuto();
    prevActiveNodeId = activeNodeId;
    timelineIdx = Number(sliderEl.value);
    activeNodeId = session.getTimeline()[timelineIdx] ?? 0;
    onBackbone = true;
    renderAll();
  });

  // Director Actions
  container.querySelector("#dir-step10")?.addEventListener("click", () => {
    stopAuto();
    const added = session.advanceFrontier(10);
    const maxStep = Math.max(0, session.getTimeline().length - 1);
    statusMsg =
      added > 0
        ? `Streamed ${added} corridor steps ahead (frontier now t = ${maxStep}); keep walking or scrub timeline.`
        : "Session is finalized (or no valid moves).";
    renderAll();
  });

  container.querySelector("#dir-spurs")?.addEventListener("click", () => {
    stopAuto();
    const n = session.attachDeadEndSpurs(4, 3, 2);
    statusMsg = n > 0 ? `Grafted ${n} verified dead-end spur(s) onto backbone.` : "No new disjoint alcove slots available.";
    renderAll();
  });

  const insertRoom = (sz: RoomSize): void => {
    stopAuto();
    const ok = session.requestPassThroughRoom(sz);
    timelineIdx = Math.max(0, session.getTimeline().length - 1);
    activeNodeId = session.getTimeline()[timelineIdx] ?? 0;
    statusMsg = ok
      ? `Inserted verified ${sz.width}×${sz.height} pass-through room macro-edge.`
      : `Could not insert ${sz.width}×${sz.height} pass-through room (unsupported or finalized).`;
    renderAll();
  };

  container.querySelector("#dir-room22")?.addEventListener("click", () => insertRoom({ width: 2, height: 2 }));
  container.querySelector("#dir-room33")?.addEventListener("click", () => insertRoom({ width: 3, height: 3 }));

  const steerFinal = (sz: RoomSize): void => {
    stopAuto();
    const res = session.steerToFinalRoom(sz);
    timelineIdx = Math.max(0, session.getTimeline().length - 1);
    activeNodeId = session.getTimeline()[timelineIdx] ?? 0;
    statusMsg = res
      ? `Steered in ${res.stepsTaken} step(s) into a verified 1-exit ${sz.width}×${sz.height} final chamber.`
      : `Could not steer to ${sz.width}×${sz.height} final room (unsupported or already finalized).`;
    renderAll();
  };

  container.querySelector("#dir-final22")?.addEventListener("click", () => steerFinal({ width: 2, height: 2 }));
  container.querySelector("#dir-final33")?.addEventListener("click", () => steerFinal({ width: 3, height: 3 }));

  // Keyboard shortcuts (Arrow/WASD walk directly in Player View; [/] scrub timeline; Space play/pause)
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === "Space") {
      e.preventDefault();
      btnPlay.click();
      return;
    }
    if (e.key === "[") {
      stopAuto();
      prevActiveNodeId = activeNodeId;
      timelineIdx = Math.max(0, timelineIdx - 1);
      activeNodeId = session.getTimeline()[timelineIdx] ?? 0;
      onBackbone = true;
      renderAll();
      return;
    }
    if (e.key === "]") {
      stopAuto();
      prevActiveNodeId = activeNodeId;
      const maxStep = Math.max(0, session.getTimeline().length - 1);
      timelineIdx = Math.min(maxStep, timelineIdx + 1);
      activeNodeId = session.getTimeline()[timelineIdx] ?? 0;
      onBackbone = true;
      renderAll();
      return;
    }
    const dirMap: Record<string, Tile> = {
      ArrowUp: [0, 1],
      KeyW: [0, 1],
      ArrowDown: [0, -1],
      KeyS: [0, -1],
      ArrowLeft: [-1, 0],
      KeyA: [-1, 0],
      ArrowRight: [1, 0],
      KeyD: [1, 0],
    };
    const delta = dirMap[e.code];
    if (delta && session.getNodes().length > 0) {
      e.preventDefault();
      stopAuto();
      const cur = session.getNodes()[activeNodeId]!;
      const tx = cur.tile[0] + delta[0];
      const ty = cur.tile[1] + delta[1];
      const nbr = session.getNeighbors(activeNodeId).find((nid) => {
        const t = session.getNodes()[nid]!.tile;
        return t[0] === tx && t[1] === ty;
      });
      if (nbr !== undefined) {
        walkToNode(nbr);
      }
    }
  };
  window.addEventListener("keydown", onKeyDown);

  syncControls();
  renderAll();

  return () => {
    stopAuto();
    embed3d?.dispose();
    window.removeEventListener("keydown", onKeyDown);
  };
}
