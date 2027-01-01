import type { TextureDetail } from "../graphics/materialLibrary.js";

const KEY = "visionSpaces.textures.v1";

/** Normal, unless the player chose high in the pause menu before. */
export function loadTextures(): TextureDetail {
  try {
    return localStorage.getItem(KEY) === "high" ? "high" : "normal";
  } catch { return "normal"; }
}

export function saveTextures(detail: TextureDetail): void {
  try {
    localStorage.setItem(KEY, detail);
  } catch { /* The next start has normal textures again. */ }
}
