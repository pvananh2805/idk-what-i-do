import { SimulationEngine } from './engine';
import {
  clamp,
  DEFAULT_TACTICAL_MODIFIERS,
  GameMode,
  MatchConfig,
  MatchPhase,
  TacticalModifiers,
  TeamSide,
} from './types';

export type CurriculumStage = 1 | 2 | 3 | 4 | 5 | 6;

export const PPO_ACTION_DIM = 6; // [defensiveLine, width, pressingIntensity, progressionBias, shootBias, passBias]

export interface EnvStepResult {
  observation: number[];
  reward: number;
  terminated: boolean;
  truncated: boolean;
  info: {
    scoreBlue: number;
    scoreRed: number;
    ballX: number;
    ballY: number;
    goalsScored: number;
    goalsConceded: number;
    passesCompleted: number;
    shots: number;
    widthSpread: number;
    avgSeparation: number;
  };
}

const PHASE_INDEX: Record<MatchPhase, number> = {
  KICKOFF: 0,
  ATTACKING: 1,
  DEFENDING: 2,
  ATTACKING_TRANSITION: 3,
  DEFENDING_TRANSITION: 4,
  SET_PIECE: 5,
  GOAL_RESTART: 6,
  HALF_TIME: 7,
  FULL_TIME: 8,
};

/**
 * Returns fixed canonical observation size for a given game mode:
 * - Global context (14): ball(4), poss(3), score(2), time(1), phase(1), shape(3)
 * - Per player (6): x, y, vx, vy, anchorDx, anchorDy (in canonical attacking frame)
 */
export function getObservationDim(mode: GameMode): number {
  const playersPerTeam = mode === '5v5' ? 5 : mode === '7v7' ? 7 : 11;
  return 14 + playersPerTeam * 2 * 6;
}

/**
 * Builds canonical team observation normalized strictly to [-1, 1] range.
 * Team always sees itself attacking +X so a single centralized PPO policy can play either side.
 */
export function buildTeamObservation(engine: SimulationEngine, team: TeamSide): number[] {
  const dir = engine.teams[team].attackDirection;
  const hw = engine.pitch.halfWidth;
  const hh = engine.pitch.halfHeight;
  const maxPS = engine.pitch.maxPlayerSpeed;
  const maxBS = engine.pitch.ballMaxSpeed;
  const obs: number[] = [];

  // Ball state (4)
  obs.push(clamp((engine.ball.x * dir) / hw, -1, 1));
  obs.push(clamp((engine.ball.y * dir) / hh, -1, 1));
  obs.push(clamp((engine.ball.vx * dir) / maxBS, -1, 1));
  obs.push(clamp((engine.ball.vy * dir) / maxBS, -1, 1));

  // Possession flags (3)
  obs.push(engine.ball.possessionTeam === team ? 1 : 0);
  obs.push(engine.ball.possessionTeam !== null && engine.ball.possessionTeam !== team ? 1 : 0);
  obs.push(engine.ball.possessionTeam === null ? 1 : 0);

  // Score diff & match state (4)
  const ownScore = engine.score[team];
  const oppScore = engine.score[team === 'blue' ? 'red' : 'blue'];
  obs.push(clamp((ownScore - oppScore) / 5, -1, 1));
  obs.push(clamp(ownScore / 10, 0, 1));
  obs.push(clamp(engine.timeSeconds / Math.max(1, engine.config.durationSeconds), 0, 1));
  obs.push(PHASE_INDEX[engine.teams[team].phase] / 8);

  // Team shape (3)
  const tState = engine.teams[team];
  obs.push(clamp(tState.widthSpread / (hh * 2), 0, 1));
  obs.push(clamp(tState.depthSpread / (hw * 2), 0, 1));
  obs.push(clamp(tState.avgSeparation / hw, 0, 1));

  // Teammates first (ordered by slotIndex)
  const teammates = engine.players
    .filter((p) => p.team === team)
    .sort((a, b) => a.slotIndex - b.slotIndex);
  for (let i = 0; i < teammates.length; i++) {
    const p = teammates[i];
    obs.push(clamp((p.x * dir) / hw, -1, 1));
    obs.push(clamp((p.y * dir) / hh, -1, 1));
    obs.push(clamp((p.vx * dir) / maxPS, -1, 1));
    obs.push(clamp((p.vy * dir) / maxPS, -1, 1));
    obs.push(clamp(((p.anchorX - p.x) * dir) / hw, -1, 1));
    obs.push(clamp(((p.anchorY - p.y) * dir) / hh, -1, 1));
  }

  // Opponents next (ordered by slotIndex)
  const opponents = engine.players
    .filter((p) => p.team !== team)
    .sort((a, b) => a.slotIndex - b.slotIndex);
  for (let i = 0; i < opponents.length; i++) {
    const p = opponents[i];
    obs.push(clamp((p.x * dir) / hw, -1, 1));
    obs.push(clamp((p.y * dir) / hh, -1, 1));
    obs.push(clamp((p.vx * dir) / maxPS, -1, 1));
    obs.push(clamp((p.vy * dir) / maxPS, -1, 1));
    obs.push(clamp(((p.anchorX - p.x) * dir) / hw, -1, 1));
    obs.push(clamp(((p.anchorY - p.y) * dir) / hh, -1, 1));
  }

  return obs;
}

/**
 * Validates and maps a 6-float PPO policy output onto bounded TacticalModifiers.
 * Invalid/non-finite entries gracefully fall back to 0 (Scripted Baseline behavior).
 */
export function actionVectorToModifiers(action: number[] | null | undefined): TacticalModifiers {
  if (!action || action.length < PPO_ACTION_DIM) {
    return { ...DEFAULT_TACTICAL_MODIFIERS };
  }
  const safe = (idx: number) => {
    const v = action[idx];
    return typeof v === 'number' && Number.isFinite(v) ? clamp(v, -1, 1) : 0;
  };
  return {
    defensiveLine: safe(0),
    width: safe(1),
    pressingIntensity: safe(2),
    progressionBias: safe(3),
    shootBias: safe(4),
    passBias: safe(5),
  };
}

/**
 * Shared Football RL Environment wrapping the exact same SimulationEngine used in live matches.
 * Each RL step runs `decisionSkip` physics ticks (default 15 ticks = 0.5 s of match time).
 */
export class FootballRLEnv {
  public readonly engine: SimulationEngine;
  public readonly controlledTeam: TeamSide;
  public readonly stage: CurriculumStage;
  public readonly decisionSkip: number;
  public readonly obsDim: number;
  public readonly actionDim = PPO_ACTION_DIM;

  constructor(options: {
    mode?: GameMode;
    seed?: number;
    controlledTeam?: TeamSide;
    stage?: CurriculumStage;
    durationSeconds?: number;
    decisionSkip?: number;
  }) {
    const mode = options.mode ?? '5v5';
    this.controlledTeam = options.controlledTeam ?? 'blue';
    this.stage = options.stage ?? 4;
    this.decisionSkip = options.decisionSkip ?? 15;
    this.obsDim = getObservationDim(mode);

    const cfg: MatchConfig = {
      mode,
      seed: options.seed ?? 1001,
      durationSeconds: options.durationSeconds ?? 90,
      blueFormation: mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3',
      redFormation: mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3',
      blueController: this.controlledTeam === 'blue' ? 'ppo' : 'scripted',
      redController: this.controlledTeam === 'red' ? 'ppo' : 'scripted',
    };
    this.engine = new SimulationEngine(cfg, { recordReplay: false });
  }

  public reset(seed?: number): number[] {
    this.engine.reset(seed, true);
    return buildTeamObservation(this.engine, this.controlledTeam);
  }

  public step(action: number[], opponentModifiers?: TacticalModifiers | null): EnvStepResult {
    const team = this.controlledTeam;
    const opp = team === 'blue' ? 'red' : 'blue';
    const dir = this.engine.teams[team].attackDirection;

    const prevOwnGoals = this.engine.score[team];
    const prevOppGoals = this.engine.score[opp];
    const prevPasses = this.engine.stats[team].passesCompleted;
    const prevShots = this.engine.stats[team].shots;
    const prevTurnovers = this.engine.stats[team].turnovers;
    const prevInterceptions = this.engine.stats[team].passInterceptions;
    const prevBallAttX = this.engine.ball.x * dir;
    const prevCollapse = this.engine.teams[team].collapseWarnings;
    const prevStuck = this.engine.stats[team].stuckRecoveries;

    const mods = actionVectorToModifiers(action);
    this.engine.setTeamModifiers(team, mods);
    if (opponentModifiers) {
      this.engine.setTeamModifiers(opp, opponentModifiers);
    } else {
      this.engine.setTeamModifiers(opp, null);
    }

    for (let i = 0; i < this.decisionSkip; i++) {
      this.engine.step();
      if (this.engine.state === 'FULL_TIME') break;
    }

    this.engine.syncAggregateStats();

    const newOwnGoals = this.engine.score[team];
    const newOppGoals = this.engine.score[opp];
    const deltaOwnGoals = newOwnGoals - prevOwnGoals;
    const deltaOppGoals = newOppGoals - prevOppGoals;
    const deltaPasses = this.engine.stats[team].passesCompleted - prevPasses;
    const deltaShots = this.engine.stats[team].shots - prevShots;
    const deltaTurnovers = this.engine.stats[team].turnovers - prevTurnovers;
    const deltaInterceptions = this.engine.stats[team].passInterceptions - prevInterceptions;
    const newBallAttX = this.engine.ball.x * dir;
    const deltaBallProg = (newBallAttX - prevBallAttX) / this.engine.pitch.halfWidth;
    const deltaCollapse = this.engine.teams[team].collapseWarnings - prevCollapse;
    const deltaStuck = this.engine.stats[team].stuckRecoveries - prevStuck;

    // Anti-exploit shaped reward (meaningful football outcomes, not raw chasing/idle possession)
    let reward = 0;
    reward += deltaOwnGoals * 5.0;
    reward -= deltaOppGoals * 5.0;
    reward += deltaShots * 0.25;
    reward += deltaPasses * 0.14;
    reward += deltaInterceptions * 0.22;
    reward -= deltaTurnovers * 0.15;
    reward += clamp(deltaBallProg, -0.5, 0.5) * (this.stage === 1 ? 0.5 : 0.35);

    // Shape quality bonus (small, bounded so agents cannot farm standing still)
    const widthNorm = this.engine.teams[team].widthSpread / (this.engine.pitch.height || 1);
    const sepNorm = this.engine.teams[team].avgSeparation / (this.engine.pitch.halfWidth || 1);
    if (widthNorm >= 0.30 && widthNorm <= 0.85 && sepNorm >= 0.22) {
      reward += this.stage === 2 ? 0.04 : 0.015;
    }

    // Penalize positional collapse & stalls
    reward -= deltaCollapse * 0.08;
    reward -= deltaStuck * 0.05;

    const terminated = this.engine.state === 'FULL_TIME';
    const truncated = false;

    return {
      observation: buildTeamObservation(this.engine, team),
      reward,
      terminated,
      truncated,
      info: {
        scoreBlue: this.engine.score.blue,
        scoreRed: this.engine.score.red,
        ballX: this.engine.ball.x,
        ballY: this.engine.ball.y,
        goalsScored: newOwnGoals,
        goalsConceded: newOppGoals,
        passesCompleted: this.engine.stats[team].passesCompleted,
        shots: this.engine.stats[team].shots,
        widthSpread: this.engine.teams[team].widthSpread,
        avgSeparation: this.engine.teams[team].avgSeparation,
      },
    };
  }
}
