import * as THREE from "three";

/**
 * Blends the four shadow texels around a point. three.js instead takes nine samples within a
 * quarter of a texel and finds the cube face anew for each, which costs a Quest 3 about 2 ms more
 * and smooths less. `cubeToUV` keeps a texel of distance to the border of a face, so the four
 * never reach into another one.
 */
const BLENDED = `vec2 texelAt = cubeToUV( bd3D, texelSize.y ) / texelSize - 0.5;
ivec2 texel = ivec2( floor( texelAt ) );
texelAt -= floor( texelAt );
vec4 lit = step( dp, vec4(
  unpackRGBAToDepth( texelFetch( shadowMap, texel, 0 ) ),
  unpackRGBAToDepth( texelFetch( shadowMap, texel + ivec2( 1, 0 ), 0 ) ),
  unpackRGBAToDepth( texelFetch( shadowMap, texel + ivec2( 0, 1 ), 0 ) ),
  unpackRGBAToDepth( texelFetch( shadowMap, texel + ivec2( 1, 1 ), 0 ) ) ) );
vec2 litRows = mix( lit.xz, lit.yw, texelAt.x );
shadow = mix( litRows.x, litRows.y, texelAt.y );`;

/** The stock shadow functions with cheaper and smoother edges for point lights. */
export const lanternShadowPars = (() => {
  const stock = THREE.ShaderChunk.shadowmap_pars_fragment, last = "* ( 1.0 / 9.0 );";
  const from = stock.indexOf("vec2 offset = vec2( - 1, 1 )"), to = stock.indexOf(last, from);
  if (from < 0 || to < 0) throw new Error("three.js changed its point light shadows. Update lanternShadow.ts.");
  return stock.slice(0, from) + BLENDED + stock.slice(to + last.length);
})();
