import { getFormationsForMode } from '../src/sim/formations';
import { actionVectorToModifiers, buildTeamObservation } from '../src/sim/env';
import { SimulationEngine } from '../src/sim/engine';
import { SeededRNG } from '../src/sim/rng';
import { getTacticalPreset, TacticalPresetId } from '../src/sim/tactics';
import {
  clamp,
  ControllerKind,
  DEFAULT_MATCH_RULES,
  FormationId,
  GameMode,
  MatchConfig,
  MatchRulesConfig,
  MatchSnapshot,
  PHYSICS_HZ,
  TacticalModifiers,
  TeamSide,
} from '../src/sim/types';
import { PPOActorCritic } from './ppoNetwork';
import { LocalStore, ReplaySummary } from './store';

function clampModifiers(mods: Partial<TacticalModifiers>, base: TacticalModifiers): TacticalModifiers {
  return {
    defensiveLine: clamp(Number(mods.defensiveLine ?? base.defensiveLine), -1, 1),
    width: clamp(Number(mods.width ?? base.width), -1, 1),
    pressingIntensity: clamp(Number(mods.pressingIntensity ?? base.pressingIntensity), -1, 1),
    progressionBias: clamp(Number(mods.progressionBias ?? base.progressionBias), -1, 1),
    shootBias: clamp(Number(mods.shootBias ?? base.shootBias), -1, 1),
    passBias: clamp(Number(mods.passBias ?? base.passBias), -1, 1),
  };
}

/**
 * Authoritative Server-Side Match Manager.
 * Runs the shared SimulationEngine at 30 Hz physics, applies real tactical presets/sliders
 * or loaded PPO checkpoints, streams snapshots at ~20 Hz over SSE, and saves match replays.
 */
export class MatchManager {
  private readonly store: LocalStore;
  private onSnapshot?: (snap: MatchSnapshot) => void;

  public engine: SimulationEngine;
  private timer: NodeJS.Timeout | null = null;
  private speedMultiplier = 1;
  private accumulator = 0;
  private lastTickWallMs = 0;
  private bluePolicy: PPOActorCritic | null = null;
  private redPolicy: PPOActorCritic | null = null;
  private ppoRng = new SeededRNG(777);
  private lastBroadcastMs = 0;
  private autoSavedReplayForTick = -1;

  private teamPresets: { blue: TacticalPresetId; red: TacticalPresetId } = {
    blue: 'balanced',
    red: 'balanced',
  };
  private teamModifiers: { blue: TacticalModifiers; red: TacticalModifiers } = {
    blue: { ...getTacticalPreset('balanced').modifiers },
    red: { ...getTacticalPreset('balanced').modifiers },
  };
  private rules: MatchRulesConfig = { ...DEFAULT_MATCH_RULES };

  constructor(store: LocalStore, onSnapshot?: (snap: MatchSnapshot) => void) {
    this.store = store;
    this.onSnapshot = onSnapshot;
    const settings = store.getSettings();
    const defaultCfg: MatchConfig = {
      mode: settings.defaultMode,
      seed: settings.defaultBaseSeed,
      durationSeconds: settings.defaultDurationSeconds,
      blueFormation: settings.defaultMode === '5v5' ? '1-2-1-1' : settings.defaultMode === '7v7' ? '1-2-2-2' : '4-3-3',
      redFormation: settings.defaultMode === '5v5' ? '1-2-1-1' : settings.defaultMode === '7v7' ? '1-2-2-2' : '4-3-3',
      blueController: 'scripted',
      redController: 'scripted',
      blueTacticalPreset: 'balanced',
      redTacticalPreset: 'balanced',
      speedMultiplier: 1,
    };
    this.engine = new SimulationEngine(defaultCfg, { recordReplay: true, replaySampleHz: 10 });
    this.ensureLoop();
  }

  private ensureLoop(): void {
    if (this.timer) return;
    this.lastTickWallMs = Date.now();
    this.timer = setInterval(() => this.tickLoop(), 16);
  }

  public dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private loadPolicyForTeam(team: TeamSide, controller: ControllerKind, modelId?: string | null): void {
    if (controller !== 'ppo' || !modelId || modelId === 'scripted-baseline-v2') {
      if (team === 'blue') this.bluePolicy = null;
      else this.redPolicy = null;
      return;
    }
    const weights = this.store.getModelWeights(modelId);
    const policy = weights ? PPOActorCritic.deserialize(weights) : null;
    if (team === 'blue') this.bluePolicy = policy;
    else this.redPolicy = policy;
  }

  private tickLoop(): void {
    const now = Date.now();
    const dtWall = Math.min(0.1, (now - this.lastTickWallMs) / 1000);
    this.lastTickWallMs = now;

    if (
      this.engine.state === 'PLAYING' ||
      this.engine.state === 'KICKOFF' ||
      this.engine.state === 'SET_PIECE' ||
      this.engine.state === 'VAR_REVIEW' ||
      this.engine.state === 'GOAL_RESTART'
    ) {
      const targetStepDt = 1 / PHYSICS_HZ;
      this.accumulator += dtWall * this.speedMultiplier;
      let steps = 0;
      const maxStepsPerTick = Math.max(4, Math.ceil(this.speedMultiplier * 3));

      while (this.accumulator >= targetStepDt && steps < maxStepsPerTick) {
        if (this.engine.tick % 15 === 0) {
          if (this.bluePolicy && this.engine.teams.blue.controller === 'ppo') {
            const obs = buildTeamObservation(this.engine, 'blue');
            const { action } = this.bluePolicy.selectAction(obs, this.ppoRng, true);
            this.engine.setTeamModifiers('blue', actionVectorToModifiers(action));
          } else {
            this.engine.setTeamModifiers('blue', this.teamModifiers.blue);
          }

          if (this.redPolicy && this.engine.teams.red.controller === 'ppo') {
            const obs = buildTeamObservation(this.engine, 'red');
            const { action } = this.redPolicy.selectAction(obs, this.ppoRng, true);
            this.engine.setTeamModifiers('red', actionVectorToModifiers(action));
          } else {
            this.engine.setTeamModifiers('red', this.teamModifiers.red);
          }
        }
        this.engine.step();
        this.accumulator -= targetStepDt;
        steps++;
      }

      const stateAfter = this.engine.state as MatchSnapshot['state'];
      if (
        stateAfter === 'FULL_TIME' &&
        this.autoSavedReplayForTick !== this.engine.tick &&
        this.store.getSettings().autoSaveReplays
      ) {
        this.autoSavedReplayForTick = this.engine.tick;
        this.saveCurrentReplay();
      }
    }

    if (now - this.lastBroadcastMs >= 50) {
      this.lastBroadcastMs = now;
      this.broadcast();
    }
  }

  private broadcast(): void {
    if (this.onSnapshot) {
      this.onSnapshot(this.getSnapshot());
    }
  }

  public getSnapshot(): MatchSnapshot & { speedMultiplier: number } {
    return {
      ...this.engine.getSnapshot(),
      speedMultiplier: this.speedMultiplier,
    };
  }

  public getLiveAnalysis() {
    return this.engine.getAnalysisData();
  }

  public getLiveReplay() {
    return this.engine.buildSavedReplay('live-match');
  }

  public setTeamTactics(
    team: TeamSide,
    presetId?: TacticalPresetId | string,
    customModifiers?: Partial<TacticalModifiers>,
  ): MatchSnapshot & { speedMultiplier: number } {
    const preset = getTacticalPreset(presetId ?? this.teamPresets[team]);
    this.teamPresets[team] = preset.id;
    this.teamModifiers[team] = customModifiers
      ? clampModifiers(customModifiers, preset.modifiers)
      : { ...preset.modifiers };
    this.engine.teams[team].tacticalPreset = preset.id;
    if (this.engine.teams[team].controller === 'scripted') {
      this.engine.setTeamModifiers(team, this.teamModifiers[team]);
      this.engine.teams[team].modifiers = { ...this.teamModifiers[team] };
    }
    this.broadcast();
    return this.getSnapshot();
  }

  public updateFormationLive(team: TeamSide, formation: FormationId): MatchSnapshot & { speedMultiplier: number } {
    this.engine.updateTeamFormationLive(team, formation);
    this.broadcast();
    return this.getSnapshot();
  }

  public updateRules(patch: Partial<MatchRulesConfig>): MatchSnapshot & { speedMultiplier: number } {
    this.rules = { ...this.rules, ...patch };
    this.engine.setRules(this.rules);
    this.broadcast();
    return this.getSnapshot();
  }

  public substitutePlayer(team: TeamSide, playerId?: string): MatchSnapshot & { speedMultiplier: number } {
    this.engine.substitutePlayer(team, playerId);
    this.broadcast();
    return this.getSnapshot();
  }

  public configure(opts: Partial<{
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
  }>): MatchSnapshot & { speedMultiplier: number } {
    const prevMode = this.engine.config.mode;
    const mode = opts.mode ?? prevMode;
    const modeChanged = mode !== prevMode;
    const validFormIds = new Set(getFormationsForMode(mode).map((f) => f.id));
    const defaultForm: FormationId = mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3';

    // CRITICAL FIX: Preserve the OTHER team's formation, preset & modifiers when omitted!
    const currentBlueForm = this.engine.teams.blue.formation;
    const currentRedForm = this.engine.teams.red.formation;
    const blueFormation =
      opts.blueFormation && validFormIds.has(opts.blueFormation)
        ? opts.blueFormation
        : validFormIds.has(currentBlueForm)
          ? currentBlueForm
          : defaultForm;
    const redFormation =
      opts.redFormation && validFormIds.has(opts.redFormation)
        ? opts.redFormation
        : validFormIds.has(currentRedForm)
          ? currentRedForm
          : defaultForm;

    const bluePreset = getTacticalPreset(opts.blueTacticalPreset ?? this.teamPresets.blue);
    const redPreset = getTacticalPreset(opts.redTacticalPreset ?? this.teamPresets.red);
    this.teamPresets.blue = bluePreset.id;
    this.teamPresets.red = redPreset.id;

    // Preserve existing custom sliders if neither preset nor modifiers were passed for that team
    if (opts.blueTacticalModifiers) {
      this.teamModifiers.blue = clampModifiers(opts.blueTacticalModifiers, bluePreset.modifiers);
    } else if (opts.blueTacticalPreset !== undefined) {
      this.teamModifiers.blue = { ...bluePreset.modifiers };
    }
    if (opts.redTacticalModifiers) {
      this.teamModifiers.red = clampModifiers(opts.redTacticalModifiers, redPreset.modifiers);
    } else if (opts.redTacticalPreset !== undefined) {
      this.teamModifiers.red = { ...redPreset.modifiers };
    }

    if (opts.rules) {
      this.rules = { ...this.rules, ...opts.rules };
    }

    const settings = this.store.getSettings();
    const watchMinutesDefault =
      mode === '5v5'
        ? (settings.watchDurationMinutes5v5 ?? 3)
        : mode === '7v7'
          ? (settings.watchDurationMinutes7v7 ?? 5)
          : (settings.watchDurationMinutes11v11 ?? 10);

    const nextCfg: MatchConfig = {
      mode,
      seed: opts.seed !== undefined && Number.isFinite(Number(opts.seed)) ? Math.round(Number(opts.seed)) : this.engine.config.seed,
      durationSeconds: opts.durationSeconds !== undefined && Number.isFinite(Number(opts.durationSeconds))
        ? Math.max(30, Math.min(5400, Math.round(Number(opts.durationSeconds))))
        : modeChanged
          ? Math.round(watchMinutesDefault * 60)
          : this.engine.config.durationSeconds,
      blueFormation,
      redFormation,
      blueController: opts.blueController ?? this.engine.teams.blue.controller,
      redController: opts.redController ?? this.engine.teams.red.controller,
      blueModelId: opts.blueModelId !== undefined ? opts.blueModelId : this.engine.teams.blue.modelId,
      redModelId: opts.redModelId !== undefined ? opts.redModelId : this.engine.teams.red.modelId,
      blueTacticalPreset: bluePreset.id,
      redTacticalPreset: redPreset.id,
      rules: { ...this.rules },
    };

    this.engine = new SimulationEngine(nextCfg, { recordReplay: true, replaySampleHz: 10 });
    this.engine.teams.blue.tacticalPreset = bluePreset.id;
    this.engine.teams.red.tacticalPreset = redPreset.id;
    if (nextCfg.blueController === 'scripted') {
      this.engine.setTeamModifiers('blue', this.teamModifiers.blue);
      this.engine.teams.blue.modifiers = { ...this.teamModifiers.blue };
    }
    if (nextCfg.redController === 'scripted') {
      this.engine.setTeamModifiers('red', this.teamModifiers.red);
      this.engine.teams.red.modifiers = { ...this.teamModifiers.red };
    }

    this.loadPolicyForTeam('blue', nextCfg.blueController, nextCfg.blueModelId);
    this.loadPolicyForTeam('red', nextCfg.redController, nextCfg.redModelId);
    this.accumulator = 0;
    this.autoSavedReplayForTick = -1;

    if (opts.autoStart === true) {
      this.engine.start();
    }
    this.broadcast();
    return this.getSnapshot();
  }

  public start(): MatchSnapshot & { speedMultiplier: number } {
    this.engine.start();
    this.broadcast();
    return this.getSnapshot();
  }

  public pause(): MatchSnapshot & { speedMultiplier: number } {
    this.engine.pause();
    this.broadcast();
    return this.getSnapshot();
  }

  public stop(): MatchSnapshot & { speedMultiplier: number } {
    this.engine.stop();
    this.broadcast();
    return this.getSnapshot();
  }

  public reset(seed?: number): MatchSnapshot & { speedMultiplier: number } {
    this.engine.reset(seed ?? this.engine.config.seed + 1, false);
    this.engine.teams.blue.tacticalPreset = this.teamPresets.blue;
    this.engine.teams.red.tacticalPreset = this.teamPresets.red;
    if (this.engine.teams.blue.controller === 'scripted') {
      this.engine.setTeamModifiers('blue', this.teamModifiers.blue);
    }
    if (this.engine.teams.red.controller === 'scripted') {
      this.engine.setTeamModifiers('red', this.teamModifiers.red);
    }
    this.accumulator = 0;
    this.autoSavedReplayForTick = -1;
    this.broadcast();
    return this.getSnapshot();
  }

  public setSpeed(multiplier: number): MatchSnapshot & { speedMultiplier: number } {
    this.speedMultiplier = Math.max(0.25, Math.min(8, multiplier));
    this.broadcast();
    return this.getSnapshot();
  }

  public saveCurrentReplay(customId?: string): ReplaySummary {
    const id = customId ?? `replay-${this.engine.config.mode}-s${this.engine.config.seed}-${Date.now().toString().slice(-5)}`;
    const replay = this.engine.buildSavedReplay(id);
    return this.store.saveReplay(replay);
  }
}
