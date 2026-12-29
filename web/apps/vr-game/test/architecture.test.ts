/// <reference types="vite/client" />
import ts from "typescript";
import { expect, it } from "vitest";

// Inspect both browser entry points without running them. Include type imports
// so a helper cannot quietly start depending on the app or its owning manager.
const sources = import.meta.glob<string>("../src/**/*.ts", {
  eager: true, query: "?raw", import: "default",
});

function boundaryError(source: string, specifier: string) {
  const layer = source.split("/")[0]!;
  const target = specifier.startsWith(".")
    ? new URL(specifier, "file:///src/" + source).pathname.slice("/src/".length)
    : specifier;
  const dependency = target.split("/")[0]!;
  if (specifier.startsWith("@vision-spaces/engine/")) return "Use the public engine facade";
  if (dependency === "preview" && layer !== "preview") return "Keep studio code out of the game";
  if (layer === "world" && /^world\/worldPropManager(\.|$)/.test(target))
    return "World systems cannot import their coordinator";

  if (layer === "mechanisms" && !["three", "audio", "mechanisms"].includes(dependency))
    return "Gestures receive local contacts and feedback through their API";
  if (layer === "embed" && (["physics", "input", "audio", "hands", "scenes", "world", "@dimforge"].includes(dependency) || /^core\/(gameApp|phaseController)(\.|$)/.test(target)))
    return "Keep the 3D embed lightweight and Rapier-free";
  const art = ["generators", "graphics", "preview"].includes(layer);
  if (art && ["physics", "input", "@dimforge"].includes(dependency))
    return "Use geometry, hints and sockets for art";
  if (art || ["input", "physics", "audio", "hands"].includes(layer)) {
    if (["scenes", "world"].includes(dependency) || /^core\/(gameApp|phaseController)(\.|$)/.test(target))
      return "Keep lower layers independent of gameplay";
  }
}

it("keeps the studio, art, input and physics independent of gameplay orchestration", () => {
  const violations: string[] = [];
  expect(sources["../src/core/gameApp.ts"]).toBeDefined();
  for (const [file, source] of Object.entries(sources)) {
    const path = file.slice("../src/".length);
    for (const { fileName } of ts.preProcessFile(source).importedFiles) {
      const error = boundaryError(path, fileName);
      if (error) violations.push(path + " -> " + fileName + " (" + error + ")");
    }
  }
  expect(violations).toEqual([]);
});
