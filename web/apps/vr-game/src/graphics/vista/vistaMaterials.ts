import * as THREE from "three";

export interface VistaMaterialSet {
  readonly masonry: THREE.ShaderMaterial;
  readonly mistDome: THREE.ShaderMaterial;
  readonly water: THREE.ShaderMaterial;
  readonly embers: THREE.ShaderMaterial;
  readonly all: readonly THREE.ShaderMaterial[];
  setTime(timeSec: number): void;
  setVisibility(visibility: number): void;
  setOrigin(origin: THREE.Vector3): void;
  setStencil(ref: number | null): void;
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
`;

/**
 * Create a self-shaded, zero-light, fog-exempt set of materials for the Sunken Quarry Cistern vista.
 * All shaders preserve `alpha = 1.0` so AR passthrough never bleeds through stencil portals,
 * and multiply final radiance by `uPortalVisibility` so portals fade smoothly to black
 * strictly before their host tile unmounts from V_box.
 */
export function createVistaMaterials(): VistaMaterialSet {
  const uTime = { value: 0 };
  const uPortalVisibility = { value: 1 };
  const uVistaOrigin = { value: new THREE.Vector3() };

  // Cool slate-blue subterranean mist & skylight palette contrasting warm ~2700K foreground lantern
  const uMistColor = { value: new THREE.Color(0x162432) };
  const uSkyTint = { value: new THREE.Color(0x7d9fbc) };
  const uDepthTint = { value: new THREE.Color(0x060b11) };

  const masonry = new THREE.ShaderMaterial({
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
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      void main() {
        vColor = color;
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
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      ${SHARED_NOISE_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 rel = vWorldPos - uVistaOrigin;
        float dist = length(rel);

        // Stratified limestone bedding courses & quarry chisel grain in diorama space
        float strata = vNoise(vec2(vLocalPos.y * 1.45, (vLocalPos.x + vLocalPos.z) * 0.22));
        float blocks = vNoise(vec2((vLocalPos.x - vLocalPos.z) * 0.72, floor(vLocalPos.y * 1.15) * 0.73));
        float fine = vNoise(vec2(vLocalPos.x * 2.8 + vLocalPos.z * 2.1, vLocalPos.y * 3.1));
        float grain = 0.76 + 0.16 * strata + 0.12 * blocks + 0.08 * fine;

        // Mortar bed darkening every ~0.9 m on monumental courses
        float courseLine = smoothstep(0.0, 0.09, abs(fract(vLocalPos.y * 0.92) - 0.5));
        grain *= 0.84 + 0.16 * courseLine;

        // Cool directional skylight from far overhead sinkholes + subtle side grazing
        vec3 skyDir = normalize(vec3(0.24, 0.93, 0.26));
        float topLight = clamp((dot(N, skyDir) + 0.25) / 1.25, 0.0, 1.0);
        float skyFacing = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);

        // Grazing silhouette rim so stacked piers & aqueducts separate crisply in VR stereo
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.6);
        float rim = fresnel * (0.28 + 0.45 * skyFacing);

        // Subtle cool flooded-basin bounce from below
        float waterBounce = max(0.0, -N.y) * 0.14 * smoothstep(-34.0, -8.0, vLocalPos.y);

        // Damp darkening near the flooded basin & height skylight falloff
        float heightLit = smoothstep(-34.0, 26.0, vLocalPos.y);
        float wetDark = mix(0.68, 1.0, smoothstep(-32.0, -14.0, vLocalPos.y));

        vec3 albedo = vColor * grain * wetDark;
        vec3 lit = albedo * (
          uDepthTint * 1.15 +
          uSkyTint * (0.16 + 0.62 * topLight) * (0.38 + 0.62 * heightLit) +
          uMistColor * (0.35 + waterBounce)
        );
        lit += uSkyTint * rim * (0.16 + 0.18 * heightLit);

        // Layered aerial perspective + drifting subterranean chasm mist bands
        float distFog = 1.0 - exp(-max(0.0, dist - 2.2) * 0.0235);
        float mistBand = exp(-pow((vLocalPos.y + 12.0) * 0.065, 2.0));
        float mistDrift = 0.72 + 0.28 * sin(vLocalPos.x * 0.09 + uTime * 0.16 + cos(vLocalPos.z * 0.08 - uTime * 0.11));
        float mistAmt = clamp(distFog * 0.88 + mistBand * mistDrift * distFog * 0.32, 0.0, 0.94);

        vec3 fogTint = mix(uDepthTint, uMistColor * 1.18, smoothstep(-34.0, 14.0, vLocalPos.y));
        vec3 col = mix(lit, fogTint, mistAmt);

        gl_FragColor = vec4(col * uPortalVisibility, 1.0);
      }
    `,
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
        float h = clamp((vLocalPos.y + 52.0) / 108.0, 0.0, 1.0);

        // Deep flooded black-blue below -> misty slate mid-chasm -> pale sinkhole skylight overhead
        vec3 base = mix(uDepthTint * 0.85, uMistColor * 1.15, smoothstep(0.05, 0.56, h));
        base = mix(base, uSkyTint * 0.58, smoothstep(0.62, 0.98, h));

        // Soft volumetric-style shafts of indirect surface daylight drifting through cavern haze
        float ang = atan(dir.z, dir.x);
        float shaft1 = pow(0.5 + 0.5 * sin(ang * 3.0 + vLocalPos.y * 0.018 + 0.6), 4.0);
        float shaft2 = pow(0.5 + 0.5 * sin(ang * 5.0 - vLocalPos.y * 0.012 + 2.1), 5.0);
        float cloud = vNoise(vec2(ang * 2.2 + uTime * 0.025, vLocalPos.y * 0.045));
        float rays = (shaft1 * 0.65 + shaft2 * 0.35) * smoothstep(0.18, 0.88, h) * (0.65 + 0.35 * cloud);
        base += uSkyTint * rays * 0.24;

        // Subtle horizontal cavern mist strata
        float hazeBand = exp(-pow((vLocalPos.y + 11.0) * 0.075, 2.0));
        base = mix(base, uMistColor * 1.32, hazeBand * (0.22 + 0.16 * cloud));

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
        float distFog = 1.0 - exp(-max(0.0, dist - 2.0) * 0.022);

        // Distinguish horizontal flooded basin (N.y > 0.5) from vertical waterfall sheets
        if (abs(N.y) > 0.5) {
          float w1 = vNoise(vLocalPos.xz * 0.42 + vec2(uTime * 0.22, -uTime * 0.17));
          float w2 = vNoise(vLocalPos.xz * 1.15 - vec2(uTime * 0.14, uTime * 0.28));
          float ripple = w1 * 0.6 + w2 * 0.4;
          float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);
          vec3 col = mix(uDepthTint * 0.9, uMistColor * 0.85, ripple * 0.55);
          col += uSkyTint * (0.14 + 0.34 * fres) * smoothstep(0.45, 0.82, ripple);
          // Faint distant warm reflection shimmer near center
          float centerGlow = exp(-dot(vLocalPos.xz, vLocalPos.xz) * 0.0022);
          col += vec3(0.22, 0.14, 0.06) * centerGlow * ripple * 0.28;
          col = mix(col, uDepthTint * 1.15, distFog * 0.65);
          gl_FragColor = vec4(col * uPortalVisibility, 1.0);
        } else {
          // Vertical cascading waterfall ribbon catching cool top skylight
          float streak1 = vNoise(vec2(vUv.x * 7.0, vUv.y * 5.0 + uTime * 1.65));
          float streak2 = vNoise(vec2(vUv.x * 16.0 + 3.1, vUv.y * 9.0 + uTime * 2.7));
          float edgeFade = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          float foam = (0.35 + 0.45 * streak1 + 0.35 * streak2) * edgeFade;
          vec3 col = mix(uMistColor * 0.85, uSkyTint * 0.92, foam);
          col = mix(col, uMistColor * 1.08, distFog * 0.72);
          gl_FragColor = vec4(col * uPortalVisibility, 1.0);
        }
      }
    `,
    side: THREE.DoubleSide,
    fog: false,
    depthTest: true,
    depthWrite: true,
  });

  const embers = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPortalVisibility,
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec3 vLocalPos;
      void main() {
        vColor = color;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPortalVisibility;
      varying vec3 vColor;
      varying vec3 vLocalPos;
      void main() {
        float phase = vLocalPos.x * 0.73 + vLocalPos.z * 0.51 + vLocalPos.y * 0.37;
        float flicker = 0.82 + 0.18 * sin(uTime * 3.7 + phase) * cos(uTime * 2.1 - phase * 0.5);
        vec3 col = vColor * flicker * 1.35;
        gl_FragColor = vec4(col * uPortalVisibility, 1.0);
      }
    `,
    fog: false,
    depthTest: true,
    depthWrite: true,
  });

  const all: readonly THREE.ShaderMaterial[] = [masonry, mistDome, water, embers];

  return {
    masonry,
    mistDome,
    water,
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
    setStencil(ref: number | null) {
      for (const m of all) {
        if (ref === null) {
          m.stencilWrite = false;
          m.stencilFunc = THREE.AlwaysStencilFunc;
          m.stencilRef = 0;
        } else {
          m.stencilWrite = false;
          m.stencilFunc = THREE.EqualStencilFunc;
          m.stencilRef = ref;
          m.stencilFuncMask = 0xff;
        }
      }
    },
    dispose() {
      for (const m of all) m.dispose();
    },
  };
}
