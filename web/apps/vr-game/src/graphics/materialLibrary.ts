import * as THREE from "three";
import { lanternShadowPars } from "./lanternShadow.js";
import { buildLiquidMarkAtlas } from "./liquidMarkAtlas.js";
import { DELVER_LORE_PLATES, LORE_COLUMNS, LORE_HEIGHT, LORE_ROWS, LORE_WIDTH } from "../generators/core/delverLore.js";
import {
  FINE_REPEATS,
  GpuTextureBaker,
  type BakedPbrTextures,
  type ProceduralTextureRecipe,
} from "./gpuTextureBaker.js";

function configureCanvasTexture(tex: THREE.CanvasTexture, isColor: boolean): THREE.CanvasTexture {
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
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
      .replace("#include <shadowmap_pars_fragment>", lanternShadowPars)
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

// The fine tile lies turned over the large maps, so its repeats do not line up with theirs.
const FINE_TILE_GLSL = `
const mat2 fineTurn = mat2(0.8, 0.6, -0.6, 0.8) * ${FINE_REPEATS}.3;
uniform highp sampler2DArray fineTile;
// Slope in xy, tint in z and roughness in w, all around zero.
vec4 fineAt(vec2 at, float layer) {
  vec4 f = texture(fineTile, vec3(fineTurn * at, layer)) * 2.0 - 1.0;
  f.xy = f.xy * mat2(0.8, 0.6, -0.6, 0.8);
  return f;
}
`;

export interface MaterialWarmupStatus {
  readonly completed: number;
  readonly total: number;
  readonly ready: boolean;
  readonly backend: "gpu" | "cpu";
  readonly resolution: number;
  readonly totalBakeMs: number;
  readonly floorIndex: number;
}

/** `normal` is the default. `high` doubles the stone and iron maps and lays a tile of fine detail over them. */
export const TEXTURE_DETAILS = ["normal", "high"] as const;
export type TextureDetail = typeof TEXTURE_DETAILS[number];

interface FloorBakeTask {
  readonly label: string;
  readonly mat: THREE.Material;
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
  /** Spilled liquid on stone. Geometry comes from `projectDecal`, the outline from the liquid atlas. */
  readonly liquidMark: THREE.MeshStandardMaterial;
  /** Chalk lines on stone. */
  readonly chalk: THREE.MeshStandardMaterial;
  /** Falling liquid of any kind: potion splashes and ceiling drips, tinted per instance. */
  readonly droplet: THREE.MeshStandardMaterial;
  readonly flowingWater: THREE.MeshStandardMaterial;
  /** Shared GPU-animated electric arc & node-corona shader for trace puzzles (1 draw call, r=1 fog). */
  readonly traceArc: THREE.MeshBasicMaterial;
  readonly lanternGlass: THREE.MeshStandardMaterial;

  private readonly liquidMarks = buildLiquidMarkAtlas();
  private readonly potionLiquidUniform = { value: new THREE.Vector4(0, 0, 0.014, 0) };

  private readonly gpuBaker: GpuTextureBaker | null;
  private readonly plaqueCache = new Map<string, THREE.MeshStandardMaterial>();
  private warmupQueue: FloorBakeTask[] = [];
  private totalTasks = 0;
  private completedTasks = 0;
  private totalBakeMs = 0;
  private currentFloorIndex = 0;

  /** Only with high detail. */
  private fineTile?: THREE.Texture;
  /** Shaders as they were before stone and iron textures were bound to them. */
  private readonly unbound = new Map<THREE.Material, Pick<THREE.Material, "onBeforeCompile" | "customProgramCacheKey">>();
  private stoneMaps?: BakedPbrTextures;

  constructor(renderer?: THREE.WebGLRenderer, resolution = 1024, private detail: TextureDetail = "normal") {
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
    // Repeats per metre across and along the grain.
    this.timberWood.userData.repeats = [3.8, 1.95];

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
    // Boxes in these materials get worn edges instead of razor-sharp ones.
    this.trimStone.userData.chamfer = 0.006;
    this.timberWood.userData.chamfer = 0.004;
    this.timberWood.userData.edgeShade = 1.2;
    this.stoneLayers = [this.stoneBlock, this.stoneMortarBed, this.trimStone, this.ceilingStone];

    this.pitDarkStone = this.createFoggedShell({
      color: 0x262420,
      roughness: 0.96,
      vertexColors: true,
    });

    this.ironGrate = this.createFoggedShell({
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.5,
      vertexColors: true,
    });

    this.ironGrate.userData.chamfer = 0.0028;
    this.ironGrate.userData.edgeShade = 1.45;
    this.ironGrate.userData.ownPatch = true;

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
    this.vialGlass.opacity = 0.045;
    this.vialGlass.depthWrite = false;
    this.addRim(this.vialGlass, "glass", 0.72, 0.5);
    this.vialInlay = this.createFoggedShell({
      color: 0xffffff, roughness: 0.3, metalness: 0.4, vertexColors: true,
    });
    this.potionLiquid = this.createPotionLiquidMaterial();
    this.liquidMark = this.createLiquidMarkMaterial();
    this.chalk = this.createChalkMaterial();
    this.droplet = this.createFoggedShell({ color: 0xffffff, roughness: 0.06 });
    this.droplet.transparent = true;
    this.droplet.opacity = 0.7;
    this.droplet.depthWrite = false;
    this.addRim(this.droplet, "droplet", 0.95, 0.06);
    this.flowingWater = this.createFlowingWaterMaterial();
    this.traceArc = this.createTraceArcMaterial();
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
   * Thin clear shells are nearly invisible face on and dense at the silhouette. Raises alpha
   * towards the edge and keeps highlights opaque, which alpha blending would otherwise wash out.
   */
  private addRim(mat: THREE.MeshStandardMaterial, name: string, edgeAlpha: number, edgeLight: number): void {
    const baseCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => `lantern_xz_fog_rim_${name}_v1`;
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
float shellFacing = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) );
float shellRim = shellFacing * shellFacing * shellFacing;
diffuseColor.a = mix( diffuseColor.a, ${edgeAlpha.toFixed(3)}, shellRim );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 1.0 ), shellRim * ${edgeLight.toFixed(3)} );`)
        .replace("#include <opaque_fragment>", `diffuseColor.a = min( 1.0, diffuseColor.a + dot( totalSpecular, vec3( 0.3333 ) ) );
#include <opaque_fragment>`);
    };
  }

  /** Dry grains that skip over the pits of the stone. Opaque, because blending costs more than leaving grains out. */
  private createChalkMaterial(): THREE.MeshStandardMaterial {
    const mat = this.createFoggedShell({ color: 0xe6e0d2, roughness: 1 });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -2;
    const baseCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => "lantern_xz_fog_chalk_v1";
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vGrain;\nvarying float vAcross;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGrain = position;\nvAcross = uv.x;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vGrain;\nvarying float vAcross;")
        .replace("#include <map_fragment>", `vec3 chalkCell = floor( vGrain * 450.0 );
float chalkGrain = fract( sin( dot( chalkCell, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.55 );
if ( chalkGrain > 1.05 - 0.75 * vAcross * vAcross ) discard;
diffuseColor.rgb *= 0.78 + 0.22 * chalkGrain;`);
    };
    return mat;
  }

  /**
   * Potion on stone. Grows from the point of impact, runs slide down behind a hanging bead,
   * and a raised dark edge catches the lantern. All of it is a function of the mark's age,
   * so nothing is uploaded after a mark is placed. One texture fetch, no lights, no emissive.
   */
  private createLiquidMarkMaterial(): THREE.MeshStandardMaterial {
    const mat = this.createFoggedShell({ color: 0xffffff, roughness: 0.1 });
    mat.transparent = true;
    mat.depthWrite = false;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -2;
    const baseCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => "lantern_xz_fog_liquid_mark_v1";
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.uniforms.uMarkAtlas = { value: this.liquidMarks };
      shader.uniforms.uMarkTime = SHARED_FOG_TIME_UNIFORM;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
attribute vec4 aMark;
attribute vec4 aTint;
uniform float uMarkTime;
varying vec2 vMarkUv;
varying vec4 vMarkState;
varying vec3 vMarkTint;`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
float markCode = floor( aTint.a * 255.0 + 0.5 );
float markAspect = floor( ( markCode + 0.5 ) / 4.0 );
float markAge = uMarkTime - aMark.z;
vMarkUv = aMark.xy;
vMarkTint = aTint.rgb;
vMarkState = vec4( markCode - markAspect * 4.0, markAspect, markAge, clamp( markAge / aMark.w, 0.0, 1.0 ) );`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
uniform sampler2D uMarkAtlas;
varying vec2 vMarkUv;
varying vec4 vMarkState;
varying vec3 vMarkTint;`)
        .replace("#include <map_fragment>", `if ( vMarkState.z <= 0.0 ) discard;
float markCell = floor( vMarkState.x + 0.5 );
float markGrow = 1.0 - ( 1.0 - vMarkState.w ) * ( 1.0 - vMarkState.w );
vec2 markUv = vMarkUv;
float markLane = vMarkState.y * 1.7;
float markFilm = 0.0;
bool markRuns = markCell > 2.5;
if ( markRuns ) {
  float behind = ( markGrow - ( 1.0 - vMarkUv.y ) * 0.5 ) * 2.0 * vMarkState.y;
  // The path wanders a little, the same way for the bead and the film it leaves.
  float markPath = ( 1.0 - vMarkUv.y ) * vMarkState.y;
  markUv.x = ( markUv.x + 0.34 * sin( markPath * 0.9 + markLane ) + 0.12 * sin( markPath * 2.3 ) ) * 1.9;
  markUv.x = clamp( markUv.x, -1.0, 1.0 );
  markUv.y = min( behind - 0.97, 0.9 );
  markFilm = smoothstep( 0.8, 3.5, behind );
}
vec4 markTexel = texture2D( uMarkAtlas, vec2( ( markCell + 0.0078 + ( markUv.x * 0.5 + 0.5 ) * 0.9844 ) * 0.25, markUv.y * 0.5 + 0.5 ) );
float markField = markTexel.r;
if ( ! markRuns ) markField = min( markField, 0.5 + ( markGrow * 1.5 - length( vMarkUv ) ) * 2.4 );
float markSoft = max( 0.012, fwidth( markField ) );
float markCover = smoothstep( 0.5 - markSoft, 0.5 + markSoft, markField );
if ( markCover < 0.01 ) discard;
// Rises steeply behind the outline, then flattens into a film of uneven depth.
float markInside = clamp( ( markField - 0.5 ) * 2.0, 0.0, 1.0 );
float markEdge = ( 1.0 - markInside ) * ( 1.0 - markInside );
float markWet = exp( -vMarkState.z * 0.05 );
float markDepth = 0.12 + 0.38 * markTexel.a + markEdge * 0.4 + 0.3 * smoothstep( 0.4, 0.9, vNormalUp );
markDepth = clamp( markDepth - markFilm * 0.2, 0.0, 1.0 );
diffuseColor.rgb = vMarkTint * mix( 0.62, 0.26, markDepth );
diffuseColor.a = markCover * mix( 0.48, 0.96, markDepth ) * mix( 0.88, 1.0, markWet );`)
        .replace("varying vec3 vMarkTint;", "varying vec3 vMarkTint;\nvarying float vNormalUp;")
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix( 0.24, 0.07, markWet );`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
vec3 markQ0 = dFdx( - vViewPosition );
vec3 markQ1 = dFdy( - vViewPosition );
vec2 markS0 = dFdx( vMarkUv );
vec2 markS1 = dFdy( vMarkUv );
vec3 markU = cross( markQ1, normal ) * markS0.x + cross( normal, markQ0 ) * markS1.x;
vec3 markV = cross( markQ1, normal ) * markS0.y + cross( normal, markQ0 ) * markS1.y;
float markDet = max( dot( markU, markU ), dot( markV, markV ) );
if ( markDet > 0.0 ) {
  vec2 markSlope = ( markTexel.gb * 2.0 - 1.0 ) * markEdge * 0.95;
  normal = normalize( normal - ( markU * markSlope.x + markV * markSlope.y ) / sqrt( markDet ) );
}`)
        .replace("#include <opaque_fragment>", `diffuseColor.a = min( markCover, diffuseColor.a + dot( totalSpecular, vec3( 0.3333 ) ) );
#include <opaque_fragment>`);
      shader.vertexShader = shader.vertexShader
        .replace("varying vec3 vMarkTint;", "varying vec3 vMarkTint;\nvarying float vNormalUp;")
        .replace("vMarkTint = aTint.rgb;", "vMarkTint = aTint.rgb;\nvNormalUp = normal.y;");
    };
    return mat;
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
    mat.customProgramCacheKey = () => "lantern_xz_fog_potion_liquid_v2";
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
float liqMeniscus = smoothstep( -0.0045, -0.0006, liqHeight );
float liqDepth = smoothstep( -0.056, 0.002, liqHeight );
if ( !gl_FrontFacing ) {
  diffuseColor.rgb = mix( diffuseColor.rgb * 0.7, diffuseColor.rgb * 1.3 + vec3( 0.03 ), liqMeniscus );
} else {
  // Slow veils of denser essence, and small bubbles that climb the glass.
  float liqSwirl = sin( vLiquidRel.y * 92.0 + 2.6 * sin( vLiquidRel.x * 71.0 + uLiquidTime * 0.31 ) + 2.1 * cos( vLiquidRel.z * 63.0 - uLiquidTime * 0.23 ) );
  diffuseColor.rgb *= mix( 0.14, 0.62, liqDepth * liqDepth ) * ( 0.88 + 0.2 * liqSwirl );
  float liqAngle = atan( vLiquidRel.z, vLiquidRel.x ) * 4.1381;
  float liqLane = floor( liqAngle );
  float liqSeed = fract( sin( liqLane * 12.9898 ) * 437.585 );
  float liqClimb = ( vLiquidRel.y * 24.0 - uLiquidTime * ( 0.22 + 0.3 * liqSeed ) ) + liqSeed * 7.0;
  vec2 liqCell = vec2( fract( liqAngle ) - 0.3 - 0.4 * liqSeed, ( fract( liqClimb ) - 0.5 ) * 4.4 );
  float liqBubble = length( liqCell ) / ( 0.08 + 0.09 * liqSeed );
  float liqShine = smoothstep( 1.0, 0.75, liqBubble ) * ( 0.35 + 0.65 * smoothstep( 0.35, 0.85, liqBubble ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 2.0 + vec3( 0.03 ), max( liqShine * 0.8, liqMeniscus * 0.8 ) );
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

  /**
   * Shared GPU-animated electric arc & spark corona shader for Eulerian trace puzzles.
   * Additive-blended, zero lights, zero emissive property, and strictly attenuated by the
   * horizontal r = 1 lantern fog so distant arcs fade cleanly to black at `fogFar`.
   */
  private createTraceArcMaterial(): THREE.MeshBasicMaterial {
    const mat = applyHorizontalLanternFog(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: true,
      }),
      this.lanternXZUniform
    );
    const baseCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => "lantern_xz_fog_trace_arc_v1";
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.uniforms.uArcTime = SHARED_FOG_TIME_UNIFORM;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
attribute vec4 aArcParams;
varying vec2 vArcUv;
varying vec4 vArcParams;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
vArcUv = uv;
vArcParams = aArcParams;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform float uArcTime;
varying vec2 vArcUv;
varying vec4 vArcParams;

float arcHash(float p) {
  return fract(sin(p * 127.1 + 311.7) * 43758.5453123);
}

float arcNoise(float x) {
  float i = floor(x);
  float f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  return mix(arcHash(i), arcHash(i + 1.0), u) * 2.0 - 1.0;
}`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
float arcPhase = vArcParams.x;
float arcIntensity = vArcParams.y;
float arcTension = clamp(vArcParams.z, 0.0, 1.0);
float arcKind = vArcParams.w;

vec3 cOuterCool = vec3(0.02, 0.34, 1.45);
vec3 cMidCool   = vec3(0.08, 0.76, 1.55);
vec3 cCoreCool  = vec3(0.84, 0.97, 1.05);

vec3 cOuterWarn = vec3(1.35, 0.28, 0.02);
vec3 cMidWarn   = vec3(1.40, 0.68, 0.14);
vec3 cCoreWarn  = vec3(1.05, 0.96, 0.78);

float warnMix = smoothstep(0.32, 0.92, arcTension);
vec3 cOuter = mix(cOuterCool, cOuterWarn, warnMix);
vec3 cMid   = mix(cMidCool, cMidWarn, warnMix);
vec3 cCore  = mix(cCoreCool, cCoreWarn, warnMix);

vec3 arcRgb = vec3(0.0);
float arcAlpha = 0.0;

if (arcKind < 1.5) {
  // Electric arc ribbon: kind 0 = locked edge, kind 1 = live fingertip tether
  float isLive = step(0.5, arcKind);
  float u = vArcUv.x;
  float v = vArcUv.y * 2.0 - 1.0;
  float pin = pow(sin(clamp(u, 0.0, 1.0) * 3.14159265), 0.62);

  float stepRate = mix(22.0, 30.0 + 18.0 * arcTension, isLive);
  float tStep = floor(uArcTime * stepRate + arcPhase * 17.0);
  float tFlow = uArcTime * mix(7.5, 11.5, isLive);

  float n1 = arcNoise(u * 4.5 + tStep * 0.73 + arcPhase * 11.0);
  float n2 = arcNoise(u * 10.5 - tFlow + tStep * 0.37 + arcPhase * 23.0);
  float n3 = arcNoise(u * 22.0 + tStep * 1.41 + arcPhase * 37.0);
  float amp1 = mix(0.24, 0.29 + 0.25 * arcTension, isLive) * pin;
  float b1 = (n1 * 0.52 + n2 * 0.32 + n3 * 0.16) * amp1;

  float m1 = arcNoise(u * 6.5 - tStep * 0.89 + arcPhase * 29.0 + 7.1);
  float m2 = arcNoise(u * 15.5 + tFlow * 1.3 + tStep * 0.53 + arcPhase * 41.0);
  float amp2 = mix(0.36, 0.42 + 0.18 * arcTension, isLive) * pin;
  float b2 = (m1 * 0.60 + m2 * 0.40) * amp2;

  float d1 = abs(v - b1);
  float d2 = abs(v - b2);

  float core1 = exp(-d1 * mix(18.0, 16.0 + 4.0 * arcTension, isLive));
  float halo1 = exp(-d1 * 3.8);
  float filPulse = 0.45 + 0.55 * sin(uArcTime * 19.0 + arcPhase * 13.0 + u * 6.0);
  float core2 = exp(-d2 * 23.0) * filPulse;
  float halo2 = exp(-d2 * 6.0) * filPulse;

  float surge = 0.80 + 0.30 * sin(u * 10.0 - uArcTime * 13.5 + arcPhase * 6.28318);
  float flicker = 0.86 + 0.14 * arcNoise(uArcTime * 34.0 + arcPhase * 19.0);
  float edgeMask = smoothstep(1.0, 0.62, abs(v));

  vec3 col1 = cOuter * halo1 * 0.92 + cMid * pow(halo1, 1.7) * 0.95 + cCore * core1 * 1.25;
  vec3 col2 = cMid * halo2 * 0.52 + cCore * core2 * 0.72;
  arcRgb = (col1 + col2) * surge * flicker * edgeMask * arcIntensity;
  arcAlpha = clamp((halo1 * 0.85 + core1 + halo2 * 0.4) * edgeMask * arcIntensity, 0.0, 1.0);
} else {
  // Radial electric node / fingertip spark corona (kind 2)
  vec2 p = vArcUv * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float cut = smoothstep(1.0, 0.58, r);

  float tSpark = floor(uArcTime * 22.0 + arcPhase * 13.0);
  float ringJitter = 0.38 + 0.08 * arcNoise(ang * 3.5 + tSpark * 0.7 + arcPhase * 9.0);
  float ring = exp(-abs(r - ringJitter) * 14.0);
  float core = exp(-r * 5.0);
  float rays = pow(max(0.0, cos(ang * 5.0 + uArcTime * 12.0 + arcPhase * 7.0)), 6.0)
             * exp(-r * 3.0) * smoothstep(0.08, 0.36, r);
  float pulse = 0.82 + 0.18 * sin(uArcTime * 11.0 + arcPhase * 6.28318);

  arcRgb = (cOuter * (ring * 0.65 + rays * 0.75) + cMid * (ring * 0.85 + core * 0.75) + cCore * (core * 1.3 + rays * 0.6))
         * pulse * cut * arcIntensity;
  arcAlpha = clamp((core + ring * 0.8 + rays * 0.6) * cut * arcIntensity, 0.0, 1.0);
}

diffuseColor.rgb = arcRgb;
diffuseColor.a = arcAlpha;`
        )
        .replace(
          "gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );",
          "gl_FragColor.rgb *= ( 1.0 - fogFactor );"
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

  /** Take earlier textures out of a shader, and remember it without any. */
  private unbind(mat: THREE.Material) {
    let plain = this.unbound.get(mat);
    if (!plain) this.unbound.set(mat, plain = { onBeforeCompile: mat.onBeforeCompile, customProgramCacheKey: mat.customProgramCacheKey });
    return Object.assign(mat, plain);
  }

  /** The standalone prop materials use a fixed layer. Tile architecture
   * selects the same maps per triangle, so batching never changes the art. */
  private bindStone(mat: THREE.MeshStandardMaterial, maps: BakedPbrTextures, layer?: number) {
    const fine = this.fineTile, fog = this.unbind(mat).onBeforeCompile;
    mat.customProgramCacheKey = () => "quarry-array-v4-" + (layer ?? "mesh") + (fine ? "-fine" : "");
    mat.color.setHex(0xffffff);
    mat.onBeforeCompile = (shader, renderer) => {
      fog.call(mat, shader, renderer);
      shader.uniforms.quarryColor = { value: maps.map };
      shader.uniforms.quarrySurface = { value: maps.normalMap };
      if (fine) shader.uniforms.fineTile = { value: fine };
      shader.vertexShader = `
        ${layer === undefined ? "attribute vec3 stoneLayer; varying vec2 stoneWeather;" : ""}
        varying vec3 quarryUV;
      ` + shader.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>
        quarryUV = vec3(uv, ${layer === undefined ? "stoneLayer.x" : layer.toFixed(1)});
        ${layer === undefined ? "stoneWeather = stoneLayer.yz / 255.0;" : ""}`);
      shader.fragmentShader = `
        #define USE_NORMALMAP_TANGENTSPACE
        varying vec3 quarryUV;
        ${layer === undefined ? "varying vec2 stoneWeather;" : "const vec2 stoneWeather = vec2(0.0);"}
        uniform highp sampler2DArray quarryColor;
        uniform highp sampler2DArray quarrySurface;
        ${fine ? FINE_TILE_GLSL : ""}
      ` + shader.fragmentShader
        .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin
          .replace("vUv", "quarryUV.xy")
          // Quarry blocks keep some of each triangle's own plane, so cleaved faces stay crisp
          // without duplicating vertices.
          .replace("vec3 normal = normalize( vNormal );", `vec3 normal = normalize( vNormal );
            vec3 facet = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
            if (layerId == 0.0) normal = normalize( mix( normal, facet, 0.74 ) );`))
        .replace("#include <map_fragment>", `
          vec4 surface = texture(quarrySurface, quarryUV);
          float layerId = floor(quarryUV.z + 0.5);
          vec4 grain = texture(quarryColor, quarryUV);
          diffuseColor.rgb *= grain.rgb;
          ${fine ? `vec4 fine = fineAt(quarryUV.xy, 0.0) * (0.45 + 0.9 * grain.a);
          // Wet stone is smooth. Full relief there would glitter.
          fine.xy *= smoothstep(0.1, 0.8, surface.a);
          diffuseColor.rgb *= 1.0 + 0.55 * fine.z;` : ""}
        `)
        // The grain in alpha breaks up moss and edge wear, which vertices only place roughly.
        .replace("#include <color_fragment>", `
          #include <color_fragment>
          float moss = smoothstep(0.44, 0.78, stoneWeather.x * 1.1 + (grain.a - 0.5) * 0.85);
          float chipped = smoothstep(0.58, 0.92, stoneWeather.y + (grain.a - 0.5) * 0.6) * (1.0 - moss);
          diffuseColor.rgb = diffuseColor.rgb * (1.0 + 1.1 * chipped) + 0.016 * chipped;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.006, 0.010, 0.002), vec3(0.056, 0.070, 0.015), grain.a * grain.a * 1.4)
            * (0.3 + 0.7 * min(1.0, vColor.g * 1.5)), moss);
        `)
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix(${fine ? "clamp(surface.a + 0.3 * fine.w, 0.16, 0.98)" : "surface.a"}, 0.96, moss);`)
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = 0.0;")
        .replace("#include <normal_fragment_maps>", `
          vec3 relief = surface.xyz * 2.0 - 1.0;
          relief.xy *= layerId == 0.0 ? 0.64 : (layerId == 1.0 ? 0.65 : (layerId == 2.0 ? 0.70 : 0.72));
          relief.xy *= 1.0 + 1.3 * moss;
          ${fine ? "relief.xy += fine.xy * relief.z * (1.0 - 0.6 * moss);" : ""}
          normal = normalize(tbn * relief);
        `);
    };
    mat.needsUpdate = true;
  }

  /** Lay the fine tile over the forged iron. Bare metal gets scratches, rust gets pits and flakes. */
  private bindFineIron(mat: THREE.MeshStandardMaterial, fine: THREE.Texture): void {
    const fog = this.unbind(mat).onBeforeCompile;
    mat.roughness = 1;
    mat.customProgramCacheKey = () => "lantern_xz_fog_fine_iron_v1";
    mat.onBeforeCompile = (shader, renderer) => {
      fog.call(mat, shader, renderer);
      shader.uniforms.fineTile = { value: fine };
      shader.fragmentShader = FINE_TILE_GLSL + shader.fragmentShader
        // The large roughness map knows where rust has spread.
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
          // The normal map keeps the roughness in its alpha, which saves a map and a lookup.
          vec4 ironSurface = texture2D(normalMap, vNormalMapUv);
          roughnessFactor *= ironSurface.a;
          vec4 fine = fineAt(vMapUv, roughnessFactor < 0.64 ? 1.0 : 2.0);
          diffuseColor.rgb *= 1.0 + 0.7 * fine.z;
          roughnessFactor = clamp(roughnessFactor + 0.3 * fine.w, 0.2, 0.98);`)
        .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps
          .replace("texture2D( normalMap, vNormalMapUv ).xyz", "ironSurface.xyz")
          .replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale;\n\tmapN.xy += fine.xy * mapN.z;"));
    };
  }

  private bakeIntoMaterial(
    target: THREE.MeshStandardMaterial,
    recipe: ProceduralTextureRecipe,
    roughnessMap = false
  ): void {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    if (this.gpuBaker) {
      const layer = this.stoneLayers.indexOf(target), high = this.detail === "high" && this.seenUpClose(target);
      const size = high ? this.resolution * 2 : this.resolution;
      if (high) this.fineTile ??= this.gpuBaker.bakeFineTile(this.resolution >> 1);
      if (layer >= 0) {
        this.stoneMaps = this.gpuBaker.bake(recipe, { size, layer });
        this.bindStone(target, this.stoneMaps, layer);
        if (layer === 0) this.bindStone(this.quarry, this.stoneMaps);
        return;
      }
      // Under the fine tile, iron takes its roughness from the normal map's alpha.
      const baked = this.gpuBaker.bake(recipe, { size, roughnessMap: roughnessMap && !high });
      if (high) this.bindFineIron(target, this.fineTile!);
      else this.unbind(target);
      if (recipe.kind !== "mortar_bed") target.color.setHex(0xffffff);
      target.map = baked.map;
      target.normalMap = baked.normalMap;
      target.roughnessMap = baked.roughnessMap ?? null;
      if (baked.roughnessMap) target.roughness = 1.0;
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

  /** Hands and eyes get closest to stone and iron. Only their textures depend on the detail. */
  private seenUpClose(mat: THREE.Material): boolean {
    return mat === this.ironGrate || this.stoneLayers.includes(mat as THREE.MeshStandardMaterial);
  }

  /** The detail of the textures that are in use or queued. */
  get textureDetail(): TextureDetail {
    return this.detail;
  }

  /**
   * Replace the stone and iron textures. This frees the old ones at once and queues the new ones, whose shaders
   * compile when they are first drawn. Call it only while nothing is in sight and the floor gets warmed up.
   */
  setTextureDetail(detail: TextureDetail): void {
    if (detail === this.detail) return;
    this.detail = detail;
    const { map, normalMap, roughnessMap } = this.ironGrate;
    this.gpuBaker?.release([map, normalMap, roughnessMap, this.fineTile, this.stoneMaps?.map, this.stoneMaps?.normalMap]);
    this.fineTile = this.stoneMaps = undefined;
    const others = this.warmupQueue.filter(task => !this.seenUpClose(task.mat));
    this.enqueueFloorTasks(this.currentFloorIndex);
    this.warmupQueue = [...others, ...this.warmupQueue.filter(task => this.seenUpClose(task.mat))];
    this.totalTasks = this.warmupQueue.length;
  }

  private enqueueFloorTasks(floorIndex: number): void {
    this.currentFloorIndex = floorIndex;
    this.warmupQueue.length = 0;
    const seedShift = (floorIndex - 1) * 97;

    // Six floor materials share the same maps across all streamed tiles.
    // Moss and edge wear are placed per vertex and broken up by the grain in the stone alpha.
    const specs: Array<{
      readonly label: string;
      readonly mat: THREE.MeshStandardMaterial;
      readonly recipe: ProceduralTextureRecipe;
    }> = [
      {
        label: "stoneBlock",
        mat: this.stoneBlock,
        recipe: {
          kind: "micro_stone",
          seed: 1011 + seedShift,
          baseRgb: [84, 83, 81],
          damp: 0.51,
          roughnessBase: 0.9,
          normalStrength: 1.85,
        },
      },
      {
        label: "stoneMortarBed",
        mat: this.stoneMortarBed,
        recipe: {
          kind: "mortar_bed",
          seed: 919 + seedShift,
          normalStrength: 1.05,
        },
      },
      {
        label: "trimStone",
        mat: this.trimStone,
        recipe: {
          kind: "micro_stone",
          seed: 641 + seedShift,
          baseRgb: [82, 80, 76],
          damp: 0.1,
          roughnessBase: 0.88,
          normalStrength: 1.6,
        },
      },
      {
        label: "ceilingStone",
        mat: this.ceilingStone,
        recipe: {
          kind: "micro_stone",
          seed: 707 + seedShift,
          baseRgb: [72, 69, 66],
          damp: 0.16,
          roughnessBase: 0.9,
          normalStrength: 1.75,
        },
      },
      {
        label: "ironGrate",
        mat: this.ironGrate,
        recipe: { kind: "forged_iron", seed: 195 + seedShift, normalStrength: 1.9 },
      },
      {
        label: "timberWood",
        mat: this.timberWood,
        recipe: {
          kind: "timber_wood",
          seed: 808 + seedShift,
          normalStrength: 1.95,
        },
      },
    ];

    for (const s of specs) {
      this.warmupQueue.push({
        label: s.label,
        mat: s.mat,
        run: () => this.bakeIntoMaterial(s.mat, s.recipe, s.mat === this.ironGrate),
      });
    }

    this.totalTasks = this.warmupQueue.length;
    this.completedTasks = 0;
  }

  /** Seconds on the clock that every animated dungeon shader shares. */
  get fogTime(): number {
    return SHARED_FOG_TIME_UNIFORM.value;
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
      if (!this.warmupQueue.length) this.gpuBaker?.releaseScratch();
    }
    return this.warmupQueue.length === 0;
  }

  /** Synchronously complete all remaining floor texture bakes (for instant-enter / Preview Studio). */
  ensureFloorReady(): void {
    while (this.warmupQueue.length > 0) {
      const task = this.warmupQueue.shift()!;
      task.run();
      this.completedTasks++;
      if (!this.warmupQueue.length) this.gpuBaker?.releaseScratch();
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

  /** One mipmapped matte chalk-on-slate atlas for all quarry delver inscriptions (shared 1-draw). */
  getLorePlateMaterial(): THREE.MeshStandardMaterial {
    const key = "delver-atlas";
    const cached = this.plaqueCache.get(key);
    if (cached) return cached;
    const mat = this.createFoggedShell({ color: 0xffffff, metalness: 0.02, roughness: 0.92 });
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      const w = LORE_WIDTH, h = LORE_HEIGHT;
      canvas.width = w * LORE_COLUMNS;
      canvas.height = h * LORE_ROWS;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#262a2e";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const [i, entry] of DELVER_LORE_PLATES.entries()) {
        ctx.save();
        ctx.translate((i % LORE_COLUMNS + 0.5) * w, Math.floor(i / LORE_COLUMNS) * h);
        // Subtle chiseled inner stone border & hairline divider
        ctx.strokeStyle = "rgba(186, 180, 166, 0.24)";
        ctx.lineWidth = 3;
        ctx.strokeRect(-w * 0.46, 12, w * 0.92, h - 24);
        ctx.font = "bold 28px Georgia, serif";
        ctx.fillStyle = "#c4bcab";
        ctx.fillText(entry.title, 0, 42, w - 56);
        ctx.fillStyle = "rgba(196, 188, 171, 0.42)";
        ctx.fillRect(-168, 68, 336, 2);
        ctx.font = "bold 34px Georgia, serif";
        ctx.fillStyle = "#ece6d8";
        entry.lines.forEach((line, j) => ctx.fillText(line, 0, 108 + j * 48, w - 52));
        ctx.restore();
      }
      mat.map = configureCanvasTexture(new THREE.CanvasTexture(canvas), true);
    }
    this.plaqueCache.set(key, mat);
    return mat;
  }

  /**
   * Build lightweight detached warmup probes for every custom-compiled dungeon shader
   * (`onBeforeCompile` beyond stock horizontal fog) so `GeometryWarmup` compiles them
   * deterministically during descent rather than relying on tile placement luck.
   */
  createShaderWarmupProbes(): { readonly probes: readonly THREE.Object3D[]; readonly dispose: () => void } {
    const ownedGeos: THREE.BufferGeometry[] = [];
    const ownedInstanced: THREE.InstancedMesh[] = [];
    const makeColoredQuad = (size: number): THREE.PlaneGeometry => {
      const geo = new THREE.PlaneGeometry(size, size);
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
      ownedGeos.push(geo);
      return geo;
    };

    // 1. traceArc — InstancedMesh carrying `aArcParams` + `color` (matches trace_electric_arcs)
    const arcGeo = makeColoredQuad(0.032);
    arcGeo.setAttribute("aArcParams", new THREE.InstancedBufferAttribute(new Float32Array([0, 1, 0, 1]), 4));
    const arcProbe = new THREE.InstancedMesh(arcGeo, this.traceArc, 1);
    arcProbe.setMatrixAt(0, new THREE.Matrix4());
    arcProbe.instanceMatrix.needsUpdate = true;
    ownedInstanced.push(arcProbe);

    // 2. flowingWater — colored mesh (matches culvert/sluice water channels after prepareCasters)
    this.flowingWater.shadowSide = THREE.DoubleSide;
    const waterProbe = new THREE.Mesh(makeColoredQuad(0.05), this.flowingWater);
    waterProbe.receiveShadow = true;
    waterProbe.castShadow = true;

    // 3. quarry — layered stone array shader with its `stoneLayer` attribute
    this.quarry.shadowSide = THREE.DoubleSide;
    const quarryGeo = makeColoredQuad(0.05);
    quarryGeo.setAttribute("stoneLayer", new THREE.BufferAttribute(new Uint8Array(12), 3));
    const quarryProbe = new THREE.Mesh(quarryGeo, this.quarry);
    quarryProbe.receiveShadow = true;
    quarryProbe.castShadow = true;

    // 4. potionLiquid — sloshing double-sided fluid shader
    this.potionLiquid.shadowSide = THREE.DoubleSide;
    const liquidProbe = new THREE.Mesh(makeColoredQuad(0.05), this.potionLiquid);
    liquidProbe.receiveShadow = true;
    liquidProbe.castShadow = true;

    // 5. FrontSide shadow-caster probe (matches non-DoubleSide rigid props on frame-1 shadow pass)
    const propShadowProbe = new THREE.Mesh(makeColoredQuad(0.05), this.brass);
    propShadowProbe.receiveShadow = true;
    propShadowProbe.castShadow = true;

    // 6. vialGlass — clear shell with a bright rim. PotionSplash warms droplet and liquidMark itself.
    const glassProbe = new THREE.Mesh(makeColoredQuad(0.05), this.vialGlass);
    glassProbe.receiveShadow = true;

    // 7. lanternGlass — the lantern can hang outside the view until after the ride
    const lanternProbe = new THREE.Mesh(makeColoredQuad(0.05), this.lanternGlass);

    const probes: THREE.Object3D[] = [arcProbe, waterProbe, quarryProbe, liquidProbe, propShadowProbe, glassProbe, lanternProbe];
    return {
      probes,
      dispose: () => {
        for (const inst of ownedInstanced) inst.dispose();
        for (const geo of ownedGeos) geo.dispose();
      },
    };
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
    this.liquidMark.dispose();
    this.chalk.dispose();
    this.liquidMarks.dispose();
    this.droplet.dispose();
    this.flowingWater.dispose();
    this.traceArc.dispose();
    for (const mat of this.plaqueCache.values()) {
      mat.map?.dispose();
      mat.normalMap?.dispose();
      mat.dispose();
    }
    this.plaqueCache.clear();
  }
}
