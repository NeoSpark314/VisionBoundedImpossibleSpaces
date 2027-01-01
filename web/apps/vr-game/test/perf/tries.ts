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

/** three.js softens the edge of a lantern shadow with these nine samples. They lie so close together that most read the same texel. */
const chunk = THREE.ShaderChunk.shadowmap_pars_fragment, from = chunk.indexOf("vec2 offset = vec2( - 1, 1 )"), end = "* ( 1.0 / 9.0 );";
const NINE = chunk.slice(from, chunk.indexOf(end, from) + end.length);
const FOUR = `vec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;
shadow = ( texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxx, texelSize.y ), dp ) +
  texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyy, texelSize.y ), dp ) +
  texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxy, texelSize.y ), dp ) +
  texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyx, texelSize.y ), dp ) ) * 0.25;`;
const BLEND = `vec2 at = cubeToUV( bd3D, texelSize.y ) / texelSize - 0.5;
ivec2 texel = ivec2( floor( at ) );
at = fract( at );
vec4 lit = step( dp, vec4( unpackRGBAToDepth( texelFetch( shadowMap, texel, 0 ) ), unpackRGBAToDepth( texelFetch( shadowMap, texel + ivec2( 1, 0 ), 0 ) ),
  unpackRGBAToDepth( texelFetch( shadowMap, texel + ivec2( 0, 1 ), 0 ) ), unpackRGBAToDepth( texelFetch( shadowMap, texel + ivec2( 1, 1 ), 0 ) ) ) );
lit.xy = mix( lit.xz, lit.yw, at.x );
shadow = mix( lit.x, lit.y, at.y );`;

const MAIN = "void main() {";
const tries = {
  again: { about: "nothing changed, shows the noise" },
  empty: { about: "nothing is drawn", empty: true },
  flat: { about: "one flat color, no shadows: only geometry is left", params: { shadow: "0" }, shader: [[MAIN, MAIN + "\n#ifdef STANDARD\ngl_FragColor = vec4(0.2, 0.15, 0.1, 1.0); return;\n#endif\n"]] },
  shadow0: { about: "no shadows", params: { shadow: "0" } },
  shadow256: { about: "shadow map 256", params: { shadow: "256" } },
  hardShadow: { about: "one shadow sample instead of nine", shadowType: THREE.BasicShadowMap },
  fourShadow: { about: "four shadow samples instead of nine", shader: [[NINE, FOUR]] },
  blendShadow: { about: "four neighboring shadow texels, blended", shader: [[NINE, BLEND]] },
  scale90: { about: "90% of the resolution per axis", scale: 0.9 },
  scale80: { about: "80% of the resolution per axis", scale: 0.8 },
  scale50: { about: "half the resolution per axis", scale: 0.5 },
  noAntialias: { about: "no smoothing of edges", antialias: false },
  noHighlights: { about: "no glossy highlights", shader: [["reflectedLight.directSpecular += irradiance * BRDF_GGX(", "if (false) reflectedLight.directSpecular += irradiance * BRDF_GGX("]] },
  noRelief: { about: "stone without its normal map", shader: [["normal = normalize(tbn * relief);", ""]] },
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
