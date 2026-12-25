function inferGithubRepoUrl(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host.endsWith(".github.io")) {
      const owner = host.slice(0, -".github.io".length);
      const repo = window.location.pathname.split("/").filter(Boolean)[0] ?? "VisionBoundedImpossibleSpaces";
      if (owner) return `https://github.com/${owner}/${repo}`;
    }
  }
  return "https://github.com/VisionBoundedImpossibleSpaces/VisionBoundedImpossibleSpaces";
}

function resolveSiteBase(): string {
  if (typeof window === "undefined") return "./";
  // Strip any trailing filename or accidental nested /game or /papers segments so links never stack
  const cleanPath = window.location.pathname
    .replace(/\/(game|papers)(\/.*)?$/, "/")
    .replace(/\/[^/]+\.[a-zA-Z0-9]+$/, "/");
  return cleanPath.endsWith("/") ? cleanPath : `${cleanPath}/`;
}

function resolveGameUrl(): string {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:5174/`;
  }
  return `${resolveSiteBase()}game/`;
}

function resolvePaperUrl(filename: string): string {
  if (import.meta.env.DEV) {
    return `/papers/${filename}`;
  }
  return `${resolveSiteBase()}papers/${filename}`;
}

export const PROJECT_LINKS = {
  github: inferGithubRepoUrl(),
  game: resolveGameUrl(),
  papers: {
    p1: resolvePaperUrl("01_foundations.pdf"),
    p2: resolvePaperUrl("02_interestingness.pdf"),
    p3: resolvePaperUrl("03_floorplans.pdf"),
    cheatsheet: resolvePaperUrl("01_cheatsheet.pdf"),
    exercises: resolvePaperUrl("01_exercises.pdf"),
    hints: resolvePaperUrl("01_exercise_hints.pdf"),
  },
} as const;
