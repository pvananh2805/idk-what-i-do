import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_MATCH_RULES,
  DEFAULT_TACTICAL_MODIFIERS,
  PHYSICS_HZ,
  TACTICAL_DECISION_INTERVAL,
  type FormationId,
  type GameMode,
  type MatchRulesConfig,
  type SavedReplay,
  type TacticalModifiers,
} from '../src/sim/types';
import { SerializedPPOWeights } from './ppoNetwork';

export interface ModelEvaluationMetrics {
  evaluatedAt: string;
  opponent: string;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  drawRate: number;
  lossRate: number;
  goalsScored: number;
  goalsConceded: number;
  goalDifference: number;
  avgPassCompletionPct: number;
}

export type ModelStatus = 'trained' | 'evaluated' | 'candidate' | 'champion' | 'archived';

export interface ModelRecord {
  id: string;
  name: string;
  displayLabel?: string;
  mode: GameMode;
  architecture: string;
  totalSteps: number;
  createdAt: string;
  sizeBytes: number;
  stage: number;
  isBaseline: boolean;
  status?: ModelStatus;
  runId?: string | null;
  version?: number;
  numWorkers?: number;
  trainingConfig?: Record<string, unknown> | null;
  latestEval: ModelEvaluationMetrics | null;
  evalHistory: ModelEvaluationMetrics[];
}

export interface TrainingRunRecord {
  id: string;
  createdAt: string;
  finishedAt: string;
  status: 'COMPLETED' | 'STOPPED' | 'FAILED';
  mode: GameMode;
  stage: number;
  numWorkers: number;
  totalSteps: number;
  targetSteps: number;
  completedEpisodes: number;
  elapsedSeconds: number;
  avgEnvFps: number;
  avgTrainFps: number;
  finalReward: number;
  finalActorLoss: number;
  finalCriticLoss: number;
  finalEntropy: number;
  evalWinRate: number | null;
  goalDifference: number | null;
  latestCheckpointId: string | null;
  experimentId?: string | null;
  config: Record<string, unknown>;
  error?: string | null;
}

export type ExperimentStatus = 'draft' | 'queued' | 'running' | 'completed' | 'failed';

export interface ExperimentRecord {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  status: ExperimentStatus;
  config: {
    mode: GameMode;
    numWorkers: 1 | 2 | 4 | 6;
    totalTimesteps: number;
    stepsPerRollout: number;
    minibatchSize: number;
    ppoEpochs: number;
    learningRate: number;
    gamma: number;
    gaeLambda: number;
    clipRange: number;
    entropyCoef: number;
    evalFrequencyRollouts: number;
    evalMatches: number;
    checkpointFrequencyRollouts: number;
    baseSeed: number;
    opponentMode: 'scripted' | 'self-play';
    stage: 1 | 2 | 3 | 4 | 5 | 6;
  };
  modelId: string | null;
  runId: string | null;
  evalMetrics: ModelEvaluationMetrics | null;
  runSummary: {
    totalSteps: number;
    elapsedSeconds: number;
    avgEnvFps: number;
    finalReward: number;
    finalActorLoss: number;
    finalCriticLoss: number;
    finalEntropy: number;
  } | null;
  notes: string;
}

export interface LabSettings {
  defaultMode: GameMode;
  defaultDurationSeconds: number;
  defaultWorkers: 1 | 2 | 4 | 6;
  defaultBaseSeed: number;
  physicsHz: number;
  tacticalHz: number;
  autoSaveReplays: boolean;
  /** Watch duration in real minutes mapped to official law clock (40m / 60m / 90m) */
  watchDurationMinutes5v5?: number;
  watchDurationMinutes7v7?: number;
  watchDurationMinutes11v11?: number;
  language?: 'en' | 'vi';
}

export const DEFAULT_LAB_SETTINGS: LabSettings = {
  defaultMode: '5v5',
  defaultDurationSeconds: 180,
  defaultWorkers: 2,
  defaultBaseSeed: 4200,
  physicsHz: PHYSICS_HZ,
  tacticalHz: Math.round(PHYSICS_HZ / TACTICAL_DECISION_INTERVAL),
  autoSaveReplays: false,
  watchDurationMinutes5v5: 3,
  watchDurationMinutes7v7: 5,
  watchDurationMinutes11v11: 10,
  language: 'en',
};

export interface ReplaySummary {
  id: string;
  createdAt: string;
  mode: GameMode;
  seed: number;
  blueController: string;
  redController: string;
  blueModelId: string | null;
  redModelId: string | null;
  blueFormation: string;
  redFormation: string;
  blueTacticalPreset?: string;
  redTacticalPreset?: string;
  durationSeconds: number;
  finalScore: { blue: number; red: number };
  frameCount: number;
  eventCount: number;
  passCount?: number;
  decisionCount?: number;
  sizeBytes: number;
}

export interface OptionPresetRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  isBuiltin?: boolean;
  mode: GameMode;
  durationSeconds: number;
  seed?: number;
  blueFormation: FormationId;
  redFormation: FormationId;
  blueTacticalPreset: string;
  redTacticalPreset: string;
  blueModifiers?: Partial<TacticalModifiers>;
  redModifiers?: Partial<TacticalModifiers>;
  rules: Partial<MatchRulesConfig>;
  overlays: Record<string, unknown>;
  roleNotation?: {
    mode: 'en' | 'vn' | 'custom';
    customMap?: Record<string, string>;
    playerOverrides?: Record<string, string>;
  };
  language?: 'en' | 'vi';
}

export interface StorageSummary {
  dataRoot: string;
  modelsCount: number;
  modelsBytes: number;
  replaysCount: number;
  replaysBytes: number;
  trainingRunsCount: number;
  trainingRunsBytes: number;
  experimentsCount: number;
  experimentsBytes: number;
  totalBytes: number;
}

const DATA_ROOT = path.resolve(process.cwd(), 'data');
const MODELS_DIR = path.join(DATA_ROOT, 'models');
const REPLAYS_DIR = path.join(DATA_ROOT, 'replays');
const REGISTRY_FILE = path.join(DATA_ROOT, 'models_registry.json');
const TRAINING_RUNS_FILE = path.join(DATA_ROOT, 'training_runs.json');
const EXPERIMENTS_FILE = path.join(DATA_ROOT, 'experiments.json');
const SETTINGS_FILE = path.join(DATA_ROOT, 'settings.json');
const PRESETS_FILE = path.join(DATA_ROOT, 'presets.json');

const BUILTIN_OPTION_PRESETS: OptionPresetRecord[] = [
  {
    id: 'builtin-tikitaka-7v7-vn',
    name: 'Tiki-Taka 7v7 (Kí hiệu VN)',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isBuiltin: true,
    mode: '7v7',
    durationSeconds: 300,
    blueFormation: '1-2-3-1',
    redFormation: '1-3-2-1',
    blueTacticalPreset: 'possession',
    redTacticalPreset: 'high_press',
    blueModifiers: { ...DEFAULT_TACTICAL_MODIFIERS, passBias: 0.65, width: 0.45, pressingIntensity: 0.35 },
    redModifiers: { ...DEFAULT_TACTICAL_MODIFIERS, pressingIntensity: 0.6, defensiveLine: 0.45 },
    rules: {
      ...DEFAULT_MATCH_RULES,
      enableTikiTaka: true,
      enableOneTwo: true,
      enableHighPressTrap: true,
      enableCutInside: true,
      enableOffsideTrap: false,
      enableEarlyCrosses: false,
      enableDirectLongBalls: false,
    },
    overlays: {
      jerseyNumbers: true,
      circleDisplayMode: 'symbol',
      lineLinks: true,
      playerRoles: true,
      targetPositions: true,
      passingLanes: true,
      pressingAssignments: true,
      ballTrajectory: true,
      tacticalPhase: true,
      ballPossession: true,
      stuckWarnings: true,
      staminaBars: true,
      formationAnchors: false,
      velocityVectors: false,
      movementIntentions: false,
    },
    roleNotation: { mode: 'vn' },
    language: 'vi',
  },
  {
    id: 'builtin-counter-11v11',
    name: 'Counter Blitz 11v11 (Offside Trap)',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isBuiltin: true,
    mode: '11v11',
    durationSeconds: 600,
    blueFormation: '4-3-3',
    redFormation: '4-2-3-1',
    blueTacticalPreset: 'counter_attack',
    redTacticalPreset: 'direct_play',
    blueModifiers: { ...DEFAULT_TACTICAL_MODIFIERS, progressionBias: 0.7, defensiveLine: 0.5, width: 0.55 },
    redModifiers: { ...DEFAULT_TACTICAL_MODIFIERS, progressionBias: 0.55, shootBias: 0.25 },
    rules: {
      ...DEFAULT_MATCH_RULES,
      enableOffsideTrap: true,
      enableDirectLongBalls: true,
      enableEarlyCrosses: true,
      enableOneTwo: true,
      enableHighPressTrap: true,
      enableCutInside: true,
      enableTikiTaka: false,
    },
    overlays: {
      jerseyNumbers: true,
      circleDisplayMode: 'symbol',
      lineLinks: true,
      playerRoles: true,
      targetPositions: true,
      passingLanes: true,
      pressingAssignments: true,
      ballTrajectory: true,
      tacticalPhase: true,
      ballPossession: true,
      stuckWarnings: true,
      staminaBars: true,
      formationAnchors: false,
      velocityVectors: false,
      movementIntentions: false,
    },
    roleNotation: { mode: 'en' },
  },
];

function ensureDirs(): void {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  fs.mkdirSync(REPLAYS_DIR, { recursive: true });
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeFileSize(filePath: string): number {
  try {
    return fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  } catch {
    return 0;
  }
}

function dirTotalBytes(dirPath: string): number {
  try {
    if (!fs.existsSync(dirPath)) return 0;
    return fs.readdirSync(dirPath).reduce((sum, f) => sum + safeFileSize(path.join(dirPath, f)), 0);
  } catch {
    return 0;
  }
}

function normalizeModelRecord(raw: ModelRecord): ModelRecord {
  const status: ModelStatus =
    raw.status ??
    (raw.isBaseline ? 'trained' : raw.latestEval ? 'evaluated' : 'trained');
  return {
    ...raw,
    displayLabel: raw.displayLabel ?? raw.name,
    status,
    runId: raw.runId ?? null,
    version: raw.version ?? 1,
    evalHistory: Array.isArray(raw.evalHistory) ? raw.evalHistory : [],
  };
}

/**
 * Local Offline ModelStore, Training Runs, Experiments, Settings & Replay Repository.
 * Persists everything cleanly to ./data/ with zero external database dependencies.
 */
export class LocalStore {
  constructor() {
    ensureDirs();
    this.ensureBaselineRecord();
  }

  private ensureBaselineRecord(): void {
    const models = this.listModels();
    if (!models.some((m) => m.id === 'scripted-baseline-v2')) {
      const baseline: ModelRecord = {
        id: 'scripted-baseline-v2',
        name: 'Scripted Tactical Baseline',
        displayLabel: 'Scripted Tactical Baseline',
        mode: '5v5',
        architecture: 'Hierarchical Rule Engine (Layer A+B+C)',
        totalSteps: 0,
        createdAt: new Date().toISOString(),
        sizeBytes: 0,
        stage: 0,
        isBaseline: true,
        status: 'trained',
        runId: null,
        version: 1,
        latestEval: null,
        evalHistory: [],
      };
      this.saveModelRegistry([baseline, ...models]);
    }
  }

  private saveModelRegistry(records: ModelRecord[]): void {
    ensureDirs();
    writeJsonAtomic(REGISTRY_FILE, records);
  }

  public listModels(): ModelRecord[] {
    ensureDirs();
    if (!fs.existsSync(REGISTRY_FILE)) return [];
    try {
      const raw = fs.readFileSync(REGISTRY_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map((m) => normalizeModelRecord(m as ModelRecord)) : [];
    } catch {
      return [];
    }
  }

  public getModel(id: string): ModelRecord | null {
    return this.listModels().find((m) => m.id === id) ?? null;
  }

  public getChampionModel(mode?: GameMode): ModelRecord | null {
    const models = this.listModels().filter((m) => !m.isBaseline && m.status !== 'archived');
    const exact = models.find((m) => m.status === 'champion' && (!mode || m.mode === mode));
    if (exact) return exact;
    return models.find((m) => m.status === 'champion') ?? null;
  }

  public getModelWeights(id: string): SerializedPPOWeights | null {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
    const p = path.join(MODELS_DIR, `${safeId}.json`);
    if (!fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf-8')) as SerializedPPOWeights;
    } catch {
      return null;
    }
  }

  public saveCheckpoint(
    opts: {
      id: string;
      name: string;
      mode: GameMode;
      totalSteps: number;
      stage: number;
      weights: SerializedPPOWeights;
      latestEval?: ModelEvaluationMetrics | null;
      runId?: string | null;
      numWorkers?: number;
      trainingConfig?: Record<string, unknown> | null;
    },
  ): ModelRecord {
    ensureDirs();
    const safeId = opts.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(MODELS_DIR, `${safeId}.json`);
    const payload = JSON.stringify(opts.weights);
    fs.writeFileSync(filePath, payload, 'utf-8');
    const sizeBytes = Buffer.byteLength(payload, 'utf-8');

    const records = this.listModels();
    const existingIdx = records.findIndex((r) => r.id === safeId);
    const prev = existingIdx >= 0 ? records[existingIdx] : null;
    const evalHist = prev ? [...prev.evalHistory] : [];
    if (opts.latestEval) evalHist.push(opts.latestEval);

    const status: ModelStatus =
      prev?.status === 'champion' || prev?.status === 'candidate'
        ? prev.status
        : opts.latestEval
          ? 'evaluated'
          : 'trained';

    const record: ModelRecord = {
      id: safeId,
      name: opts.name,
      displayLabel: prev?.displayLabel ?? opts.name,
      mode: opts.mode,
      architecture: opts.weights.architecture,
      totalSteps: opts.totalSteps,
      createdAt: prev ? prev.createdAt : new Date().toISOString(),
      sizeBytes,
      stage: opts.stage,
      isBaseline: false,
      status,
      runId: opts.runId ?? prev?.runId ?? null,
      version: prev ? (prev.version ?? 1) + 1 : records.filter((r) => !r.isBaseline).length + 1,
      numWorkers: opts.numWorkers ?? prev?.numWorkers,
      trainingConfig: opts.trainingConfig ?? prev?.trainingConfig ?? null,
      latestEval: opts.latestEval ?? (prev ? prev.latestEval : null),
      evalHistory: evalHist,
    };

    if (existingIdx >= 0) records[existingIdx] = record;
    else records.unshift(record);
    this.saveModelRegistry(records);
    return record;
  }

  public updateModelMeta(
    modelId: string,
    patch: { displayLabel?: string; status?: ModelStatus },
  ): ModelRecord | null {
    const records = this.listModels();
    const idx = records.findIndex((r) => r.id === modelId);
    if (idx < 0) return null;
    if (patch.displayLabel !== undefined) {
      const cleaned = patch.displayLabel.trim().slice(0, 80);
      if (cleaned) {
        records[idx].displayLabel = cleaned;
        records[idx].name = cleaned;
      }
    }
    if (patch.status && !records[idx].isBaseline) {
      records[idx].status = patch.status;
    }
    this.saveModelRegistry(records);
    return records[idx];
  }

  public promoteChampion(modelId: string): ModelRecord | null {
    const records = this.listModels();
    const target = records.find((r) => r.id === modelId);
    if (!target || target.isBaseline) return null;
    for (const r of records) {
      if (r.id === modelId) {
        r.status = 'champion';
      } else if (r.status === 'champion' && r.mode === target.mode) {
        r.status = 'candidate';
      }
    }
    this.saveModelRegistry(records);
    return records.find((r) => r.id === modelId) ?? null;
  }

  public importModel(metadata: Partial<ModelRecord>, weights: SerializedPPOWeights): ModelRecord {
    const rawId = typeof metadata.id === 'string' && metadata.id.trim()
      ? `${metadata.id.replace(/[^a-zA-Z0-9_-]/g, '')}-imp-${Date.now().toString().slice(-4)}`
      : `imported-${Date.now()}`;
    return this.saveCheckpoint({
      id: rawId,
      name: (metadata.displayLabel || metadata.name || `Imported PPO (${metadata.mode ?? '5v5'})`).slice(0, 80),
      mode: (metadata.mode === '5v5' || metadata.mode === '7v7' || metadata.mode === '11v11') ? metadata.mode : '5v5',
      totalSteps: Number.isFinite(metadata.totalSteps) ? Math.max(0, Number(metadata.totalSteps)) : 0,
      stage: Number.isFinite(metadata.stage) ? Number(metadata.stage) : 4,
      weights,
      latestEval: metadata.latestEval ?? null,
      runId: metadata.runId ?? null,
      numWorkers: metadata.numWorkers,
      trainingConfig: metadata.trainingConfig ?? null,
    });
  }

  public recordEvaluation(modelId: string, evalMetrics: ModelEvaluationMetrics): ModelRecord | null {
    const records = this.listModels();
    const idx = records.findIndex((r) => r.id === modelId);
    if (idx < 0) return null;
    records[idx].latestEval = evalMetrics;
    records[idx].evalHistory = [...records[idx].evalHistory, evalMetrics];
    if (!records[idx].isBaseline && records[idx].status === 'trained') {
      records[idx].status = 'evaluated';
    }
    this.saveModelRegistry(records);
    return records[idx];
  }

  public deleteModel(modelId: string): boolean {
    if (modelId === 'scripted-baseline-v2') return false;
    const records = this.listModels();
    const next = records.filter((r) => r.id !== modelId);
    if (next.length === records.length) return false;
    const safeId = modelId.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(MODELS_DIR, `${safeId}.json`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    this.saveModelRegistry(next);
    return true;
  }

  // ---- Training Runs History ----
  public listTrainingRuns(): TrainingRunRecord[] {
    ensureDirs();
    if (!fs.existsSync(TRAINING_RUNS_FILE)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(TRAINING_RUNS_FILE, 'utf-8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public recordTrainingRun(run: TrainingRunRecord): TrainingRunRecord {
    const runs = this.listTrainingRuns();
    const idx = runs.findIndex((r) => r.id === run.id);
    if (idx >= 0) runs[idx] = run;
    else runs.unshift(run);
    writeJsonAtomic(TRAINING_RUNS_FILE, runs.slice(0, 80));
    return run;
  }

  // ---- Experiments ----
  public listExperiments(): ExperimentRecord[] {
    ensureDirs();
    if (!fs.existsSync(EXPERIMENTS_FILE)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(EXPERIMENTS_FILE, 'utf-8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public getExperiment(id: string): ExperimentRecord | null {
    return this.listExperiments().find((e) => e.id === id) ?? null;
  }

  public saveExperiment(exp: ExperimentRecord): ExperimentRecord {
    const list = this.listExperiments();
    const idx = list.findIndex((e) => e.id === exp.id);
    const updated: ExperimentRecord = { ...exp, updatedAt: new Date().toISOString() };
    if (idx >= 0) list[idx] = updated;
    else list.unshift(updated);
    writeJsonAtomic(EXPERIMENTS_FILE, list.slice(0, 100));
    return updated;
  }

  public duplicateExperiment(id: string): ExperimentRecord | null {
    const orig = this.getExperiment(id);
    if (!orig) return null;
    const now = new Date().toISOString();
    const copy: ExperimentRecord = {
      ...orig,
      id: `exp-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      name: `${orig.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
      status: 'draft',
      modelId: null,
      runId: null,
      evalMetrics: null,
      runSummary: null,
      config: { ...orig.config },
    };
    return this.saveExperiment(copy);
  }

  public deleteExperiment(id: string): boolean {
    const list = this.listExperiments();
    const next = list.filter((e) => e.id !== id);
    if (next.length === list.length) return false;
    writeJsonAtomic(EXPERIMENTS_FILE, next);
    return true;
  }

  // ---- Lab Settings ----
  public getSettings(): LabSettings {
    ensureDirs();
    if (!fs.existsSync(SETTINGS_FILE)) return { ...DEFAULT_LAB_SETTINGS };
    try {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) as Partial<LabSettings>;
      return {
        defaultMode: parsed.defaultMode === '7v7' || parsed.defaultMode === '11v11' ? parsed.defaultMode : '5v5',
        defaultDurationSeconds: Math.max(60, Math.min(5400, Number(parsed.defaultDurationSeconds ?? 180))),
        defaultWorkers: [1, 2, 4, 6].includes(Number(parsed.defaultWorkers)) ? (Number(parsed.defaultWorkers) as 1 | 2 | 4 | 6) : 2,
        defaultBaseSeed: Number.isFinite(Number(parsed.defaultBaseSeed)) ? Math.round(Number(parsed.defaultBaseSeed)) : 4200,
        physicsHz: PHYSICS_HZ,
        tacticalHz: Math.round(PHYSICS_HZ / TACTICAL_DECISION_INTERVAL),
        autoSaveReplays: Boolean(parsed.autoSaveReplays),
        watchDurationMinutes5v5: Math.max(1, Math.min(40, Number(parsed.watchDurationMinutes5v5 ?? 3))),
        watchDurationMinutes7v7: Math.max(1, Math.min(60, Number(parsed.watchDurationMinutes7v7 ?? 5))),
        watchDurationMinutes11v11: Math.max(1, Math.min(90, Number(parsed.watchDurationMinutes11v11 ?? 10))),
        language: parsed.language === 'vi' ? 'vi' : 'en',
      };
    } catch {
      return { ...DEFAULT_LAB_SETTINGS };
    }
  }

  public saveSettings(patch: Partial<LabSettings>): LabSettings {
    const current = this.getSettings();
    const next: LabSettings = {
      defaultMode: patch.defaultMode === '5v5' || patch.defaultMode === '7v7' || patch.defaultMode === '11v11' ? patch.defaultMode : current.defaultMode,
      defaultDurationSeconds: patch.defaultDurationSeconds !== undefined ? Math.max(60, Math.min(5400, Math.round(Number(patch.defaultDurationSeconds)))) : current.defaultDurationSeconds,
      defaultWorkers: patch.defaultWorkers !== undefined && [1, 2, 4, 6].includes(Number(patch.defaultWorkers)) ? (Number(patch.defaultWorkers) as 1 | 2 | 4 | 6) : current.defaultWorkers,
      defaultBaseSeed: patch.defaultBaseSeed !== undefined && Number.isFinite(Number(patch.defaultBaseSeed)) ? Math.round(Number(patch.defaultBaseSeed)) : current.defaultBaseSeed,
      physicsHz: PHYSICS_HZ,
      tacticalHz: Math.round(PHYSICS_HZ / TACTICAL_DECISION_INTERVAL),
      autoSaveReplays: patch.autoSaveReplays !== undefined ? Boolean(patch.autoSaveReplays) : current.autoSaveReplays,
      watchDurationMinutes5v5: patch.watchDurationMinutes5v5 !== undefined ? Math.max(1, Math.min(40, Number(patch.watchDurationMinutes5v5))) : current.watchDurationMinutes5v5,
      watchDurationMinutes7v7: patch.watchDurationMinutes7v7 !== undefined ? Math.max(1, Math.min(60, Number(patch.watchDurationMinutes7v7))) : current.watchDurationMinutes7v7,
      watchDurationMinutes11v11: patch.watchDurationMinutes11v11 !== undefined ? Math.max(1, Math.min(90, Number(patch.watchDurationMinutes11v11))) : current.watchDurationMinutes11v11,
      language: patch.language === 'vi' || patch.language === 'en' ? patch.language : current.language,
    };
    writeJsonAtomic(SETTINGS_FILE, next);
    return next;
  }

  public saveReplay(replay: SavedReplay): ReplaySummary {
    ensureDirs();
    const safeId = replay.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(REPLAYS_DIR, `${safeId}.json`);
    const payload = JSON.stringify({ ...replay, id: safeId });
    fs.writeFileSync(filePath, payload, 'utf-8');
    const sizeBytes = Buffer.byteLength(payload, 'utf-8');
    return {
      id: safeId,
      createdAt: replay.createdAt,
      mode: replay.mode,
      seed: replay.seed,
      blueController: replay.blueController,
      redController: replay.redController,
      blueModelId: replay.blueModelId,
      redModelId: replay.redModelId,
      blueFormation: replay.blueFormation,
      redFormation: replay.redFormation,
      blueTacticalPreset: replay.blueTacticalPreset,
      redTacticalPreset: replay.redTacticalPreset,
      durationSeconds: replay.durationSeconds,
      finalScore: replay.finalScore,
      frameCount: replay.frames.length,
      eventCount: replay.events.length,
      passCount: replay.passRecords?.length ?? 0,
      decisionCount: replay.decisionLogs?.length ?? 0,
      sizeBytes,
    };
  }

  public listReplays(): ReplaySummary[] {
    ensureDirs();
    const files = fs.readdirSync(REPLAYS_DIR).filter((f) => f.endsWith('.json'));
    const summaries: ReplaySummary[] = [];
    for (const file of files) {
      try {
        const full = path.join(REPLAYS_DIR, file);
        const stat = fs.statSync(full);
        const parsed = JSON.parse(fs.readFileSync(full, 'utf-8')) as SavedReplay;
        summaries.push({
          id: parsed.id,
          createdAt: parsed.createdAt,
          mode: parsed.mode,
          seed: parsed.seed,
          blueController: parsed.blueController,
          redController: parsed.redController,
          blueModelId: parsed.blueModelId,
          redModelId: parsed.redModelId,
          blueFormation: parsed.blueFormation,
          redFormation: parsed.redFormation,
          blueTacticalPreset: parsed.blueTacticalPreset,
          redTacticalPreset: parsed.redTacticalPreset,
          durationSeconds: parsed.durationSeconds,
          finalScore: parsed.finalScore,
          frameCount: parsed.frames.length,
          eventCount: parsed.events.length,
          passCount: parsed.passRecords?.length ?? 0,
          decisionCount: parsed.decisionLogs?.length ?? 0,
          sizeBytes: stat.size,
        });
      } catch {
        // Ignore corrupt file
      }
    }
    return summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getReplay(id: string): SavedReplay | null {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(REPLAYS_DIR, `${safeId}.json`);
    if (!fs.existsSync(filePath)) return null;
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as SavedReplay;
    } catch {
      return null;
    }
  }

  public deleteReplay(id: string): boolean {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(REPLAYS_DIR, `${safeId}.json`);
    if (!fs.existsSync(filePath)) return false;
    fs.unlinkSync(filePath);
    return true;
  }

  public listOptionPresets(): OptionPresetRecord[] {
    ensureDirs();
    const custom = readJsonSafe<OptionPresetRecord[]>(PRESETS_FILE, []);
    return [...BUILTIN_OPTION_PRESETS, ...custom];
  }

  public saveOptionPreset(input: Omit<OptionPresetRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): OptionPresetRecord {
    ensureDirs();
    const custom = readJsonSafe<OptionPresetRecord[]>(PRESETS_FILE, []);
    const now = new Date().toISOString();
    const safeName = String(input.name ?? '').trim().slice(0, 64) || 'Saved Preset';
    const existingIdx = input.id && !input.id.startsWith('builtin-')
      ? custom.findIndex((p) => p.id === input.id)
      : -1;
    if (existingIdx >= 0) {
      const updated: OptionPresetRecord = {
        ...custom[existingIdx],
        ...input,
        name: safeName,
        id: custom[existingIdx].id,
        createdAt: custom[existingIdx].createdAt,
        updatedAt: now,
        isBuiltin: false,
      };
      custom[existingIdx] = updated;
      writeJsonAtomic(PRESETS_FILE, custom);
      return updated;
    }
    const created: OptionPresetRecord = {
      ...input,
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: safeName,
      createdAt: now,
      updatedAt: now,
      isBuiltin: false,
    };
    custom.unshift(created);
    writeJsonAtomic(PRESETS_FILE, custom.slice(0, 50));
    return created;
  }

  public deleteOptionPreset(id: string): boolean {
    if (id.startsWith('builtin-')) return false;
    const custom = readJsonSafe<OptionPresetRecord[]>(PRESETS_FILE, []);
    const next = custom.filter((p) => p.id !== id);
    if (next.length === custom.length) return false;
    writeJsonAtomic(PRESETS_FILE, next);
    return true;
  }

  public getStorageSummary(): StorageSummary {
    ensureDirs();
    const modelsBytes = dirTotalBytes(MODELS_DIR) + safeFileSize(REGISTRY_FILE);
    const replaysBytes = dirTotalBytes(REPLAYS_DIR);
    const trainingRunsBytes = safeFileSize(TRAINING_RUNS_FILE);
    const experimentsBytes = safeFileSize(EXPERIMENTS_FILE);
    return {
      dataRoot: DATA_ROOT,
      modelsCount: this.listModels().filter((m) => !m.isBaseline).length,
      modelsBytes,
      replaysCount: this.listReplays().length,
      replaysBytes,
      trainingRunsCount: this.listTrainingRuns().length,
      trainingRunsBytes,
      experimentsCount: this.listExperiments().length,
      experimentsBytes,
      totalBytes:
        modelsBytes +
        replaysBytes +
        trainingRunsBytes +
        experimentsBytes +
        safeFileSize(SETTINGS_FILE) +
        safeFileSize(PRESETS_FILE),
    };
  }
}
