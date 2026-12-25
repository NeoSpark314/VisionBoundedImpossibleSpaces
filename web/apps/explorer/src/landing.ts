import { EXPLORER_PRESETS, type SpaceSession } from "@vision-spaces/engine";
import { PROJECT_LINKS } from "./config.js";
import { renderGodViewSvg, renderPlayerViewSvg } from "./renderSvg.js";

export interface LandingCallbacks {
  onOpenExplorer: (presetId?: string) => void;
}

const BIBTEX = `@misc{dammertz2026visionbounded,
  title  = {Vision-Bounded Impossible Spaces: Foundations, Winding, and Floor-Plan Immersions at Unit Vision Radius},
  author = {Dammertz, Holger},
  year   = {2026},
  note   = {Three-part mathematical notes with pure Lean 4 verification and interactive WebXR companion},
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

  container.innerHTML = `
    <main class="landing">
      <header class="paper-header">
        <h1 class="paper-title">Vision-Bounded Impossible Spaces</h1>
        <p class="paper-subtitle">
          Mathematical notes, pure Lean&nbsp;4 verification, and an online floor-plan engine
          for non-Euclidean spaces under bounded visibility (<span class="mono">r = 1</span>).
        </p>
        <p class="paper-meta">Holger Dammertz · 2026</p>

        <div class="action-row">
          <a class="btn btn-primary" href="${PROJECT_LINKS.game}" title="Play Impossible Descent in WebXR VR or Desktop">Play Impossible Descent (VR)</a>
          <button class="btn" id="hero-open-explorer">Launch 2D Explorer</button>
          <a class="btn btn-subtle" href="#notes" id="hero-jump-notes">Read the Notes ↓</a>
        </div>
      </header>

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
            <div>
              <div class="svg-panel-title">
                <span>Player View <span class="mono">V□(vₜ)</span></span>
                <span class="svg-panel-hint">3×3 lantern box</span>
              </div>
              <div class="svg-stage" id="teaser-player"></div>
            </div>
            <div>
              <div class="svg-panel-title">
                <span>Physical Room <span class="mono">Gₙ</span></span>
                <span class="svg-panel-hint">Orange Δ = flipped out of sight</span>
              </div>
              <div class="svg-stage" id="teaser-god"></div>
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
          Inside a bounded physical room-scale play area <span class="mono">G<sub>N,M</sub></span>,
          a walker carrying a unit-radius lantern (<span class="mono">r = 1</span>, viewing a
          <span class="mono">3×3</span> tile neighborhood) perceives a world that is completely rigid
          and static—even under arbitrary backtracking—so long as adjacent steps agree on every tile
          in their shared visual overlap. Outside the lantern radius, walls and floor tiles may
          reconfigure dynamically, allowing arbitrarily long corridors, branching dead-end spurs, and
          rigid multi-tile chambers to unfold inside spaces as small as <span class="mono">4×4</span>
          or <span class="mono">5×5</span> tiles.
        </p>
        <p>
          This project develops a three-part series of mathematical notes at <span class="mono">r = 1</span>,
          machine-verifies the structural theorems in pure Lean&nbsp;4 with zero <span class="mono">sorry</span>s,
          and implements a conformance-tested TypeScript engine powering both the interactive 2D explorer
          and the WebXR VR &amp; desktop game <a href="${PROJECT_LINKS.game}">Impossible Descent</a>.
        </p>
      </section>

      <section class="section">
        <h2>Interactive Companions</h2>
        <div class="companion-grid">
          <article class="companion-card">
            <div class="paper-item-num">WebXR VR &amp; Desktop</div>
            <h3>Impossible Descent</h3>
            <p>
              Walk an impossible lantern-lit dungeon inside a finite physical play area. Runs in
              room-scale WebXR VR headsets (with passthrough boundary support) or desktop WASD.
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
        <h2>Mathematical Notes (<span class="mono">r = 1</span>)</h2>
        <div class="paper-list">
          <article class="paper-item">
            <div>
              <div class="paper-item-num">Part I · Foundations</div>
              <h3>Visibility Equivalence, Finite Memory, and the Small-Grid Trichotomy</h3>
              <p>
                Proves <span class="mono">V<sub>+</sub></span> is degenerate, corner occlusion is redundant
                (<span class="mono">V<sub>□</sub> = V<sub>occ</sub></span>), and realizability collapses
                to avoiding 3-step U-turns (order-3 SFT <span class="mono">𝒢<sub>N</sub></span>).
                Establishes the sharp trichotomy across <span class="mono">G<sub>2</sub></span>
                (max length 2), <span class="mono">G<sub>3</sub></span> (static perimeter cycles),
                and <span class="mono">G<sub>4</sub></span> (minimal dynamic grid,
                <span class="mono">2<sup>ℵ₀</sup></span> aperiodic walks, growth
                <span class="mono">λ<sub>4</sub> ≈ 1.2852</span>).
              </p>
            </div>
            <div class="paper-item-actions">
              <a class="btn btn-sm" href="${PROJECT_LINKS.papers.p1}" target="_blank" rel="noopener">Read PDF</a>
              <button class="btn btn-sm btn-subtle" data-launch-preset="g4-fig8">Explore G₄ Fig-8 →</button>
            </div>
          </article>

          <article class="paper-item">
            <div>
              <div class="paper-item-num">Part II · Interestingness, Winding &amp; Generation</div>
              <h3>Revisit Horizons, Cable-Safe Winding, and Markov Generation</h3>
              <p>
                Proves automatic <span class="mono">K ≤ 6</span> non-adjacency (revisit gap ≥ 8),
                the winding dichotomy (<span class="mono">G<sub>4</sub></span> spins linearly at ≥ 1/3
                quarter-turn/step, whereas <span class="mono">G<sub>5</sub></span> admits a 16-step
                zero-winding S-loop with <span class="mono">|W(t)| ≤ 2</span>), impossibility of exact
                uniform tile coverage on every finite grid, and exact Parry/tilted chains inside the
                cable-safe product automaton <span class="mono">𝒢<sub>N</sub><sup>(W<sub>max</sub>)</sup></span>.
              </p>
            </div>
            <div class="paper-item-actions">
              <a class="btn btn-sm" href="${PROJECT_LINKS.papers.p2}" target="_blank" rel="noopener">Read PDF</a>
              <button class="btn btn-sm btn-subtle" data-launch-preset="g5-sloop">Explore G₅ S-Loop →</button>
            </div>
          </article>

          <article class="paper-item">
            <div>
              <div class="paper-item-num">Part III · Floor Plans</div>
              <h3>Branching Trees, Dead-End Spurs, and Rigid Multi-Tile Rooms</h3>
              <p>
                Generalizes to arbitrary floor-plan immersions <span class="mono">(H, φ)</span>: proves
                Universal <span class="mono">r = 1</span> Collapse ((F1)+(C2) ⇒ (C3) and
                <span class="mono">V<sub>□</sub> = V<sub>occ</sub></span> for every graph),
                <span class="mono">O(L)</span> alcove grafting, the spur-depth staircase (0/1/2/∞),
                minimal grid <span class="mono">G<sub>5,3</sub></span> for infinite binary trees,
                doorway clearance <span class="mono">d₁(c₂, R) &gt; 1</span>, universal room-margin
                bound <span class="mono">max(N−a, M−b) ≥ 2</span>, <span class="mono">G<sub>4</sub></span>
                room chirality persistence, and guaranteed ≤ 4–5-step steering into final rooms.
              </p>
            </div>
            <div class="paper-item-actions">
              <a class="btn btn-sm" href="${PROJECT_LINKS.papers.p3}" target="_blank" rel="noopener">Read PDF</a>
              <button class="btn btn-sm btn-subtle" data-launch-preset="g5-floorplan">Explore Rooms →</button>
            </div>
          </article>
        </div>
      </section>

      <section class="section">
        <h2>Verification &amp; Additional Material</h2>
        <table class="booktabs">
          <thead>
            <tr>
              <th>Layer</th>
              <th>Location</th>
              <th>Role &amp; Guarantees</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>LaTeX Notes</strong></td>
              <td class="mono">docs/01..03/</td>
              <td>Three modular mathematical notes with auto-generated data tables and TikZ figures.</td>
            </tr>
            <tr>
              <td><strong>Lean 4 Proofs</strong></td>
              <td class="mono">lean/VisionSpaces/</td>
              <td>6 pure Lean 4 modules, 180+ declarations, zero <span class="mono">sorry</span>s, automated <span class="mono">\\leanref</span> sync.</td>
            </tr>
            <tr>
              <td><strong>Python Oracle</strong></td>
              <td class="mono">src/ → data/conformance.json</td>
              <td>Exact verification, Perron–Frobenius / LP spectral analysis, and cross-language test vectors.</td>
            </tr>
            <tr>
              <td><strong>TS Engine &amp; Apps</strong></td>
              <td class="mono">web/packages/engine/</td>
              <td>Dynamic solver for arbitrary <span class="mono">N×M</span> or obstacle-masked play areas; powers the 2D Explorer and Impossible Descent.</td>
            </tr>
          </tbody>
        </table>

        <div class="material-block">
          <div class="material-heading">Study &amp; Reference Material (Part I Companion)</div>
          <ul class="material-list">
            <li>
              <a href="${PROJECT_LINKS.papers.cheatsheet}" target="_blank" rel="noopener">1-Page Notation &amp; Lean 4 Cheat Sheet (PDF)</a>
              <span>— quick-reference dictionary of symbols, conditions, and Lean identifiers.</span>
            </li>
            <li>
              <a href="${PROJECT_LINKS.papers.exercises}" target="_blank" rel="noopener">Learning Workbook — Exercises (PDF)</a>
              <span>&amp;</span>
              <a href="${PROJECT_LINKS.papers.hints}" target="_blank" rel="noopener">Hints &amp; Solutions (PDF)</a>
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
          <h2 style="margin:0;">Citation &amp; Authorship</h2>
          <button class="btn btn-sm btn-subtle" id="copy-bib">Copy BibTeX</button>
        </div>
        <div class="bibtex-box" id="bibtex-content">${BIBTEX.replace(/</g, "&lt;")}</div>
        <p class="disclosure-note">
          <strong>Authorship &amp; AI Assistance.</strong> Conceived, directed, reviewed, and curated
          by Holger Dammertz, developed in collaboration with Google Gemini (AI-assisted proof drafting,
          LaTeX exposition, Lean&nbsp;4 formalization, and TypeScript/WebXR implementation). Every core
          structural theorem is independently checked by the Lean&nbsp;4 kernel (zero
          <span class="mono">sorry</span>s) and cross-verified against an automated Python/TypeScript
          conformance suite.
        </p>
      </section>
    </main>
  `;

  const playerEl = container.querySelector<HTMLElement>("#teaser-player")!;
  const godEl = container.querySelector<HTMLElement>("#teaser-god")!;
  const sliderEl = container.querySelector<HTMLInputElement>("#teaser-slider")!;
  const stepEl = container.querySelector<HTMLElement>("#teaser-step")!;
  const capEl = container.querySelector<HTMLElement>("#teaser-caption")!;
  const playBtn = container.querySelector<HTMLButtonElement>("#teaser-play")!;

  const stopAuto = (): void => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    playBtn.textContent = "Play";
  };

  const startAuto = (): void => {
    if (timer !== null) return;
    playBtn.textContent = "Pause";
    timer = window.setInterval(() => {
      const maxStep = Math.max(0, session.getTimeline().length - 1);
      stepIdx = stepIdx >= maxStep ? 0 : stepIdx + 1;
      renderTeaser();
    }, 680);
  };

  const renderTeaser = (): void => {
    const tl = session.getTimeline();
    const maxStep = Math.max(0, tl.length - 1);
    stepIdx = Math.min(stepIdx, maxStep);
    sliderEl.max = String(maxStep);
    sliderEl.value = String(stepIdx);
    const nid = tl[stepIdx] ?? 0;

    playerEl.innerHTML = renderPlayerViewSvg(session, nid, "tpv");
    godEl.innerHTML = renderGodViewSvg(session, nid, stepIdx, {
      showOverlap: true,
      svgIdPrefix: "tgv",
    });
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
      renderTeaser();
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

  renderTeaser();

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
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
