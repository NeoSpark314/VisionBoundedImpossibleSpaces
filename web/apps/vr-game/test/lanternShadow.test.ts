import * as THREE from "three";
import { expect, it } from "vitest";
import { lanternShadowPars } from "../src/graphics/lanternShadow.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";

it("finds the cube face once per point instead of nine times, and leaves the other shadow functions alone", () => {
  const lookups = (source: string) => source.split("cubeToUV( bd3D").length - 1;
  expect(lookups(THREE.ShaderChunk.shadowmap_pars_fragment)).toBe(10);
  expect(lookups(lanternShadowPars)).toBe(2);
  expect(lanternShadowPars).toContain("* ( 1.0 / 17.0 )");
});

it("reaches the dungeon materials", () => {
  const { brass } = new MaterialLibrary(undefined, 128);
  const shader = { uniforms: {}, vertexShader: "", fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  brass.onBeforeCompile(shader as never, undefined as never);
  expect(shader.fragmentShader).toContain(lanternShadowPars);
});
