import { EXPLORER_PRESETS, type SpaceSession } from "@vision-spaces/engine";
import { PROJECT_LINKS } from "./config.js";
import { EmbedPreviewHost } from "./embedBridge.js";
import { renderGodViewSvg, renderPlayerViewSvg, updateSvgViewCones } from "./renderSvg.js";

export interface LandingCallbacks {
  onOpenExplorer: (presetId?: string) => void;
}

const BIBTEX = `@misc{dammertz2026visionbounded,
  title  = {Vision-Bounded Impossible Spaces},
  author = {Dammertz, Holger},
  year   = {2026},
  note   = {Mathematical reports (Parts I--III), Lean 4 formalization, and interactive software},
  url    = {${PROJECT_LINKS.github}}
}`;

const TEASER_PRESETS: Record<string, { ref: string; summary: string }> = {
  "g5-floorplan": {
    ref: "Part III, §4.3",
    summary:
      "5×5 room with bounded winding (|W| ≤ 4): rigid 2×2 chambers, dead-end spurs, and out-of-view wall flips (orange Δ).",
  },
  "g5-sloop": {
    ref: "Part II, Theorem 2.6",
    summary:
      "Shortest zero-winding periodic cycle on a 5×5 grid (16 steps, net winding W = 0, |W(t)| ≤ 2).",
  },
  "g4-fig8": {
    ref: "Part I, Theorem 3.11",
    summary:
      "Minimal dynamic 4×4 grid: alternating an 8-cycle and a 10-cycle flips tiles outside the 3×3 lantern box.",
  },
};

export function mountLandingPage(container: HTMLElement, cb: LandingCallbacks): () => void {
  const teaserChoices = [
    { id: "g5-floorplan", label: "5×5 Rooms & Spurs (Part III)" },
    { id: "g5-sloop", label: "5×5 S-Loop (Part II)" },
    { id: "g4-fig8", label: "4×4 Figure-8 (Part I)" },
  ];

  let activeTeaserId = "g5-floorplan";
  let session: SpaceSession = EXPLORER_PRESETS.find((p) => p.id === activeTeaserId)!.build(7);
  let stepIdx = 0;
  let timer: number | null = null;
  let viewAngleDeg: number | null = null;
  const STEP_MS = 780;

  container.innerHTML = `
    <main class="landing">
      <header class="paper-header">
        <h1 class="paper-title">Vision-Bounded Impossible Spaces</h1>
        <p class="paper-subtitle">
          Mathematical reports with Lean&nbsp;4 verification and interactive (VR) demos
          on non-Euclidean spaces under bounded visibility (<span class="mono">r = 1</span>).
        </p>
        <p class="paper-meta">Holger Dammertz · 2026</p>

        <div class="action-row">
          <a class="btn btn-primary" href="${PROJECT_LINKS.game}" title="Play Impossible Descent in WebXR VR or Desktop">Play Impossible Descent (VR)</a>
          <button class="btn" id="hero-open-explorer">Launch 2D Explorer</button>
          <a class="btn btn-subtle" href="#notes" id="hero-jump-notes">Read the Reports ↓</a>
        </div>
      </header>

      <section class="section" aria-label="Project trailer">
        <div class="teaser-header">
          <span class="teaser-heading">Project trailer · 1:30</span>
          <a class="trailer-link" href="${PROJECT_LINKS.trailer}" target="_blank" rel="noopener">Watch on YouTube ↗</a>
        </div>
        <iframe
          class="trailer-player"
          src="${PROJECT_LINKS.trailerEmbed}"
          title="Vision-Bounded Impossible Spaces — project trailer"
          loading="lazy"
          referrerpolicy="strict-origin-when-cross-origin"
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowfullscreen
        ></iframe>
      </section>

      <section class="section">
        <div class="teaser-box">
          <div class="teaser-header">
            <span class="teaser-heading">Interactive Preview — Out-of-View Wall Reconfiguration</span>
            <div class="teaser-tabs" id="teaser-tabs">
              ${teaserChoices
                .map(
                  (c) =>
                    `<button class="btn btn-sm ${c.id === activeTeaserId ? "btn-primary" : "btn-subtle"}" data-teaser="${c.id}">${c.label}</button>`
                )
                .join("")}
            </div>
          </div>

          <div class="teaser-grids">
            <div class="teaser-col">
              <div class="svg-panel-title">
                <span>Player View <span class="mono">V□(vₜ)</span></span>
                <span class="svg-panel-hint">3×3 lantern box</span>
              </div>
              <div class="svg-stage" id="teaser-player"></div>
            </div>
            <div class="teaser-col">
              <div class="svg-panel-title">
                <span>Physical Room <span class="mono">Gₙ</span></span>
                <span class="svg-panel-hint">Orange Δ = flipped</span>
              </div>
              <div class="svg-stage" id="teaser-god"></div>
            </div>
            <div class="teaser-col teaser-col-3d">
              <div class="svg-panel-title">
                <span>First-Person 3D</span>
                <span class="svg-panel-hint">Live WebGL</span>
              </div>
              <div class="embed-3d-stage" id="teaser-3d"></div>
            </div>
          </div>

          <div class="teaser-controls">
            <button class="btn btn-sm" id="teaser-play">Pause</button>
            <input type="range" id="teaser-slider" min="0" max="1" value="0" />
            <span class="mono" style="font-size:12px; min-width:80px; text-align:right;" id="teaser-step">t = 0 / 0</span>
            <button class="btn btn-sm btn-subtle" id="teaser-inspect">Open in Explorer →</button>
          </div>
          <p class="figure-caption" id="teaser-caption"></p>
        </div>
      </section>

      <section class="section">
        <h2>Abstract</h2>
        <p>
          A player in virtual reality within a small physical play area carries a unit-radius lantern
          (<span class="mono">r = 1</span>, a <span class="mono">3×3</span> tile neighborhood).
          As long as consecutive steps agree on every tile they both see, the world looks rigid and
          static, even under backtracking. Everything outside the lantern may reconfigure, so
          arbitrarily long corridors, dead-end spurs, and multi-tile rooms fit into grids as small as
          <span class="mono">4×4</span> or <span class="mono">5×5</span>.
        </p>
        <p>
          The project consists of three mathematical reports with machine-checked proofs in Lean&nbsp;4,
          an interactive 2D explorer, and the VR/desktop prototype
          <a href="${PROJECT_LINKS.game}">Impossible Descent</a>.
        </p>      </section>

      <section class="section">
        <h2>Interactive Companions</h2>
        <div class="companion-grid">
          <article class="companion-card">
            <div class="paper-item-num">WebXR VR &amp; Desktop</div>
            <h3>Impossible Descent</h3>
            <p>
              Walk an impossible lantern-lit dungeon inside a finite physical play area. Runs in
              room-scale WebXR VR headsets (with passthrough boundary support) or desktop WASD for testing.
            </p>
            <div class="companion-actions">
              <a class="btn btn-sm btn-primary" href="${PROJECT_LINKS.game}">Play in Browser →</a>
            </div>
          </article>

          <article class="companion-card">
            <div class="paper-item-num">Interactive Visualization</div>
            <h3>2D Space Explorer</h3>
            <p>
              Step through presets or custom <span class="mono">N×M</span> and obstacle-masked rooms,
              inspecting the Player View, Physical Room flips, Virtual Map, and winding telemetry live.
            </p>
            <div class="companion-actions">
              <button class="btn btn-sm" id="card-open-explorer">Launch 2D Explorer →</button>
            </div>
          </article>
        </div>
      </section>

      <section class="section" id="notes">
        <h2>Mathematical Reports (<span class="mono">r = 1</span>)</h2>
        <div class="paper-list">
          <article class="paper-item">
            <div>
              <div class="paper-item-num">Part I · Foundations</div>
              <h3>Visibility Equivalence, Finite Memory, and the Small-Grid Trichotomy</h3>
              <p>
                Characterizes which corridor walks are realizable at <span class="mono">r = 1</span>:
                realizability reduces to avoiding 3-step U-turns, and small grids split into three
                regimes (<span class="mono">G<sub>2</sub></span> finite,
                <span class="mono">G<sub>3</sub></span> static,
                <span class="mono">G<sub>4</sub></span> the minimal dynamic grid).
              </p>            </div>
            <div class="paper-item-actions">
              <a class="btn btn-sm" href="${PROJECT_LINKS.reports.p1}" target="_blank" rel="noopener">Read PDF</a>
              <button class="btn btn-sm btn-subtle" data-launch-preset="g4-fig8">Explore G₄ Fig-8 →</button>
            </div>
          </article>

          <article class="paper-item">
            <div>
              <div class="paper-item-num">Part II · Interestingness, Winding &amp; Generation</div>
              <h3>Revisit Horizons, Cable-Safe Winding, and Markov Generation</h3>
              <p>
                Quantifies how interesting and comfortable a corridor is: revisit gaps, cable-safe
                winding (<span class="mono">G<sub>4</sub></span> spins forever,
                <span class="mono">G<sub>5</sub></span> admits a zero-winding loop), and
                maximum-entropy random generation.
              </p>            </div>
            <div class="paper-item-actions">
              <a class="btn btn-sm" href="${PROJECT_LINKS.reports.p2}" target="_blank" rel="noopener">Read PDF</a>
              <button class="btn btn-sm btn-subtle" data-launch-preset="g5-sloop">Explore G₅ S-Loop →</button>
            </div>
          </article>

          <article class="paper-item">
            <div>
              <div class="paper-item-num">Part III · Floor Plans</div>
              <h3>Branching Trees, Dead-End Spurs, and Rigid Multi-Tile Rooms</h3>
              <p>
                Extends corridors to floor plans: dead-end spurs, infinite branching trees, and rigid
                multi-tile rooms, with the minimal grid sizes needed for each.
              </p>            </div>
            <div class="paper-item-actions">
              <a class="btn btn-sm" href="${PROJECT_LINKS.reports.p3}" target="_blank" rel="noopener">Read PDF</a>
              <button class="btn btn-sm btn-subtle" data-launch-preset="g5-floorplan">Explore Rooms →</button>
            </div>
          </article>
        </div>
      </section>

      <section class="section">
        <h2>Verification &amp; Additional Material</h2>
        <p>
          All core structural theorems are machine-checked in Lean&nbsp;4 (no <span class="mono">sorry</span>s)
          and cross-checked against a Python/TypeScript conformance suite.
          Directory layout and build instructions are in the
          <a href="${PROJECT_LINKS.github}" target="_blank" rel="noopener">repository</a>.
        </p>
        <div class="material-block">
          <div class="material-heading">Study &amp; Reference Material (Part I Companion)</div>
          <ul class="material-list">
            <li>
              <a href="${PROJECT_LINKS.reports.cheatsheet}" target="_blank" rel="noopener">1-Page Notation &amp; Lean 4 Cheat Sheet (PDF)</a>
              <span>— quick-reference dictionary of symbols, conditions, and Lean identifiers.</span>
            </li>
            <li>
              <a href="${PROJECT_LINKS.reports.exercises}" target="_blank" rel="noopener">Learning Workbook — Exercises (PDF)</a>
              <span>&amp;</span>
              <a href="${PROJECT_LINKS.reports.hints}" target="_blank" rel="noopener">Hints &amp; Solutions (PDF)</a>
              <span>— self-study problems accompanying Part I.</span>
            </li>
            <li>
              <a href="${PROJECT_LINKS.github}" target="_blank" rel="noopener">GitHub Repository</a>
              <span>— full LaTeX sources, Lean 4 proofs, Python scripts, TypeScript engine, and VR game.</span>
            </li>
          </ul>
        </div>
      </section>

      <section class="section">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <h2 style="margin:0;">Citation</h2>
          <button class="btn btn-sm btn-subtle" id="copy-bib">Copy BibTeX</button>
        </div>
        <div class="bibtex-box" id="bibtex-content">${BIBTEX.replace(/</g, "&lt;")}</div>
        <p class="disclosure-note">
          <strong>AI assistance.</strong> Conceived, directed, and reviewed by Holger Dammertz;
          developed with Google Gemini (proof drafting, LaTeX, Lean&nbsp;4, TypeScript/WebXR).
          Code is MIT-licensed; reports and diagrams are CC&nbsp;BY&nbsp;4.0.
        </p>
      </section>
    </main>
  `;

  const playerEl = container.querySelector<HTMLElement>("#teaser-player")!;
  const godEl = container.querySelector<HTMLElement>("#teaser-god")!;
  const stage3dEl = container.querySelector<HTMLElement>("#teaser-3d")!;
  const teaserBox = container.querySelector<HTMLElement>(".teaser-box")!;
  const sliderEl = container.querySelector<HTMLInputElement>("#teaser-slider")!;
  const stepEl = container.querySelector<HTMLElement>("#teaser-step")!;
  const capEl = container.querySelector<HTMLElement>("#teaser-caption")!;
  const playBtn = container.querySelector<HTMLButtonElement>("#teaser-play")!;

  const embed3d = new EmbedPreviewHost(stage3dEl, {
    onCameraPose: (angleDeg) => {
      viewAngleDeg = angleDeg;
      updateSvgViewCones(teaserBox, angleDeg);
    },
  });

  const stopAuto = (): void => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    playBtn.textContent = "Play";
    const nid = session.getTimeline()[stepIdx] ?? 0;
    embed3d.syncStep(nid, stepIdx, false, STEP_MS);
  };

  const startAuto = (): void => {
    if (timer !== null) return;
    playBtn.textContent = "Pause";
    const curNid = session.getTimeline()[stepIdx] ?? 0;
    embed3d.syncStep(curNid, stepIdx, true, STEP_MS);
    timer = window.setInterval(() => {
      const maxStep = Math.max(0, session.getTimeline().length - 1);
      stepIdx = stepIdx >= maxStep ? 0 : stepIdx + 1;
      renderTeaser();
    }, STEP_MS);
  };

  const renderTeaser = (reloadSession = false): void => {
    const tl = session.getTimeline();
    const maxStep = Math.max(0, tl.length - 1);
    stepIdx = Math.min(stepIdx, maxStep);
    sliderEl.max = String(maxStep);
    sliderEl.value = String(stepIdx);
    const nid = tl[stepIdx] ?? 0;

    playerEl.innerHTML = renderPlayerViewSvg(session, nid, "tpv", viewAngleDeg);
    godEl.innerHTML = renderGodViewSvg(session, nid, stepIdx, {
      showOverlap: true,
      svgIdPrefix: "tgv",
      viewAngleDeg,
    });
    if (reloadSession) {
      embed3d.syncSession(session, 7);
    }
    embed3d.syncStep(nid, stepIdx, timer !== null, STEP_MS);

    stepEl.textContent = `t = ${stepIdx} / ${maxStep}`;
    const info = TEASER_PRESETS[activeTeaserId];
    if (info) {
      capEl.textContent = `${info.ref}: ${info.summary}`;
    } else {
      const preset = EXPLORER_PRESETS.find((p) => p.id === activeTeaserId)!;
      capEl.textContent = `${preset.paperRef}: ${preset.summary}`;
    }
  };

  container.querySelector("#hero-open-explorer")?.addEventListener("click", () => {
    stopAuto();
    cb.onOpenExplorer("g5-floorplan");
  });

  container.querySelector("#card-open-explorer")?.addEventListener("click", () => {
    stopAuto();
    cb.onOpenExplorer("g5-floorplan");
  });

  container.querySelector("#hero-jump-notes")?.addEventListener("click", (e) => {
    e.preventDefault();
    container.querySelector("#notes")?.scrollIntoView({ behavior: "smooth" });
  });

  container.querySelector("#teaser-inspect")?.addEventListener("click", () => {
    stopAuto();
    cb.onOpenExplorer(activeTeaserId);
  });

  container.querySelectorAll<HTMLButtonElement>("[data-launch-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopAuto();
      cb.onOpenExplorer(btn.dataset.launchPreset);
    });
  });

  container.querySelectorAll<HTMLButtonElement>("[data-teaser]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const wasPlaying = timer !== null;
      stopAuto();
      activeTeaserId = btn.dataset.teaser!;
      session = EXPLORER_PRESETS.find((p) => p.id === activeTeaserId)!.build(7);
      stepIdx = 0;
      container.querySelectorAll<HTMLButtonElement>("[data-teaser]").forEach((b) => {
        b.className = `btn btn-sm ${b.dataset.teaser === activeTeaserId ? "btn-primary" : "btn-subtle"}`;
      });
      renderTeaser(true);
      if (wasPlaying) startAuto();
    });
  });

  sliderEl.addEventListener("input", () => {
    stopAuto();
    stepIdx = Number(sliderEl.value);
    renderTeaser();
  });

  playBtn.addEventListener("click", () => {
    if (timer !== null) {
      stopAuto();
    } else {
      startAuto();
    }
  });

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      stopAuto();
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  const copyBtn = container.querySelector<HTMLButtonElement>("#copy-bib");
  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(BIBTEX);
      copyBtn.textContent = "Copied";
      window.setTimeout(() => {
        copyBtn.textContent = "Copy BibTeX";
      }, 1600);
    } catch {
      copyBtn.textContent = "Select & Copy";
    }
  });

  renderTeaser(true);

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (prefersReducedMotion) {
    playBtn.textContent = "Play";
  } else {
    startAuto();
  }

  return () => {
    stopAuto();
    embed3d.dispose();
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
