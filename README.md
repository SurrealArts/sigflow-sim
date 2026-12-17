# SigFlow Sim

Interactive Signal Flow Graph (SFG) editor with two symbolic control-systems solvers:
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

## Container & Dokploy Deployment (`anatoarchives.win`)

The multi-stage `Dockerfile` builds the static Vite bundle with `node:22-alpine` and serves it on `nginx:1.27-alpine` listening on `${PORT}` (default `3000`, matching Dokploy's injected `PORT` env var).

- Healthcheck endpoint: `GET /healthz` → `200 ok`
- Cloudflare Tunnel: point your desired subdomain (e.g. `sigflow.anatoarchives.win`) to the published service port on the Dokploy host.
- Purely client-side app: no runtime secrets or build-time `VITE_*` env vars required.
