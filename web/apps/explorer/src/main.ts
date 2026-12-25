import "./styles.css";
import { PROJECT_LINKS } from "./config.js";
import { mountExplorer } from "./explorer.js";
import { mountLandingPage } from "./landing.js";

type Route = { view: "landing" } | { view: "explorer"; presetId?: string };

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#/, "");
  if (raw.startsWith("explorer")) {
    const [, query] = raw.split("?");
    const params = new URLSearchParams(query ?? "");
    return { view: "explorer", presetId: params.get("preset") ?? undefined };
  }
  return { view: "landing" };
}

function navigate(route: Route): void {
  if (route.view === "landing") {
    window.location.hash = "";
  } else {
    window.location.hash = route.presetId
      ? `explorer?preset=${encodeURIComponent(route.presetId)}`
      : "explorer";
  }
}

const app = document.querySelector<HTMLElement>("#app")!;
let cleanupView: (() => void) | null = null;

function renderShell(): void {
  if (cleanupView) {
    cleanupView();
    cleanupView = null;
  }

  const route = parseHash();
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a href="#" class="brand" id="nav-brand">Vision-Bounded Impossible Spaces</a>
        <nav class="nav-links">
          <button id="nav-overview" class="${route.view === "landing" ? "active" : ""}">Overview</button>
          <button id="nav-explorer" class="${route.view === "explorer" ? "active" : ""}">2D Explorer</button>
          <a href="${PROJECT_LINKS.papers.p1}" target="_blank" rel="noopener">Papers</a>
          <a href="${PROJECT_LINKS.game}" title="WebXR VR Game (upcoming)">VR Game<span class="tag-muted">soon</span></a>
          <a href="${PROJECT_LINKS.github}" target="_blank" rel="noopener">GitHub</a>
        </nav>
      </div>
    </header>
    <div id="view-root"></div>
    <footer class="footer">
      <span>Vision-Bounded Impossible Spaces — Mathematical Formalization &amp; Interactive Companion</span>
      <span>Code &amp; Lean 4: MIT · Papers &amp; Diagrams: CC BY 4.0</span>
    </footer>
  `;

  app.querySelector("#nav-brand")?.addEventListener("click", (e) => {
    e.preventDefault();
    navigate({ view: "landing" });
  });
  app.querySelector("#nav-overview")?.addEventListener("click", () => navigate({ view: "landing" }));
  app.querySelector("#nav-explorer")?.addEventListener("click", () => navigate({ view: "explorer" }));

  const viewRoot = app.querySelector<HTMLElement>("#view-root")!;
  if (route.view === "explorer") {
    cleanupView = mountExplorer(viewRoot, route.presetId ?? "g5-floorplan");
  } else {
    cleanupView = mountLandingPage(viewRoot, {
      onOpenExplorer: (presetId) => navigate({ view: "explorer", presetId }),
    });
  }
}

window.addEventListener("hashchange", renderShell);
renderShell();
