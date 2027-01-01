import { expect, it, vi } from "vitest";
import { findTry, patchShaders, TRIES } from "./perf/tries.js";

const context = () => ({ shaderSource: vi.fn(), getShaderParameter: (shader: unknown) => shader, SHADER_TYPE: 0, FRAGMENT_SHADER: 1 });

it("combines things to try, and names an unknown one", () => {
  expect(findTry("shadow256+scale90")).toMatchObject({ params: { shadow: "256" }, scale: 0.9 });
  expect(() => findTry("nonsense")).toThrow("nonsense");
});

it("changes something with every try", () => {
  for (const [name, { about, ...change }] of Object.entries(TRIES)) expect([name, about !== "", Object.keys(change).length > 0]).toEqual([name, true, name !== "again"]);
});

it("only changes fragment shaders, and notices a replacement that never fits", () => {
  const gl = context(), sent = gl.shaderSource, check = patchShaders(gl as never, { about: "", shader: [["a = 1;", "a = 2;"]] });
  gl.shaderSource(2, "a = 1;");
  expect(sent).toHaveBeenLastCalledWith(2, "a = 1;");
  expect(check).toThrow("a = 1;");
  gl.shaderSource(1, "x; a = 1;");
  expect(sent).toHaveBeenLastCalledWith(1, "x; a = 2;");
  expect(check).not.toThrow();
});
