# Web Workspace (Vite + TypeScript + GitHub Pages)

Unified TypeScript/Vite workspace for GitHub Pages deployment:

- `packages/engine/` (`@vision-spaces/engine`): Shared zero-DOM TypeScript dynamic solver and high-level `SpaceSession` facade, verified via `vitest` against `../data/conformance.json`.
- `apps/explorer/`: Minimalist academic landing page & 3-panel 2D interactive explorer (deploys to `/` with compiled PDFs under `/papers/`).
- `apps/vr-game/`: *(Planned)* 3D / WebXR VR game importing `@vision-spaces/engine` (deploys to `/game/` on the same GitHub Pages site).

## Commands
```powershell
npm --prefix web install      # Install workspace dependencies
npm --prefix web test         # Run Vitest conformance suite against data/conformance.json
npm --prefix web run typecheck # Typecheck engine and explorer
npm --prefix web run dev      # Start local dev server
npm --prefix web run build    # Production build into web/dist/
```

Deployment to GitHub Pages is configured in `.github/workflows/pages.yml` (runs Vitest, builds `web/dist/`, compiles LaTeX PDFs into `web/dist/papers/`, and publishes one unified artifact).
