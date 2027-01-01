import * as THREE from "three";
import { createReplay } from "../../web/apps/vr-game/src/development/replayRunner.ts";
import { AmbientDust, AmbientWaterDrips } from "../../web/apps/vr-game/src/graphics/atmosphere.ts";
import { RenderQuality } from "../../web/apps/vr-game/src/graphics/renderQuality.ts";

const GAP = 12, MARGIN = 28, HEAD = 116, LINE = 30;
const INK = "#f4ead6", GOLD = "#e9bd6c", QUIET = "#b9ae9b", FONT = "'Segoe UI', system-ui, sans-serif";

const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const quality = new RenderQuality(new URLSearchParams("shadow=1024"));

/** Play one scene in the real game and photograph it at each of `times`, in seconds. */
async function photograph({ play, camera: view, exposure }, width, height, times) {
  const clip = await play.load(), pictures = [], left = [...times];
  const replay = await createReplay(clip, { renderer, textureSize: 1024, textures: "high", act: (elapsed, world) => {
    for (const part of world.mechanisms) if (part.kind === "balcony_door") world.director.mechanismProgress.set(part.key, 1);
    play.act?.(elapsed, world);
  } }, play.room && { fixed: play.room });
  quality.apply(replay.lantern.light);
  const dust = new AmbientDust(replay.mats), drips = new AmbientWaterDrips(replay.mats);
  replay.scene.add(dust.mesh, drips.mesh);
  renderer.toneMappingExposure = exposure;
  renderer.setPixelRatio(2);
  renderer.setSize(width, height, false);
  const camera = new THREE.PerspectiveCamera(view.fov ?? 60, width / height, view.near ?? 0.02, 180);
  // Cameras stand relative to the floor in the middle of the tile where the player starts, as everything in the room does.
  const start = new THREE.Vector3();
  let first = true;
  for (const { dt, input, lanternPos, elapsed } of replay.steps()) {
    if (first) start.copy(input.headPos).sub(new THREE.Vector3(...clip.frames[0].head));
    first = false;
    dust.update(dt, lanternPos, "dungeon", clip.fixture.tileSize, lanternPos);
    drips.update(dt, replay.reconciler.dripSites, true, lanternPos, clip.fixture.tileSize);
    if (elapsed < left[0]) continue;
    camera.position.set(...view.from).add(start);
    camera.lookAt(new THREE.Vector3(...view.look).add(start));
    renderer.render(replay.scene, camera);
    const picture = new OffscreenCanvas(width, height), context = picture.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(renderer.domElement, 0, 0, width, height);
    pictures.push(picture);
    left.shift();
    if (!left.length) break;
  }
  replay.dispose();
  if (left.length) throw new Error("The scene is over before " + left[0] + " s");
  return pictures;
}

function paper(width, height) {
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d");
  canvas.width = width;
  canvas.height = height;
  c.fillStyle = "#100e0c";
  c.fillRect(0, 0, width, height);
  c.textBaseline = "alphabetic";
  const write = (text, x, y, size, color, weight = 400, align = "left") => {
    c.font = `${weight} ${size}px ${FONT}`;
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(text, x, y);
    return c.measureText(text).width;
  };
  return { canvas, c, write };
}

/** The finished picture: a title, a grid of scenes with their labels, and a line for what no picture shows. */
async function poster(news) {
  const { columns, cell: [w, h], scenes } = news, taken = new Set(), places = [];
  for (const { size: [sx, sy] = [1, 1] } of scenes) {
    for (let i = 0; ; i++) {
      const x = i % columns, y = Math.floor(i / columns), all = [];
      for (let u = 0; u < sx; u++) for (let v = 0; v < sy; v++) all.push(`${x + u},${y + v}`);
      if (x + sx > columns || all.some(k => taken.has(k))) continue;
      all.forEach(k => taken.add(k));
      places.push([x, y, sx, sy]);
      break;
    }
  }
  const rows = Math.max(...places.map(([, y, , sy]) => y + sy)), width = 2 * MARGIN + columns * (w + GAP) - GAP;
  const below = HEAD + rows * (h + GAP), { canvas, c, write } = paper(width, below + news.more.length * LINE + MARGIN - 4);
  const named = write(news.game, MARGIN, 76, 52, INK, 600);
  write(news.version, MARGIN + named + 20, 76, 52, GOLD, 300);
  write(news.title, width - MARGIN, 74, 26, QUIET, 400, "right");
  for (const [i, scene] of scenes.entries()) {
    const [x, y, sx, sy] = places[i], left = MARGIN + x * (w + GAP), top = HEAD + y * (h + GAP);
    const wide = sx * (w + GAP) - GAP, high = sy * (h + GAP) - GAP, large = sx > 1;
    const [picture] = await photograph({ exposure: news.exposure, ...scene }, wide, high, [scene.at]);
    c.save();
    c.beginPath();
    c.roundRect(left, top, wide, high, 8);
    c.clip();
    c.drawImage(picture, left, top);
    const shade = c.createLinearGradient(0, top + high - 130, 0, top + high);
    shade.addColorStop(0, "#0c0a0800");
    shade.addColorStop(1, "#0c0a08ee");
    c.fillStyle = shade;
    c.fillRect(left, top + high - 130, wide, 130);
    c.restore();
    write(scene.label, left + 16, top + high - (large ? 46 : 40), large ? 34 : 25, GOLD, 600);
    const text = write(scene.text, left + 16, top + high - 16, large ? 21 : 17, INK);
    if (text > wide - 32) throw new Error(`The text of ${scene.id} is ${Math.ceil(text - wide + 32)} px too long`);
  }
  for (const [i, [label, text]] of news.more.entries()) {
    const y = below + 20 + i * LINE, named = write(label, MARGIN, y, 20, GOLD, 600);
    write(text, MARGIN + named + 12, y, 20, INK);
  }
  return canvas;
}

/** One scene at twelve moments, to choose the best one. */
async function moments({ scenes, cell: [w, h], exposure }, id) {
  const scene = scenes.find(s => s.id === id), clip = await scene.play.load(), seconds = clip.frames.reduce((sum, f) => sum + f.dt, 0);
  const [sx, sy] = scene.size ?? [1, 1], high = Math.round(w * (h * sy) / (w * sx)), times = Array.from({ length: 12 }, (_, i) => 1 + i * (seconds - 1.1) / 11);
  const { canvas, c, write } = paper(4 * w, 3 * high);
  for (const [i, picture] of (await photograph({ exposure, ...scene }, w, high, times)).entries()) {
    c.drawImage(picture, i % 4 * w, Math.floor(i / 4) * high);
    write(times[i].toFixed(1) + " s", i % 4 * w + 10, Math.floor(i / 4) * high + 26, 20, GOLD, 600);
  }
  return canvas;
}

async function report(result) {
  await fetch("/__news", { method: "POST", body: JSON.stringify(result) });
}
try {
  const params = new URLSearchParams(location.search), { default: news } = await import(/* @vite-ignore */ `./${params.get("version")}.js`), scene = params.get("scene");
  const canvas = scene ? await moments(news, scene) : await poster(news);
  await report({ image: canvas.toDataURL("image/jpeg", 0.92) });
} catch (error) {
  await report({ error: error instanceof Error ? error.stack : String(error) });
}
