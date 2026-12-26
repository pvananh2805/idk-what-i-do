# Football AI Lab 2D — Product Audit (V2.0 → V3.0)

## 1. Existing Architecture & Verified Working Systems

Inspection of the current workspace confirmed a running, full-stack, offline-first TypeScript platform:
- **Runtime**: Node.js `v22.24.0`, Express + Vite dev middleware on port `3000`, Server-Sent Events (SSE) for real-time match (`~20 Hz`) and training (`~1–2 Hz`) streams. Zero external AI API dependencies.
- **Shared Deterministic Engine (`src/sim/`)**:
  - `types.ts`, `rng.ts`, `formations.ts`, `movement.ts`, `ball.ts`, `goalkeeper.ts`, `teamAgent.ts`, `engine.ts`, `env.ts`.
  - Verified via `npx --yes tsx --test src/sim/engine.test.ts src/sim/env.test.ts` (9/9 passing): non-overlapping kickoffs in 5v5/7v7/11v11, damped PD target convergence with anti-orbit protection, pass/receive/shot/goal detection, strict 1-presser / 1-cover allocation, multi-seed 5v5 matches completing cleanly (~10.6m width, ~13.2m spacing, 0 stuck recoveries), and 2-worker PPO rollouts (~4,500 env FPS).
- **Parallel PPO Trainer (`server/`)**:
  - `ppoNetwork.ts` (pure-TS Actor-Critic MLP with Adam, GAE, clipped PPO surrogate, entropy bonus, gradient clipping).
  - `ppoWorker.ts` (`worker_threads` isolated rollout environments).
  - `trainer.ts` (job lifecycle `IDLE`..`FAILED`, 1/2/4/6 workers, checkpoints, evaluation).
  - `store.ts` (atomic local JSON persistence in `./data/`).
  - `matchManager.ts` (authoritative 30 Hz match loop + replay capture).
- **Existing Frontend Pages (`src/pages/`)**:
  - `DashboardPage`, `MatchSimulationPage`, `TrainingLabPage`, `ModelLabPage`, `MatchReplayPage`.
- **Note on Python / FastAPI / SQLite**: No Python, FastAPI, PyTorch, or SQLite files exist in this workspace. All server simulation, PPO training, persistence, and UI run natively in TypeScript/Node on `localhost:3000`.

## 2. Gaps & Discrepancies Identified (V2.0 → V3.0)

| Area | Status in V2.0 | V3.0 Upgrade Required |
|---|---|---|
| Navigation & IA | 5 pages (`Dashboard`, `Simulation`, `Training`, `Models`, `Replay`) | Expand to 8 complete pages: `Dashboard`, `Match Center`, `Training Lab`, `Model Laboratory`, `Tactical Analysis`, `Experiment Center`, `Match Replay`, `Settings` |
| Team Tactics | Modifiers existed inside engine for PPO only | Expose 6 real tactical presets (`Balanced`, `Possession`, `Direct Play`, `High Press`, `Low Block`, `Counter Attack`) + live tunable team tactic sliders in Match Center affecting scripted & hybrid play |
| Match Configuration | Mode/formation/model selectable | Add match duration, custom seed, and per-team tactical preset selection before/during matches |
| Tactical Analysis | Missing dedicated page | Add real **Heatmaps** (team, ball, player, attack/defense, GK), **Passing Network** pitch overlay, **Formation Line Analysis**, **Player Stats Table**, and **AI Decision Log** backed by real recorded telemetry from `SimulationEngine` |
| Training Lab | Missing `gamma`, `gaeLambda`, `clipRange`, `entropyCoef`, worker seed column, episode length chart, run history comparison, stage 6 curriculum | Wire every hyperparameter into `ParallelPPOTrainer` & `ppoNetwork`, expose stage 1–6 curriculum, persist completed training runs in `data/training_runs.json`, show real worker seeds & transition counts |
| Model Laboratory | Basic list/evaluate/load/export/delete | Add **Champion / Challenger promotion**, status (`trained`, `evaluated`, `candidate`, `champion`, `archived`), rename label, archive/unarchive, import JSON checkpoint, evaluate vs Champion or Baseline, inspect full metadata |
| Experiment Center | Missing | Build persistent reproducible Experiment Center: create, duplicate, run real training+eval, stop, compare side-by-side, export JSON results |
| Match Replay | Playback/scrubber/goal jumps worked | Add local Replay JSON export & import, plus direct link to open replay inside Tactical Analysis |
| Settings | Missing | Add persistent local settings (`./data/settings.json`), storage footprint summary, and full lab metadata backup download |
| Windows Launch | npm scripts only | Add `scripts/start_windows.bat` and `scripts/start_windows.ps1` |

## 3. Data Safety & Implementation Order

All existing checkpoints in `./data/models/`, `./data/models_registry.json`, and `./data/replays/` are preserved untouched with backwards-compatible schema defaults during V3.0 expansion.
Implementation proceeds strictly in order:
1. Tactical presets, decision logging, pass records & position trace telemetry inside `src/sim/`.
2. Expand `server/store.ts`, `server/trainer.ts`, `server/matchManager.ts`, and `server.ts`.
3. Upgrade `Match Center`, `Training Lab`, `Model Laboratory`, `Match Replay`, and `Dashboard`.
4. Add `Tactical Analysis`, `Experiment Center`, and `Settings`.
5. Run automated tests, TypeScript lint, production build, and live headless Chromium verification.
