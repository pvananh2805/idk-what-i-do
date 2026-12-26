# Football AI Lab 2D — Architecture & Gameplay Audit (Master V2.0)

## 1. Repository Inspection Summary

Inspection of the workspace root prior to implementation confirmed a fresh full-stack TypeScript template:
- Existing files: `index.html`, `metadata.json`, `package.json`, `tsconfig.json`, `vite.config.ts`, `src/App.tsx`, `src/index.css`, `src/main.tsx`, `.env.example`, `.gitignore`.
- No pre-existing Python, FastAPI, PyTorch, Gymnasium, or SQLite files were present in this repository.
- Available local runtimes: Node.js `v22.24.0`, npm `10.9.9`, Python `3.11.2`.
- Target web runtime constraint: Vite + Express server on port `3000` serving both frontend and local backend APIs completely offline with zero external AI API dependencies.

To deliver a complete, genuinely running, end-to-end application in this environment, the entire deterministic simulation engine, hierarchical centralized team AI, RL environment, parallel PPO trainer (using Node `worker_threads`), local persistent store (`./data/`), match replay recorder, and Express REST/SSE backend are built in TypeScript so that live simulation, automated tests, evaluation, and parallel PPO training execute the **exact same `SimulationEngine`**.

## 2. Root Causes of Defective Football AI (Addressed by Design)

The 11 classic failure modes in naive 2D football AI and their architectural fixes in Master V2.0:

1. **Ball-chasing / bunching collapse** → Every player is bound to a role-specific formation anchor (`GK`, `DEF-L`, `DEF-R`, `MID`, `ST`, plus 7v7 and 11v11 slots). A centralized pressing allocator assigns **at most one primary presser** and one optional cover player; remaining teammates maintain width, depth, and passing lanes.
2. **Orbiting around ball or target** → Replaced raw constant-speed `seek` steering with a damped PD arrival controller (`src/sim/movement.ts`) that scales desired speed smoothly inside an arrival radius, applies velocity damping, snaps cleanly inside arrival tolerance, and enforces target hysteresis so targets do not thrash every tick.
3. **Approaching ball without acting** → Explicit ball interaction state machine (`LOOSE`, `APPROACHING_CONTROL`, `CONTROLLED`, `PASSING`, `SHOOTING`, `AIRBORNE`, `OUT_OF_PLAY`, `GOAL_RESTART`) with a single source of truth for `ownerId`, `possessionTeam`, `actionCooldown`, and `lastToucher`. Reaching within control range with compatible ball speed smoothly dampens the ball and establishes possession; carrier immediately evaluates the context-sensitive action priority stack.
4. **Extended player freezing / stalling** → Every temporary intent carries a timestamp/TTL watchdog. A stuck-player detector tracks rolling distance-to-target progress; if progress stalls without a valid reason (kickoff freeze, goal restart, goalkeeper holding box, already arrived), local recovery recalculates target offset, relaxes conflicting separation force, and switches movement intent without teleporting.
5. **Failure to pass, shoot, or progress** → Real `PassingIntelligence` scores distance, angle, interception risk, lane obstruction, receiver space, and forward progression. Real `ShootingIntelligence` evaluates distance, shooting angle, GK coverage offset, lane clearance, and pressure. Both invoke physical impulse executors with cooldowns and emit genuine match events.
6. **Ignoring assigned positions** → Target calculation uses `FormationAnchor + BallRelativeShift + TacticalLineShift + RoleAdjustment + SpaceAdjustment`, smoothly low-pass filtered at tactical update intervals (6 Hz / every 5 ticks) rather than thrashing at physics rate (30 Hz).
7. **No attack/defense/transition awareness** → Explicit Match Phase state machine per team (`KICKOFF`, `ATTACKING`, `DEFENDING`, `ATTACKING_TRANSITION`, `DEFENDING_TRANSITION`, `SET_PIECE`, `GOAL_RESTART`, `HALF_TIME`, `FULL_TIME`).
8. **Lack of passing width/support** → Attacking teammates actively step out of opponent shadow lanes, maintain lateral width, stagger depth between lines, and trigger forward runs when ball carrier is unpressured.
9. **Uncoordinated isolated agents** → Strictly **one centralized TeamAgent per team** computes the team phase, pressing assignment, cover assignment, defensive line height, width, and coordinated player intents using full team observation.
10. **Kickoff deadlocks** → Kickoff places Blue (left→right) and Red (right→left) strictly on their respective halves outside the center circle (except the single kickoff taker on the ball), advances the authoritative simulation clock strictly on fixed physics ticks, immediately triggers a valid kickoff pass/dribble impulse, and transitions cleanly into active play.
11. **Untrained PPO destroying gameplay** → Hierarchical separation of control:
    - **Layer A (Tactical Rules)**: Formation, roles, spacing, GK box bounds, press limits, legality. Always active.
    - **Layer B (Decision Intelligence)**: Scripted Baseline Team AI + optional bounded PPO tactical policy modulation (pressing intensity, defensive line, width, risk/shot/pass bias, progression bias, tempo). Invalid or missing PPO outputs fall back cleanly to baseline.
    - **Layer C (Movement & Physics Execution)**: Fixed 30 Hz PD steering, bounded local separation, soft dribbling, pass/shot physics, collision resolution, pitch containment.

## 3. Coordinate System & Units

- **World units**: meters (`m`).
- **Origin**: Pitch center `(0, 0)`.
- **Axes**: `+X` right (Blue attacks `+X`, Red attacks `-X`), `+Y` down (matches 2D Canvas directly — zero hidden Y-flip mismatches).
- **Pitch dimensions by mode**:
  - `5v5`: `44m × 26m`, goal width `5.2m`, player radius `0.75m`, ball radius `0.32m`.
  - `7v7`: `64m × 40m`, goal width `6.4m`, player radius `0.78m`, ball radius `0.32m`.
  - `11v11`: `105m × 68m`, goal width `7.32m`, player radius `0.80m`, ball radius `0.32m`.
- **Mirroring**: Formation anchors are defined in canonical attacking coordinates (`xNorm ∈ [-1, 1]` where `-1` is own goal line and `+1` is opponent goal line; `yNorm ∈ [-1, 1]` where `-1` is left flank when attacking right). For Red (attacking `-X`), both `x` and `y` mirror cleanly (`xWorld = -xNorm * halfW`, `yWorld = -yNorm * halfH`).
- **Timestep & Frequencies**:
  - Physics & movement: `30 Hz` (`dt = 1/30 s`).
  - Centralized tactical decisions: `6 Hz` (every 5 physics ticks) with smooth movement interpolation on every tick.
  - Rendering: decoupled `requestAnimationFrame` up to `60 FPS`, reading the latest authoritative snapshot with smooth position extrapolation.
  - Training metrics broadcast: `~1–2 Hz` over Server-Sent Events (SSE).

## 4. Target Module Map

- `src/sim/` — Shared deterministic engine (browser + Node + `worker_threads`).
- `server/ppoNetwork.ts` — Real Actor-Critic MLP with Adam optimizer, GAE, PPO clipping, entropy bonus, gradient clipping.
- `server/ppoWorker.ts` — Local parallel simulation rollout worker (`worker_threads`).
- `server/trainer.ts` — Job lifecycle (`IDLE`, `STARTING`, `RUNNING`, `PAUSING`, `PAUSED`, `STOPPING`, `COMPLETED`, `FAILED`), 1/2/4/6 worker pool, evaluation, self-play, checkpoints.
- `server/store.ts` — Atomic local file persistence (`./data/models/`, `./data/replays/`, `./data/jobs.json`).
- `server/matchManager.ts` — Authoritative live match loop, SSE snapshot streaming, replay capture.
- `server.ts` — Express server mounting Vite dev middleware in dev and serving `dist/` in production on port `3000`.
- `src/pages/` — `DashboardPage`, `MatchSimulationPage`, `TrainingLabPage`, `ModelLabPage`, `MatchReplayPage`.
