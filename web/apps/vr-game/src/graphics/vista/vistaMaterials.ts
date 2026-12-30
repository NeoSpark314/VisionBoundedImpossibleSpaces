import * as THREE from "three";
import type { MaterialLibrary } from "../materialLibrary.js";

/** Tiny 1x1 fallback textures so GLSL samplers are always bound cleanly in headless tests or pre-bake frames. */
const FALLBACK_WHITE_TEX = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();
const FALLBACK_NORMAL_TEX = (() => {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();

export interface VistaMaterialSet {
  readonly masonry: THREE.ShaderMaterial;
  readonly mistDome: THREE.ShaderMaterial;
  readonly water: THREE.ShaderMaterial;
  readonly shafts: THREE.ShaderMaterial;
  readonly embers: THREE.ShaderMaterial;
  readonly all: readonly THREE.ShaderMaterial[];
  setTime(timeSec: number): void;
  setVisibility(visibility: number): void;
  setOrigin(origin: THREE.Vector3): void;
  syncStoneTextures(mats?: MaterialLibrary): void;
  setStencil(ref: number | null): void;
  dispose(): void;
}

export interface ChasmDockMaterial {
  readonly material: THREE.ShaderMaterial;
  sync(
    timeSec: number,
    visibility: number,
    vistaOrigin: THREE.Vector3,
    toDiorama: THREE.Matrix4,
    mats?: MaterialLibrary
  ): void;
  dispose(): void;
}

const SHARED_NOISE_GLSL = /* glsl */ `
float vHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float vNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(vHash(i + vec2(0.0, 0.0)), vHash(i + vec2(1.0, 0.0)), u.x),
    mix(vHash(i + vec2(0.0, 1.0)), vHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float vFbm(vec2 p) {
  return vNoise(p) * 0.58 + vNoise(p * 2.13 + vec2(17.3, 9.1)) * 0.28 + vNoise(p * 4.41 + vec2(5.7, 23.4)) * 0.14;
}
`;

/**
 * Create a self-shaded, zero-light, fog-exempt set of materials for the Sunken Quarry Cistern vista.
 * Tuned to match the approved `vista_window.png` and `vista_balcony_lift.png`
 * concept art under ACESFilmic tone mapping:
 * - Living stratified quarry cliff rock & Piranesi ashlar masonry with horizontal bedding cracks,
 *   vertical wet-seepage darkening, subtle damp olive moss on upward ledges, and warm amber
 *   recessed-alcove glow pools (`aGlow`).
 * - Ragged overhead sinkhole skylight dome + soft Fresnel-feathered volumetric light shafts &
 *   waterfall splash mist plumes (`shafts`, additive RGB while keeping framebuffer alpha = 1.0).
 * - Frothy animated multi-band waterfalls & deep emerald-slate flooded basin (`water`).
 * - Soft radial warm amber lantern halos tucked inside recessed gallery alcoves (`embers`).
 * - All shaders preserve `alpha = 1.0` so AR passthrough never leaks, and scale cleanly by
 *   `uPortalVisibility` for zero-pop $V_\square$ horizon transitions.
 */
const SHARED_CHASM_MASONRY_FRAGMENT = /* glsl */ `
      uniform float uTime;
      uniform float uPortalVisibility;
      uniform vec3 uVistaOrigin;
      uniform vec3 uMistColor;
      uniform vec3 uSkyTint;
      uniform vec3 uDepthTint;
      uniform sampler2D uStoneMap;
      uniform sampler2D uStoneNormalMap;
      uniform sampler2D uStoneRoughMap;
      uniform float uHasStoneTex;
      varying vec3 vColor;
      varying float vGlow;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalNormal;
      varying vec3 vLocalView;
      ${SHARED_NOISE_GLSL}

      /** Analytic per-pixel warm lantern contribution (diffuse + wet Blinn-Phong glint) in diorama space. */
      vec3 evalBeacon(vec3 pos, vec3 N, vec3 V, vec3 lightPos, float radius, float rough, float wetMask) {
        vec3 L = lightPos - pos;
        float d2 = dot(L, L);
        float maxD2 = radius * radius;
        if (d2 >= maxD2) return vec3(0.0);
        float invD = inversesqrt(max(d2, 0.04));
        vec3 lDir = L * invD;
        float d = d2 * invD;
        float atten = clamp(1.0 - d / radius, 0.0, 1.0);
        atten = atten * atten / (1.0 + d2 * 0.14);
        float ndl = max(0.0, dot(N, lDir));
        float wrap = clamp((dot(N, lDir) + 0.28) / 1.28, 0.0, 1.0);
        vec3 H = normalize(lDir + V);
        float specPow = mix(44.0, 10.0, rough);
        float spec = pow(max(0.0, dot(N, H)), specPow) * (0.14 + 0.42 * wetMask) * ndl;
        return vec3(1.55, 0.80, 0.28) * atten * (wrap * 0.88 + spec);
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 Nl = normalize(vLocalNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 rel = vWorldPos - uVistaOrigin;
        float dist = length(rel);

        // Dominant-axis 1-tap box mapping into the already-baked 1024x1024 mipmapped quarry stone textures
        // (zero extra VRAM, zero aliasing, and cheaper on Quest 3 than multi-octave procedural sin() noise!)
        vec3 aNl = abs(Nl);
        vec2 boxUv;
        vec3 tLocal;
        vec3 bLocal;
        if (aNl.y >= aNl.x && aNl.y >= aNl.z) {
          boxUv = vLocalPos.xz;
          tLocal = vec3(1.0, 0.0, 0.0);
          bLocal = vec3(0.0, 0.0, Nl.y >= 0.0 ? 1.0 : -1.0);
        } else if (aNl.x >= aNl.z) {
          boxUv = vec2(vLocalPos.z * (Nl.x >= 0.0 ? -1.0 : 1.0), vLocalPos.y);
          tLocal = vec3(0.0, 0.0, Nl.x >= 0.0 ? -1.0 : 1.0);
          bLocal = vec3(0.0, 1.0, 0.0);
        } else {
          boxUv = vec2(vLocalPos.x * (Nl.z >= 0.0 ? 1.0 : -1.0), vLocalPos.y);
          tLocal = vec3(Nl.z >= 0.0 ? 1.0 : -1.0, 0.0, 0.0);
          bLocal = vec3(0.0, 1.0, 0.0);
        }

        // Crisp 2.2 m masonry repeat near Gatehouse & cliffs + lightweight macro strata modulation
        vec2 texUv = boxUv * 0.46;
        float macroStrata = vNoise(vec2(vLocalPos.y * 0.65, (vLocalPos.x + vLocalPos.z) * 0.16));
        float seep = smoothstep(0.54, 0.86, vNoise(vec2((vLocalPos.x + vLocalPos.z) * 0.42, vLocalPos.y * 0.08)));
        float wetMask = clamp(seep * 0.68 + (1.0 - smoothstep(-32.0, -14.0, vLocalPos.y)) * 0.65, 0.0, 1.0);

        float grain = 0.78 + 0.24 * macroStrata;
        float rough = mix(0.86, 0.42, wetMask);
        vec3 NlBump = Nl;
        vec3 NwBump = N;
        if (uHasStoneTex > 0.5) {
          vec3 texAlb = texture2D(uStoneMap, texUv).rgb;
          vec3 tsN = texture2D(uStoneNormalMap, texUv).xyz * 2.0 - 1.0;
          float texRough = texture2D(uStoneRoughMap, texUv).g;
          // Preserve quarry albedo variation while keeping per-part vertex color hue (stone / oak / iron)
          float texLuma = dot(texAlb, vec3(0.30, 0.59, 0.11));
          grain = mix(0.76 + 0.28 * macroStrata, (0.48 + 0.88 * texLuma) * (0.86 + 0.22 * macroStrata), 0.82);
          rough = clamp(mix(texRough, texRough * 0.55, wetMask), 0.24, 0.96);
          float bumpScale = mix(0.85, 0.35, clamp(dist / 42.0, 0.0, 1.0));
          NlBump = normalize(Nl + (tLocal * tsN.x + bLocal * tsN.y) * bumpScale);
          // Reconstruct matching world-space bumped normal via orthonormal basis around N
          vec3 upRef = abs(N.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 tw = normalize(cross(upRef, N));
          vec3 bw = cross(N, tw);
          NwBump = normalize(N + (tw * tsN.x + bw * tsN.y) * bumpScale);
        } else {
          float bedPhase = fract((vLocalPos.y + macroStrata * 0.24) * 0.78);
          float courseLine = smoothstep(0.0, 0.11, abs(bedPhase - 0.5));
          grain *= 0.76 + 0.24 * courseLine;
        }

        float wetDark = mix(1.0, 0.70, wetMask);

        // Subtle damp olive quarry moss clinging to upward-facing cliff ledges & bridge parapets
        float mossNoise = vNoise(vec2(vLocalPos.x * 0.45 + 3.1, vLocalPos.z * 0.45 - 1.7));
        float mossMask = smoothstep(0.56, 0.86, NlBump.y) * smoothstep(0.46, 0.78, mossNoise) * smoothstep(-28.0, -8.0, vLocalPos.y);
        vec3 baseCol = mix(vColor, vec3(0.24, 0.30, 0.16), mossMask * 0.54);

        // Cool directional overhead sinkhole skylight + wet grazing rim separation
        vec3 skyDir = normalize(vec3(0.22, 0.94, 0.25));
        float topLight = clamp((dot(NwBump, skyDir) + 0.22) / 1.22, 0.0, 1.0);
        float skyFacing = clamp(NwBump.y * 0.5 + 0.5, 0.0, 1.0);
        float fresnel = pow(1.0 - clamp(abs(dot(NwBump, V)), 0.0, 1.0), 2.3);
        float rim = fresnel * (0.28 + 0.52 * skyFacing + 0.32 * wetMask);
        vec3 Hsky = normalize(skyDir + V);
        float skySpec = pow(max(0.0, dot(NwBump, Hsky)), mix(36.0, 8.0, rough)) * (0.08 + 0.26 * wetMask);

        // Cool teal-blue upward bounce from the flooded cavern basin below
        float waterBounce = max(0.0, -NwBump.y) * 0.26 * smoothstep(-34.0, -5.0, vLocalPos.y);

        // Overhead sinkhole skylight falloff (brightest near upper chasm, brooding in deep basin)
        float heightLit = smoothstep(-34.0, 24.0, vLocalPos.y);
        vec3 albedo = baseCol * grain * wetDark;
        vec3 lit = albedo * (
          uDepthTint * 1.42 +
          uSkyTint * (0.24 + 1.26 * topLight) * (0.36 + 0.64 * heightLit) +
          uMistColor * (0.48 + waterBounce)
        );
        lit += uSkyTint * (rim * (0.26 + 0.34 * heightLit) + skySpec * (0.45 + 0.55 * heightLit));

        // Crisp per-pixel normal-mapped warm beacon illumination strictly inside the Lower Gatehouse
        // and Upper Bastion bounds (early branch skips 90%+ of distant cistern pixels on Quest 3!)
        if (vLocalPos.z > 11.0 && vLocalPos.z < 30.0 && vLocalPos.y > -2.0 && vLocalPos.y < 19.0) {
          float pulse = 0.91 + 0.09 * sin(uTime * 3.1 + vLocalPos.x * 0.38 + vLocalPos.z * 0.31);
          vec3 Vl = normalize(vLocalView);
          vec3 beaconSum =
            evalBeacon(vLocalPos, NlBump, Vl, vec3(-2.85, 9.3, 16.55), 10.5, rough, wetMask) +
            evalBeacon(vLocalPos, NlBump, Vl, vec3(2.85, 9.3, 16.55), 10.5, rough, wetMask) +
            evalBeacon(vLocalPos, NlBump, Vl, vec3(0.0, 9.32, 24.42), 11.5, rough, wetMask) * 1.15 +
            evalBeacon(vLocalPos, NlBump, Vl, vec3(-2.58, 8.9, 23.05), 8.2, rough, wetMask) * 0.72 +
            evalBeacon(vLocalPos, NlBump, Vl, vec3(2.58, 8.9, 23.05), 8.2, rough, wetMask) * 0.72;
          lit += albedo * beaconSum * pulse + beaconSum * 0.14 * pulse;
        } else if (vLocalPos.z > -2.0 && vLocalPos.z < 9.5 && vLocalPos.y > 14.0 && vLocalPos.y < 27.0) {
          float pulse = 0.92 + 0.08 * sin(uTime * 2.9 + vLocalPos.x * 0.42);
          vec3 Vl = normalize(vLocalView);
          vec3 upBeacons =
            evalBeacon(vLocalPos, NlBump, Vl, vec3(-2.55, 20.4, 5.95), 8.5, rough, wetMask) +
            evalBeacon(vLocalPos, NlBump, Vl, vec3(2.55, 20.4, 5.95), 8.5, rough, wetMask);
          lit += albedo * upBeacons * pulse + upBeacons * 0.12 * pulse;
        }

        // Distant recessed gallery alcove warm bounce pools
        if (vGlow > 0.001) {
          float pulse = 0.87 + 0.13 * sin(uTime * 3.1 + vLocalPos.x * 0.38 + vLocalPos.z * 0.31);
          vec3 warmBounce = vec3(1.48, 0.74, 0.22) * vGlow * pulse * (0.58 + 0.42 * grain);
          lit += warmBounce;
        }

        // Layered Piranesi aerial perspective: near crags stay dark & chunky; far piers wash into cool mist
        float distFog = 1.0 - exp(-max(0.0, dist - 3.5) * 0.023);
        float mistBand = exp(-pow((vLocalPos.y + 11.0) * 0.065, 2.0));
        float mistDrift = 0.70 + 0.30 * sin(vLocalPos.x * 0.07 + uTime * 0.15 + cos(vLocalPos.z * 0.06 - uTime * 0.10));
        float mistAmt = clamp(distFog * 0.82 + mistBand * mistDrift * distFog * 0.36, 0.0, 0.90);

        vec3 fogTint = mix(uDepthTint * 1.45, uMistColor * 1.42, smoothstep(-34.0, 10.0, vLocalPos.y));
        fogTint = mix(fogTint, uSkyTint * 0.74, smoothstep(8.0, 36.0, vLocalPos.y) * 0.62);
        vec3 col = mix(lit, fogTint, mistAmt);

        gl_FragColor = vec4(col * uPortalVisibility, 1.0);
      }
`;

function bindStoneMaps(
  uStoneMap: { value: THREE.Texture },
  uStoneNormalMap: { value: THREE.Texture },
  uStoneRoughMap: { value: THREE.Texture },
  uHasStoneTex: { value: number },
  mats?: MaterialLibrary
): void {
  const src = mats?.stoneBlock.map ? mats.stoneBlock : mats?.wallDamp.map ? mats.wallDamp : null;
  if (src?.map && src.normalMap && src.roughnessMap) {
    if (uStoneMap.value !== src.map) uStoneMap.value = src.map;
    if (uStoneNormalMap.value !== src.normalMap) uStoneNormalMap.value = src.normalMap;
    if (uStoneRoughMap.value !== src.roughnessMap) uStoneRoughMap.value = src.roughnessMap;
    uHasStoneTex.value = 1;
  } else {
    uStoneMap.value = FALLBACK_WHITE_TEX;
    uStoneNormalMap.value = FALLBACK_NORMAL_TEX;
    uStoneRoughMap.value = FALLBACK_WHITE_TEX;
    uHasStoneTex.value = 0;
  }
}

/**
 * Shared chasm-lit normal-mapped masonry material for dynamic cableway dock hardware
 * (span-fitted receiving apron, guide rails, and overhead closing hatch) so it matches the
 * Sunken Quarry Cistern Gatehouse pixel-for-pixel across every tile size and angle.
 */
export function createChasmDockMaterial(mats?: MaterialLibrary): ChasmDockMaterial {
  const uTime = { value: 0 };
  const uPortalVisibility = { value: 1 };
  const uVistaOrigin = { value: new THREE.Vector3() };
  const uToDiorama = { value: new THREE.Matrix4() };
  const uMistColor = { value: new THREE.Color(0x274055) };
  const uSkyTint = { value: new THREE.Color(0xa6cde8) };
  const uDepthTint = { value: new THREE.Color(0x09131c) };
  const uStoneMap = { value: FALLBACK_WHITE_TEX as THREE.Texture };
  const uStoneNormalMap = { value: FALLBACK_NORMAL_TEX as THREE.Texture };
  const uStoneRoughMap = { value: FALLBACK_WHITE_TEX as THREE.Texture };
  const uHasStoneTex = { value: 0 };
  bindStoneMaps(uStoneMap, uStoneNormalMap, uStoneRoughMap, uHasStoneTex, mats);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPortalVisibility,
      uVistaOrigin,
      uToDiorama,
      uMistColor,
      uSkyTint,
      uDepthTint,
      uStoneMap,
      uStoneNormalMap,
      uStoneRoughMap,
      uHasStoneTex,
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      uniform mat4 uToDiorama;
      varying vec3 vColor;
      varying float vGlow;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalNormal;
      varying vec3 vLocalView;
      void main() {
        vColor = color;
        vGlow = 0.0;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vLocalPos = (uToDiorama * wp).xyz;
        vec3 wn = normalize(mat3(modelMatrix) * normal);
        vWorldNormal = wn;
        vLocalNormal = normalize(mat3(uToDiorama) * wn);
        vLocalView = mat3(uToDiorama) * (cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: SHARED_CHASM_MASONRY_FRAGMENT,
    fog: false,
    depthTest: true,
    depthWrite: true,
  });

  return {
    material,
    sync(timeSec, visibility, vistaOrigin, toDiorama, matLib) {
      uTime.value = timeSec;
      uPortalVisibility.value = Math.max(0, Math.min(1, visibility));
      uVistaOrigin.value.copy(vistaOrigin);
      uToDiorama.value.copy(toDiorama);
      bindStoneMaps(uStoneMap, uStoneNormalMap, uStoneRoughMap, uHasStoneTex, matLib);
    },
    dispose() {
      material.dispose();
    },
  };
}

export function createVistaMaterials(mats?: MaterialLibrary): VistaMaterialSet {
  const uTime = { value: 0 };
  const uPortalVisibility = { value: 1 };
  const uVistaOrigin = { value: new THREE.Vector3() };

  // Linear-radiance atmospheric palette (calibrated for ACESFilmic @ exposure 1.05)
  const uMistColor = { value: new THREE.Color(0x274055) };
  const uSkyTint = { value: new THREE.Color(0xa6cde8) };
  const uDepthTint = { value: new THREE.Color(0x09131c) };
  const uStoneMap = { value: FALLBACK_WHITE_TEX as THREE.Texture };
  const uStoneNormalMap = { value: FALLBACK_NORMAL_TEX as THREE.Texture };
  const uStoneRoughMap = { value: FALLBACK_WHITE_TEX as THREE.Texture };
  const uHasStoneTex = { value: 0 };
  bindStoneMaps(uStoneMap, uStoneNormalMap, uStoneRoughMap, uHasStoneTex, mats);

  const masonry = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPortalVisibility,
      uVistaOrigin,
      uMistColor,
      uSkyTint,
      uDepthTint,
      uStoneMap,
      uStoneNormalMap,
      uStoneRoughMap,
      uHasStoneTex,
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aGlow;
      varying vec3 vColor;
      varying float vGlow;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalNormal;
      varying vec3 vLocalView;
      void main() {
        vColor = color;
        vGlow = aGlow;
        vLocalPos = position;
        vLocalNormal = normalize(normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        mat3 m3 = mat3(modelMatrix);
        vWorldNormal = normalize(m3 * normal);
        vec3 wv = cameraPosition - wp.xyz;
        vLocalView = vec3(dot(m3[0], wv), dot(m3[1], wv), dot(m3[2], wv));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: SHARED_CHASM_MASONRY_FRAGMENT,
    fog: false,
    depthTest: true,
    depthWrite: true,
  });

  const mistDome = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPortalVisibility,
      uMistColor,
      uSkyTint,
      uDepthTint,
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPortalVisibility;
      uniform vec3 uMistColor;
      uniform vec3 uSkyTint;
      uniform vec3 uDepthTint;
      varying vec3 vLocalPos;
      ${SHARED_NOISE_GLSL}

      void main() {
        vec3 dir = normalize(vLocalPos);
        float h = clamp((vLocalPos.y + 46.0) / 96.0, 0.0, 1.0);

        // Deep abyssal teal-slate below -> smoky subterranean slate mist -> pale sinkhole overcast sky above
        vec3 base = mix(uDepthTint * 1.15, uMistColor * 1.38, smoothstep(0.05, 0.50, h));
        base = mix(base, uSkyTint * 0.92, smoothstep(0.54, 0.92, h));

        // Bright ragged overhead sinkhole daylight chasm at the zenith
        float ang = atan(dir.z, dir.x);
        float ragged = vFbm(vec2(ang * 2.2, 1.4)) * 0.16;
        float zenithOpen = smoothstep(0.60 - ragged, 0.92 - ragged, dir.y);
        base = mix(base, uSkyTint * 1.55 + vec3(0.18, 0.22, 0.25), zenithOpen * 0.82);

        // Soft background mist rays streaming down from the sinkhole
        float shaft1 = pow(0.5 + 0.5 * sin(ang * 3.0 + vLocalPos.y * 0.024 + 0.6), 3.4);
        float shaft2 = pow(0.5 + 0.5 * sin(ang * 5.0 - vLocalPos.y * 0.016 + 2.1), 4.2);
        float cloud = vFbm(vec2(ang * 2.3 + uTime * 0.02, vLocalPos.y * 0.042));
        float rays = (shaft1 * 0.62 + shaft2 * 0.38) * smoothstep(0.16, 0.88, h) * (0.60 + 0.40 * cloud);
        base += uSkyTint * rays * 0.48;

        // Luminous mid-chasm mist stratum cleanly separating stacked foreground arches from far cliff faces
        float hazeBand = exp(-pow((vLocalPos.y + 10.0) * 0.072, 2.0));
        base = mix(base, uMistColor * 1.62 + uSkyTint * 0.18, hazeBand * (0.28 + 0.20 * cloud));

        gl_FragColor = vec4(base * uPortalVisibility, 1.0);
      }
    `,
    side: THREE.BackSide,
    fog: false,
    depthTest: true,
    depthWrite: true,
  });

  const water = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPortalVisibility,
      uVistaOrigin,
      uMistColor,
      uSkyTint,
      uDepthTint,
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      void main() {
        vColor = color;
        vUv = uv;
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPortalVisibility;
      uniform vec3 uVistaOrigin;
      uniform vec3 uMistColor;
      uniform vec3 uSkyTint;
      uniform vec3 uDepthTint;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      ${SHARED_NOISE_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float dist = length(vWorldPos - uVistaOrigin);
        float distFog = 1.0 - exp(-max(0.0, dist - 2.0) * 0.020);

        if (abs(N.y) > 0.5) {
          // Flooded dark emerald-teal cistern basin catching overhead sinkhole light
          float w1 = vNoise(vLocalPos.xz * 0.44 + vec2(uTime * 0.20, -uTime * 0.16));
          float w2 = vNoise(vLocalPos.xz * 1.25 - vec2(uTime * 0.13, uTime * 0.25));
          float ripple = w1 * 0.58 + w2 * 0.42;
          float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.4);
          vec3 basinDeep = vec3(0.04, 0.09, 0.12);
          vec3 basinTeal = vec3(0.11, 0.23, 0.28);
          vec3 col = mix(basinDeep, basinTeal, ripple * 0.72);
          // Cool overhead sinkhole specular sheen pooling in the center of the flooded chasm
          float skyPool = exp(-dot(vLocalPos.xz, vLocalPos.xz) * 0.0014);
          col += uSkyTint * (0.20 + 0.58 * fres) * smoothstep(0.38, 0.78, ripple) * (0.55 + 0.65 * skyPool);
          // Subtle warm reflected shimmer from far gallery lanterns
          float amberPool = exp(-dot(vLocalPos.xz, vLocalPos.xz) * 0.0030);
          col += vec3(0.45, 0.24, 0.08) * amberPool * smoothstep(0.55, 0.85, ripple) * 0.28;
          col = mix(col, uMistColor * 1.12, distFog * 0.56);
          gl_FragColor = vec4(col * uPortalVisibility, 1.0);
        } else {
          // Frothy broken multi-band waterfall curtain with bright crest & splash spray
          float s1 = vNoise(vec2(vUv.x * 6.5, vUv.y * 5.2 + uTime * 1.55));
          float s2 = vNoise(vec2(vUv.x * 15.0 + 2.7, vUv.y * 10.5 + uTime * 2.65));
          float s3 = vNoise(vec2(vUv.x * 28.0 - 1.3, vUv.y * 18.0 + uTime * 3.8));
          float ribbon = smoothstep(0.0, 0.26, vUv.x) * smoothstep(1.0, 0.74, vUv.x);
          float crest = smoothstep(0.84, 1.0, vUv.y) * 0.45;
          float splash = smoothstep(0.22, 0.0, vUv.y) * 0.55;
          float foam = clamp((0.30 + 0.45 * s1 + 0.34 * s2 + 0.22 * s3 + crest + splash) * ribbon, 0.0, 1.25);
          vec3 col = mix(uMistColor * 0.92, uSkyTint * 1.35 + vec3(0.14, 0.16, 0.18), foam);
          col = mix(col, uMistColor * 1.32, distFog * 0.58);
          gl_FragColor = vec4(col * uPortalVisibility, 1.0);
        }
      }
    `,
    side: THREE.DoubleSide,
    fog: false,
    depthTest: true,
    depthWrite: true,
  });

  // Volumetric-style overhead sinkhole light shafts & billowing waterfall splash mist plumes.
  // Uses CustomBlending: additive RGB (`SrcAlpha`, `One`) while keeping framebuffer alpha untouched
  // (`Zero`, `One`) so AR passthrough alpha remains strictly 1.0 on Quest 3!
  const shafts = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPortalVisibility,
      uSkyTint,
      uMistColor,
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vColor = color;
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPortalVisibility;
      uniform vec3 uSkyTint;
      uniform vec3 uMistColor;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      ${SHARED_NOISE_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // View-angle Fresnel edge fade eliminates hard quad borders at grazing stereo angles
        float facing = pow(abs(dot(N, V)), 1.35);

        // vColor encodes atmospheric effect type:
        // - r > 0.5: diagonal overhead sinkhole volumetric light shaft
        // - g > 0.5: billowing waterfall splash mist plume
        // - b > 0.5: frothy translucent multi-band waterfall curtain (zero hard rectangle borders!)
        float intensity = 0.0;
        vec3 tint = uSkyTint;
        if (vColor.r > 0.5) {
          float edgeX = smoothstep(0.0, 0.34, vUv.x) * smoothstep(1.0, 0.66, vUv.x);
          float edgeY = smoothstep(0.0, 0.30, vUv.y) * smoothstep(1.0, 0.80, vUv.y);
          float wisp = 0.62 + 0.38 * vNoise(vec2(vUv.x * 4.5 + uTime * 0.05, vUv.y * 2.2 - uTime * 0.08));
          float topBoost = 0.55 + 0.85 * smoothstep(0.15, 0.92, vUv.y);
          intensity = edgeX * edgeY * facing * wisp * topBoost * 0.34;
          tint = mix(uMistColor * 1.45, uSkyTint * 1.45, vUv.y);
        } else if (vColor.g > 0.5) {
          vec2 d = (vUv - 0.5) * 2.0;
          float r2 = dot(d, d);
          float radial = exp(-r2 * 2.9) * smoothstep(1.0, 0.22, r2);
          float swirl = 0.68 + 0.32 * vNoise(vec2(vUv.x * 3.5 + uTime * 0.14, vUv.y * 3.5 - uTime * 0.22));
          intensity = radial * (0.45 + 0.55 * facing) * swirl * 0.36;
          tint = mix(uMistColor * 1.55, uSkyTint * 1.20, 0.55);
        } else {
          // Frothy broken waterfall streams smoothly feathered on all sides & top spill edge
          float s1 = vNoise(vec2(vUv.x * 7.5, vUv.y * 5.0 + uTime * 1.65));
          float s2 = vNoise(vec2(vUv.x * 16.0 + 2.7, vUv.y * 10.0 + uTime * 2.75));
          float s3 = vNoise(vec2(vUv.x * 29.0 - 1.3, vUv.y * 18.0 + uTime * 3.9));
          float edgeX = smoothstep(0.0, 0.30, vUv.x) * smoothstep(1.0, 0.70, vUv.x);
          float edgeTop = smoothstep(1.0, 0.86, vUv.y);
          float edgeBot = smoothstep(0.0, 0.14, vUv.y);
          float streaks = smoothstep(0.22, 0.88, s1 * 0.48 + s2 * 0.34 + s3 * 0.26);
          float crest = smoothstep(0.76, 0.90, vUv.y) * edgeTop * 0.32;
          intensity = edgeX * edgeTop * (0.28 + 0.72 * edgeBot) * (0.26 + 0.68 * streaks + crest) * (0.45 + 0.55 * facing);
          tint = mix(uMistColor * 1.35, uSkyTint * 1.32 + vec3(0.18, 0.20, 0.22), streaks * 0.78);
        }
        float alpha = clamp(intensity * uPortalVisibility, 0.0, 0.92);
        gl_FragColor = vec4(tint, alpha);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    fog: false,
    depthTest: true,
    depthWrite: false,
  });

  // Soft radial warm amber glow halos tucked inside dark recessed gallery alcoves
  // (replaces hard opaque yellow diamonds; additive RGB preserving framebuffer alpha = 1.0).
  const embers = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPortalVisibility,
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vColor = color;
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPortalVisibility;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vec2 d = (vUv - 0.5) * 2.0;
        float r2 = dot(d, d);
        if (r2 > 1.0) discard;
        float phase = vLocalPos.x * 0.73 + vLocalPos.z * 0.51 + vLocalPos.y * 0.37;
        float flicker = 0.86 + 0.14 * sin(uTime * 3.7 + phase) * cos(uTime * 2.1 - phase * 0.5);
        float core = exp(-r2 * 14.0);
        float halo = exp(-r2 * 2.8) * smoothstep(1.0, 0.15, r2);
        vec3 col = mix(vColor * 1.15, vec3(1.0, 0.93, 0.72), core * 0.85);
        float alpha = clamp((core * 1.35 + halo * 0.52) * flicker * uPortalVisibility, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    fog: false,
    depthTest: true,
    depthWrite: false,
  });

  const all: readonly THREE.ShaderMaterial[] = [masonry, mistDome, water, shafts, embers];

  return {
    masonry,
    mistDome,
    water,
    shafts,
    embers,
    all,
    setTime(timeSec: number) {
      uTime.value = timeSec;
    },
    setVisibility(visibility: number) {
      uPortalVisibility.value = Math.max(0, Math.min(1, visibility));
    },
    setOrigin(origin: THREE.Vector3) {
      uVistaOrigin.value.copy(origin);
    },
    syncStoneTextures(matLib?: MaterialLibrary) {
      bindStoneMaps(uStoneMap, uStoneNormalMap, uStoneRoughMap, uHasStoneTex, matLib);
    },
    setStencil(ref: number | null) {
      for (const m of all) {
        if (ref === null) {
          m.stencilWrite = false;
          m.stencilWriteMask = 0xff;
          m.stencilFunc = THREE.AlwaysStencilFunc;
          m.stencilRef = 0;
        } else {
          // Three.js enables gl.STENCIL_TEST iff `stencilWrite === true`.
          // Setting `stencilWriteMask = 0x00` + Keep ops tests stencil without modifying it.
          m.stencilWrite = true;
          m.stencilWriteMask = 0x00;
          m.stencilFunc = THREE.EqualStencilFunc;
          m.stencilRef = ref;
          m.stencilFuncMask = 0xff;
          m.stencilFail = THREE.KeepStencilOp;
          m.stencilZFail = THREE.KeepStencilOp;
          m.stencilZPass = THREE.KeepStencilOp;
        }
      }
    },
    dispose() {
      for (const m of all) m.dispose();
    },
  };
}
