function inferGithubRepoUrl(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host.endsWith(".github.io")) {
      const owner = host.slice(0, -".github.io".length);
      const repo = window.location.pathname.split("/").filter(Boolean)[0] ?? "VisionBoundedImpossibleSpaces";
      if (owner) return `https://github.com/${owner}/${repo}`;
    }
  }
  return "https://github.com/NeoSpark314/VisionBoundedImpossibleSpaces";
}

function resolveSiteBase(): string {
  if (typeof window === "undefined") return "./";
  // Strip any trailing filename or accidental nested /game or /reports segments so links never stack
  const cleanPath = window.location.pathname
    .replace(/\/(game|reports)(\/.*)?$/, "/")
    .replace(/\/[^/]+\.[a-zA-Z0-9]+$/, "/");
  return cleanPath.endsWith("/") ? cleanPath : `${cleanPath}/`;
}

function resolveGameUrl(): string {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:5174/`;
  }
  return `${resolveSiteBase()}game/`;
}

function resolveReportUrl(filename: string): string {
  if (import.meta.env.DEV) {
    return `/reports/${filename}`;
  }
  return `${resolveSiteBase()}reports/${filename}`;
}

const trailerId = "kKQoYxbHGyk";

export const PROJECT_LINKS = {
  trailer: `https://youtu.be/${trailerId}`,
  trailerEmbed: `https://www.youtube-nocookie.com/embed/${trailerId}`,
  github: inferGithubRepoUrl(),
  game: resolveGameUrl(),
  reports: {
    p1: resolveReportUrl("01_foundations.pdf"),
    p2: resolveReportUrl("02_interestingness.pdf"),
    p3: resolveReportUrl("03_floorplans.pdf"),
    cheatsheet: resolveReportUrl("01_cheatsheet.pdf"),
    exercises: resolveReportUrl("01_exercises.pdf"),
    hints: resolveReportUrl("01_exercise_hints.pdf"),
  },
} as const;
