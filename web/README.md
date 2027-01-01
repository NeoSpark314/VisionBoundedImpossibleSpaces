# Web Workspace (Vite + TypeScript + GitHub Pages)

Unified TypeScript/Vite workspace for GitHub Pages deployment:

- `packages/engine/` (`@vision-spaces/engine`): Shared zero-DOM TypeScript dynamic solver and high-level `SpaceSession` facade, verified via `vitest` against `../data/conformance.json`.
- `apps/explorer/`: Landing page & 3-panel 2D interactive explorer (deploys to `/` with compiled PDFs under `/reports/`).
- `apps/vr-game/` (`@vision-spaces/vr-game`): **Impossible Descent** — Room-scale WebXR game with a desktop emulator for debugging (Three.js + Rapier3D + Web Audio) importing `@vision-spaces/engine` (deploys to `/game/` on the same GitHub Pages site; see `apps/vr-game/ARCHITECTURE.md`).

## Commands
```powershell
npm --prefix web install      # Install workspace dependencies
npm --prefix web test         # Run Vitest conformance & playtest suites
npm --prefix web run typecheck # Typecheck engine, explorer, and vr-game
.\dev.bat                     # Start BOTH Explorer (:5173) & Impossible Descent (:5174) over HTTPS + LAN (WebXR-ready)
.\dev.bat --http              # Same, over plain HTTP instead of HTTPS
npm --prefix web run dev      # Start only Landing Page & 2D Explorer (port 5173)
npm --prefix web run dev:game # Start only Impossible Descent (port 5174)
npm --prefix web run build    # Production build into web/dist/ (/) and web/dist/game/ (/game/)
```

Deployment to GitHub Pages is configured in `.github/workflows/pages.yml` (runs Vitest, builds `web/dist/`, compiles LaTeX PDFs into `web/dist/reports/`, and publishes one unified artifact).
