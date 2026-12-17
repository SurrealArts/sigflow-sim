# SigFlow Sim

Interactive Signal Flow Graph (SFG) and Block Diagram editor with two symbolic control-systems solvers (As of v1.0.1):
1. **Step-by-Step Reduction** using classical block diagram axioms & theorems (Series, Parallel, Self-Loop Elimination, Canonical Feedback, Move Pickoff/Summing Point, Star-Mesh Node Substitution, Dead-Branch Pruning, Source Isolation).
2. **Interactive Mason's Gain Formula** step-by-step solver ($P_k$, loops $L_m$, non-touching combinations, determinant $\Delta$, cofactors $\Delta_k$, and final simplified transfer function) with live diagram illumination.

## Local Development

```bash
pnpm install
pnpm dev       # development server
pnpm test      # run Vitest unit & Reduction≡Mason equivalence suite
pnpm run build # typecheck + production bundle
pnpm preview   # serve production build on port 4173
```

## Releases & GHCR Publishing

Container builds are strictly gated on `vX.Y.Z` tags pointing to a version-bump-only commit (`chore(release): X.Y.Z`):

```bash
python3 tools/bump_version.py X.Y.Z
git commit -am "chore(release): X.Y.Z"
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin main vX.Y.Z
```

## Container & Dokploy Deployment (`sims.anatoarchives.win/sigflow`)

The multi-stage `Dockerfile` builds the static Vite bundle with `node:22-alpine` (`base: './'`) and serves both `/` and `/sigflow/` on `nginx:1.27-alpine` listening on `${PORT}` (default `3000`, matching Dokploy's injected `PORT` env var).

- Healthcheck endpoints: `GET /healthz` and `GET /sigflow/healthz` → JSON `{"status":"ok","name":"SigFlow Sim","slug":"sigflow","version":"..."}`
- Purely client-side app: no runtime secrets or build-time `VITE_*` env vars required.
