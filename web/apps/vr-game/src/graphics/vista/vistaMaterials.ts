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
 * Tuned for ACESFilmic tone mapping and crisp Piranesi aerial perspective:
 * - Darker, tactile near-field silhouettes (`2..10 m`) separate cleanly against brighter
 *   smoky slate-blue cavern mist (`15..75 m`) and cool indirect skylight filtering down from above.
 * - Baked warm amber pools (`aGlow`) illuminate stonework immediately around distant surveyor lanterns.
 * - Preserves `alpha = 1.0` so AR passthrough never leaks, and multiplies final radiance by
 *   `uPortalVisibility` so portals fade smoothly to pure black strictly before tile unmount.
 */
export function createVistaMaterials(): VistaMaterialSet {
  const uTime = { value: 0 };
  const uPortalVisibility = { value: 1 };
  const uVistaOrigin = { value: new THREE.Vector3() };

  // Linear-radiance atmospheric palette (calibrated for ACESFilmic @ exposure 1.05)
  const uMistColor = { value: new THREE.Color(0x284158) };
  const uSkyTint = { value: new THREE.Color(0x9bc4e6) };
  const uDepthTint = { value: new THREE.Color(0x0c1622) };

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
      attribute float aGlow;
      varying vec3 vColor;
      varying float vGlow;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      void main() {
        vColor = color;
        vGlow = aGlow;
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
      varying float vGlow;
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
        float blocks = vNoise(vec2((vLocalPos.x - vLocalPos.z) * 0.68, floor(vLocalPos.y * 1.15) * 0.73));
        float fine = vNoise(vec2(vLocalPos.x * 2.6 + vLocalPos.z * 2.1, vLocalPos.y * 2.9));
        float grain = 0.72 + 0.18 * strata + 0.14 * blocks + 0.08 * fine;

        // Monumental horizontal masonry bedding shadows
        float courseLine = smoothstep(0.0, 0.10, abs(fract(vLocalPos.y * 0.85) - 0.5));
        grain *= 0.80 + 0.20 * courseLine;

        // Cool directional skylight from far overhead sinkholes + subtle side grazing
        vec3 skyDir = normalize(vec3(0.28, 0.91, 0.30));
        float topLight = clamp((dot(N, skyDir) + 0.28) / 1.28, 0.0, 1.0);
        float skyFacing = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);

        // Crisp grazing rim light so stacked piers, arches & stairs pop in VR stereo
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.3);
        float rim = fresnel * (0.36 + 0.54 * skyFacing);

        // Subtle cool flooded-basin bounce from below
        float waterBounce = max(0.0, -N.y) * 0.24 * smoothstep(-34.0, -6.0, vLocalPos.y);

        // Height skylight falloff & damp basin darkening
        float heightLit = smoothstep(-34.0, 22.0, vLocalPos.y);
        float wetDark = mix(0.74, 1.0, smoothstep(-32.0, -14.0, vLocalPos.y));

        vec3 albedo = vColor * grain * wetDark;
        vec3 lit = albedo * (
          uDepthTint * 1.65 +
          uSkyTint * (0.28 + 1.18 * topLight) * (0.42 + 0.58 * heightLit) +
          uMistColor * (0.58 + waterBounce)
        );
        lit += uSkyTint * rim * (0.34 + 0.32 * heightLit);

        // Baked warm amber pools on stonework near distant surveyor lanterns (zero real-time lights)
        if (vGlow > 0.001) {
          float pulse = 0.88 + 0.12 * sin(uTime * 3.1 + vLocalPos.x * 0.4 + vLocalPos.z * 0.3);
          lit += vec3(1.15, 0.62, 0.20) * vGlow * pulse * (0.65 + 0.35 * grain);
        }

        // True Piranesi aerial perspective: distant piers wash into brighter smoky slate-blue haze
        float distFog = 1.0 - exp(-max(0.0, dist - 3.0) * 0.024);
        float mistBand = exp(-pow((vLocalPos.y + 9.0) * 0.068, 2.0));
        float mistDrift = 0.72 + 0.28 * sin(vLocalPos.x * 0.08 + uTime * 0.16 + cos(vLocalPos.z * 0.07 - uTime * 0.11));
        float mistAmt = clamp(distFog * 0.82 + mistBand * mistDrift * distFog * 0.35, 0.0, 0.90);

        vec3 fogTint = mix(uDepthTint * 1.5, uMistColor * 1.48, smoothstep(-34.0, 12.0, vLocalPos.y));
        fogTint = mix(fogTint, uSkyTint * 0.62, smoothstep(8.0, 34.0, vLocalPos.y) * 0.55);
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
        float h = clamp((vLocalPos.y + 46.0) / 96.0, 0.0, 1.0);

        // Deep flooded slate below -> luminous smoky chasm mist -> pale sinkhole skylight overhead
        vec3 base = mix(uDepthTint * 1.25, uMistColor * 1.42, smoothstep(0.04, 0.52, h));
        base = mix(base, uSkyTint * 0.86, smoothstep(0.56, 0.96, h));

        // Soft volumetric-style diagonal skylight shafts drifting through the chasm mist
        float ang = atan(dir.z, dir.x);
        float shaft1 = pow(0.5 + 0.5 * sin(ang * 3.0 + vLocalPos.y * 0.022 + 0.6), 3.2);
        float shaft2 = pow(0.5 + 0.5 * sin(ang * 5.0 - vLocalPos.y * 0.015 + 2.1), 4.0);
        float cloud = vNoise(vec2(ang * 2.4 + uTime * 0.025, vLocalPos.y * 0.045));
        float rays = (shaft1 * 0.65 + shaft2 * 0.35) * smoothstep(0.14, 0.86, h) * (0.65 + 0.35 * cloud);
        base += uSkyTint * rays * 0.42;

        // Luminous mid-chasm mist stratum that cleanly separates foreground arches from far piers
        float hazeBand = exp(-pow((vLocalPos.y + 8.0) * 0.072, 2.0));
        base = mix(base, uMistColor * 1.68 + uSkyTint * 0.14, hazeBand * (0.28 + 0.18 * cloud));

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
          float w1 = vNoise(vLocalPos.xz * 0.42 + vec2(uTime * 0.22, -uTime * 0.17));
          float w2 = vNoise(vLocalPos.xz * 1.15 - vec2(uTime * 0.14, uTime * 0.28));
          float ripple = w1 * 0.6 + w2 * 0.4;
          float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.6);
          vec3 col = mix(uDepthTint * 1.3, uMistColor * 1.25, ripple * 0.62);
          col += uSkyTint * (0.24 + 0.52 * fres) * smoothstep(0.42, 0.80, ripple);
          float centerGlow = exp(-dot(vLocalPos.xz, vLocalPos.xz) * 0.0024);
          col += vec3(0.42, 0.25, 0.10) * centerGlow * ripple * 0.35;
          col = mix(col, uMistColor * 1.15, distFog * 0.55);
          gl_FragColor = vec4(col * uPortalVisibility, 1.0);
        } else {
          float streak1 = vNoise(vec2(vUv.x * 7.0, vUv.y * 5.0 + uTime * 1.65));
          float streak2 = vNoise(vec2(vUv.x * 16.0 + 3.1, vUv.y * 9.0 + uTime * 2.7));
          float edgeFade = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          float foam = (0.38 + 0.44 * streak1 + 0.36 * streak2) * edgeFade;
          vec3 col = mix(uMistColor * 1.1, uSkyTint * 1.15, foam);
          col = mix(col, uMistColor * 1.35, distFog * 0.65);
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
        float flicker = 0.85 + 0.15 * sin(uTime * 3.7 + phase) * cos(uTime * 2.1 - phase * 0.5);
        vec3 col = vColor * flicker * 1.85;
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
