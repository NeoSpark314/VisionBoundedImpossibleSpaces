const build = typeof document === "undefined" ? undefined : document.documentElement.dataset.build;
export const versionStamp = "v" + import.meta.env.GAME_VERSION + (build ? " · " + build : "");
