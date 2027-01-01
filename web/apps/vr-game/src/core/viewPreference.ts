const KEY = "visionSpaces.view.v1";
export type ImmersiveView = "immersive-ar" | "immersive-vr";

/** Mixed reality, unless the player switched to VR in the lobby before. */
export function loadView(): ImmersiveView {
  try {
    return localStorage.getItem(KEY) === "immersive-vr" ? "immersive-vr" : "immersive-ar";
  } catch { return "immersive-ar"; }
}

export function saveView(view: ImmersiveView): void {
  try {
    localStorage.setItem(KEY, view);
  } catch { /* The next start opens in mixed reality again. */ }
}
