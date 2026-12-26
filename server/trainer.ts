import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { actionVectorToModifiers, CurriculumStage, getObservationDim, PPO_ACTION_DIM } from '../src/sim/env';
import { SimulationEngine } from '../src/sim/engine';
import { SeededRNG } from '../src/sim/rng';
import { buildTeamObservation } from '../src/sim/env';
import { GameMode, MatchConfig } from '../src/sim/types';
import { PPOActorCritic, SerializedPPOWeights, Transition } from './ppoNetwork';
import { LocalStore, ModelEvaluationMetrics } from './store';

export type TrainingJobStatus =
  | 'IDLE'
  | 'STARTING'
  | 'RUNNING'
  | 'PAUSING'
  | 'PAUSED'
  | 'STOPPING'
  | 'COMPLETED'
  | 'FAILED';

export type OpponentMode = 'scripted' | 'self-play';

export interface TrainingConfig {
  mode: GameMode;
  numWorkers: 1 | 2 | 4 | 6;
  totalTimesteps: number;
  stepsPerRollout: number; // steps collected per worker per rollout
  minibatchSize: number;
  ppoEpochs: number;
  learningRate: number;
  gamma: number;
  gaeLambda: number;
  clipRange: number;
  entropyCoef: number;
  valueCoef: number;
  evalFrequencyRollouts: number;
  evalMatches: number;
  checkpointFrequencyRollouts: number;
  baseSeed: number;
  opponentMode: OpponentMode;
  stage: CurriculumStage;
  resumeModelId?: string | null;
  experimentId?: string | null;
}

export interface WorkerSnapshot {
  workerId: number;
  seed: number;
  state: 'IDLE' | 'COLLECTING' | 'READY' | 'ERROR' | 'STOPPED';
  episodeCount: number;
  transitions: number;
  globalContribution: number;
  latestRolloutSteps: number;
  fps: number;
  error: string | null;
}

export interface TrainingHistoryPoint {
  rollout: number;
  totalSteps: number;
  episodeReward: number;
  avgEpisodeLength: number;
  actorLoss: number;
  criticLoss: number;
  entropy: number;
  envFps: number;
  trainFps: number;
  evalWinRate: number | null;
  goalDifference: number | null;
}

export interface TrainingSnapshot {
  jobId: string | null;
  experimentId: string | null;
  status: TrainingJobStatus;
  config: TrainingConfig;
  totalSteps: number;
  targetSteps: number;
  currentRollout: number;
  activeWorkers: number;
  completedEpisodes: number;
  envFps: number;
  trainingFps: number;
  latestReward: number;
  avgEpisodeLength: number;
  actorLoss: number;
  criticLoss: number;
  entropy: number;
  evalWinRate: number | null;
  drawRate: number | null;
  lossRate: number | null;
  goalDifference: number | null;
  goalsScored: number;
  goalsConceded: number;
  elapsedSeconds: number;
  latestCheckpointId: string | null;
  error: string | null;
  workers: WorkerSnapshot[];
  history: TrainingHistoryPoint[];
}

export const DEFAULT_TRAINING_CONFIG: TrainingConfig = {
  mode: '5v5',
  numWorkers: 2,
  totalTimesteps: 1024,
  stepsPerRollout: 64,
  minibatchSize: 32,
  ppoEpochs: 4,
  learningRate: 0.0005,
  gamma: 0.99,
  gaeLambda: 0.95,
  clipRange: 0.2,
  entropyCoef: 0.012,
  valueCoef: 0.5,
  evalFrequencyRollouts: 2,
  evalMatches: 4,
  checkpointFrequencyRollouts: 2,
  baseSeed: 4200,
  opponentMode: 'scripted',
  stage: 4,
  resumeModelId: null,
  experimentId: null,
};

interface RolloutWorkerMessage {
  type: 'rollout' | 'error';
  workerId: number;
  transitions?: Transition[];
  lastValue?: number;
  steps?: number;
  episodesCompleted?: number;
  completedRewards?: number[];
  fps?: number;
  elapsedMs?: number;
  error?: string;
}

export function runDeterministicEvaluation(
  modelWeights: SerializedPPOWeights | null,
  mode: GameMode,
  matches: number,
  seedBase: number,
  opponentName = 'Scripted Tactical Baseline',
  opponentWeights: SerializedPPOWeights | null = null,
): ModelEvaluationMetrics {
  const policy = modelWeights ? PPOActorCritic.deserialize(modelWeights) : null;
  const oppPolicy = opponentWeights ? PPOActorCritic.deserialize(opponentWeights) : null;
  const rng = new SeededRNG(seedBase);

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let goalsScored = 0;
  let goalsConceded = 0;
  let passAttemptedSum = 0;
  let passCompletedSum = 0;

  for (let m = 0; m < matches; m++) {
    const cfg: MatchConfig = {
      mode,
      seed: seedBase + m * 17,
      durationSeconds: mode === '5v5' ? 120 : mode === '7v7' ? 150 : 180,
      blueFormation: mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3',
      redFormation: mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3',
      blueController: policy ? 'ppo' : 'scripted',
      redController: oppPolicy ? 'ppo' : 'scripted',
    };
    const eng = new SimulationEngine(cfg, { recordReplay: false });
    eng.start();

    let ticks = 0;
    while (eng.state !== 'FULL_TIME' && ticks < 10000) {
      if (ticks % 15 === 0) {
        if (policy) {
          const obs = buildTeamObservation(eng, 'blue');
          const { action } = policy.selectAction(obs, rng, true);
          eng.setTeamModifiers('blue', actionVectorToModifiers(action));
        }
        if (oppPolicy) {
          const obsOpp = buildTeamObservation(eng, 'red');
          const { action } = oppPolicy.selectAction(obsOpp, rng, true);
          eng.setTeamModifiers('red', actionVectorToModifiers(action));
        }
      }
      eng.step();
      ticks++;
    }

    eng.syncAggregateStats();
    const gb = eng.score.blue;
    const gr = eng.score.red;
    goalsScored += gb;
    goalsConceded += gr;
    passAttemptedSum += eng.stats.blue.passesAttempted;
    passCompletedSum += eng.stats.blue.passesCompleted;

    if (gb > gr) wins++;
    else if (gb === gr) draws++;
    else losses++;
  }

  const total = Math.max(1, matches);
  return {
    evaluatedAt: new Date().toISOString(),
    opponent: opponentName,
    matches,
    wins,
    draws,
    losses,
    winRate: (wins / total) * 100,
    drawRate: (draws / total) * 100,
    lossRate: (losses / total) * 100,
    goalsScored,
    goalsConceded,
    goalDifference: goalsScored - goalsConceded,
    avgPassCompletionPct: passAttemptedSum > 0 ? (passCompletedSum / passAttemptedSum) * 100 : 0,
  };
}

/**
 * Central Parallel PPO Trainer & Job Lifecycle Manager.
 * Owns the single mutable Actor-Critic model, optimizer, global step counter,
 * worker_threads pool (1, 2, 4, or 6 workers), checkpoints, and SSE notifications.
 */
export class ParallelPPOTrainer {
  private readonly store: LocalStore;
  private onSnapshot?: (snap: TrainingSnapshot) => void;

  private status: TrainingJobStatus = 'IDLE';
  private jobId: string | null = null;
  private config: TrainingConfig = { ...DEFAULT_TRAINING_CONFIG };
  private policy: PPOActorCritic | null = null;
  private workers: Worker[] = [];
  private workerStates: WorkerSnapshot[] = [];

  private totalSteps = 0;
  private currentRollout = 0;
  private completedEpisodes = 0;
  private envFps = 0;
  private trainingFps = 0;
  private latestReward = 0;
  private avgEpisodeLength = 0;
  private actorLoss = 0;
  private criticLoss = 0;
  private entropy = 0;
  private evalWinRate: number | null = null;
  private drawRate: number | null = null;
  private lossRate: number | null = null;
  private goalDifference: number | null = null;
  private goalsScored = 0;
  private goalsConceded = 0;
  private startedAtMs = 0;
  private startedAtIso = '';
  private latestCheckpointId: string | null = null;
  private error: string | null = null;
  private history: TrainingHistoryPoint[] = [];

  private pauseRequested = false;
  private stopRequested = false;
  private loopRunning = false;
  private rng = new SeededRNG(4200);
  private lastOpponentWeights: SerializedPPOWeights | null = null;

  constructor(store: LocalStore, onSnapshot?: (snap: TrainingSnapshot) => void) {
    this.store = store;
    this.onSnapshot = onSnapshot;
  }

  public getSnapshot(): TrainingSnapshot {
    const activeCount = this.workerStates.filter((w) => w.state === 'COLLECTING' || w.state === 'READY').length;
    const elapsedSeconds = this.startedAtMs > 0 && this.status !== 'IDLE' ? (Date.now() - this.startedAtMs) / 1000 : 0;
    return {
      jobId: this.jobId,
      experimentId: this.config.experimentId ?? null,
      status: this.status,
      config: { ...this.config },
      totalSteps: this.totalSteps,
      targetSteps: this.config.totalTimesteps,
      currentRollout: this.currentRollout,
      activeWorkers: activeCount,
      completedEpisodes: this.completedEpisodes,
      envFps: Number(this.envFps.toFixed(1)),
      trainingFps: Number(this.trainingFps.toFixed(1)),
      latestReward: Number(this.latestReward.toFixed(3)),
      avgEpisodeLength: Number(this.avgEpisodeLength.toFixed(1)),
      actorLoss: Number(this.actorLoss.toFixed(4)),
      criticLoss: Number(this.criticLoss.toFixed(4)),
      entropy: Number(this.entropy.toFixed(4)),
      evalWinRate: this.evalWinRate !== null ? Number(this.evalWinRate.toFixed(1)) : null,
      drawRate: this.drawRate !== null ? Number(this.drawRate.toFixed(1)) : null,
      lossRate: this.lossRate !== null ? Number(this.lossRate.toFixed(1)) : null,
      goalDifference: this.goalDifference,
      goalsScored: this.goalsScored,
      goalsConceded: this.goalsConceded,
      elapsedSeconds: Number(elapsedSeconds.toFixed(1)),
      latestCheckpointId: this.latestCheckpointId,
      error: this.error,
      workers: this.workerStates.map((w) => ({ ...w })),
      history: this.history.slice(-120),
    };
  }

  private broadcast(): void {
    if (this.onSnapshot) {
      this.onSnapshot(this.getSnapshot());
    }
  }

  private spawnWorker(workerId: number): Worker {
    const workerFile = path.resolve(process.cwd(), 'server', 'ppoWorker.ts');
    const tsxPath = pathToFileURL(path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
    const worker = new Worker(workerFile, {
      execArgv: ['--import', tsxPath],
      workerData: {
        workerId,
        seed: this.config.baseSeed + workerId * 1009,
        mode: this.config.mode,
        stage: this.config.stage,
      },
    });
    return worker;
  }

  private async shutdownWorkers(): Promise<void> {
    const active = this.workers.splice(0, this.workers.length);
    await Promise.all(
      active.map(
        (w) =>
          new Promise<void>((resolve) => {
            const timeout = setTimeout(() => {
              void w.terminate().finally(() => resolve());
            }, 600);
            w.once('exit', () => {
              clearTimeout(timeout);
              resolve();
            });
            try {
              w.postMessage({ type: 'shutdown' });
            } catch {
              clearTimeout(timeout);
              void w.terminate().finally(() => resolve());
            }
          }),
      ),
    );
    this.workerStates.forEach((ws) => {
      if (ws.state !== 'ERROR') ws.state = 'STOPPED';
    });
  }

  public async start(rawConfig?: Partial<TrainingConfig>): Promise<TrainingSnapshot> {
    if (this.loopRunning || this.status === 'RUNNING' || this.status === 'STARTING') {
      throw new Error('A training job is already active.');
    }

    const validWorkers: Array<1 | 2 | 4 | 6> = [1, 2, 4, 6];
    const reqWorkers = rawConfig?.numWorkers ?? DEFAULT_TRAINING_CONFIG.numWorkers;
    const numWorkers = validWorkers.includes(reqWorkers as 1 | 2 | 4 | 6) ? (reqWorkers as 1 | 2 | 4 | 6) : 2;

    this.config = {
      ...DEFAULT_TRAINING_CONFIG,
      ...rawConfig,
      numWorkers,
      totalTimesteps: Math.max(128, Math.min(200000, Math.round(rawConfig?.totalTimesteps ?? DEFAULT_TRAINING_CONFIG.totalTimesteps))),
      stepsPerRollout: Math.max(16, Math.min(512, Math.round(rawConfig?.stepsPerRollout ?? DEFAULT_TRAINING_CONFIG.stepsPerRollout))),
      minibatchSize: Math.max(8, Math.min(256, Math.round(rawConfig?.minibatchSize ?? DEFAULT_TRAINING_CONFIG.minibatchSize))),
      ppoEpochs: Math.max(1, Math.min(12, Math.round(rawConfig?.ppoEpochs ?? DEFAULT_TRAINING_CONFIG.ppoEpochs))),
      learningRate: Math.max(0.00005, Math.min(0.01, rawConfig?.learningRate ?? DEFAULT_TRAINING_CONFIG.learningRate)),
      gamma: Math.max(0.8, Math.min(0.999, rawConfig?.gamma ?? DEFAULT_TRAINING_CONFIG.gamma)),
      gaeLambda: Math.max(0.5, Math.min(0.999, rawConfig?.gaeLambda ?? DEFAULT_TRAINING_CONFIG.gaeLambda)),
      clipRange: Math.max(0.05, Math.min(0.5, rawConfig?.clipRange ?? DEFAULT_TRAINING_CONFIG.clipRange)),
      entropyCoef: Math.max(0, Math.min(0.2, rawConfig?.entropyCoef ?? DEFAULT_TRAINING_CONFIG.entropyCoef)),
      valueCoef: Math.max(0.1, Math.min(2.0, rawConfig?.valueCoef ?? DEFAULT_TRAINING_CONFIG.valueCoef)),
      evalFrequencyRollouts: Math.max(1, Math.min(50, Math.round(rawConfig?.evalFrequencyRollouts ?? DEFAULT_TRAINING_CONFIG.evalFrequencyRollouts))),
      evalMatches: Math.max(2, Math.min(20, Math.round(rawConfig?.evalMatches ?? DEFAULT_TRAINING_CONFIG.evalMatches))),
      checkpointFrequencyRollouts: Math.max(1, Math.min(50, Math.round(rawConfig?.checkpointFrequencyRollouts ?? DEFAULT_TRAINING_CONFIG.checkpointFrequencyRollouts))),
      stage: Math.max(1, Math.min(6, Math.round(rawConfig?.stage ?? DEFAULT_TRAINING_CONFIG.stage))) as CurriculumStage,
      experimentId: rawConfig?.experimentId ?? null,
    };

    this.status = 'STARTING';
    this.jobId = `job-${Date.now()}`;
    this.startedAtIso = new Date().toISOString();
    this.error = null;
    this.pauseRequested = false;
    this.stopRequested = false;
    this.totalSteps = 0;
    this.currentRollout = 0;
    this.completedEpisodes = 0;
    this.envFps = 0;
    this.trainingFps = 0;
    this.latestReward = 0;
    this.avgEpisodeLength = 0;
    this.actorLoss = 0;
    this.criticLoss = 0;
    this.entropy = 0;
    this.evalWinRate = null;
    this.drawRate = null;
    this.lossRate = null;
    this.goalDifference = null;
    this.goalsScored = 0;
    this.goalsConceded = 0;
    this.latestCheckpointId = null;
    this.history = [];
    this.lastOpponentWeights = null;
    this.rng = new SeededRNG(this.config.baseSeed);

    const obsDim = getObservationDim(this.config.mode);

    // Resume checkpoint if requested
    if (this.config.resumeModelId) {
      const weights = this.store.getModelWeights(this.config.resumeModelId);
      if (weights && weights.obsDim === obsDim && weights.actionDim === PPO_ACTION_DIM) {
        this.policy = PPOActorCritic.deserialize(weights);
        const rec = this.store.getModel(this.config.resumeModelId);
        if (rec) this.totalSteps = rec.totalSteps;
      } else {
        this.policy = new PPOActorCritic(obsDim, 64, PPO_ACTION_DIM, this.config.baseSeed);
      }
    } else {
      this.policy = new PPOActorCritic(obsDim, 64, PPO_ACTION_DIM, this.config.baseSeed);
    }

    this.workerStates = Array.from({ length: this.config.numWorkers }, (_, i) => ({
      workerId: i + 1,
      seed: this.config.baseSeed + (i + 1) * 1009,
      state: 'READY',
      episodeCount: 0,
      transitions: 0,
      globalContribution: 0,
      latestRolloutSteps: 0,
      fps: 0,
      error: null,
    }));

    this.broadcast();

    try {
      await this.shutdownWorkers();
      this.workers = [];
      for (let i = 0; i < this.config.numWorkers; i++) {
        const w = this.spawnWorker(i + 1);
        this.workers.push(w);
        this.workerStates[i].state = 'READY';
      }
    } catch (err) {
      this.status = 'FAILED';
      this.error = `Worker spawn failed: ${err instanceof Error ? err.message : String(err)}`;
      this.broadcast();
      return this.getSnapshot();
    }

    this.startedAtMs = Date.now();
    this.status = 'RUNNING';
    this.broadcast();

    void this.runTrainingLoop();
    return this.getSnapshot();
  }

  public pause(): TrainingSnapshot {
    if (this.status === 'RUNNING') {
      this.pauseRequested = true;
      this.status = 'PAUSING';
      this.broadcast();
    }
    return this.getSnapshot();
  }

  public resume(): TrainingSnapshot {
    if (this.status === 'PAUSED') {
      this.pauseRequested = false;
      this.status = 'RUNNING';
      this.broadcast();
    }
    return this.getSnapshot();
  }

  public async stop(): Promise<TrainingSnapshot> {
    if (this.status === 'RUNNING' || this.status === 'PAUSED' || this.status === 'PAUSING' || this.status === 'STARTING') {
      this.stopRequested = true;
      this.pauseRequested = false;
      this.status = 'STOPPING';
      this.broadcast();
    }
    return this.getSnapshot();
  }

  public saveCheckpointNow(label?: string): string | null {
    if (!this.policy) return null;
    const id = `ppo-${this.config.mode}-${this.totalSteps}s-${Date.now().toString().slice(-4)}`;
    const evalMetrics =
      this.evalWinRate !== null
        ? {
            evaluatedAt: new Date().toISOString(),
            opponent: this.config.opponentMode === 'self-play' ? 'Self-Play Snapshot' : 'Scripted Tactical Baseline',
            matches: this.config.evalMatches,
            wins: Math.round((this.evalWinRate / 100) * this.config.evalMatches),
            draws: Math.round(((this.drawRate ?? 0) / 100) * this.config.evalMatches),
            losses: Math.round(((this.lossRate ?? 0) / 100) * this.config.evalMatches),
            winRate: this.evalWinRate,
            drawRate: this.drawRate ?? 0,
            lossRate: this.lossRate ?? 0,
            goalsScored: this.goalsScored,
            goalsConceded: this.goalsConceded,
            goalDifference: this.goalDifference ?? 0,
            avgPassCompletionPct: 0,
          }
        : null;

    this.store.saveCheckpoint({
      id,
      name: label ?? `PPO ${this.config.mode} (${this.totalSteps.toLocaleString()} steps)`,
      mode: this.config.mode,
      totalSteps: this.totalSteps,
      stage: this.config.stage,
      weights: this.policy.serialize(),
      latestEval: evalMetrics,
      runId: this.jobId,
      numWorkers: this.config.numWorkers,
      trainingConfig: { ...this.config },
    });
    this.latestCheckpointId = id;
    this.broadcast();
    return id;
  }

  private collectFromWorker(
    worker: Worker,
    workerIdx: number,
    weights: SerializedPPOWeights,
  ): Promise<RolloutWorkerMessage> {
    this.workerStates[workerIdx].state = 'COLLECTING';
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        worker.removeListener('message', onMsg);
        this.workerStates[workerIdx].state = 'ERROR';
        this.workerStates[workerIdx].error = 'Rollout timed out';
        resolve({ type: 'error', workerId: workerIdx + 1, error: 'Rollout timed out' });
      }, 25000);

      const onMsg = (msg: RolloutWorkerMessage) => {
        if (msg.workerId !== workerIdx + 1) return;
        clearTimeout(timeout);
        worker.removeListener('message', onMsg);
        if (msg.type === 'error') {
          this.workerStates[workerIdx].state = 'ERROR';
          this.workerStates[workerIdx].error = msg.error ?? 'Unknown worker error';
        } else {
          this.workerStates[workerIdx].state = 'READY';
          this.workerStates[workerIdx].episodeCount = msg.episodesCompleted ?? 0;
          this.workerStates[workerIdx].latestRolloutSteps = msg.steps ?? 0;
          this.workerStates[workerIdx].globalContribution += msg.steps ?? 0;
          this.workerStates[workerIdx].transitions = this.workerStates[workerIdx].globalContribution;
          this.workerStates[workerIdx].fps = Number((msg.fps ?? 0).toFixed(1));
          this.workerStates[workerIdx].error = null;
        }
        resolve(msg);
      };

      worker.on('message', onMsg);
      worker.postMessage({
        type: 'collect',
        steps: this.config.stepsPerRollout,
        weights,
        opponentWeights: this.config.opponentMode === 'self-play' ? this.lastOpponentWeights : null,
        deterministic: false,
        episodeDurationSeconds: 90,
      });
    });
  }

  private async runTrainingLoop(): Promise<void> {
    this.loopRunning = true;
    try {
      while (!this.stopRequested && this.totalSteps < this.config.totalTimesteps) {
        if (this.pauseRequested) {
          this.status = 'PAUSED';
          this.broadcast();
          await new Promise((r) => setTimeout(r, 200));
          continue;
        }

        if (!this.policy) break;

        const cycleStartMs = Date.now();
        const currentWeights = this.policy.cloneWeights();
        this.broadcast();

        // Collect parallel rollouts from all workers
        const results = await Promise.all(
          this.workers.map((w, idx) => this.collectFromWorker(w, idx, currentWeights)),
        );

        if (this.stopRequested) break;

        // Aggregate real transitions strictly from healthy workers
        const allAdvantages: number[] = [];
        const allReturns: number[] = [];
        const allTransitions: Transition[] = [];
        let stepsThisRollout = 0;
        let fpsSum = 0;
        let healthyCount = 0;
        const rewardBatch: number[] = [];

        for (const res of results) {
          if (res.type === 'rollout' && res.transitions && res.transitions.length > 0) {
            const { advantages, returns } = PPOActorCritic.computeGAE(
              res.transitions,
              res.lastValue ?? 0,
              this.config.gamma,
              this.config.gaeLambda,
            );
            allTransitions.push(...res.transitions);
            allAdvantages.push(...advantages);
            allReturns.push(...returns);
            stepsThisRollout += res.steps ?? 0;
            fpsSum += res.fps ?? 0;
            healthyCount++;
            if (res.completedRewards) rewardBatch.push(...res.completedRewards);
          }
        }

        if (healthyCount === 0 || allTransitions.length === 0) {
          throw new Error('All rollout workers failed or returned zero transitions.');
        }

        // Perform central PPO Actor-Critic update on main thread
        const upd = this.policy.updatePPO(allTransitions, allAdvantages, allReturns, {
          epochs: this.config.ppoEpochs,
          minibatchSize: this.config.minibatchSize,
          learningRate: this.config.learningRate,
          clipRange: this.config.clipRange,
          entropyCoef: this.config.entropyCoef,
          valueCoef: this.config.valueCoef,
          maxGradNorm: 0.5,
          rng: this.rng,
        });

        this.currentRollout++;
        this.totalSteps += stepsThisRollout;
        this.completedEpisodes = this.workerStates.reduce((s, w) => s + w.episodeCount, 0);
        this.avgEpisodeLength = this.completedEpisodes > 0
          ? this.totalSteps / this.completedEpisodes
          : stepsThisRollout / Math.max(1, healthyCount);
        this.actorLoss = upd.actorLoss;
        this.criticLoss = upd.criticLoss;
        this.entropy = upd.entropy;
        this.envFps = fpsSum;

        if (rewardBatch.length > 0) {
          this.latestReward = rewardBatch.reduce((s, v) => s + v, 0) / rewardBatch.length;
        } else {
          // Mean transition reward scaled cleanly when no full episode closed yet
          const meanStepR = allTransitions.reduce((s, t) => s + t.reward, 0) / allTransitions.length;
          this.latestReward = meanStepR * 100;
        }

        const cycleSec = Math.max(0.001, (Date.now() - cycleStartMs) / 1000);
        this.trainingFps = stepsThisRollout / cycleSec;

        // Periodic genuine deterministic evaluation vs Scripted Baseline
        let evalWinThisRollout: number | null = null;
        let evalGdThisRollout: number | null = null;
        if (this.currentRollout % this.config.evalFrequencyRollouts === 0) {
          const evalRes = runDeterministicEvaluation(
            this.policy.serialize(),
            this.config.mode,
            this.config.evalMatches,
            this.config.baseSeed + this.currentRollout * 101,
            'Scripted Tactical Baseline',
          );
          this.evalWinRate = evalRes.winRate;
          this.drawRate = evalRes.drawRate;
          this.lossRate = evalRes.lossRate;
          this.goalDifference = evalRes.goalDifference;
          this.goalsScored = evalRes.goalsScored;
          this.goalsConceded = evalRes.goalsConceded;
          evalWinThisRollout = evalRes.winRate;
          evalGdThisRollout = evalRes.goalDifference;

          if (this.config.opponentMode === 'self-play') {
            this.lastOpponentWeights = this.policy.cloneWeights();
          }
        }

        // Periodic real checkpoint save
        if (this.currentRollout % this.config.checkpointFrequencyRollouts === 0) {
          this.saveCheckpointNow();
        }

        this.history.push({
          rollout: this.currentRollout,
          totalSteps: this.totalSteps,
          episodeReward: Number(this.latestReward.toFixed(3)),
          avgEpisodeLength: Number(this.avgEpisodeLength.toFixed(1)),
          actorLoss: Number(this.actorLoss.toFixed(4)),
          criticLoss: Number(this.criticLoss.toFixed(4)),
          entropy: Number(this.entropy.toFixed(4)),
          envFps: Number(this.envFps.toFixed(1)),
          trainFps: Number(this.trainingFps.toFixed(1)),
          evalWinRate: evalWinThisRollout !== null ? Number(evalWinThisRollout.toFixed(1)) : null,
          goalDifference: evalGdThisRollout,
        });

        this.broadcast();
        // Yield briefly to Express event loop so HTTP/SSE stays silky smooth
        await new Promise((r) => setTimeout(r, 15));
      }

      const elapsedSeconds = this.startedAtMs > 0 ? Number(((Date.now() - this.startedAtMs) / 1000).toFixed(1)) : 0;
      const avgEnvFps = this.history.length > 0
        ? Number((this.history.reduce((s, h) => s + h.envFps, 0) / this.history.length).toFixed(1))
        : Number(this.envFps.toFixed(1));
      const avgTrainFps = this.history.length > 0
        ? Number((this.history.reduce((s, h) => s + h.trainFps, 0) / this.history.length).toFixed(1))
        : Number(this.trainingFps.toFixed(1));

      if (this.policy && !this.stopRequested) {
        // Save final checkpoint & evaluate once
        const finalEval = runDeterministicEvaluation(
          this.policy.serialize(),
          this.config.mode,
          this.config.evalMatches,
          this.config.baseSeed + 9999,
          'Scripted Tactical Baseline',
        );
        this.evalWinRate = finalEval.winRate;
        this.drawRate = finalEval.drawRate;
        this.lossRate = finalEval.lossRate;
        this.goalDifference = finalEval.goalDifference;
        this.goalsScored = finalEval.goalsScored;
        this.goalsConceded = finalEval.goalsConceded;
        this.saveCheckpointNow(`PPO ${this.config.mode} Final (${this.totalSteps.toLocaleString()} steps)`);
        this.status = 'COMPLETED';

        if (this.jobId) {
          this.store.recordTrainingRun({
            id: this.jobId,
            createdAt: this.startedAtIso || new Date().toISOString(),
            finishedAt: new Date().toISOString(),
            status: 'COMPLETED',
            mode: this.config.mode,
            stage: this.config.stage,
            numWorkers: this.config.numWorkers,
            totalSteps: this.totalSteps,
            targetSteps: this.config.totalTimesteps,
            completedEpisodes: this.completedEpisodes,
            elapsedSeconds,
            avgEnvFps,
            avgTrainFps,
            finalReward: Number(this.latestReward.toFixed(3)),
            finalActorLoss: Number(this.actorLoss.toFixed(4)),
            finalCriticLoss: Number(this.criticLoss.toFixed(4)),
            finalEntropy: Number(this.entropy.toFixed(4)),
            evalWinRate: Number(finalEval.winRate.toFixed(1)),
            goalDifference: finalEval.goalDifference,
            latestCheckpointId: this.latestCheckpointId,
            experimentId: this.config.experimentId ?? null,
            config: { ...this.config },
          });
        }

        if (this.config.experimentId) {
          const exp = this.store.getExperiment(this.config.experimentId);
          if (exp) {
            this.store.saveExperiment({
              ...exp,
              status: 'completed',
              modelId: this.latestCheckpointId,
              runId: this.jobId,
              evalMetrics: finalEval,
              runSummary: {
                totalSteps: this.totalSteps,
                elapsedSeconds,
                avgEnvFps,
                finalReward: Number(this.latestReward.toFixed(3)),
                finalActorLoss: Number(this.actorLoss.toFixed(4)),
                finalCriticLoss: Number(this.criticLoss.toFixed(4)),
                finalEntropy: Number(this.entropy.toFixed(4)),
              },
            });
          }
        }
      } else {
        if (this.jobId && this.totalSteps > 0) {
          this.store.recordTrainingRun({
            id: this.jobId,
            createdAt: this.startedAtIso || new Date().toISOString(),
            finishedAt: new Date().toISOString(),
            status: 'STOPPED',
            mode: this.config.mode,
            stage: this.config.stage,
            numWorkers: this.config.numWorkers,
            totalSteps: this.totalSteps,
            targetSteps: this.config.totalTimesteps,
            completedEpisodes: this.completedEpisodes,
            elapsedSeconds,
            avgEnvFps,
            avgTrainFps,
            finalReward: Number(this.latestReward.toFixed(3)),
            finalActorLoss: Number(this.actorLoss.toFixed(4)),
            finalCriticLoss: Number(this.criticLoss.toFixed(4)),
            finalEntropy: Number(this.entropy.toFixed(4)),
            evalWinRate: this.evalWinRate,
            goalDifference: this.goalDifference,
            latestCheckpointId: this.latestCheckpointId,
            experimentId: this.config.experimentId ?? null,
            config: { ...this.config },
          });
        }
        if (this.config.experimentId) {
          const exp = this.store.getExperiment(this.config.experimentId);
          if (exp && exp.status === 'running') {
            this.store.saveExperiment({ ...exp, status: 'draft' });
          }
        }
        this.status = 'IDLE';
      }
    } catch (err) {
      this.status = 'FAILED';
      this.error = err instanceof Error ? err.message : String(err);
      if (this.jobId) {
        this.store.recordTrainingRun({
          id: this.jobId,
          createdAt: this.startedAtIso || new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          status: 'FAILED',
          mode: this.config.mode,
          stage: this.config.stage,
          numWorkers: this.config.numWorkers,
          totalSteps: this.totalSteps,
          targetSteps: this.config.totalTimesteps,
          completedEpisodes: this.completedEpisodes,
          elapsedSeconds: this.startedAtMs > 0 ? Number(((Date.now() - this.startedAtMs) / 1000).toFixed(1)) : 0,
          avgEnvFps: Number(this.envFps.toFixed(1)),
          avgTrainFps: Number(this.trainingFps.toFixed(1)),
          finalReward: Number(this.latestReward.toFixed(3)),
          finalActorLoss: Number(this.actorLoss.toFixed(4)),
          finalCriticLoss: Number(this.criticLoss.toFixed(4)),
          finalEntropy: Number(this.entropy.toFixed(4)),
          evalWinRate: this.evalWinRate,
          goalDifference: this.goalDifference,
          latestCheckpointId: this.latestCheckpointId,
          experimentId: this.config.experimentId ?? null,
          config: { ...this.config },
          error: this.error,
        });
      }
      if (this.config.experimentId) {
        const exp = this.store.getExperiment(this.config.experimentId);
        if (exp) this.store.saveExperiment({ ...exp, status: 'failed' });
      }
    } finally {
      await this.shutdownWorkers();
      this.loopRunning = false;
      this.broadcast();
    }
  }
}
