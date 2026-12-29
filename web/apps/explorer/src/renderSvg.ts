import { d1, tileEq, tileKey, type SpaceSession, type Tile } from "@vision-spaces/engine";

const PAD_LEFT = 24;
const PAD_BOTTOM = 22;
const PAD_TOP = 10;
const PAD_RIGHT = 10;

function cellRect(
  x: number,
  y: number,
  height: number,
  cellSize: number
): { rx: number; ry: number } {
  return {
    rx: PAD_LEFT + x * cellSize,
    ry: PAD_TOP + (height - 1 - y) * cellSize,
  };
}

function cellCenter(
  x: number,
  y: number,
  height: number,
  cellSize: number
): { cx: number; cy: number } {
  const { rx, ry } = cellRect(x, y, height, cellSize);
  return { cx: rx + cellSize / 2, cy: ry + cellSize / 2 };
}

function axisTicksSvg(width: number, height: number, cellSize: number): string {
  const parts: string[] = [];
  for (let x = 0; x < width; x++) {
    const cx = PAD_LEFT + (x + 0.5) * cellSize;
    const cy = PAD_TOP + height * cellSize + 14;
    parts.push(
      `<text x="${cx}" y="${cy}" text-anchor="middle" font-size="10" fill="#707070" font-family="JetBrains Mono, monospace">${x}</text>`
    );
  }
  for (let y = 0; y < height; y++) {
    const cx = PAD_LEFT - 10;
    const cy = PAD_TOP + (height - 0.5 - y) * cellSize + 3.5;
    parts.push(
      `<text x="${cx}" y="${cy}" text-anchor="end" font-size="10" fill="#707070" font-family="JetBrains Mono, monospace">${y}</text>`
    );
  }
  return parts.join("");
}

function svgDefs(prefix: string): string {
  return `
  <defs>
    <pattern id="${prefix}-overlap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="6" stroke="#0f766e" stroke-width="1.4" stroke-opacity="0.65" />
    </pattern>
    <pattern id="${prefix}-blocked" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <line x1="0" y1="0" x2="0" y2="6" stroke="#4d4d4d" stroke-width="1.2" stroke-opacity="0.55" />
    </pattern>
  </defs>`;
}

function viewConeSvg(
  cx: number,
  cy: number,
  cellSize: number,
  angleDeg: number | null | undefined
): string {
  if (angleDeg === undefined || angleDeg === null || !Number.isFinite(angleDeg)) return "";
  const r = cellSize * 0.68;
  const half = (30 * Math.PI) / 180;
  const lx = (-Math.sin(half) * r).toFixed(2);
  const ly = (-Math.cos(half) * r).toFixed(2);
  const rx = (Math.sin(half) * r).toFixed(2);
  const ry = (-Math.cos(half) * r).toFixed(2);
  return `<g class="svg-view-cone" data-cx="${cx}" data-cy="${cy}" transform="translate(${cx},${cy}) rotate(${angleDeg.toFixed(1)})" pointer-events="none"><path d="M 0 0 L ${lx} ${ly} A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${rx} ${ry} Z" fill="#d97706" fill-opacity="0.24" stroke="#b45309" stroke-opacity="0.58" stroke-width="1" /></g>`;
}

/** Update rendered 2D sightline cones smoothly in-place without rebuilding SVGs. */
export function updateSvgViewCones(root: ParentNode, angleDeg: number): void {
  const deg = angleDeg.toFixed(1);
  root.querySelectorAll<SVGGElement>(".svg-view-cone").forEach((el) => {
    const cx = el.dataset.cx;
    const cy = el.dataset.cy;
    if (cx !== undefined && cy !== undefined) {
      el.setAttribute("transform", `translate(${cx},${cy}) rotate(${deg})`);
    }
  });
}

/**
 * Panel 1: Player View (Lantern Fog V_box(v_t)).
 * Tiles outside the 3x3 vision box are veiled in light gray fog (#dcdcdc),
 * matching Paper 1-3 TikZ figures. Adjacent visible floor tiles carry `data-walk-node`
 * for click-to-walk / backtracking.
 */
export function renderPlayerViewSvg(
  session: SpaceSession,
  playerNodeId: number,
  svgIdPrefix = "pv",
  viewAngleDeg?: number | null
): string {
  const { width, height, blocked } = session.playArea;
  const maxDim = Math.max(width, height);
  const cellSize = Math.floor(260 / maxDim);
  const vw = PAD_LEFT + width * cellSize + PAD_RIGHT;
  const vh = PAD_TOP + height * cellSize + PAD_BOTTOM;

  const visWorld = session.getVisibleWorld(playerNodeId);
  const cellMap = new Map(visWorld.cells.map((c) => [tileKey(c.tile), c]));
  const blockedSet = new Set(blocked.map(tileKey));
  const playerNbrs = new Set(session.getNeighbors(playerNodeId));
  const [px, py] = visWorld.playerTile;

  const parts: string[] = [svgDefs(svgIdPrefix)];

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const k = `${x},${y}`;
      const { rx, ry } = cellRect(x, y, height, cellSize);
      const cell = cellMap.get(k);

      if (!cell) {
        // Fog outside 3x3 vision box
        const fill = blockedSet.has(k) ? `url(#${svgIdPrefix}-blocked)` : "#dcdcdc";
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="${fill}" stroke="#a8a8a8" stroke-width="0.8" />`
        );
        continue;
      }

      if (cell.isBlocked) {
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="#b8b8b8" stroke="#4d4d4d" stroke-width="0.9" />`
        );
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="url(#${svgIdPrefix}-blocked)" />`
        );
        continue;
      }

      if (!cell.isFloor) {
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="#8c8c8c" stroke="#4d4d4d" stroke-width="0.9" />`
        );
        continue;
      }

      const isRoom = cell.kind === "room";
      const isSpur = cell.kind === "spur";
      const fill = isRoom ? "#eef3fb" : "#ffffff";
      const canClickWalk = cell.virtualNodeId !== null && playerNbrs.has(cell.virtualNodeId);
      const cursorAttr = canClickWalk
        ? ` style="cursor:pointer" data-walk-node="${cell.virtualNodeId}"`
        : "";

      parts.push(
        `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="${fill}" stroke="#4d4d4d" stroke-width="0.9"${cursorAttr} />`
      );

      // Draw crisp architectural thick walls on closed sides of visible floor tiles
      const wThick = 2.2;
      if (cell.walls.N) {
        parts.push(`<line x1="${rx}" y1="${ry}" x2="${rx + cellSize}" y2="${ry}" stroke="#111111" stroke-width="${wThick}" pointer-events="none" />`);
      }
      if (cell.walls.S) {
        parts.push(`<line x1="${rx}" y1="${ry + cellSize}" x2="${rx + cellSize}" y2="${ry + cellSize}" stroke="#111111" stroke-width="${wThick}" pointer-events="none" />`);
      }
      if (cell.walls.W) {
        parts.push(`<line x1="${rx}" y1="${ry}" x2="${rx}" y2="${ry + cellSize}" stroke="#111111" stroke-width="${wThick}" pointer-events="none" />`);
      }
      if (cell.walls.E) {
        parts.push(`<line x1="${rx + cellSize}" y1="${ry}" x2="${rx + cellSize}" y2="${ry + cellSize}" stroke="#111111" stroke-width="${wThick}" pointer-events="none" />`);
      }

      if (isSpur) {
        const c = cellCenter(x, y, height, cellSize);
        parts.push(`<circle cx="${c.cx}" cy="${c.cy}" r="${Math.max(2.5, cellSize * 0.08)}" fill="#c26200" pointer-events="none" />`);
      } else if (canClickWalk) {
        const c = cellCenter(x, y, height, cellSize);
        parts.push(`<circle cx="${c.cx}" cy="${c.cy}" r="${Math.max(2.2, cellSize * 0.06)}" fill="#1e40af" fill-opacity="0.28" pointer-events="none" />`);
      }
    }
  }

  // 3x3 blue vision box outline
  const bx0 = Math.max(0, px - 1);
  const bx1 = Math.min(width - 1, px + 1);
  const by0 = Math.max(0, py - 1);
  const by1 = Math.min(height - 1, py + 1);
  const topLeft = cellRect(bx0, by1, height, cellSize);
  parts.push(
    `<rect x="${topLeft.rx}" y="${topLeft.ry}" width="${(bx1 - bx0 + 1) * cellSize}" height="${(by1 - by0 + 1) * cellSize}" fill="none" stroke="#1e40af" stroke-width="2" pointer-events="none" />`
  );

  // Directional 3D sightline cone (when synced with 3D preview) + player dot
  const pc = cellCenter(px, py, height, cellSize);
  const cone = viewConeSvg(pc.cx, pc.cy, cellSize, viewAngleDeg);
  if (cone) parts.push(cone);
  parts.push(
    `<circle cx="${pc.cx}" cy="${pc.cy}" r="${Math.max(4, cellSize * 0.14)}" fill="#1e40af" pointer-events="none" />`
  );

  parts.push(axisTicksSvg(width, height, cellSize));
  return `<svg viewBox="0 0 ${vw} ${vh}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
}

/**
 * Panel 2: Physical Room God View (G_{N,M}).
 * Shows the current realization C_t, blue 3x3 vision box, optional teal overlap V_t ∩ V_{t+1},
 * recent dashed trail, rigid room outlines, and orange dotted markers on tiles that just flipped.
 */
export function renderGodViewSvg(
  session: SpaceSession,
  playerNodeId: number,
  timelineIdx: number,
  options: {
    showOverlap?: boolean;
    editObstacles?: boolean;
    svgIdPrefix?: string;
    /** Optional explicit comparison node (e.g. previous node when exploring off-backbone spurs/rooms). */
    compareNodeId?: number | null;
    /** Optional live 3D camera heading (degrees, 0 = North, +90 = East) for synced sightline cone. */
    viewAngleDeg?: number | null;
  } = {}
): string {
  const { width, height, blocked } = session.playArea;
  const maxDim = Math.max(width, height);
  const cellSize = Math.floor(260 / maxDim);
  const vw = PAD_LEFT + width * cellSize + PAD_RIGHT;
  const vh = PAD_TOP + height * cellSize + PAD_BOTTOM;
  const prefix = options.svgIdPrefix ?? "gv";

  const timeline = session.getTimeline();
  const nextNodeId = !options.showOverlap
    ? null
    : options.compareNodeId !== undefined
      ? options.compareNodeId
      : timelineIdx + 1 < timeline.length
        ? timeline[timelineIdx + 1]!
        : null;
  const snap = session.getPhysicalSnapshot(playerNodeId, nextNodeId, timelineIdx);

  const blockedSet = new Set(blocked.map(tileKey));
  const visFloorSet = new Set(snap.visibleFloorTiles.map(tileKey));
  const overlapSet = new Set(snap.overlapTiles.map(tileKey));
  const flippedSet = new Set(snap.flippedTiles.map(tileKey));
  const nodes = session.getNodes();

  // Compute full physical tile status C_t: visible tiles follow I_x, outside V_t show last realized state
  const realizedFloor = new Set<string>(visFloorSet);
  for (let s = Math.max(0, timelineIdx - 12); s <= timelineIdx && s < timeline.length; s++) {
    const t = nodes[timeline[s]!]!.tile;
    const tk = tileKey(t);
    if (!snap.visibleBoxTiles.some((vt) => tileKey(vt) === tk)) {
      realizedFloor.add(tk);
    }
  }

  const parts: string[] = [svgDefs(prefix)];

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const k = `${x},${y}`;
      const { rx, ry } = cellRect(x, y, height, cellSize);
      const inBox = snap.visibleBoxTiles.some((vt) => vt[0] === x && vt[1] === y);
      const isBlocked = blockedSet.has(k);
      const editAttr = options.editObstacles
        ? ` style="cursor:pointer" data-toggle-tile="${x},${y}"`
        : "";

      if (isBlocked) {
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="#c6c6c6" stroke="#4d4d4d" stroke-width="0.9"${editAttr} />`
        );
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="url(#${prefix}-blocked)" pointer-events="none" />`
        );
        continue;
      }

      const nid = snap.visibleNodeByTile[k];
      const isRoom = nid !== undefined && nodes[nid]!.kind === "room";
      let fill = "#8c8c8c";
      if (inBox) {
        fill = visFloorSet.has(k) ? (isRoom ? "#eef3fb" : "#ffffff") : "#8c8c8c";
      } else {
        // Out of view: light gray walls, faint off-white recent corridor ghost
        fill = realizedFloor.has(k) ? "#f4f4f4" : "#b8b8b8";
      }

      parts.push(
        `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="${fill}" stroke="#4d4d4d" stroke-width="0.85"${editAttr} />`
      );

      if (options.showOverlap && overlapSet.has(k)) {
        parts.push(
          `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" fill="url(#${prefix}-overlap)" pointer-events="none" />`
        );
      }

      if (flippedSet.has(k)) {
        parts.push(
          `<rect x="${rx + 2}" y="${ry + 2}" width="${cellSize - 4}" height="${cellSize - 4}" fill="none" stroke="#c26200" stroke-width="1.8" stroke-dasharray="3 2" pointer-events="none" />`
        );
        parts.push(
          `<text x="${rx + cellSize - 4}" y="${ry + 11}" text-anchor="end" font-size="9" font-weight="600" fill="#c26200" font-family="JetBrains Mono, monospace" pointer-events="none">Δ</text>`
        );
      }
    }
  }

  // Active rigid room blue bounding boxes (only rooms currently intersecting I_x)
  for (const rid of snap.activeRoomIds) {
    const room = session.getRooms()[rid];
    if (!room) continue;
    const tl = cellRect(room.origin[0], room.origin[1] + room.height - 1, height, cellSize);
    parts.push(
      `<rect x="${tl.rx}" y="${tl.ry}" width="${room.width * cellSize}" height="${room.height * cellSize}" fill="none" stroke="#1e40af" stroke-width="1.8" pointer-events="none" />`
    );
  }

  // Recent trail along timeline (dashed black/gray line)
  const trailStart = Math.max(0, timelineIdx - 10);
  if (timelineIdx > trailStart) {
    const pts: string[] = [];
    for (let s = trailStart; s <= timelineIdx && s < timeline.length; s++) {
      const t = nodes[timeline[s]!]!.tile;
      const c = cellCenter(t[0], t[1], height, cellSize);
      pts.push(`${c.cx},${c.cy}`);
    }
    parts.push(
      `<polyline points="${pts.join(" ")}" fill="none" stroke="#222222" stroke-width="1.3" stroke-dasharray="4 3" stroke-opacity="0.55" pointer-events="none" />`
    );
  }

  // Active visible edges inside I_x (solid black arrows/segments)
  const visIdSet = new Set(Object.values(snap.visibleNodeByTile));
  for (const [u, v] of session.getEdges()) {
    if (visIdSet.has(u) && visIdSet.has(v)) {
      const tu = nodes[u]!.tile;
      const tv = nodes[v]!.tile;
      if (d1(tu, tv) === 1) {
        const cu = cellCenter(tu[0], tu[1], height, cellSize);
        const cv = cellCenter(tv[0], tv[1], height, cellSize);
        const isSpurEdge = nodes[u]!.kind === "spur" || nodes[v]!.kind === "spur";
        parts.push(
          `<line x1="${cu.cx}" y1="${cu.cy}" x2="${cv.cx}" y2="${cv.cy}" stroke="${isSpurEdge ? "#c26200" : "#111111"}" stroke-width="1.7" pointer-events="none" />`
        );
      }
    }
  }

  // 3x3 blue vision box outline
  const [px, py] = snap.playerTile;
  const bx0 = Math.max(0, px - 1);
  const bx1 = Math.min(width - 1, px + 1);
  const by0 = Math.max(0, py - 1);
  const by1 = Math.min(height - 1, py + 1);
  const topLeft = cellRect(bx0, by1, height, cellSize);
  parts.push(
    `<rect x="${topLeft.rx}" y="${topLeft.ry}" width="${(bx1 - bx0 + 1) * cellSize}" height="${(by1 - by0 + 1) * cellSize}" fill="none" stroke="#1e40af" stroke-width="2" pointer-events="none" />`
  );

  // Next vision box outline if overlap is enabled
  if (nextNodeId !== null && nextNodeId < nodes.length) {
    const [nx, ny] = nodes[nextNodeId]!.tile;
    const nx0 = Math.max(0, nx - 1);
    const nx1 = Math.min(width - 1, nx + 1);
    const ny0 = Math.max(0, ny - 1);
    const ny1 = Math.min(height - 1, ny + 1);
    const ntl = cellRect(nx0, ny1, height, cellSize);
    parts.push(
      `<rect x="${ntl.rx}" y="${ntl.ry}" width="${(nx1 - nx0 + 1) * cellSize}" height="${(ny1 - ny0 + 1) * cellSize}" fill="none" stroke="#0f766e" stroke-width="1.6" stroke-dasharray="4 3" pointer-events="none" />`
    );
  }

  // Directional 3D sightline cone (when synced with 3D preview) + player dot
  const pc = cellCenter(px, py, height, cellSize);
  const cone = viewConeSvg(pc.cx, pc.cy, cellSize, options.viewAngleDeg);
  if (cone) parts.push(cone);
  parts.push(
    `<circle cx="${pc.cx}" cy="${pc.cy}" r="${Math.max(4, cellSize * 0.14)}" fill="#1e40af" pointer-events="none" />`
  );

  parts.push(axisTicksSvg(width, height, cellSize));
  return `<svg viewBox="0 0 ${vw} ${vh}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
}

/**
 * Panel 3: Unfolded Virtual Map (Virtual Z^2 Coordinates).
 * Shows the sprawling virtual floor plan the player experiences inside the small physical room.
 * Clicking any tile jumps the inspector to that virtual node.
 */
export function renderVirtualMapSvg(
  session: SpaceSession,
  playerNodeId: number
): string {
  const nodes = session.getNodes();
  if (nodes.length === 0) {
    return `<svg viewBox="0 0 280 280" xmlns="http://www.w3.org/2000/svg"></svg>`;
  }

  const visWorld = session.getVisibleWorld(playerNodeId);
  const visNodeSet = new Set(visWorld.visibleNodeIds);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.virtualCoord[0] < minX) minX = n.virtualCoord[0];
    if (n.virtualCoord[0] > maxX) maxX = n.virtualCoord[0];
    if (n.virtualCoord[1] < minY) minY = n.virtualCoord[1];
    if (n.virtualCoord[1] > maxY) maxY = n.virtualCoord[1];
  }

  const spanX = Math.max(5, maxX - minX + 1);
  const spanY = Math.max(5, maxY - minY + 1);
  const pad = 16;
  const avail = 280 - 2 * pad;
  const cell = Math.min(28, avail / Math.max(spanX, spanY));
  const ox = pad + (avail - spanX * cell) / 2;
  const oy = pad + (avail - spanY * cell) / 2;

  const toXY = (vc: Tile): { rx: number; ry: number; cx: number; cy: number } => {
    const rx = ox + (vc[0] - minX) * cell;
    const ry = oy + (maxY - vc[1]) * cell;
    return { rx, ry, cx: rx + cell / 2, cy: ry + cell / 2 };
  };

  const parts: string[] = [];

  // Subtle physical bounding-box scale reference in top-left corner
  const refW = session.playArea.width * cell;
  const refH = session.playArea.height * cell;
  if (refW < 230 && refH < 230) {
    parts.push(
      `<rect x="10" y="10" width="${refW}" height="${refH}" fill="none" stroke="#c8c8c8" stroke-width="1" stroke-dasharray="3 2" />`
    );
    parts.push(
      `<text x="12" y="${10 + refH + 10}" font-size="8.5" fill="#888888" font-family="JetBrains Mono, monospace">physical ${session.playArea.width}×${session.playArea.height} scale</text>`
    );
  }

  // Draw virtual tiles (rooms first, then corridors, then spurs)
  for (const n of nodes) {
    const { rx, ry } = toXY(n.virtualCoord);
    const inVis = visNodeSet.has(n.id);
    let fill = "#ffffff";
    let stroke = "#666666";
    let sw = 0.75;
    if (n.kind === "room") {
      fill = "#eef3fb";
      stroke = "#1e40af";
      sw = 0.9;
    } else if (n.kind === "spur") {
      fill = "#fff8f0";
      stroke = "#c26200";
      sw = 0.95;
    }
    if (inVis) {
      stroke = "#1e40af";
      sw = 1.4;
    }
    parts.push(
      `<rect x="${rx}" y="${ry}" width="${cell}" height="${cell}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" style="cursor:pointer" data-jump-node="${n.id}" />`
    );
  }

  // Draw virtual connectivity edges
  for (const [u, v] of session.getEdges()) {
    const nu = nodes[u]!;
    const nv = nodes[v]!;
    // Skip dense internal room grid lines for clean visual clarity
    if (nu.kind === "room" && nv.kind === "room" && nu.roomId === nv.roomId) continue;
    const pu = toXY(nu.virtualCoord);
    const pv = toXY(nv.virtualCoord);
    const isSpur = nu.kind === "spur" || nv.kind === "spur";
    parts.push(
      `<line x1="${pu.cx}" y1="${pu.cy}" x2="${pv.cx}" y2="${pv.cy}" stroke="${isSpur ? "#c26200" : "#111111"}" stroke-width="${Math.max(1, cell * 0.08)}" pointer-events="none" />`
    );
  }

  // Label start & final rooms concisely
  for (const room of session.getRooms()) {
    let sx = 0;
    let sy = 0;
    for (const nid of room.nodeIds) {
      const p = toXY(nodes[nid]!.virtualCoord);
      sx += p.cx;
      sy += p.cy;
    }
    const cx = sx / room.nodeIds.length;
    const cy = sy / room.nodeIds.length + 3;
    const tag = room.role === "start" ? "S" : room.role === "final" ? "F" : "R";
    parts.push(
      `<text x="${cx}" y="${cy}" text-anchor="middle" font-size="${Math.max(7.5, Math.min(11, cell * 0.65))}" font-weight="600" fill="#1e40af" font-family="JetBrains Mono, monospace" pointer-events="none">${tag}</text>`
    );
  }

  // Highlight player position
  const pNode = nodes[playerNodeId]!;
  const pp = toXY(pNode.virtualCoord);
  parts.push(
    `<circle cx="${pp.cx}" cy="${pp.cy}" r="${Math.max(3, cell * 0.28)}" fill="#1e40af" stroke="#ffffff" stroke-width="1" pointer-events="none" />`
  );

  // Mark start node if not a room
  if (session.getRooms().every((r) => r.role !== "start")) {
    const p0 = toXY(nodes[0]!.virtualCoord);
    if (!tileEq(nodes[0]!.virtualCoord, pNode.virtualCoord)) {
      parts.push(`<circle cx="${p0.cx}" cy="${p0.cy}" r="${Math.max(2.2, cell * 0.16)}" fill="#111111" pointer-events="none" />`);
    }
  }

  return `<svg viewBox="0 0 280 280" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
}

/** Crisp monochrome SVG sparkline for cumulative winding W(0..t). */
export function renderWindingSparklineSvg(
  series: readonly number[],
  wMax: number | null
): string {
  const width = 260;
  const height = 44;
  const padX = 6;
  const padY = 6;

  let maxAbs = wMax ?? 4;
  for (const v of series) {
    if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
  }
  maxAbs = Math.max(2, maxAbs);

  const toX = (i: number): number =>
    series.length <= 1 ? padX : padX + (i / (series.length - 1)) * (width - 2 * padX);
  const toY = (v: number): number =>
    height / 2 - (v / maxAbs) * (height / 2 - padY);

  const parts: string[] = [];
  // Zero line
  parts.push(`<line x1="${padX}" y1="${height / 2}" x2="${width - padX}" y2="${height / 2}" stroke="#d6d6d6" stroke-width="1" />`);

  // Optional +-W_max dashed caps
  if (wMax !== null) {
    const yTop = toY(wMax);
    const yBot = toY(-wMax);
    parts.push(`<line x1="${padX}" y1="${yTop}" x2="${width - padX}" y2="${yTop}" stroke="#999999" stroke-width="0.9" stroke-dasharray="3 2" />`);
    parts.push(`<line x1="${padX}" y1="${yBot}" x2="${width - padX}" y2="${yBot}" stroke="#999999" stroke-width="0.9" stroke-dasharray="3 2" />`);
  }

  if (series.length >= 2) {
    const pts = series.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(" ");
    parts.push(`<polyline points="${pts}" fill="none" stroke="#111111" stroke-width="1.4" />`);
  }
  if (series.length >= 1) {
    const lastIdx = series.length - 1;
    parts.push(`<circle cx="${toX(lastIdx).toFixed(1)}" cy="${toY(series[lastIdx]!).toFixed(1)}" r="2.6" fill="#1e40af" />`);
  }

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
}
