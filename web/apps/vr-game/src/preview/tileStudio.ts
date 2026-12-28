import { RenderQuality, prepareCasters, shadowSizes, shadowNames, strengths } from "../graphics/renderQuality.js";
import { FrameMeter } from "../graphics/frameMeter.js";
import * as THREE from "three";
import { poseMechanisms } from "../generators/core/mechanismPose.js";
import { wallProfile } from "./inspection.js";
import { makeCell, makeDeco } from "./fixtures.js";
import { buildShowcase, shots } from "./showcase.js";
import { DEFAULT_CEILING_HEIGHT, DEFAULT_TILE_SIZE, MIN_TILE_SIZE, MAX_TILE_SIZE, type GridTransform } from "../core/types.js";
import type { DepthTier, PropCategory } from "../generators/core/types.js";
import {
  GENERATOR_BUDGET_GUIDELINES,
  guidelineForPropCategory,
} from "../generators/core/types.js";
import { getPropGenerator, listPropGenerators, listWallKits } from "../generators/core/registry.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
import { FOG_FAR_RATIO, FOG_NEAR_RATIO } from "../graphics/lighting.js";
import { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildTileAssembly, type TileBuildInput } from "../graphics/tileBuilder.js";

type LightMode = "lantern" | "fog" | "studio" | "normal";
type StudioMode = "full" | "tiles" | "props" | "walls";
type PanelFilter = "all" | "0" | "1" | "2" | "3";

interface StudioPanel {
  readonly id: number;
  title: string;
  subtitle: string;
  readonly scene: THREE.Scene;
  readonly camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  readonly lanternLight: THREE.PointLight;
  readonly lanternBasePos: THREE.Vector3;
  readonly bulb: THREE.Mesh;
  readonly hemiLight: THREE.HemisphereLight;
  readonly ambientLight: THREE.AmbientLight;
  readonly dirLight: THREE.DirectionalLight;
  readonly baseTarget: THREE.Vector3;
  readonly baseCamPos: THREE.Vector3;
  readonly orthoHalfH: number;
  propRadius?: number;
  releaseProp?: () => void;
  readonly worldRoot: THREE.Group;
  drawCalls: number;
  triangles: number;
  advisoryText: string;
}

const DEPTH_TIERS: readonly DepthTier[] = ["upper", "damp", "deep"];

const DEPTH_TIER_NAMES: Readonly<Record<DepthTier, string>> = {
  upper: "Dry stone",
  damp: "Moss & seepage",
  deep: "Weathered",
};

function injectStyles(): void {
  const style = document.createElement("style");
  style.textContent = `
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
      background: #0c0e12; color: #ece5d8;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    canvas { display: block; }
    #studio-toolbar {
      position: fixed; top: 0; left: 0; right: 0; min-height: 42px;
      display: flex; align-items: center; gap: 5px; padding: 0 8px;
      background: rgba(16, 18, 23, 0.94); border-bottom: 1px solid rgba(184, 150, 90, 0.45);
      z-index: 20; font-size: 11px; flex-wrap: wrap; padding-block: 4px; box-sizing: border-box;
    }
    #studio-toolbar .brand {
      font-family: Georgia, serif; font-weight: 600; color: #f0d399;
      margin-right: 3px; white-space: nowrap; font-size: 12px;
    }
    #studio-toolbar label {
      display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; color: #cbc2b2;
    }
    #studio-toolbar select, #studio-toolbar button, #studio-toolbar input {
      background: #1e222a; color: #f2ece1; border: 1px solid rgba(184, 150, 90, 0.55);
      padding: 2px 6px; font-size: 11px; cursor: pointer; white-space: nowrap;
    }
    #studio-toolbar button.active {
      background: #c29345; color: #12100c; border-color: #f0d399; font-weight: 600;
    }
    #studio-toolbar .spacer { flex: 1; }
    #studio-toolbar a { color: #d9b87a; text-decoration: none; white-space: nowrap; }
    #studio-labels {
      position: fixed; inset: 42px 0 0 0; pointer-events: none; z-index: 10;
    }
    .panel-badge {
      position: absolute; padding: 5px 9px;
      background: rgba(12, 14, 18, 0.78); border: 1px solid rgba(184, 150, 90, 0.45);
      font-size: 11px; line-height: 1.3; pointer-events: auto; cursor: pointer;
    }
    .panel-badge strong { color: #f2d9a2; display: block; font-size: 12px; }
    .panel-badge span { color: #bcb3a2; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 10.5px; }
  `;
  document.head.appendChild(style);
}

function createPanel(
  id: number,
  title: string,
  subtitle: string,
  isOrtho: boolean,
  baseCamPos: THREE.Vector3,
  baseTarget: THREE.Vector3,
  lanternBasePos: THREE.Vector3,
  orthoHalfH = 1.45
): StudioPanel {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x11141a);

  const camera = isOrtho
    ? new THREE.OrthographicCamera(-orthoHalfH, orthoHalfH, orthoHalfH, -orthoHalfH, 0.05, 40)
    : new THREE.PerspectiveCamera(64, 1, 0.04, 25);
  camera.position.copy(baseCamPos);
  camera.lookAt(baseTarget);

  const hemiLight = new THREE.HemisphereLight(0xf6efe2, 0x30333b, 0.9);
  const ambientLight = new THREE.AmbientLight(0x28231d, 0.16);
  const dirLight = new THREE.DirectionalLight(0xfff4e0, 0.75);
  dirLight.position.set(2.5, 4.2, 3.2);
  const lanternLight = new THREE.PointLight(0xffce93, 4.0, 2.8, 1.75);
  lanternLight.position.copy(lanternBasePos);

  // Small visible warm bulb marker so you see exact lantern placement in cutaway views
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.032, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false })
  );
  lanternLight.add(bulb);

  scene.add(hemiLight, ambientLight, dirLight, lanternLight);

  const worldRoot = new THREE.Group();
  scene.add(worldRoot);

  return {
    id,
    title,
    subtitle,
    scene,
    camera,
    lanternLight,
    lanternBasePos: lanternBasePos.clone(),
    bulb,
    hemiLight,
    ambientLight,
    dirLight,
    baseTarget: baseTarget.clone(),
    baseCamPos: baseCamPos.clone(),
    orthoHalfH,
    worldRoot,
    drawCalls: 0,
    triangles: 0,
    advisoryText: "",
  };
}

function buildDioramaTiles(
  panelIdx: number,
  depthTier: DepthTier,
  tileSize: number,
  seed: number,
  mats: MaterialLibrary
): { group: THREE.Group; drawCalls: number; triangles: number } {
  const group = new THREE.Group();
  let drawCalls = 0;
  let triangles = 0;

  const addTile = (input: TileBuildInput, tf: GridTransform): void => {
    const built = buildTileAssembly(input, seed, tf, mats);
    group.add(built.group);
    drawCalls += built.stats.drawCalls;
    triangles += built.stats.triangles;
  };

  if (panelIdx === 0) {
    // 1. Four Reference Wall Archetypes Side-by-Side (4x1 straight corridor on 3D flagstone floors)
    const tf: GridTransform = { width: 4, height: 1, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 10, "corridor", { N: true, S: true, W: true, E: false }),
        virtualCoord: [0, 0],
        backboneIndex: 10,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "W"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "loose_stone" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 0, 11, "corridor", { N: true, S: true, W: false, E: false }),
        virtualCoord: [1, 0],
        backboneIndex: 11,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "concave_niche" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(2, 0, 12, "corridor", { N: true, S: true, W: false, E: false }),
        virtualCoord: [2, 0],
        backboneIndex: 12,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "buttress_wall" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(3, 0, 13, "corridor", { N: true, S: true, W: false, E: true }),
        virtualCoord: [3, 0],
        backboneIndex: 13,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "drainage_vent" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
  } else if (panelIdx === 1) {
    // 2. Protruding OUTER (Convex) 90-Degree Corner!
    // L-corridor (0,0) -> (0,1) -> (1,1) wrapping around solid corner tile W=(1,0).
    // Camera looks from NW (-X, -Z) straight at the protruding convex corner edge (0, y, 0)
    // where A=(0,0)'s East wall meets C=(1,1)'s South wall!
    const tf: GridTransform = { width: 2, height: 2, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 19, "corridor", { N: false, E: true, S: true, W: true }),
        virtualCoord: [0, 0],
        backboneIndex: 19,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "W"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { E: "concave_niche" },
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(0, 1, 20, "corridor", { N: true, W: true, S: false, E: false }),
        virtualCoord: [0, 1],
        backboneIndex: 20,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["N", "W"] },
        forcedDecoration: makeDeco(depthTier, {
          floorKit: "flagstone",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 1, 21, "corridor", { N: true, E: true, S: true, W: false }),
        virtualCoord: [1, 1],
        backboneIndex: 21,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["N", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { S: "buttress_wall" },
          floorKit: "cobble",
        }),
      },
      tf
    );
  } else if (panelIdx === 2) {
    // 3. Corridor -> Vaulted 2x2 Room + Doorway Arch Lintel & Open Interior Corners
    const tf: GridTransform = { width: 2, height: 3, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 30, "corridor", { N: false, S: true, W: true, E: true }),
        virtualCoord: [0, 0],
        backboneIndex: 30,
        doorwayArches: ["N"],
        doorwayMarks: { N: "forward" },
        cutaway: { hideCeiling: true, hideWalls: ["S", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { W: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "timber_rafters",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(0, 1, 31, "room", { N: false, S: false, W: true, E: false }, 1),
        virtualCoord: [0, 1],
        backboneIndex: null,
        doorwayArches: ["S"],
        cutaway: { hideCeiling: true },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { W: "brick_cracked" },
          floorKit: "flagstone",
          ceilingKit: "room_vault",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 1, 32, "room", { N: false, S: true, W: false, E: true }, 1),
        virtualCoord: [1, 1],
        backboneIndex: null,
        doorwayArches: [],
        cutaway: { hideCeiling: true, hideWalls: ["S", "E"] },
        forcedDecoration: makeDeco(depthTier, {
          floorKit: "flagstone",
          ceilingKit: "room_vault",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(0, 2, 33, "room", { N: true, S: false, W: true, E: false }, 1),
        virtualCoord: [0, 2],
        backboneIndex: null,
        doorwayArches: [],
        cutaway: { hideCeiling: false },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "concave_niche", W: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "room_vault",
          roomCornerPillar: true,
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 2, 34, "room", { N: true, S: false, W: false, E: true }, 1),
        virtualCoord: [1, 2],
        backboneIndex: null,
        doorwayArches: [],
        cutaway: { hideCeiling: false, hideWalls: ["E"] },
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "roman_plaque" },
          romanLabel: "XXV",
          floorKit: "flagstone",
          ceilingKit: "room_vault",
        }),
      },
      tf
    );
  } else {
    // 4. First-Person Grazing Lantern Close-Up (enclosed 3x1 corridor, realistic 25cm distance!)
    const tf: GridTransform = { width: 3, height: 1, tileSize, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    addTile(
      {
        cell: makeCell(0, 0, 40, "corridor", { N: true, S: true, W: true, E: false }),
        virtualCoord: [0, 0],
        backboneIndex: 40,
        doorwayArches: [],
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "loose_stone", S: "buttress_wall", W: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "slab",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(1, 0, 41, "corridor", { N: true, S: true, W: false, E: false }),
        virtualCoord: [1, 0],
        backboneIndex: 41,
        doorwayArches: [],
        forcedDecoration: makeDeco(depthTier, {
          wallKits: {
            N: depthTier === "damp" ? "irregular_stones" : "buttress_wall",
            S: "drainage_vent",
          },
          floorKit: "flagstone",
          ceilingKit: "shaft",
        }),
      },
      tf
    );
    addTile(
      {
        cell: makeCell(2, 0, 42, "corridor", { N: true, S: true, W: false, E: true }),
        virtualCoord: [2, 0],
        backboneIndex: 42,
        doorwayArches: [],
        forcedDecoration: makeDeco(depthTier, {
          wallKits: { N: "concave_niche", E: "drainage_vent", S: "brick_plain" },
          floorKit: "flagstone",
          ceilingKit: "slab",
        }),
      },
      tf
    );
  }

  return { group, drawCalls, triangles };
}

function disposeGroup(g: THREE.Group): void {
  while (g.children.length > 0) {
    const child = g.children.pop()!;
    child.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
      }
    });
  }
}

function bootstrapStudio(): void {
  injectStyles();

  const params = new URLSearchParams(window.location.search);
  let depthTier: DepthTier = DEPTH_TIERS.includes(params.get("tier") as DepthTier)
    ? (params.get("tier") as DepthTier)
    : "upper";
  let lightMode: LightMode = (["lantern", "fog", "studio", "normal"] as const).includes(
    params.get("light") as LightMode
  )
    ? (params.get("light") as LightMode)
    : "lantern";
  let panelFilter: PanelFilter = (["all", "0", "1", "2", "3"] as const).includes(
    params.get("panel") as PanelFilter
  )
    ? (params.get("panel") as PanelFilter)
    : "all";
  let studioMode: StudioMode = (["full", "tiles", "props", "walls"] as const).includes(
    params.get("mode") as StudioMode
  )
    ? (params.get("mode") as StudioMode)
    : "tiles";
  let propCategory: "all" | PropCategory = (
    ["all", "hero", "interactive", "dynamic", "collectible", "decor"] as const
  ).includes(params.get("cat") as "all" | PropCategory)
    ? (params.get("cat") as "all" | PropCategory)
    : "all";
  let catalogPage = Math.max(0, Math.floor(Number(params.get("page")) || 0));
  const initialSeed = Number(params.get("seed") ?? 42);
  let catalogSeed = Number.isFinite(initialSeed) ? Math.trunc(initialSeed) : 42;
  let showSockets = params.get("sockets") === "1";
  let pose = THREE.MathUtils.clamp(Number(params.get("pose")) || 0, 0, 1);
  let span = params.get("span") === "2" ? 2 : 3;
  let showScaleRef = params.get("scale") === "1";
  const deepLinkPropId = params.get("prop");
  let tileSize = Number(params.get("tile")) || DEFAULT_TILE_SIZE;
  tileSize = Math.max(MIN_TILE_SIZE, Math.min(MAX_TILE_SIZE, tileSize));
  let wireframe = params.get("wire") === "1";
  let jitter = params.get("jitter") === "1";
  let sweepLight = params.get("sweep") === "1";
  const views = ["Overview", "Left", "Center", "Right", "Join"];
  let wallView = Math.max(0, views.findIndex(v => v.toLowerCase() === params.get("view")));
  let shot = shots.find(item => item.id === params.get("shot")) ?? shots[0];
  const fullCamera = new THREE.PerspectiveCamera(62, 1, 0.035, 30);
  let rig: THREE.Group | undefined;
  const wallCamera = new THREE.PerspectiveCamera(82, 1, 0.02, 25);
  ensureGeneratorsRegistered();

  const wallIndex = listWallKits().findIndex(k => k.id === params.get("wall"));
  if (wallIndex >= 0) {
    studioMode = "walls";
    catalogPage = Math.floor(wallIndex / 4);
    panelFilter = String(wallIndex % 4) as PanelFilter;
  } else if (deepLinkPropId) {
    studioMode = "props";
    propCategory = "all";
    const allProps = listPropGenerators();
    const idx = allProps.findIndex((p) => p.id === deepLinkPropId);
    if (idx >= 0) {
      catalogPage = Math.floor(idx / 4);
      panelFilter = String(idx % 4) as PanelFilter;
    }
  }

  if (studioMode === "full" && !params.has("light") && !params.has("shadow")) lightMode = "studio";
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true, // allows clean PNG export & automated screenshot capture
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setScissorTest(true);
  document.body.appendChild(renderer.domElement);

  const mats = new MaterialLibrary(renderer, 1024);
  const quality = new RenderQuality(mats, params);
  const meter = new FrameMeter(renderer);
  mats.ensureFloorReady();
  const warmupInfo = mats.getWarmupStatus();

  // Normal-map inspection material cache (neutral matte gray + original normalMap)
  const normalMatCache = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();
  const getNormalInspectMat = (orig: THREE.Material): THREE.Material => {
    const cached = normalMatCache.get(orig);
    if (cached) return cached;
    const std = orig as THREE.MeshStandardMaterial;
    const m = new THREE.MeshStandardMaterial({
      color: 0x90949a,
      normalMap: std.normalMap ?? null,
      normalScale: std.normalScale ? std.normalScale.clone() : new THREE.Vector2(1, 1),
      roughness: 0.48,
      metalness: 0.0,
      vertexColors: false,
    });
    normalMatCache.set(orig, m);
    return m;
  };

  const panels: StudioPanel[] = [
    createPanel(
      0,
      "1. Four Stone Wall Archetypes & 3D Flagstones",
      "Ortho cutaway · Loose stone · Arched Alcove · Reinforced Buttress · Drainage & Vent",
      true,
      new THREE.Vector3(0.0, 1.95, 3.0),
      new THREE.Vector3(0.0, 1.02, -0.05),
      new THREE.Vector3(-0.08, 1.25, 0.22),
      1.55
    ),
    createPanel(
      1,
      "2. Outer (Convex) 90° Corner & Floor Wrap",
      "Ortho cutaway · Protruding outer corner seam · Dual walls · Z-Fight Jitter test",
      true,
      new THREE.Vector3(-2.15, 1.95, -2.15),
      new THREE.Vector3(0.05, 0.96, 0.05),
      new THREE.Vector3(-0.28, 1.22, -0.28),
      1.42
    ),
    createPanel(
      2,
      "3. Corridor → Vaulted 2×2 Room & Inner Corner",
      "Ortho cutaway · Concave corner quoins · Arched alcove · Roman plaque · 3D floor",
      true,
      new THREE.Vector3(2.55, 2.25, 2.65),
      new THREE.Vector3(0.0, 1.12, -0.2),
      new THREE.Vector3(-0.1, 1.25, -0.15),
      1.62
    ),
    createPanel(
      3,
      "4. First-Person Grazing Lantern (25 cm)",
      "Real eye-level perspective · Irregular 3D bricks · Arched alcove · 3D flagstones",
      false,
      new THREE.Vector3(-0.42, 1.44, 0.09),
      new THREE.Vector3(0.32, 1.12, -0.22),
      new THREE.Vector3(-0.14, 1.2, -0.06)
    ),
  ];

  // Interactive orbit state (dragging rotates camera around active panel's target)
  let orbitYaw = 0;
  let orbitPitch = 0;
  let orbitZoom = 1.0;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  renderer.domElement.addEventListener("mousedown", (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    orbitYaw -= (e.clientX - lastX) * 0.008;
    orbitPitch = Math.max(-0.7, Math.min(0.7, orbitPitch + (e.clientY - lastY) * 0.008));
    lastX = e.clientX;
    lastY = e.clientY;
  });
  renderer.domElement.addEventListener(
    "wheel",
    (e) => {
      orbitZoom = Math.max(0.45, Math.min(2.0, orbitZoom * (1 + Math.sign(e.deltaY) * 0.08)));
    },
    { passive: true }
  );

  // Build toolbar UI
  const toolbar = document.querySelector<HTMLElement>("#studio-toolbar")!;
  const labelsLayer = document.querySelector<HTMLElement>("#studio-labels")!;

  let toolbarHeight = 42;
  toolbar.innerHTML = `
    <span class="brand">Generator Studio</span>
    <label>Mode
      <select id="sel-mode">
        <option value="full" ${studioMode === "full" ? "selected" : ""}>Full Preview</option>
        <option value="tiles" ${studioMode === "tiles" ? "selected" : ""}>Tiles (4-Up)</option>
        <option value="props" ${studioMode === "props" ? "selected" : ""}>Props (Catalog)</option>
        <option value="walls" ${studioMode === "walls" ? "selected" : ""}>Wall Kits (Catalog)</option>
      </select>
    </label>
    <select id="shot" aria-label="Dungeon scene">
      ${shots.map(item => `<option value="${item.id}" ${shot === item ? "selected" : ""}>${item.name}</option>`).join("")}
    </select>
    <label id="wrap-cat" style="display:${studioMode === "props" ? "inline-flex" : "none"}">Cat
      <select id="sel-cat">
        ${(["all", "hero", "interactive", "dynamic", "collectible", "decor"] as const)
          .map((c) => `<option value="${c}" ${c === propCategory ? "selected" : ""}>${c}</option>`)
          .join("")}
      </select>
    </label>
    <span id="prop-controls" style="flex-wrap:wrap;align-items:center;gap:4px">
      <select id="wall-pick" aria-label="Inspect wall"><option value="">All walls</option>
        ${listWallKits().map((k,i) => `<option value="${i}">${k.label}</option>`).join("")}
      </select>
      <select id="span" aria-label="Preferred wall span"><option value="2">2 tiles</option><option value="3">3 tiles</option></select>
      <label id="pose-wrap">Action <input id="pose" type="range" min="0" max="1" step="0.01" value="${pose}" style="width:82px"></label>
      <label>Seed <input type="number" id="prop-seed" value="${catalogSeed}" style="width:54px"></label>
      <button id="btn-sockets" class="${showSockets ? "active" : ""}">Sockets</button>
      <button id="btn-scale" class="${showScaleRef ? "active" : ""}" title="Show 50cm tile grid (10cm cells), 18cm lantern silhouette & 8.5cm VR palm reference">Scale</button>
      <select id="wall-view" aria-label="Wall inspection position">
        ${views.map((v, i) => `<option ${wallView === i ? "selected" : ""}>${v}</option>`).join("")}
      </select>
    </span>
    <span id="wrap-pager" style="display:${studioMode === "tiles" ? "none" : "inline-flex"};align-items:center;gap:3px;">
      <button id="btn-prev-page" title="Previous 4 catalog items">◀</button>
      <span id="lbl-page" style="color:#d9b87a;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:10.5px;">1/1</span>
      <button id="btn-next-page" title="Next 4 catalog items">▶</button>
    </span>
    <label id="wrap-wear">Wear
      <select id="sel-tier">
        ${DEPTH_TIERS.map((t) => `<option value="${t}" ${t === depthTier ? "selected" : ""}>${DEPTH_TIER_NAMES[t]}</option>`).join("")}
      </select>
    </label>
    <label>Light
      <select id="sel-light">
        <option value="lantern" ${lightMode === "lantern" ? "selected" : ""}>Lantern</option>
        <option value="fog" ${lightMode === "fog" ? "selected" : ""}>Lantern + Fog</option>
        <option value="studio" ${lightMode === "studio" ? "selected" : ""}>Studio</option>
        <option value="normal" ${lightMode === "normal" ? "selected" : ""}>Normals</option>
      </select>
    </label>
    <label>Tile
      <select id="sel-tile">
        ${[...new Set([MIN_TILE_SIZE, 0.65, 0.8, MAX_TILE_SIZE, tileSize])].sort((a,b) => a-b).map((s) => `<option value="${s}" ${Math.abs(s - tileSize) < 0.01 ? "selected" : ""}>${Math.round(s * 100)}cm</option>`).join("")}
      </select>
    </label>
    <label>Lantern shadows
      <select id="quality">
        <option value="inactive" disabled>Choose lantern preset</option>
        ${shadowSizes.map((n,i) => `<option value="${n}" ${quality.size === n ? "selected" : ""}>${shadowNames[i]} · ${n || "Off"}</option>`).join("")}
      </select>
    </label>
    <label>Strength
      <select id="strength">
        ${strengths.map(n => `<option value="${n}" ${quality.strength === n ? "selected" : ""}>${Math.round(n*100)}%</option>`).join("")}
      </select>
    </label>
    <button id="depth">${quality.label("depth")}</button>
    <button id="batch">${quality.label("batch")}</button>
    <output id="meter" style="color:#a7d7bb;font:12px monospace;white-space:nowrap;min-width:315px">Sampling…</output>
    <button id="btn-wire" class="${wireframe ? "active" : ""}">Wire</button>
    <button id="btn-jitter" class="${jitter ? "active" : ""}" title="Micro-jitter camera to expose coplanar z-fighting">Jitter</button>
    <button id="btn-sweep" class="${sweepLight ? "active" : ""}">Sweep</button>
    <button id="btn-reset-cam">Reset</button>
    <button id="btn-export">PNG</button>
    <span class="spacer"></span>
    <span style="color:#9db89a;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:10.5px;white-space:nowrap;">${warmupInfo.backend.toUpperCase()} ${warmupInfo.resolution}² · ${warmupInfo.totalBakeMs.toFixed(0)}ms</span>
    <a href="./">← Game</a>
  `;

  function applyMaterialDiagnosticOverrides(root: THREE.Group): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.material || obj.userData.isScaleRef) return;
      if (!obj.userData.origMaterial) obj.userData.origMaterial = obj.material;
      const orig = obj.userData.origMaterial as THREE.Material;
      const activeMat = lightMode === "normal" ? getNormalInspectMat(orig) : orig;
      obj.material = activeMat;
      if ("wireframe" in activeMat) {
        (activeMat as THREE.MeshStandardMaterial).wireframe = wireframe;
      }
    });
  }

  function applyLightingToPanels(): void {
    const staged = studioMode === "full" && lightMode === "studio";
    if (rig) rig.visible = staged;
    meter.reset();
    const lanternMode = lightMode === "lantern" || lightMode === "fog";
    renderer.shadowMap.enabled = staged || (lanternMode && quality.size > 0);
    renderer.shadowMap.type = staged ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    toolbar.querySelector<HTMLSelectElement>("#strength")!.disabled = !quality.size || !lanternMode;
    const preset = toolbar.querySelector<HTMLSelectElement>("#quality")!;
    preset.value = lanternMode ? String(quality.size) : "inactive";
    preset.title = lanternMode
      ? "Shadow resolution per cube face" : "Choose a preset to switch to lantern light";
    toolbar.querySelector<HTMLOutputElement>("#meter")!.value = meter.text;
    for (const p of panels) {
      p.lanternLight.distance = Math.max(2.8, tileSize * 4);
      applyMaterialDiagnosticOverrides(p.worldRoot);
      quality.apply(p.lanternLight, lanternMode);
      if (lanternMode && quality.size) prepareCasters(p.worldRoot);
      if (lightMode === "studio") {
        p.scene.background = new THREE.Color(0x181c24);
        p.scene.fog = null;
        p.hemiLight.intensity = staged ? 0.31 : 1.35;
        p.ambientLight.intensity = 0.45;
        p.dirLight.intensity = staged ? 0.08 : 0.9;
        p.lanternLight.intensity = staged ? 0.37 : studioMode === "walls" && wallView ? 0.52 : 1.2;
      } else if (lightMode === "normal") {
        p.scene.background = new THREE.Color(0x14171d);
        p.scene.fog = null;
        p.hemiLight.intensity = 0.25;
        p.ambientLight.intensity = 0.05;
        p.dirLight.intensity = 0.35;
        p.lanternLight.intensity = studioMode === "walls" && wallView ? 0.22 : 1.6;
      } else if (lightMode === "fog") {
        p.scene.background = new THREE.Color(0x000000);
        p.scene.fog = new THREE.Fog(0x000000, tileSize * FOG_NEAR_RATIO, tileSize * FOG_FAR_RATIO);
        p.hemiLight.intensity = 0.0;
        p.ambientLight.intensity = 0;
        p.dirLight.intensity = 0.0;
        p.lanternLight.intensity = 2.3 + tileSize * 1.1;
      } else {
        // Grazing Lantern (calibrated to match LanternRig without close-wall white-out)
        p.scene.background = new THREE.Color(0x0e1015);
        p.scene.fog = null;
        p.hemiLight.intensity = 0.28;
        p.ambientLight.intensity = 0.16;
        p.dirLight.intensity = 0.22;
        p.lanternLight.intensity = studioMode === "walls" && wallView ? 0.46 : 2.85;
      }
    }
  }

  const defaultPanelMeta = panels.map((p) => ({
    title: p.title,
    subtitle: p.subtitle,
    cam: p.baseCamPos.clone(),
    light: p.lanternBasePos.clone(),
    target: p.baseTarget.clone(),
  }));

  function currentCatalogItemsCount(): number {
    if (studioMode === "props") {
      return listPropGenerators(propCategory === "all" ? undefined : propCategory).length;
    }
    if (studioMode === "walls") {
      return listWallKits().length;
    }
    return 4;
  }

  function syncCatalogToolbar(): void {
    const wrapCat = toolbar.querySelector<HTMLElement>("#wrap-cat");
    const wrapPager = toolbar.querySelector<HTMLElement>("#wrap-pager");
    const lblPage = toolbar.querySelector<HTMLElement>("#lbl-page");
    toolbar.querySelector<HTMLElement>("#wrap-wear")!.style.display = studioMode === "props" ? "none" : "inline-flex";
    toolbar.querySelector<HTMLElement>("#prop-controls")!.style.display = "inline-flex";
    const pick = toolbar.querySelector<HTMLSelectElement>("#wall-pick")!;
    pick.hidden = studioMode !== "walls";
    pick.value = panelFilter === "all" ? "" : String(catalogPage * 4 + Number(panelFilter));
    const spanSelect = toolbar.querySelector<HTMLSelectElement>("#span")!;
    spanSelect.hidden = studioMode !== "walls";
    spanSelect.value = String(span);
    toolbar.querySelector<HTMLElement>("#pose-wrap")!.style.display = studioMode === "tiles" ? "none" : "inline-flex";
    toolbar.querySelector<HTMLElement>("#btn-sockets")!.hidden = studioMode !== "props";
    toolbar.querySelector<HTMLElement>("#btn-scale")!.hidden = studioMode !== "props";
    toolbar.querySelector<HTMLElement>("#wall-view")!.hidden = studioMode !== "walls";
    if (wrapCat) wrapCat.style.display = studioMode === "props" ? "inline-flex" : "none";
    toolbar.querySelector<HTMLElement>("#shot")!.hidden = studioMode !== "full";
    if (wrapPager) wrapPager.style.display = studioMode === "tiles" || studioMode === "full" ? "none" : "inline-flex";
    const total = Math.max(1, currentCatalogItemsCount());
    const totalPages = Math.max(1, Math.ceil(total / 4));
    catalogPage = Math.max(0, Math.min(totalPages - 1, catalogPage));
    if (lblPage) lblPage.textContent = `${catalogPage + 1}/${totalPages} (${total})`;
  }

  function rebuildAllPanels(): void {
    syncCatalogToolbar();
    const allProps = listPropGenerators(propCategory === "all" ? undefined : propCategory);
    const allWalls = listWallKits();
    const pageOffset = catalogPage * 4;
    rig = undefined;

    for (const p of panels) {
      p.releaseProp?.();
      p.releaseProp = undefined;
      p.propRadius = undefined;
      disposeGroup(p.worldRoot);
      const def = defaultPanelMeta[p.id]!;
      p.lanternBasePos.copy(def.light);
      p.bulb.visible = studioMode !== "props";
      p.baseCamPos.copy(def.cam);
      p.baseTarget.copy(def.target);
      p.advisoryText = "";

      if (studioMode === "full") {
        if (p.id !== 0) continue;
        const set = buildShowcase(shot, depthTier, tileSize, catalogSeed, mats);
        p.worldRoot.add(set.group);
        p.releaseProp = set.release;
        p.bulb.visible = false;
        p.baseCamPos.copy(set.camera);
        p.baseTarget.copy(set.target);
        p.lanternBasePos.copy(set.lantern);
        rig = set.rig;
      } else if (studioMode === "props") {
        const spec = allProps[pageOffset + p.id];
        if (!spec) {
          p.title = "—";
          p.subtitle = "End of catalog page";
          p.drawCalls = 0;
          p.triangles = 0;
          continue;
        }
        const built = spec.build(mats, undefined, catalogSeed);
        const size = built.bounds.getSize(new THREE.Vector3());
        const center = built.bounds.getCenter(new THREE.Vector3());
        const radius = Math.max(0.01, Math.max(size.x, size.y, size.z) * 0.78);
        p.propRadius = radius;

        built.root.position.set(-center.x, -built.bounds.min.y, -center.z);
        p.worldRoot.add(built.root);
        const axes: THREE.AxesHelper[] = [];
        const scaleDisposables: Array<() => void> = [];
        const scaleGroup = new THREE.Group();
        scaleGroup.name = "studio_vr_scale_ref";
        scaleGroup.visible = showScaleRef;
        if (spec.id !== "lantern") {
          // 50cm x 50cm tile footprint with 10cm grid squares
          const grid = new THREE.GridHelper(tileSize, Math.max(4, Math.round(tileSize * 10)), 0xc89b4b, 0x4c4a46);
          grid.position.y = 0.0015;
          scaleGroup.add(grid);
          scaleDisposables.push(() => grid.dispose());

          // Ghost Hero Brass Lantern (18cm tall) for side-by-side chunkiness comparison
          const refLantern = getPropGenerator("lantern").build(mats);
          const refMat = new THREE.MeshBasicMaterial({
            color: 0xdcb46a,
            transparent: true,
            opacity: 0.24,
            wireframe: true,
            depthWrite: false,
            fog: false,
          });
          refLantern.root.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.material = refMat;
              obj.userData.isScaleRef = true;
            }
          });
          const lSize = refLantern.bounds.getSize(new THREE.Vector3());
          refLantern.root.position.set(
            -Math.max(0.14, size.x * 0.5 + lSize.x * 0.65 + 0.04),
            -refLantern.bounds.min.y,
            0
          );
          scaleGroup.add(refLantern.root);
          scaleDisposables.push(() => {
            refLantern.dispose();
            refMat.dispose();
          });

          // 8.5cm VR palm/fist sphere reference
          const palmGeo = new THREE.SphereGeometry(0.0425, 12, 10);
          const palmMat = new THREE.MeshBasicMaterial({
            color: 0x7ab8d9,
            transparent: true,
            opacity: 0.28,
            wireframe: true,
            depthWrite: false,
            fog: false,
          });
          const palm = new THREE.Mesh(palmGeo, palmMat);
          palm.userData.isScaleRef = true;
          palm.position.set(Math.max(0.11, size.x * 0.5 + 0.075), 0.0425, 0);
          scaleGroup.add(palm);
          scaleDisposables.push(() => {
            palmGeo.dispose();
            palmMat.dispose();
          });
        }
        p.worldRoot.add(scaleGroup);

        p.releaseProp = () => {
          for (const ax of axes) ax.dispose();
          for (const fn of scaleDisposables) fn();
          scaleGroup.removeFromParent();
          built.root.removeFromParent();
          built.dispose();
        };
        for (const sock of Object.values(built.sockets).flat()) {
          if (sock instanceof THREE.Object3D) {
            const ax = new THREE.AxesHelper(Math.min(0.12, radius * 0.4));
            ax.visible = showSockets;
            axes.push(ax);
            sock.add(ax);
          }
        }
        const plinth = new THREE.Mesh(
          new THREE.CylinderGeometry(radius * 1.15, radius * 1.25, 0.02, 24),
          mats.trimStone
        );
        plinth.position.y = -0.01;
        p.worldRoot.add(plinth);

        const midY = size.y * 0.5;
        p.baseTarget.set(0, midY, 0);
        const distance = Math.max(0.2, radius * 1.85);
        p.baseCamPos.set(distance * 0.45, midY + distance * 0.34, distance);
        p.lanternBasePos.set(-0.25, midY + 0.28, 0.25);
        const guide = guidelineForPropCategory(spec.category);
        const over =
          built.stats.drawCalls > guide.maxDrawCalls || built.stats.triangles > guide.targetTriangles;
        const statusTag = spec.artStatus === "polished" ? "[POLISHED]" : "[PLACEHOLDER]";
        const dimsCm = `${(size.x * 100).toFixed(1)}×${(size.y * 100).toFixed(1)}×${(size.z * 100).toFixed(1)} cm`;
        p.title = `${spec.label} ${statusTag}`;
        p.subtitle = `id: ${spec.id} (${spec.category}) · ${dimsCm} · sockets: ${spec.requiredSockets.join(", ")}${spec.artBrief ? ` · brief: ${spec.artBrief}` : ""}`;
        p.drawCalls = built.stats.drawCalls;
        p.triangles = built.stats.triangles;
        p.advisoryText = `${over ? "⚠" : "✓"} guide ≤${guide.maxDrawCalls}d / ≤${guide.targetTriangles}t`;
      } else if (studioMode === "walls") {
        const spec = allWalls[pageOffset + p.id];
        if (!spec) {
          p.title = "—";
          p.subtitle = "End of wall kit catalog";
          p.drawCalls = 0;
          p.triangles = 0;
          continue;
        }
        const join = wallView === 4 && !spec.supportedSpanLengths?.length;
        const spanLen = join ? 2 :
          spec.supportedSpanLengths && spec.supportedSpanLengths.length > 0
            ? spec.supportedSpanLengths.find(n => n === span) ?? Math.max(...spec.supportedSpanLengths)
            : 1;
        const tf: GridTransform = {
          width: spanLen,
          height: 1,
          tileSize,
          ceilingHeight: DEFAULT_CEILING_HEIGHT,
        };
        let totalDraws = 0;
        let totalTris = 0;
        for (let i = 0; i < spanLen; i++) {
          const built = buildTileAssembly(
            {
              cell: makeCell(i, 0, 100 + p.id * 10 + i, spanLen >= 2 ? "room" : "corridor", {
                N: true,
                E: false,
                S: false,
                W: false,
              }),
              virtualCoord: [i, 0],
              backboneIndex: 5 + i,
              doorwayArches: [],
              cutaway: { hideCeiling: true },
              forcedDecoration: makeDeco(join && i ? "damp" : depthTier, { wallKits: { N: join && i ? "brick_cracked" : spec.id }, romanLabel: "V" }),
              wallSpans:
                !join && spanLen >= 2
                  ? {
                      N: {
                        kitId: spec.id,
                        index: i,
                        length: spanLen,
                        spanSeed: catalogSeed,
                        isRoomWall: true,
                      },
                    }
                  : undefined,
            },
            catalogSeed,
            tf,
            mats
          );
          p.worldRoot.add(built.group);
          totalDraws += built.stats.drawCalls;
          totalTris += built.stats.triangles;
        }
        p.baseTarget.set(0, 1.12, -tileSize * 0.45);
        p.baseCamPos.set(0.55 + (spanLen - 1) * 0.28, 1.25, 1.35 + (spanLen - 1) * 0.45);
        if (wallView) {
          const x = wallView === 4 ? (2 - spanLen) * tileSize / 2 : (wallView - 2) * (spanLen - 1) * tileSize / 2;
          const focus = spec.id === "loose_stone" || spec.id === "fractured_cache" ? 1.20 : spec.id === "roman_plaque" ? 1.41
            : spec.id === "drainage_vent" ? (wallView === 1 ? 0.33 : 1.74) : 1.32;
          p.baseCamPos.set(x + (wallView === 4 ? 0.12 : 0), focus + 0.115, wallView === 4 ? 0.1 : 0);
          p.baseTarget.set(x, focus, -tileSize / 2);
          p.lanternBasePos.set(x - tileSize * 0.22, focus - 0.13, -tileSize * 0.09);
          p.bulb.visible = false;
        }
        const guide = GENERATOR_BUDGET_GUIDELINES.tileTotal;
        const over = totalTris > guide.targetTriangles * spanLen || totalDraws > guide.maxDrawCalls * spanLen;
        const statusTag = spec.artStatus === "placeholder" ? " [PLACEHOLDER]" : "";
        const { front, back } = wallProfile(p.worldRoot, tileSize);
        const limit = tileSize * spec.maxChestProtrusionRatio;
        const clearance = `${front > limit + 1e-6 ? "⚠ " : ""}${Math.round(front*1000)} / ${Math.round(limit*1000)} mm inward at rest · ${Math.round(back*1000)} mm recess`;
        const spanTag =
          join ? " · join with damp fractured stone" : spanLen >= 2 ? ` · span: ${spanLen} tiles` : "";
        p.title = `${spec.label ?? spec.id}${statusTag}`;
        p.subtitle = `id: ${spec.id}${spanTag} · ${clearance}${spec.artBrief ? ` · ${spec.artBrief}` : ""}`;
        p.drawCalls = totalDraws;
        p.triangles = totalTris;
        p.advisoryText = `${over ? "⚠" : "✓"} guide ≤${guide.maxDrawCalls * spanLen}d / ≤${guide.targetTriangles * spanLen}t`;
      } else {
        p.title = def.title;
        p.subtitle = def.subtitle;
        const built = buildDioramaTiles(p.id, depthTier, tileSize, catalogSeed, mats);
        p.worldRoot.add(built.group);
        p.drawCalls = built.drawCalls;
        p.triangles = built.triangles;
      }
    }
    for (const p of panels) poseMechanisms(p.worldRoot, pose);
    applyLightingToPanels();
    renderBadges();
  }

  function visiblePanels(): StudioPanel[] {
    if (studioMode === "full") return [panels[0]!];
    if (panelFilter === "all") return panels;
    return [panels[Number(panelFilter)]!];
  }

  function renderBadges(): void {
    const active = visiblePanels();
    labelsLayer.innerHTML = "";
    if (studioMode === "full") return;
    const w = window.innerWidth;
    const h = window.innerHeight - toolbarHeight;
    const cols = active.length === 1 ? 1 : 2;
    const rows = active.length === 1 ? 1 : 2;
    const pw = w / cols;
    const ph = h / rows;

    active.forEach((p, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const badge = document.createElement("div");
      badge.className = "panel-badge";
      badge.style.left = `${col * pw + 8}px`;
      badge.style.top = `${row * ph + 8}px`;
      badge.style.maxWidth = `${Math.max(120, Math.floor(pw - 16))}px`;
      const adv = p.advisoryText ? ` · ${p.advisoryText}` : "";
      badge.innerHTML = `<strong>${p.title}${studioMode === "props" ? "" : ` · ${DEPTH_TIER_NAMES[depthTier]}`}</strong><span>${p.subtitle} · ${p.drawCalls} draws · ${Math.round(p.triangles).toLocaleString()} tris${adv}</span>`;
      badge.addEventListener("click", () => {
        panelFilter = panelFilter === "all" ? (String(p.id) as PanelFilter) : "all";
        syncCatalogToolbar();
        renderBadges();
      });
      labelsLayer.appendChild(badge);
    });
  }

  toolbar.querySelector("#sel-mode")?.addEventListener("change", (e) => {
    studioMode = (e.target as HTMLSelectElement).value as StudioMode;
    if (studioMode === "full" && !quality.size) {
      lightMode = "studio";
      toolbar.querySelector<HTMLSelectElement>("#sel-light")!.value = lightMode;
    }
    catalogPage = 0;
    panelFilter = "all";
    orbitYaw = 0;
    orbitPitch = 0;
    orbitZoom = 1.0;
    rebuildAllPanels();
  });
  toolbar.querySelector("#shot")?.addEventListener("change", (e) => {
    shot = shots[(e.target as HTMLSelectElement).selectedIndex]!;
    orbitYaw = orbitPitch = 0;
    orbitZoom = 1;
    rebuildAllPanels();
  });
  toolbar.querySelector("#wall-pick")?.addEventListener("change", e => {
    const value = (e.target as HTMLSelectElement).value;
    if (value) catalogPage = Math.floor(Number(value) / 4);
    panelFilter = value ? String(Number(value) % 4) as PanelFilter : "all";
    rebuildAllPanels();
  });
  toolbar.querySelector("#span")?.addEventListener("change", e => {
    span = Number((e.target as HTMLSelectElement).value);
    rebuildAllPanels();
  });
  toolbar.querySelector("#pose")?.addEventListener("input", e => {
    pose = (e.target as HTMLInputElement).valueAsNumber;
    rig?.traverse(o => { if (o instanceof THREE.SpotLight) o.shadow.needsUpdate = true; });
    for (const p of panels) poseMechanisms(p.worldRoot, pose);
  });
  toolbar.querySelector("#wall-view")?.addEventListener("change", (e) => {
    wallView = (e.target as HTMLSelectElement).selectedIndex;
    orbitYaw = orbitPitch = 0;
    orbitZoom = 1;
    rebuildAllPanels();
  });
  toolbar.querySelector("#prop-seed")?.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    catalogSeed = Math.trunc(input.valueAsNumber) || 0;
    input.value = String(catalogSeed);
    rebuildAllPanels();
  });
  toolbar.querySelector("#btn-sockets")?.addEventListener("click", (e) => {
    showSockets = !showSockets;
    (e.currentTarget as HTMLElement).classList.toggle("active", showSockets);
    for (const p of panels) p.worldRoot.traverse((obj) => {
      if (obj instanceof THREE.AxesHelper) obj.visible = showSockets;
    });
  });
  toolbar.querySelector("#btn-scale")?.addEventListener("click", (e) => {
    showScaleRef = !showScaleRef;
    (e.currentTarget as HTMLElement).classList.toggle("active", showScaleRef);
    for (const p of panels) {
      const ref = p.worldRoot.getObjectByName("studio_vr_scale_ref");
      if (ref) ref.visible = showScaleRef;
    }
  });
  toolbar.querySelector("#sel-cat")?.addEventListener("change", (e) => {
    propCategory = (e.target as HTMLSelectElement).value as "all" | PropCategory;
    catalogPage = 0;
    panelFilter = "all";
    rebuildAllPanels();
  });
  toolbar.querySelector("#btn-prev-page")?.addEventListener("click", () => {
    catalogPage = Math.max(0, catalogPage - 1);
    panelFilter = "all";
    rebuildAllPanels();
  });
  toolbar.querySelector("#btn-next-page")?.addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(currentCatalogItemsCount() / 4));
    catalogPage = Math.min(totalPages - 1, catalogPage + 1);
    panelFilter = "all";
    rebuildAllPanels();
  });
  for (const key of ["depth", "batch"] as const) {
    const button = toolbar.querySelector<HTMLButtonElement>("#" + key)!;
    button.addEventListener("click", () => {
      quality.cycle(key);
      button.textContent = quality.label(key);
      rebuildAllPanels();
    });
  }
  toolbar.querySelector("#quality")?.addEventListener("change", e => {
    quality.size = shadowSizes.find(n => n === Number((e.target as HTMLSelectElement).value)) ?? 0;
    if (lightMode === "normal" || lightMode === "studio") {
      lightMode = studioMode === "walls" ? "fog" : "lantern";
      toolbar.querySelector<HTMLSelectElement>("#sel-light")!.value = lightMode;
    }
    applyLightingToPanels();
  });
  toolbar.querySelector("#strength")?.addEventListener("change", e => {
    quality.strength = strengths.find(n => n === Number((e.target as HTMLSelectElement).value)) ?? 0.78;
    applyLightingToPanels();
  });
  toolbar.querySelector("#sel-tier")?.addEventListener("change", (e) => {
    depthTier = (e.target as HTMLSelectElement).value as DepthTier;
    rebuildAllPanels();
  });
  toolbar.querySelector("#sel-light")?.addEventListener("change", (e) => {
    lightMode = (e.target as HTMLSelectElement).value as LightMode;
    applyLightingToPanels();
  });
  toolbar.querySelector("#sel-tile")?.addEventListener("change", (e) => {
    tileSize = Number((e.target as HTMLSelectElement).value);
    rebuildAllPanels();
  });
  toolbar.querySelector("#btn-wire")?.addEventListener("click", (e) => {
    wireframe = !wireframe;
    (e.target as HTMLButtonElement).classList.toggle("active", wireframe);
    applyLightingToPanels();
  });
  toolbar.querySelector("#btn-jitter")?.addEventListener("click", (e) => {
    jitter = !jitter;
    (e.target as HTMLButtonElement).classList.toggle("active", jitter);
  });
  toolbar.querySelector("#btn-sweep")?.addEventListener("click", (e) => {
    sweepLight = !sweepLight;
    (e.target as HTMLButtonElement).classList.toggle("active", sweepLight);
  });
  toolbar.querySelector("#btn-reset-cam")?.addEventListener("click", () => {
    orbitYaw = 0;
    orbitPitch = 0;
    orbitZoom = 1.0;
    panelFilter = "all";
    renderBadges();
  });
  const capture = document.createElement("dialog");
  capture.setAttribute("aria-label", "Frame export");
  capture.innerHTML = `
    <img alt="Captured frame" style="max-width:90vw;max-height:78vh;display:block;margin-bottom:12px">
    <a style="color:#f0d399">Save PNG</a>
    <button style="float:right;padding:3px 12px">Close</button>`;
  capture.style.cssText = "margin:auto;padding:14px;background:#14161a;border:1px solid #87704c";
  document.body.appendChild(capture);
  const save = capture.querySelector("a")!;
  const image = capture.querySelector("img")!;
  capture.querySelector("button")!.onclick = () => capture.close();
  capture.onclose = () => {
    URL.revokeObjectURL(save.href);
    save.removeAttribute("href");
    image.removeAttribute("src");
  };
  toolbar.querySelector("#btn-export")?.addEventListener("click", () => {
    const filename = studioMode === "full"
      ? `descent_${shot.id}_${depthTier}_${catalogSeed}_${lightMode}.png`
      : `tile_studio_${depthTier}_${lightMode}.png`;
    renderer.domElement.toBlob(blob => {
      if (!blob || capture.open) return;
      save.download = filename;
      save.href = image.src = URL.createObjectURL(blob);
      capture.showModal();
    }, "image/png");
  });

  function resize(): void {
    toolbarHeight = toolbar.offsetHeight;
    labelsLayer.style.top = toolbarHeight + "px";
    const w = window.innerWidth;
    const h = Math.max(200, window.innerHeight - toolbarHeight);
    renderer.setSize(w, h);
    renderer.domElement.style.position = "fixed";
    renderer.domElement.style.top = toolbarHeight + "px";
    renderer.domElement.style.left = "0";
    renderBadges();
  }
  window.addEventListener("resize", resize);
  new ResizeObserver(resize).observe(toolbar);

  rebuildAllPanels();
  resize();

  let frame = 0;
  renderer.setAnimationLoop((now) => {
    frame++;
    meter.begin();
    const t = now * 0.001;
    const active = visiblePanels();
    const w = window.innerWidth;
    const h = Math.max(200, window.innerHeight - toolbarHeight);
    const cols = active.length === 1 ? 1 : 2;
    const rows = active.length === 1 ? 1 : 2;
    const pw = Math.floor(w / cols);
    const ph = Math.floor(h / rows);

    const jOff = jitter ? (frame % 2 === 0 ? 0.0012 : -0.0012) : 0;

    active.forEach((p, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const vx = col * pw;
      const vy = h - (row + 1) * ph;
      const aspect = pw / Math.max(1, ph);

      // Optional lantern sweep to inspect grazing normal maps dynamically
      if (sweepLight) {
        p.lanternLight.position.set(
          p.lanternBasePos.x + Math.sin(t * 1.4) * tileSize * 0.45,
          p.lanternBasePos.y + Math.cos(t * 1.1) * 0.18,
          p.lanternBasePos.z + Math.cos(t * 0.9) * tileSize * 0.14
        );
      } else {
        p.lanternLight.position.copy(p.lanternBasePos);
      }
      mats.setLanternFogPosition(p.lanternLight.position);

      // Apply interactive orbit + optional z-fight depth jitter
      const rel = p.baseCamPos.clone().sub(p.baseTarget);
      rel.applyAxisAngle(new THREE.Vector3(0, 1, 0), orbitYaw);
      const rightAxis = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), orbitYaw);
      rel.applyAxisAngle(rightAxis, orbitPitch);
      const camera = studioMode === "full" ? fullCamera : studioMode === "walls" && wallView ? wallCamera : p.camera;
      if (camera instanceof THREE.PerspectiveCamera) rel.multiplyScalar(orbitZoom);
      if (p.propRadius) {
        camera.setViewOffset(pw, ph, 0, -Math.min(31, ph * 0.09), pw, ph);
      } else if (camera.view?.enabled) {
        camera.clearViewOffset();
      }
      // In an enclosed set, orbiting can take the lens through a wall.
      if (camera === fullCamera) {
        camera.position.copy(p.baseCamPos);
        camera.lookAt(p.baseTarget);
        camera.rotateY(orbitYaw);
        camera.rotateX(orbitPitch);
      } else {
        camera.position.copy(p.baseTarget).add(rel);
        camera.lookAt(p.baseTarget);
      }
      camera.position.z += jOff;

      if (camera instanceof THREE.OrthographicCamera) {
        const hh = (p.propRadius ? p.propRadius / Math.min(1, aspect) : p.orthoHalfH) * orbitZoom;
        camera.left = -hh * aspect;
        camera.right = hh * aspect;
        camera.top = hh;
        camera.bottom = -hh;
        camera.updateProjectionMatrix();
      } else {
        camera.zoom = camera === fullCamera ? 1 / orbitZoom : p.propRadius
          ? p.baseCamPos.distanceTo(p.baseTarget) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, aspect) / p.propRadius
          : 1;
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }

      renderer.setViewport(vx, vy, pw, ph);
      renderer.setScissor(vx, vy, pw, ph);
      renderer.render(p.scene, camera);
    });
    meter.end(now);
    const output = toolbar.querySelector<HTMLOutputElement>("#meter")!;
    if (output.value !== meter.text) output.value = meter.text;
  });
}

bootstrapStudio();
