import * as THREE from "three";
import { DELVER_LORE_PLATES, LORE_COLUMNS, LORE_HEIGHT, LORE_ROWS, LORE_WIDTH } from "../generators/core/delverLore.js";
import {
  GpuTextureBaker,
  type BakedPbrTextures,
  type ProceduralTextureRecipe,
} from "./gpuTextureBaker.js";

/** Deterministic integer hash in [0, 1) (used for Roman plaque stone grain). */
function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const gx = u * px;
  const gy = v * py;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const xf = gx - x0;
  const yf = gy - y0;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);

  const ix0 = ((x0 % px) + px) % px;
  const ix1 = (ix0 + 1) % px;
  const iy0 = ((y0 % py) + py) % py;
  const iy1 = (iy0 + 1) % py;

  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function periodicFbm(
  u: number,
  v: number,
  basePx: number,
  basePy: number,
  seed: number,
  octaves = 3
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePx;
  let py = basePy;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u, v, px, py, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

function configureCanvasTexture(tex: THREE.CanvasTexture, isColor: boolean): THREE.CanvasTexture {
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Sobel normal texture from float heightfield (used for Canvas-rendered Roman plaques). */
function heightToNormalTexture(heights: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const cx = ((x % size) + size) % size;
    const cy = ((y % size) + size) % size;
    return heights[cy * size + cx]!;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;
      const invLen = 1.0 / Math.hypot(dX, dY, dZ);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dZ * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureCanvasTexture(new THREE.CanvasTexture(canvas), false);
}

const SHARED_FOG_TIME_UNIFORM = { value: 0 };

/**
 * Patch a Three.js Material so linear fog is evaluated in the horizontal XZ plane
 * around the physical lantern (`uLanternXZ`), rather than 3D camera Z-depth.
 * Opaque dungeon surfaces also receive a zero-overdraw, height-based low ground mist
 * below ~0.42 m that stays strictly black at `fogFar` (preserving the r = 1 horizon).
 */
export function applyHorizontalLanternFog<T extends THREE.Material>(
  mat: T,
  lanternXZUniform: { value: THREE.Vector2 }
): T {
  if (mat.userData?.hasLanternXzFog) return mat;
  mat.userData = { ...mat.userData, hasLanternXzFog: true };
  const useGroundMist = mat.blending !== THREE.AdditiveBlending;
  mat.customProgramCacheKey = () => (useGroundMist ? "lantern_xz_fog_v5_mist" : "lantern_xz_fog_v5");
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLanternXZ = lanternXZUniform;
    shader.uniforms.uFogTime = SHARED_FOG_TIME_UNIFORM;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <fog_pars_vertex>",
        `#include <fog_pars_vertex>
#ifdef USE_FOG
varying vec3 vFogWorldPos;
#endif`
      )
      .replace(
        "#include <fog_vertex>",
        `#include <fog_vertex>
#ifdef USE_FOG
vec4 fogWorldPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
fogWorldPosition = instanceMatrix * fogWorldPosition;
#endif
vFogWorldPos = ( modelMatrix * fogWorldPosition ).xyz;
#endif`
      );

    // Model a finite lantern diffuser. Soften near-contact irradiance while
    // retaining the stock light cutoff and the horizontal visibility bound.
    const mistBlock = useGroundMist
      ? `float groundH = 1.0 - smoothstep( 0.02, 0.42, vFogWorldPos.y );
float mistWave = 0.62 + 0.38 * sin( vFogWorldPos.x * 2.9 + uFogTime * 0.35 + cos( vFogWorldPos.z * 2.4 - uFogTime * 0.24 ) );
float mistReach = ( 1.0 - fogFactor ) * smoothstep( 0.05, 0.30, fogHorizDist );
float mistAmt = groundH * groundH * mistWave * mistReach * 0.24;
gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 0.20, 0.17, 0.14 ), mistAmt );`
      : "";

    const physicalPars = THREE.ShaderChunk.lights_physical_pars_fragment
      .replace(
        "float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",
        `float rawDotNL = dot( geometryNormal, directLight.direction );
	float dotNL = saturate( rawDotNL );
	float wrapNL = saturate( ( rawDotNL + 0.22 ) / 1.22 );`
      )
      .replace(
        "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );",
        "reflectedLight.directDiffuse += ( wrapNL * ( 0.55 + 0.45 * wrapNL ) * directLight.color ) * BRDF_Lambert( material.diffuseColor );"
      );

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_pars_begin>", THREE.ShaderChunk.lights_pars_begin.replace(
        "pow( lightDistance, decayExponent )", "pow( length(vec2(lightDistance, 0.235)), decayExponent )"
      ))
      .replace("#include <lights_physical_pars_fragment>", physicalPars)
      .replace(
        "#include <fog_pars_fragment>",
        `#include <fog_pars_fragment>
#ifdef USE_FOG
uniform vec2 uLanternXZ;
uniform float uFogTime;
varying vec3 vFogWorldPos;
#endif`
      )
      .replace(
        "#include <fog_fragment>",
        `#ifdef USE_FOG
float fogHorizDist = length( vFogWorldPos.xz - uLanternXZ );
float fogT = clamp( ( fogHorizDist - fogNear ) / max( 0.001, fogFar - fogNear ), 0.0, 1.0 );
float fogFactor = pow( fogT, 1.45 );
${mistBlock}
gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`
      );
  };
  return mat;
}

export interface MaterialWarmupStatus {
  readonly completed: number;
  readonly total: number;
  readonly ready: boolean;
  readonly backend: "gpu" | "cpu";
  readonly resolution: number;
  readonly totalBakeMs: number;
  readonly floorIndex: number;
}

interface FloorBakeTask {
  readonly label: string;
  readonly run: () => void;
}

/**
 * Staged, GPU-Accelerated Procedural PBR Material Library.
 *
 * Lifecycle (zero texture generation during active dungeon exploration!):
 * 1. **Boot stage (constructor):** Immediately bakes ONLY the Lobby + Elevator shaft material
 *    (`wallDamp`, ~1–3 ms on GPU at 1024x1024) plus instant scalar materials (`ironGrate`, `brass`,
 *    `lanternGlass`, `pitDarkStone`), keeping app startup near-instant.
 * 2. **Elevator / Pre-Floor stage (`stepFloorWarmup(1)`):** Runs 1 GPU texture bake per frame
 *    during the elevator descent (six PBR materials and the first twelve Roman plaques).
 * 3. **Instant-Enter / Preview barrier (`ensureFloorReady()`):** Synchronously drains any
 *    remaining queued bakes when skipping the elevator or launching Tile Preview Studio.
 * 4. **Multi-floor extension hook (`prepareFloor(floorIndex)`):** Re-queues themed floor textures
 *    ahead of future elevator transitions between dungeon floors.
 */
export class MaterialLibrary {
  /** Shared array material for all tile stone layers. */
  readonly quarry: THREE.MeshStandardMaterial;
  readonly stoneLayers: readonly THREE.MeshStandardMaterial[];
  readonly lanternXZUniform: { value: THREE.Vector2 } = { value: new THREE.Vector2(0, 0) };
  readonly resolution: number;

  /** Elevator shaft masonry (baked immediately at boot). */
  readonly wallDamp: THREE.MeshStandardMaterial;

  /** Unified 1024x1024 micro-grain quarry stone & mortar bed (vertexColors enabled) for 3D stonework & flagstones. */
  readonly stoneBlock: THREE.MeshStandardMaterial;
  readonly stoneMortarBed: THREE.MeshStandardMaterial;

  /** Architectural trim, timber, ceiling, and metallic PBR materials. */
  readonly timberWood: THREE.MeshStandardMaterial;
  readonly trimStone: THREE.MeshStandardMaterial;
  readonly ceilingStone: THREE.MeshStandardMaterial;
  readonly pitDarkStone: THREE.MeshStandardMaterial;
  readonly ironGrate: THREE.MeshStandardMaterial;
  readonly brass: THREE.MeshStandardMaterial;
  /** Neutral alloy for batched pickups with per-vertex patina and crevice shading. */
  readonly collectibleMetal: THREE.MeshStandardMaterial;
  readonly firedClay: THREE.MeshStandardMaterial;
  readonly glazedClay: THREE.MeshStandardMaterial;
  readonly agedBone: THREE.MeshStandardMaterial;
  readonly beeswax: THREE.MeshStandardMaterial;
  readonly vialGlass: THREE.MeshStandardMaterial;
  readonly vialInlay: THREE.MeshStandardMaterial;
  /** Shared Half-Life: Alyx–style sloshing liquid shader (1 program, per-vial uniform updated in onBeforeRender). */
  readonly potionLiquid: THREE.MeshStandardMaterial;
  /** Shared glossy floor/wall puddle splat material for shattered potions (1 InstancedMesh draw call). */
  readonly potionSplat: THREE.MeshStandardMaterial;
  readonly flowingWater: THREE.MeshStandardMaterial;
  readonly lanternGlass: THREE.MeshStandardMaterial;

  private readonly potionLiquidUniform = { value: new THREE.Vector4(0, 0, 0.014, 0) };

  private readonly gpuBaker: GpuTextureBaker | null;
  private readonly plaqueCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly warmupQueue: FloorBakeTask[] = [];
  private totalTasks = 0;
  private completedTasks = 0;
  private totalBakeMs = 0;
  private currentFloorIndex = 0;

  constructor(renderer?: THREE.WebGLRenderer, resolution = 1024) {
    this.resolution = resolution;
    this.gpuBaker = renderer ? new GpuTextureBaker(renderer, resolution) : null;

    // 1. Instantiate all fog-patched material shells upfront so references stay stable
    this.wallDamp = this.createFoggedShell({
      color: 0x50565b,
      roughness: 1.0,
      normalScale: 0.82,
    });

    this.stoneBlock = this.createFoggedShell({
      color: 0xffffff,
      roughness: 1.0,
      normalScale: 0.64,
      vertexColors: true,
    });

    this.stoneMortarBed = this.createFoggedShell({
      color: 0x48474a,
      metalness: 0.84, // suppress dielectric highlights in occluded joints
      roughness: 0.96,
      normalScale: 0.65,
      vertexColors: true,
    });

    this.timberWood = this.createFoggedShell({
      color: 0xffffff,
      roughness: 0.86,
      normalScale: 0.68,
      vertexColors: true,
    });

    this.trimStone = this.createFoggedShell({
      color: 0xffffff,
      roughness: 0.9,
      normalScale: 0.7,
      vertexColors: true,
    });

    this.ceilingStone = this.createFoggedShell({
      color: 0xffffff,
      roughness: 1.0,
      normalScale: 0.72,
    });

    this.quarry = this.createFoggedShell({ color: 0xffffff, roughness: 1, vertexColors: true });
    this.stoneLayers = [this.stoneBlock, this.stoneMortarBed, this.trimStone, this.ceilingStone];

    this.pitDarkStone = this.createFoggedShell({
      color: 0x262420,
      roughness: 0.96,
      vertexColors: true,
    });

    this.ironGrate = this.createFoggedShell({
      color: 0x877666,
      roughness: 0.58,
      metalness: 0.44,
      vertexColors: true,
    });

    this.brass = this.createFoggedShell({
      color: 0xc2984b,
      roughness: 0.34,
      metalness: 0.86,
    });

    this.collectibleMetal = this.createFoggedShell({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.82,
      vertexColors: true,
    });

    this.firedClay = this.createFoggedShell({ color: 0xffffff, roughness: 0.84, vertexColors: true });
    this.glazedClay = this.createFoggedShell({ color: 0xffffff, roughness: 0.29, vertexColors: true });
    this.agedBone = this.createFoggedShell({ color: 0xffefd1, roughness: 0.71, vertexColors: true });

    this.beeswax = this.createFoggedShell({ color: 0xffffff, roughness: 0.59, vertexColors: true });
    this.vialGlass = this.createFoggedShell({ color: 0xffffff, roughness: 0.17, vertexColors: true });
    this.vialGlass.transparent = true;
    this.vialGlass.opacity = 0.28;
    this.vialGlass.depthWrite = false;
    this.vialInlay = this.createFoggedShell({
      color: 0xffffff, roughness: 0.3, metalness: 0.4, vertexColors: true,
    });
    this.potionLiquid = this.createPotionLiquidMaterial();
    this.potionSplat = this.createFoggedShell({
      color: 0xffffff,
      roughness: 0.08,
      metalness: 0.06,
    });
    this.potionSplat.transparent = true;
    this.potionSplat.opacity = 0.88;
    this.potionSplat.depthWrite = false;
    this.potionSplat.polygonOffset = true;
    this.potionSplat.polygonOffsetFactor = -1;
    this.potionSplat.polygonOffsetUnits = -2;
    this.flowingWater = this.createFlowingWaterMaterial();
    this.lanternGlass = applyHorizontalLanternFog(
      new THREE.MeshStandardMaterial({
        color: 0xffe4aa,
        emissive: 0xffa73b,
        emissiveIntensity: 1.35,
        roughness: 0.2,
        metalness: 0.0,
        transparent: true,
        opacity: 0.82,
      }),
      this.lanternXZUniform
    );

    // 2. BOOT STAGE: Immediately bake ONLY the elevator shaft masonry needed from frame 0
    this.bakeIntoMaterial(
      this.wallDamp,
      {
        kind: "masonry_grid",
        seed: 303,
        rows: 5,
        cols: 3,
        baseRgb: [80, 86, 91],
        mortarRgb: [48, 52, 56],
        mossAmount: 0.65,
        crackIntensity: 0.4,
        roughnessBase: 0.72,
        normalStrength: 1.35,
      },
      true
    );

    // 3. FLOOR STAGE: Enqueue Floor 1 dungeon PBR materials + depth plaques for zero-jitter elevator warmup
    this.enqueueFloorTasks(1);
  }

  /** Update the shared potion liquid waterline plane right before drawing an individual vial. */
  setPotionLiquidState(wobbleX = 0, wobbleZ = 0, fillOffset = 0.014, sloshAmp = 0): void {
    this.potionLiquidUniform.value.set(wobbleX, wobbleZ, fillOffset, sloshAmp);
  }

  /**
   * Half-Life: Alyx–style single-pass sloshing potion fluid shader (zero refraction pass,
   * zero emissive, zero lights, 100% horizontal r = 1 lantern fog). Clips pixels above a
   * world-horizontal tilted waterline and shades inner back-faces as the glossy top meniscus.
   */
  private createPotionLiquidMaterial(): THREE.MeshStandardMaterial {
    const mat = this.createFoggedShell({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.10,
      vertexColors: true,
    });
    mat.side = THREE.DoubleSide;
    const baseCompile = mat.onBeforeCompile;
    const liquidUniform = this.potionLiquidUniform;
    mat.customProgramCacheKey = () => "lantern_xz_fog_potion_liquid_v1";
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.uniforms.uLiquidParams = liquidUniform;
      shader.uniforms.uLiquidTime = SHARED_FOG_TIME_UNIFORM;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vLiquidRel;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
vec4 liqWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
liqWp = instanceMatrix * liqWp;
#endif
vec3 liqCenter = ( modelMatrix * vec4( 0.0, 0.056, 0.0, 1.0 ) ).xyz;
vLiquidRel = ( modelMatrix * liqWp ).xyz - liqCenter;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform vec4 uLiquidParams;
uniform float uLiquidTime;
varying vec3 vLiquidRel;`
        )
        .replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
float liqRipple = sin( vLiquidRel.x * 84.0 + uLiquidTime * 7.2 ) * cos( vLiquidRel.z * 84.0 - uLiquidTime * 6.0 ) * 0.0028 * uLiquidParams.w;
float liqHeight = vLiquidRel.y + vLiquidRel.x * uLiquidParams.x + vLiquidRel.z * uLiquidParams.y - uLiquidParams.z + liqRipple;
if ( liqHeight > 0.0 ) discard;`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
float liqMeniscus = smoothstep( -0.0055, -0.0004, liqHeight );
float liqDepth = smoothstep( -0.052, 0.002, liqHeight );
if ( !gl_FrontFacing ) {
  diffuseColor.rgb = diffuseColor.rgb * 1.28 + vec3( 0.05, 0.05, 0.05 );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.45 + vec3( 0.14 ), liqMeniscus * 0.55 );
} else {
  diffuseColor.rgb *= mix( 0.48, 1.06, liqDepth );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.7 + vec3( 0.16 ), liqMeniscus * 0.78 );
}`
        )
        .replace(
          "#include <normal_fragment_begin>",
          `#include <normal_fragment_begin>
if ( !gl_FrontFacing ) {
  vec3 liqTopWorldN = normalize( vec3( uLiquidParams.x, 1.0, uLiquidParams.y ) );
  normal = normalize( ( viewMatrix * vec4( liqTopWorldN, 0.0 ) ).xyz );
}`
        );
    };
    return mat;
  }

  /**
   * Shared GPU-animated subterranean water shader (zero CPU/frame, zero emissive, zero lights):
   * perturbs surface normals with scrolling ripples driven by `uFogTime` so the real dynamic
   * lantern light casts shimmering amber reflections across grate channels and drainage trickles.
   */
  private createFlowingWaterMaterial(): THREE.MeshStandardMaterial {
    const mat = this.createFoggedShell({
      color: 0x2a4044,
      roughness: 0.12,
      metalness: 0.18,
      vertexColors: true,
    });
    const baseCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => "lantern_xz_fog_flowing_water_v3";
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.uniforms.uWaterTime = SHARED_FOG_TIME_UNIFORM;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vWaterWorldPos;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
vec4 waterWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
waterWp = instanceMatrix * waterWp;
#endif
vWaterWorldPos = ( modelMatrix * waterWp ).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform float uWaterTime;
varying vec3 vWaterWorldPos;`
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
vec2 wP = vWaterWorldPos.xz * 11.0 + vec2(0.0, vWaterWorldPos.y * 13.0);
float wA = sin(wP.x * 1.35 + uWaterTime * 2.4 + cos(wP.y * 1.1 - uWaterTime * 1.5));
float wB = cos(wP.y * 2.2 - uWaterTime * 3.1 + sin(wP.x * 1.7 + uWaterTime * 1.9));
float wCrest = 0.5 + 0.5 * (wA * 0.55 + wB * 0.45);
diffuseColor.rgb *= mix(0.68, 1.52, wCrest);`
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
roughnessFactor = mix(0.18, 0.05, wCrest);`
        )
        .replace(
          "#include <normal_fragment_begin>",
          `#include <normal_fragment_begin>
float wGx = cos(vWaterWorldPos.x * 14.0 + uWaterTime * 2.4) * 0.19 + cos((vWaterWorldPos.x - vWaterWorldPos.z) * 18.0 - uWaterTime * 3.3) * 0.12;
float wGz = sin(vWaterWorldPos.z * 15.5 - uWaterTime * 3.1) * 0.19 + sin((vWaterWorldPos.x + vWaterWorldPos.z) * 20.0 + uWaterTime * 2.7) * 0.12;
normal = normalize(normal + vec3(wGx, wGz * 0.45, wGz));`
        );
    };
    return mat;
  }

  private createFoggedShell(opts: {
    readonly color: number;
    readonly roughness: number;
    readonly metalness?: number;
    readonly normalScale?: number;
    readonly vertexColors?: boolean;
  }): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: opts.color,
      roughness: opts.roughness,
      metalness: opts.metalness ?? 0.0,
      vertexColors: opts.vertexColors ?? false,
    });
    if (opts.normalScale !== undefined) {
      mat.normalScale.set(opts.normalScale, opts.normalScale);
    }
    return applyHorizontalLanternFog(mat, this.lanternXZUniform);
  }

  /** The standalone prop materials use a fixed layer. Tile architecture
   * selects the same maps per triangle, so batching never changes the art. */
  private bindStone(mat: THREE.MeshStandardMaterial, maps: BakedPbrTextures, layer?: number) {
    if (mat.userData.stoneArray) return;
    mat.userData.stoneArray = true;
    const fog = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => "quarry-array-v1-" + (layer ?? "mesh");
    mat.color.setHex(0xffffff);
    mat.onBeforeCompile = (shader, renderer) => {
      fog.call(mat, shader, renderer);
      shader.uniforms.quarryColor = { value: maps.map };
      shader.uniforms.quarrySurface = { value: maps.normalMap };
      shader.vertexShader = `
        ${layer === undefined ? "attribute float stoneLayer;" : ""}
        varying vec3 quarryUV;
      ` + shader.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>
        quarryUV = vec3(uv, ${layer === undefined ? "stoneLayer" : layer.toFixed(1)});`);
      shader.fragmentShader = `
        #define USE_NORMALMAP_TANGENTSPACE
        varying vec3 quarryUV;
        uniform highp sampler2DArray quarryColor;
        uniform highp sampler2DArray quarrySurface;
      ` + shader.fragmentShader
        .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("vUv", "quarryUV.xy"))
        .replace("#include <map_fragment>", `
          vec4 surface = texture(quarrySurface, quarryUV);
          float layerId = floor(quarryUV.z + 0.5);
          diffuseColor.rgb *= texture(quarryColor, quarryUV).rgb;
          if (layerId == 1.0) diffuseColor.rgb *= vec3(0.0648, 0.0630, 0.0685);
        `)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = surface.a;")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = layerId == 1.0 ? 0.84 : 0.0;")
        .replace("#include <normal_fragment_maps>", `
          vec3 relief = surface.xyz * 2.0 - 1.0;
          relief.xy *= layerId == 0.0 ? 0.64 : (layerId == 1.0 ? 0.65 : (layerId == 2.0 ? 0.70 : 0.72));
          normal = normalize(tbn * relief);
        `);
    };
    mat.needsUpdate = true;
  }

  private bakeIntoMaterial(
    target: THREE.MeshStandardMaterial,
    recipe: ProceduralTextureRecipe,
    includeRoughnessMap: boolean
  ): void {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    if (this.gpuBaker) {
      const layer = this.stoneLayers.indexOf(target);
      if (layer >= 0) {
        const maps = this.gpuBaker.bake(recipe, includeRoughnessMap, layer);
        this.bindStone(target, maps, layer);
        if (layer === 0) this.bindStone(this.quarry, maps);
        return;
      }
      const baked: BakedPbrTextures = this.gpuBaker.bake(recipe, includeRoughnessMap);
      if (recipe.kind !== "mortar_bed") target.color.setHex(0xffffff);
      target.map = baked.map;
      target.normalMap = baked.normalMap;
      if (baked.roughnessMap) {
        target.roughnessMap = baked.roughnessMap;
        target.roughness = 1.0;
      }
      target.needsUpdate = true;
    } else {
      // Headless / non-WebGL fallback (unit tests): apply calibrated base RGB without GPU context
      if ("baseRgb" in recipe) {
        target.color.setRGB(
          recipe.baseRgb[0] / 255,
          recipe.baseRgb[1] / 255,
          recipe.baseRgb[2] / 255
        );
      }
    }
    if (typeof performance !== "undefined") {
      this.totalBakeMs += performance.now() - t0;
    }
  }

  /**
   * Queue all procedural PBR materials & depth plaques for `floorIndex` so they pre-bake
   * smoothly during the elevator descent without ever generating textures during exploration.
   */
  prepareFloor(floorIndex: number): void {
    if (floorIndex === this.currentFloorIndex && (this.warmupQueue.length > 0 || this.completedTasks > 0)) {
      return;
    }
    this.enqueueFloorTasks(floorIndex);
  }

  private enqueueFloorTasks(floorIndex: number): void {
    this.currentFloorIndex = floorIndex;
    this.warmupQueue.length = 0;
    const seedShift = (floorIndex - 1) * 97;

    // Six floor materials share the same maps across all streamed tiles.
    // Local dampness and moss patina are driven smoothly via vertex colors on `stoneBlock`.
    const specs: Array<{
      readonly label: string;
      readonly mat: THREE.MeshStandardMaterial;
      readonly recipe: ProceduralTextureRecipe;
      readonly roughMap: boolean;
    }> = [
      {
        label: "stoneBlock",
        mat: this.stoneBlock,
        recipe: {
          kind: "micro_stone",
          seed: 1011 + seedShift,
          baseRgb: [94, 93, 90],
          mossAmount: 0.51,
          roughnessBase: 0.9,
          normalStrength: 1.85,
        },
        roughMap: true,
      },
      {
        label: "stoneMortarBed",
        mat: this.stoneMortarBed,
        recipe: {
          kind: "mortar_bed",
          seed: 919 + seedShift,
          normalStrength: 1.05,
        },
        roughMap: false,
      },
      {
        label: "trimStone",
        mat: this.trimStone,
        recipe: {
          kind: "trim_stone",
          seed: 641 + seedShift,
          normalStrength: 1.1,
        },
        roughMap: false,
      },
      {
        label: "ceilingStone",
        mat: this.ceilingStone,
        recipe: {
          kind: "micro_stone",
          seed: 707 + seedShift,
          baseRgb: [72, 69, 66],
          mossAmount: 0.16,
          roughnessBase: 0.9,
          normalStrength: 1.75,
        },
        roughMap: true,
      },
      {
        label: "ironGrate",
        mat: this.ironGrate,
        recipe: { kind: "forged_iron", seed: 195 + seedShift, normalStrength: 1.9 },
        roughMap: true,
      },
      {
        label: "timberWood",
        mat: this.timberWood,
        recipe: {
          kind: "timber_wood",
          seed: 808 + seedShift,
          normalStrength: 1.95,
        },
        roughMap: false,
      },
    ];

    for (const s of specs) {
      this.warmupQueue.push({
        label: s.label,
        run: () => this.bakeIntoMaterial(s.mat, s.recipe, s.roughMap),
      });
    }

    this.totalTasks = this.warmupQueue.length;
    this.completedTasks = 0;
  }

  /** Advance slow shader drift clock for subterranean ground mist (seconds). */
  setFogTime(seconds: number): void {
    SHARED_FOG_TIME_UNIFORM.value = seconds;
  }

  /**
   * Execute up to `maxTasks` queued floor texture bakes (call with `maxTasks = 1` per frame
   * during elevator descent). Returns `true` once 100% of floor assets are resident in VRAM.
   */
  stepFloorWarmup(maxTasks = 1): boolean {
    let n = Math.max(1, maxTasks);
    while (n > 0 && this.warmupQueue.length > 0) {
      const task = this.warmupQueue.shift()!;
      task.run();
      this.completedTasks++;
      n--;
    }
    return this.warmupQueue.length === 0;
  }

  /** Synchronously complete all remaining floor texture bakes (for instant-enter / Preview Studio). */
  ensureFloorReady(): void {
    while (this.warmupQueue.length > 0) {
      const task = this.warmupQueue.shift()!;
      task.run();
      this.completedTasks++;
    }
  }

  getWarmupStatus(): MaterialWarmupStatus {
    return {
      completed: this.completedTasks,
      total: this.totalTasks,
      ready: this.warmupQueue.length === 0,
      backend: this.gpuBaker ? "gpu" : "cpu",
      resolution: this.resolution,
      totalBakeMs: this.totalBakeMs,
      floorIndex: this.currentFloorIndex,
    };
  }

  /**
   * Idempotently patch every fog-enabled material inside an arbitrary Object3D (e.g. an imported
   * `.glb` prop or wall override) so it obeys the exact same r = 1 horizontal lantern XZ fog.
   */
  applyDungeonFog(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.material) return;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of list) {
        if ("fog" in mat && (mat as THREE.Material & { fog?: boolean }).fog === false) continue;
        applyHorizontalLanternFog(mat, this.lanternXZUniform);
      }
    });
  }

  /**
   * Update the shared horizontal XZ fog center to track the physical lantern each frame,
   * optionally clamped within `maxOffset` of `anchorCenter` (the active tile center) so even
   * off-path arm stretching can never reveal an unmounted tile edge outside V_box.
   */
  setLanternFogPosition(
    worldPos: THREE.Vector3,
    anchorCenter?: THREE.Vector3,
    maxOffset?: number
  ): void {
    let fx = worldPos.x;
    let fz = worldPos.z;
    if (anchorCenter && maxOffset !== undefined) {
      fx = anchorCenter.x + Math.max(-maxOffset, Math.min(maxOffset, fx - anchorCenter.x));
      fz = anchorCenter.z + Math.max(-maxOffset, Math.min(maxOffset, fz - anchorCenter.z));
    }
    this.lanternXZUniform.value.set(fx, fz);
  }

  /** One mipmapped atlas for every inscription, shared across streamed tiles. */
  getLorePlateMaterial(): THREE.MeshStandardMaterial {
    const key = "delver-atlas";
    const cached = this.plaqueCache.get(key);
    if (cached) return cached;
    const mat = this.createFoggedShell({ color: 0xffffff, metalness: 0.18, roughness: 0.79 });
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      const w = LORE_WIDTH, h = LORE_HEIGHT;
      canvas.width = w * LORE_COLUMNS;
      canvas.height = h * LORE_ROWS;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#392b22";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const [i, entry] of DELVER_LORE_PLATES.entries()) {
        ctx.save();
        ctx.translate((i % LORE_COLUMNS + 0.5) * w, Math.floor(i / LORE_COLUMNS) * h);
        ctx.font = "bold 30px Georgia, serif";
        ctx.fillStyle = "#e5ad60";
        ctx.fillText(entry.title, 0, 36, w - 42);
        ctx.fillRect(-168, 64, 336, 3);
        ctx.font = "bold 37px Georgia, serif";
        ctx.fillStyle = "#ffe7ad";
        entry.lines.forEach((line, j) => ctx.fillText(line, 0, 100 + j * 54, w - 36));
        ctx.restore();
      }
      mat.map = configureCanvasTexture(new THREE.CanvasTexture(canvas), true);
    }
    this.plaqueCache.set(key, mat);
    return mat;
  }

  /**
   * Generate (and cache) a crisp 512x512 chiseled Roman-numeral stone tablet with real carved normal map.
   * Milestone plaques V..LX are pre-warmed during the elevator descent so exploration has zero hitches.
   */
  getRomanPlaqueMaterial(label: string): THREE.MeshStandardMaterial {
    const cached = this.plaqueCache.get(label);
    if (cached) return cached;

    if (typeof document === "undefined") {
      const fallback = this.createFoggedShell({ color: 0x756e64, roughness: 0.9 });
      this.plaqueCache.set(label, fallback);
      return fallback;
    }

    const size = 512;
    const heights = new Float32Array(size * size);
    const aCanvas = document.createElement("canvas");
    aCanvas.width = size;
    aCanvas.height = size;
    const aCtx = aCanvas.getContext("2d")!;

    aCtx.fillStyle = "#777066";
    aCtx.fillRect(0, 0, size, size);
    aCtx.strokeStyle = "#4b453d";
    aCtx.lineWidth = 20;
    aCtx.strokeRect(20, 20, size - 40, size - 40);

    const hCanvas = document.createElement("canvas");
    hCanvas.width = size;
    hCanvas.height = size;
    const hCtx = hCanvas.getContext("2d")!;
    hCtx.fillStyle = "#c8c8c8";
    hCtx.fillRect(0, 0, size, size);
    hCtx.strokeStyle = "#4c4c4c";
    hCtx.lineWidth = 24;
    hCtx.strokeRect(20, 20, size - 40, size - 40);

    const fontSize = label.length <= 2 ? 224 : label.length <= 4 ? 168 : 128;
    aCtx.font = `700 ${fontSize}px Georgia, serif`;
    aCtx.textAlign = "center";
    aCtx.textBaseline = "middle";
    aCtx.fillStyle = "#332e28";
    aCtx.fillText(label, size / 2, size / 2 + 8);

    hCtx.font = `700 ${fontSize}px Georgia, serif`;
    hCtx.textAlign = "center";
    hCtx.textBaseline = "middle";
    hCtx.fillStyle = "#222222";
    hCtx.fillText(label, size / 2, size / 2 + 8);

    const aData = aCtx.getImageData(0, 0, size, size);
    const hData = hCtx.getImageData(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = (y * size + x) * 4;
        const grain = (periodicFbm(u, v, 14, 14, 991, 3) - 0.5) * 18;
        aData.data[idx] = Math.max(0, Math.min(255, aData.data[idx]! + grain));
        aData.data[idx + 1] = Math.max(0, Math.min(255, aData.data[idx + 1]! + grain));
        aData.data[idx + 2] = Math.max(0, Math.min(255, aData.data[idx + 2]! + grain));
        heights[y * size + x] = hData.data[idx]! / 255 + grain * 0.0012;
      }
    }
    aCtx.putImageData(aData, 0, 0);

    const map = configureCanvasTexture(new THREE.CanvasTexture(aCanvas), true);
    const normalMap = heightToNormalTexture(heights, size, 1.3);

    const mat = applyHorizontalLanternFog(
      new THREE.MeshStandardMaterial({
        map,
        normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.9,
        metalness: 0.0,
      }),
      this.lanternXZUniform
    );
    this.plaqueCache.set(label, mat);
    return mat;
  }

  dispose(): void {
    this.gpuBaker?.dispose();
    this.quarry.dispose();
    for (const mat of this.stoneLayers) mat.dispose();
    this.ironGrate.dispose();
    this.collectibleMetal.dispose();
    this.firedClay.dispose();
    this.glazedClay.dispose();
    this.agedBone.dispose();
    this.beeswax.dispose();
    this.vialGlass.dispose();
    this.vialInlay.dispose();
    this.potionLiquid.dispose();
    this.potionSplat.dispose();
    this.flowingWater.dispose();
    for (const mat of this.plaqueCache.values()) {
      mat.map?.dispose();
      mat.normalMap?.dispose();
      mat.dispose();
    }
    this.plaqueCache.clear();
  }
}
