import type {
  ControllerKind,
  FormationId,
  GameMode,
  MatchEvent,
  MatchRulesConfig,
  MatchSnapshot,
  MomentumPoint,
  PassRecord,
  PitchConfig,
  ReplayFrame,
  SavedReplay,
  ShotRecord,
  TacticalDecisionRecord,
  TacticalModifiers,
  TeamMatchStats,
  TeamSide,
} from '../sim/types';
import type { TacticalPresetId, TacticalPresetSpec } from '../sim/tactics';
import type {
  ExperimentRecord,
  LabSettings,
  ModelEvaluationMetrics,
  ModelRecord,
  ModelStatus,
  OptionPresetRecord,
  ReplaySummary,
  StorageSummary,
  TrainingRunRecord,
} from '../../server/store';
import type { LeagueClubInput, LeagueState } from '../../server/leagueManager';
import type { TrainingConfig, TrainingSnapshot } from '../../server/trainer';

export type { LeagueClubInput, LeagueState, OptionPresetRecord };

export type LiveMatchSnapshot = MatchSnapshot & { speedMultiplier: number };

export interface AnalysisData {
  id?: string;
  mode: GameMode;
  seed: number;
  durationSeconds: number;
  pitch: PitchConfig;
  finalScore: { blue: number; red: number };
  stats: { blue: TeamMatchStats; red: TeamMatchStats };
  blueTacticalPreset?: string;
  redTacticalPreset?: string;
  players?: Array<{
    id: string;
    team: TeamSide;
    jerseyNumber: number;
    role: string;
    group: string;
    distanceTraveled: number;
    touches: number;
    passesAttempted: number;
    passesCompleted: number;
    shotsAttempted: number;
    interceptions: number;
    tackles: number;
    recoveryCount: number;
  }>;
  frames: ReplayFrame[];
  passRecords: PassRecord[];
  shotRecords?: ShotRecord[];
  decisionLogs: TacticalDecisionRecord[];
  events: MatchEvent[];
  momentumSeries?: MomentumPoint[];
}

export interface LabSummary {
  offline: boolean;
  externalAiRequired: boolean;
  match: LiveMatchSnapshot;
  training: TrainingSnapshot;
  models: ModelRecord[];
  replays: ReplaySummary[];
  trainingRuns: TrainingRunRecord[];
  experiments: ExperimentRecord[];
  settings: LabSettings;
  storage: StorageSummary;
}

async function jsonReq<T>(url: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err?.error) msg = err.error;
    } catch {
      // ignore parse error
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  getSummary: () => jsonReq<LabSummary>('/api/summary'),

  // Tactics
  getTacticalPresets: () => jsonReq<TacticalPresetSpec[]>('/api/tactics/presets'),

  // Match
  getMatchState: () => jsonReq<LiveMatchSnapshot>('/api/match/state'),
  configureMatch: (cfg: Partial<{
    mode: GameMode;
    seed: number;
    durationSeconds: number;
    blueFormation: FormationId;
    redFormation: FormationId;
    blueController: ControllerKind;
    redController: ControllerKind;
    blueModelId: string | null;
    redModelId: string | null;
    blueTacticalPreset: TacticalPresetId | string;
    redTacticalPreset: TacticalPresetId | string;
    blueTacticalModifiers: Partial<TacticalModifiers>;
    redTacticalModifiers: Partial<TacticalModifiers>;
    rules: Partial<MatchRulesConfig>;
    autoStart: boolean;
  }>) => jsonReq<LiveMatchSnapshot>('/api/match/configure', { method: 'POST', body: JSON.stringify(cfg) }),
  setTeamTactics: (team: TeamSide, presetId?: TacticalPresetId | string, modifiers?: Partial<TacticalModifiers>) =>
    jsonReq<LiveMatchSnapshot>('/api/match/tactics', {
      method: 'POST',
      body: JSON.stringify({ team, presetId, modifiers }),
    }),
  setTeamFormation: (team: TeamSide, formation: FormationId) =>
    jsonReq<LiveMatchSnapshot>('/api/match/formation', {
      method: 'POST',
      body: JSON.stringify({ team, formation }),
    }),
  setRules: (patch: Partial<MatchRulesConfig>) =>
    jsonReq<LiveMatchSnapshot>('/api/match/rules', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  substitutePlayer: (team: TeamSide, playerId?: string) =>
    jsonReq<LiveMatchSnapshot>('/api/match/substitute', {
      method: 'POST',
      body: JSON.stringify({ team, playerId }),
    }),
  startMatch: () => jsonReq<LiveMatchSnapshot>('/api/match/start', { method: 'POST' }),
  pauseMatch: () => jsonReq<LiveMatchSnapshot>('/api/match/pause', { method: 'POST' }),
  stopMatch: () => jsonReq<LiveMatchSnapshot>('/api/match/stop', { method: 'POST' }),
  resetMatch: (seed?: number) => jsonReq<LiveMatchSnapshot>('/api/match/reset', { method: 'POST', body: JSON.stringify({ seed }) }),
  setMatchSpeed: (multiplier: number) => jsonReq<LiveMatchSnapshot>('/api/match/speed', { method: 'POST', body: JSON.stringify({ multiplier }) }),
  saveMatchReplay: (id?: string) => jsonReq<ReplaySummary>('/api/match/save-replay', { method: 'POST', body: JSON.stringify({ id }) }),
  getLiveReplay: () => jsonReq<SavedReplay>('/api/match/replay-live'),

  // AI Football League (Demo)
  getLeagueState: () => jsonReq<LeagueState>('/api/league/state'),
  simulateLeagueRound: () => jsonReq<LeagueState>('/api/league/simulate-round', { method: 'POST' }),
  simulateLeagueSeason: () => jsonReq<LeagueState>('/api/league/simulate-season', { method: 'POST' }),
  resetLeague: (opts?: { mode?: GameMode; format?: 'single' | 'double' }) => jsonReq<LeagueState>('/api/league/reset', { method: 'POST', body: JSON.stringify(opts ?? {}) }),
  addLeagueClub: (club: LeagueClubInput) =>
    jsonReq<LeagueState>('/api/league/clubs', { method: 'POST', body: JSON.stringify(club) }),
  updateLeagueClub: (id: string, patch: Partial<LeagueClubInput>) =>
    jsonReq<LeagueState>(`/api/league/clubs/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteLeagueClub: (id: string) =>
    jsonReq<LeagueState>(`/api/league/clubs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  updateLeagueConfig: (config: { competitionName?: string; format?: 'single' | 'double'; mode?: GameMode }) =>
    jsonReq<LeagueState>('/api/league/config', { method: 'POST', body: JSON.stringify(config) }),

  // Analysis
  getLiveAnalysis: () => jsonReq<AnalysisData>('/api/analysis/live'),
  getReplayAnalysis: (id: string) => jsonReq<AnalysisData>(`/api/analysis/replay/${encodeURIComponent(id)}`),

  // Training
  getTrainingState: () => jsonReq<TrainingSnapshot>('/api/training/state'),
  listTrainingRuns: () => jsonReq<TrainingRunRecord[]>('/api/training/runs'),
  startTraining: (cfg: Partial<TrainingConfig>) => jsonReq<TrainingSnapshot>('/api/training/start', { method: 'POST', body: JSON.stringify(cfg) }),
  pauseTraining: () => jsonReq<TrainingSnapshot>('/api/training/pause', { method: 'POST' }),
  resumeTraining: () => jsonReq<TrainingSnapshot>('/api/training/resume', { method: 'POST' }),
  stopTraining: () => jsonReq<TrainingSnapshot>('/api/training/stop', { method: 'POST' }),
  saveCheckpoint: (name?: string) => jsonReq<{ id: string; model: ModelRecord }>('/api/training/save-checkpoint', { method: 'POST', body: JSON.stringify({ name }) }),

  // Models
  listModels: () => jsonReq<ModelRecord[]>('/api/models'),
  updateModelMeta: (id: string, patch: { displayLabel?: string; status?: ModelStatus }) =>
    jsonReq<ModelRecord>(`/api/models/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  promoteChampion: (id: string) =>
    jsonReq<{ champion: ModelRecord; models: ModelRecord[] }>(`/api/models/${encodeURIComponent(id)}/promote`, {
      method: 'POST',
    }),
  importModel: (payload: { metadata?: Partial<ModelRecord>; weights: unknown }) =>
    jsonReq<ModelRecord>('/api/models/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  evaluateModel: (id: string, opts?: { matches?: number; seed?: number; mode?: GameMode; opponent?: 'baseline' | 'champion' }) =>
    jsonReq<{ model: ModelRecord; evaluation: ModelEvaluationMetrics }>(`/api/models/${encodeURIComponent(id)}/evaluate`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    }),
  deleteModel: (id: string) => jsonReq<{ ok: boolean }>(`/api/models/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Experiments
  listExperiments: () => jsonReq<ExperimentRecord[]>('/api/experiments'),
  createExperiment: (payload: { name: string; description?: string; notes?: string; config: Partial<ExperimentRecord['config']> }) =>
    jsonReq<ExperimentRecord>('/api/experiments', { method: 'POST', body: JSON.stringify(payload) }),
  duplicateExperiment: (id: string) =>
    jsonReq<ExperimentRecord>(`/api/experiments/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  startExperiment: (id: string) =>
    jsonReq<{ experiment: ExperimentRecord; training: TrainingSnapshot }>(`/api/experiments/${encodeURIComponent(id)}/start`, { method: 'POST' }),
  stopExperiment: (id: string) =>
    jsonReq<{ experiment: ExperimentRecord | null; training: TrainingSnapshot }>(`/api/experiments/${encodeURIComponent(id)}/stop`, { method: 'POST' }),
  deleteExperiment: (id: string) =>
    jsonReq<{ ok: boolean }>(`/api/experiments/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Replays
  listReplays: () => jsonReq<ReplaySummary[]>('/api/replays'),
  getReplay: (id: string) => jsonReq<SavedReplay>(`/api/replays/${encodeURIComponent(id)}`),
  importReplay: (payload: SavedReplay) =>
    jsonReq<ReplaySummary>('/api/replays/import', { method: 'POST', body: JSON.stringify(payload) }),
  deleteReplay: (id: string) => jsonReq<{ ok: boolean }>(`/api/replays/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Settings & Storage
  getSettings: () => jsonReq<LabSettings>('/api/settings'),
  saveSettings: (patch: Partial<LabSettings>) => jsonReq<LabSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  getStorageSummary: () => jsonReq<StorageSummary>('/api/settings/storage'),

  // Saved Option Preset Bundles
  listOptionPresets: () => jsonReq<OptionPresetRecord[]>('/api/presets'),
  saveOptionPreset: (payload: Omit<OptionPresetRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) =>
    jsonReq<OptionPresetRecord>('/api/presets', { method: 'POST', body: JSON.stringify(payload) }),
  deleteOptionPreset: (id: string) =>
    jsonReq<{ ok: boolean }>(`/api/presets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
