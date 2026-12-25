# Web Workspace (Planned — Vite + GitHub Pages)

Unified TypeScript/Vite workspace for GitHub Pages deployment, structured into three packages:

- `packages/engine/` (`@vision-spaces/engine`): Shared zero-DOM TypeScript runtime loading Python-exported policy tables from `../data/` (verified via `vitest` against `../data/conformance.json`).
- `apps/explorer/`: Academic 2D paper companion & interactive explorer (deploys to `/` with compiled PDFs under `/papers/`).
- `apps/vr-game/`: 3D / WebXR VR game built on `@vision-spaces/engine` (deploys to `/game/` on the same GitHub Pages site).

## Planned Build & Deployment
- Single GitHub Pages workflow (`.github/workflows/pages.yml`) assembling `/`, `/papers/*.pdf`, and `/game/` into one static artifact.
