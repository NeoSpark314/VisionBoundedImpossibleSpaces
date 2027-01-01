import * as THREE from "three";

/** Takes one thing out of the picture, to see what it costs. The game itself has none of these switches. */
export interface Try {
  readonly about: string;
  /** Query parameters that the game already knows. */
  readonly params?: Readonly<Record<string, string>>;
  readonly scale?: number;
  readonly antialias?: false;
  readonly shadowType?: THREE.ShadowMapType;
  /** Draws nothing at all. */
  readonly empty?: true;
  /** Exact replacements in the finished fragment shaders. */
  readonly shader?: readonly (readonly [from: string, to: string])[];
}

const MAIN = "void main() {";
const tries = {
  again: { about: "nothing changed, shows the noise" },
  empty: { about: "nothing is drawn", empty: true },
  flat: { about: "one flat color, no shadows: only geometry is left", params: { shadow: "0" }, shader: [[MAIN, MAIN + "\n#ifdef STANDARD\ngl_FragColor = vec4(0.2, 0.15, 0.1, 1.0); return;\n#endif\n"]] },
  shadow0: { about: "no shadows", params: { shadow: "0" } },
  shadow256: { about: "shadow map 256", params: { shadow: "256" } },
  hardShadow: { about: "shadow edges without smoothing", shadowType: THREE.BasicShadowMap },
  scale90: { about: "90% of the resolution per axis", scale: 0.9 },
  scale80: { about: "80% of the resolution per axis", scale: 0.8 },
  scale50: { about: "half the resolution per axis", scale: 0.5 },
  noAntialias: { about: "no smoothing of edges", antialias: false },
  noHighlights: { about: "no glossy highlights", shader: [["reflectedLight.directSpecular += irradiance * BRDF_GGX(", "if (false) reflectedLight.directSpecular += irradiance * BRDF_GGX("]] },
  noRelief: { about: "stone without its normal map", shader: [["normal = normalize(tbn * relief);", ""]] },
  doubleMaps: { about: "stone and iron maps of 2048 with added detail", params: { detail: "doubleFine" } },
  fineTile: { about: "a small tile of fine detail over stone and iron", params: { detail: "tile" } },
  bothSharp: { about: "stone and iron maps of 2048 with that tile over them", params: { detail: "both" } },
  bothSharp4: { about: "the same with half the filtering of slanted views", params: { detail: "both4" } },
  noMist: { about: "no ground mist", shader: [["float mistAmt = groundH * groundH * mistWave * mistReach * 0.24;", "float mistAmt = 0.0;"]] },
} satisfies Record<string, Try>;
export const TRIES: Readonly<Record<string, Try>> = tries;

/** `a+b` tries both at once. */
export function findTry(name: string): Try {
  return name.split("+").reduce<Try>((all, part) => {
    const next = TRIES[part];
    if (!next) throw new Error(`Nothing to try is called ${part}. There is ${Object.keys(TRIES).join(", ")}.`);
    return { ...all, ...next, about: [all.about, next.about].filter(Boolean).join(", "),
      params: { ...all.params, ...next.params }, shader: [...all.shader ?? [], ...next.shader ?? []] };
  }, { about: "" });
}

/** Changes fragment shaders on their way to the driver. Call the result to check that every replacement was used. */
export function patchShaders(gl: Pick<WebGL2RenderingContext, "shaderSource" | "getShaderParameter" | "SHADER_TYPE" | "FRAGMENT_SHADER">, { shader = [] }: Try) {
  const unused = new Set(shader.map(([from]) => from)), original = gl.shaderSource.bind(gl);
  if (shader.length) gl.shaderSource = (target, source) => {
    if (gl.getShaderParameter(target, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER) for (const [from, to] of shader) {
      if (source.includes(from)) unused.delete(from);
      source = source.replace(from, to);
    }
    original(target, source);
  };
  return () => { if (unused.size) throw new Error("No shader contains: " + [...unused].join("; ")); };
}
