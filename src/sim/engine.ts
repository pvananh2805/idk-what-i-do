import { clearBallOwner, executeCross, executePass, executeShot, getPlayerById, stepBallPhysicsAndControl } from './ball';
import {
  computeTeamShapeMetrics,
  getFormation,
  getKickoffPosition,
} from './formations';
import { resolvePlayerCollisions, stepPlayerMovement } from './movement';
import { SeededRNG } from './rng';
import { detectOffside } from './rules';
import { runCentralizedTeamAgent } from './teamAgent';
import {
  BallEntity,
  clamp,
  DEFAULT_MATCH_RULES,
  DEFAULT_TACTICAL_MODIFIERS,
  FormationId,
  getPitchConfig,
  MatchConfig,
  MatchEvent,
  MatchEventType,
  MatchRulesConfig,
  MatchSnapshot,
  MatchState,
  MomentumPoint,
  oppositeTeam,
  PassRecord,
  PHYSICS_DT,
  PHYSICS_HZ,
  PitchConfig,
  PlayerState,
  ReplayFrame,
  SavedReplay,
  SetPieceKind,
  SetPieceState,
  ShotRecord,
  TACTICAL_DECISION_INTERVAL,
  TacticalDecisionRecord,
  TacticalModifiers,
  TeamMatchStats,
  TeamSide,
  TeamTacticalState,
  VarReviewState,
} from './types';

function createEmptyStats(): TeamMatchStats {
  return {
    goals: 0,
    shots: 0,
    shotsOnTarget: 0,
    saves: 0,
    passesAttempted: 0,
    passesCompleted: 0,
    passInterceptions: 0,
    turnovers: 0,
    possessionTicks: 0,
    possessionPct: 50,
    distanceTraveled: 0,
    stationaryRatio: 0,
    avgFormationWidth: 0,
    avgFormationDepth: 0,
    avgPlayerSeparation: 0,
    avgAnchorDeviation: 0,
    stuckRecoveries: 0,
    orbitDetections: 0,
    tacticalTransitions: 0,
    xGApprox: 0,
    crossesAttempted: 0,
    throughBallsAttempted: 0,
    throwIns: 0,
    corners: 0,
    goalKicks: 0,
    gkSweeps: 0,
    gkCatches: 0,
    gkParries: 0,
    fouls: 0,
    offsides: 0,
    freeKicks: 0,
    penalties: 0,
    yellowCards: 0,
    redCards: 0,
    substitutions: 0,
    varChecks: 0,
    longShots: 0,
  };
}

/**
 * Shared Deterministic 2D Football Simulation Engine.
 * Runs identically in browser, Node.js tests, live Express server, and PPO worker_threads.
 */
export class SimulationEngine {
  public readonly config: MatchConfig;
  public readonly pitch: PitchConfig;
  private rng: SeededRNG;

  public tick = 0;
  public timeSeconds = 0;
  public half: 1 | 2 = 1;
  public state: MatchState = 'READY';
  public score = { blue: 0, red: 0 };
  public kickoffTeam: TeamSide = 'blue';
  public restartReason: string | null = null;
  public setPiece: SetPieceState | null = null;
  public varReview: VarReviewState | null = null;
  public rules: MatchRulesConfig;
  private nextVarId = 1;
  private stateTimerTicks = 0;
  private halfTimeTriggered = false;
  private lastGkSweepEventTick = { blue: -999, red: -999 };
  private lastOffsideTick = -999;

  public ball: BallEntity;
  public players: PlayerState[] = [];
  public teams: { blue: TeamTacticalState; red: TeamTacticalState };
  public stats: { blue: TeamMatchStats; red: TeamMatchStats };

  private events: MatchEvent[] = [];
  private nextEventId = 1;
  private shapeSamples = 0;
  private shapeSums = {
    blue: { width: 0, depth: 0, sep: 0, dev: 0 },
    red: { width: 0, depth: 0, sep: 0, dev: 0 },
  };
  private momentumSeries: MomentumPoint[] = [];
  private momentumWindow = 0;

  private pendingSubs: Array<{ team: TeamSide; outPlayerId?: string }> = [];
  private activeSubWalk: {
    team: TeamSide;
    playerId: string;
    phase: 'WALKING_OFF' | 'WALKING_ON';
    benchX: number;
    benchY: number;
    newJersey: number;
    oldJersey: number;
    prevStaminaPct: number;
    phaseTicks: number;
  } | null = null;
  private stoppageAccumTicks = 0;
  private addedTimeHalf1 = 0;
  private addedTimeHalf2 = 0;
  private h1StoppageElapsed = 0;

  private replayFrames: ReplayFrame[] = [];
  public passRecords: PassRecord[] = [];
  public shotRecords: ShotRecord[] = [];
  public decisionLogs: TacticalDecisionRecord[] = [];
  private nextPassId = 1;
  private nextShotId = 1;
  private nextDecisionId = 1;
  private activePassRecordId: number | null = null;
  private activeShotRecordId: number | null = null;
  private readonly recordReplay: boolean;
  private readonly replaySampleInterval: number;
  private readonly maxEventsBuffer = 220;
  private readonly maxPassRecords = 400;
  private readonly maxShotRecords = 180;
  private readonly maxDecisionLogs = 260;

  private externalModifiers: { blue: TacticalModifiers | null; red: TacticalModifiers | null } = {
    blue: null,
    red: null,
  };

  constructor(config: MatchConfig, options?: { recordReplay?: boolean; replaySampleHz?: number }) {
    this.pitch = getPitchConfig(config.mode);
    this.rules = { ...DEFAULT_MATCH_RULES, ...(config.rules ?? {}) };
    this.config = {
      ...config,
      durationSeconds: config.durationSeconds || this.pitch.matchDurationSeconds,
      blueFormation: config.blueFormation || this.pitch.defaultFormation,
      redFormation: config.redFormation || this.pitch.defaultFormation,
    };
    this.rng = new SeededRNG(this.config.seed);
    this.recordReplay = options?.recordReplay ?? true;
    const sampleHz = options?.replaySampleHz ?? 6;
    this.replaySampleInterval = Math.max(1, Math.round(PHYSICS_HZ / sampleHz));

    this.ball = this.createInitialBall();
    this.teams = {
      blue: this.createTeamTacticalState('blue', 1),
      red: this.createTeamTacticalState('red', -1),
    };
    this.stats = {
      blue: createEmptyStats(),
      red: createEmptyStats(),
    };

    this.reset(this.config.seed, false);
    if (config.blueTacticalModifiers) {
      const m = config.blueTacticalModifiers;
      this.externalModifiers.blue = { ...m };
      this.teams.blue.modifiers = { ...m };
    }
    if (config.redTacticalModifiers) {
      const m = config.redTacticalModifiers;
      this.externalModifiers.red = { ...m };
      this.teams.red.modifiers = { ...m };
    }
  }

  private createInitialBall(): BallEntity {
    return {
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: this.pitch.ballRadius,
      state: 'LOOSE',
      ownerId: null,
      possessionTeam: null,
      lastToucherId: null,
      lastTouchTeam: null,
      passTargetId: null,
      passOriginTeam: null,
      passStartTick: 0,
      passOriginX: 0,
      passOriginY: 0,
      actionCooldownTicks: 0,
      trail: [],
      prevX: 0,
      prevY: 0,
    };
  }

  private createTeamTacticalState(team: TeamSide, attackDir: 1 | -1): TeamTacticalState {
    return {
      team,
      phase: 'KICKOFF',
      previousPhase: 'KICKOFF',
      phaseEnteredTick: 0,
      controller: team === 'blue' ? this.config.blueController : this.config.redController,
      modelId: team === 'blue' ? (this.config.blueModelId ?? null) : (this.config.redModelId ?? null),
      formation: team === 'blue' ? this.config.blueFormation : this.config.redFormation,
      tacticalPreset: team === 'blue' ? (this.config.blueTacticalPreset ?? 'balanced') : (this.config.redTacticalPreset ?? 'balanced'),
      attackDirection: attackDir,
      primaryPresserId: null,
      coverPlayerId: null,
      defensiveLineX: -attackDir * this.pitch.halfWidth * 0.5,
      widthSpread: 0,
      depthSpread: 0,
      avgSeparation: 0,
      modifiers: { ...DEFAULT_TACTICAL_MODIFIERS },
      passingLanes: [],
      collapseWarnings: 0,
    };
  }

  private spawnKickoffFormation(kickingTeam: TeamSide): void {
    const blueForm = getFormation(this.teams.blue.formation, this.pitch.mode);
    const redForm = getFormation(this.teams.red.formation, this.pitch.mode);
    const blueSlots = this.teams.blue.customSlots?.length === this.pitch.playersPerTeam ? this.teams.blue.customSlots : blueForm.slots;
    const redSlots = this.teams.red.customSlots?.length === this.pitch.playersPerTeam ? this.teams.red.customSlots : redForm.slots;

    const expectedCount = this.pitch.playersPerTeam * 2;
    if (this.players.length > expectedCount) {
      const dedup: PlayerState[] = [];
      for (const side of ['blue', 'red'] as TeamSide[]) {
        for (let idx = 0; idx < this.pitch.playersPerTeam; idx++) {
          const match = this.players.find((p) => p.team === side && p.slotIndex === idx);
          if (match) dedup.push(match);
        }
      }
      this.players = dedup.length === expectedCount ? dedup : [];
    } else if (this.players.length < expectedCount) {
      this.players = [];
    }

    const setupTeam = (team: TeamSide, slots: typeof blueSlots, attackDir: 1 | -1) => {
      const isKicking = team === kickingTeam;
      const takerSlotIdx = slots.length - 1; // ST / RW / FW-R
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const isTaker = isKicking && i === takerSlotIdx;
        const pos = getKickoffPosition(slot, attackDir, isKicking, isTaker, this.pitch);
        const id = `${team}-${i + 1}`;

        const prev =
          this.players.find((p) => p.team === team && p.slotIndex === i) ??
          this.players.find((p) => p.id === `${team}-${slot.jerseyNumber}`) ??
          this.players.find((p) => p.id === id);
        if (prev) {
          prev.slotIndex = i;
          prev.role = slot.role;
          prev.group = slot.group;
          prev.jerseyNumber = slot.jerseyNumber;
          prev.customLabel = slot.customLabel;
          if (prev.sentOff) {
            // Keep dismissed player sidelined out of play
            prev.vx = 0;
            prev.vy = 0;
            prev.hasBall = false;
            prev.isPressing = false;
            prev.isCover = false;
            prev.x = (team === 'blue' ? -1 : 1) * (this.pitch.halfWidth * 0.25);
            prev.y = this.pitch.halfHeight + 0.9;
            prev.currentAction = 'Sent off (Red Card)';
            continue;
          }
          prev.x = pos.x;
          prev.y = pos.y;
          prev.vx = 0;
          prev.vy = 0;
          prev.facingX = attackDir;
          prev.facingY = 0;
          prev.anchorX = pos.x;
          prev.anchorY = pos.y;
          prev.targetX = pos.x;
          prev.targetY = pos.y;
          prev.rawTargetX = pos.x;
          prev.rawTargetY = pos.y;
          prev.intent = isTaker ? 'KICKOFF_TAKE' : 'KICKOFF_HOLD';
          prev.intentStartedTick = this.tick;
          prev.actionCooldownTicks = 0;
          prev.hasBall = false;
          prev.gkHoldingBall = false;
          prev.gkHoldTicks = 0;
          prev.isPressing = false;
          prev.isCover = false;
          prev.isStuck = false;
          prev.stuckTicks = 0;
          prev.orbitTicks = 0;
          prev.angleAccum = 0;
          prev.subWalkPhase = undefined;
          prev.currentAction = isTaker ? 'Ready for kickoff' : 'Holding kickoff shape';
        } else {
          this.players.push({
            id: `${team}-${slot.jerseyNumber}-${i}`,
            team,
            slotIndex: i,
            jerseyNumber: slot.jerseyNumber,
            role: slot.role,
            customLabel: slot.customLabel,
            group: slot.group,
            x: pos.x,
            y: pos.y,
            vx: 0,
            vy: 0,
            facingX: attackDir,
            facingY: 0,
            radius: this.pitch.playerRadius,
            stamina: 1.0,
            anchorX: pos.x,
            anchorY: pos.y,
            targetX: pos.x,
            targetY: pos.y,
            rawTargetX: pos.x,
            rawTargetY: pos.y,
            intent: isTaker ? 'KICKOFF_TAKE' : 'KICKOFF_HOLD',
            intentStartedTick: 0,
            currentAction: isTaker ? 'Ready for kickoff' : 'Holding kickoff shape',
            actionCooldownTicks: 0,
            lastSuccessfulAction: 'Initialized',
            lastSuccessfulTick: 0,
            stuckTicks: 0,
            lastProgressDist: 0,
            lastProgressTick: 0,
            isStuck: false,
            recoveryCount: 0,
            angleAccum: 0,
            lastAngleToTarget: 0,
            orbitTicks: 0,
            orbitCount: 0,
            hasBall: false,
            isPressing: false,
            isCover: false,
            markingPlayerId: null,
            distanceTraveled: 0,
            stationaryTicks: 0,
            touches: 0,
            passesAttempted: 0,
            passesCompleted: 0,
            shotsAttempted: 0,
            interceptions: 0,
            tackles: 0,
          });
        }
      }
    };

    setupTeam('blue', blueForm.slots, this.teams.blue.attackDirection);
    setupTeam('red', redForm.slots, this.teams.red.attackDirection);

    // Reset ball cleanly at center spot
    this.ball.x = 0;
    this.ball.y = 0;
    this.ball.z = 0;
    this.ball.prevX = 0;
    this.ball.prevY = 0;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.ball.state = 'LOOSE';
    this.ball.passTargetId = null;
    this.ball.passOriginTeam = null;
    this.ball.actionCooldownTicks = 0;
    this.ball.lastToucherId = null;
    this.ball.lastTouchTeam = null;
    this.ball.trail = [{ x: 0, y: 0 }];
    this.setPiece = null;
    clearBallOwner(this.ball, this.players);
  }

  public reset(newSeed?: number, autoKickoff = false): void {
    const seed = newSeed ?? this.config.seed;
    this.config.seed = seed;
    this.rng = new SeededRNG(seed);
    this.tick = 0;
    this.timeSeconds = 0;
    this.half = 1;
    this.score = { blue: 0, red: 0 };
    this.kickoffTeam = 'blue';
    this.restartReason = null;
    this.setPiece = null;
    this.varReview = null;
    this.halfTimeTriggered = false;
    this.stateTimerTicks = 0;
    this.lastGkSweepEventTick = { blue: -999, red: -999 };
    this.lastOffsideTick = -999;
    this.events = [];
    this.nextEventId = 1;
    this.replayFrames = [];
    this.passRecords = [];
    this.shotRecords = [];
    this.decisionLogs = [];
    this.nextPassId = 1;
    this.nextShotId = 1;
    this.nextDecisionId = 1;
    this.activePassRecordId = null;
    this.activeShotRecordId = null;
    this.shapeSamples = 0;
    this.shapeSums = {
      blue: { width: 0, depth: 0, sep: 0, dev: 0 },
      red: { width: 0, depth: 0, sep: 0, dev: 0 },
    };
    this.momentumSeries = [];
    this.momentumWindow = 0;
    this.pendingSubs = [];
    this.activeSubWalk = null;
    this.stoppageAccumTicks = 0;
    this.addedTimeHalf1 = 0;
    this.addedTimeHalf2 = 0;
    this.h1StoppageElapsed = 0;

    this.teams = {
      blue: this.createTeamTacticalState('blue', 1),
      red: this.createTeamTacticalState('red', -1),
    };
    this.stats = {
      blue: createEmptyStats(),
      red: createEmptyStats(),
    };
    this.players = [];
    this.spawnKickoffFormation(this.kickoffTeam);
    this.state = autoKickoff ? 'KICKOFF' : 'READY';
    this.stateTimerTicks = autoKickoff ? this.pitch.kickoffDurationTicks : 0;

    if (autoKickoff) {
      this.emitEvent('KICKOFF', this.kickoffTeam, null, `${this.kickoffTeam.toUpperCase()} team lines up for kickoff`, 0, 0);
    }
    if (this.recordReplay) {
      this.captureReplayFrame();
    }
  }

  public start(): void {
    if (this.state === 'READY') {
      this.state = 'KICKOFF';
      this.stateTimerTicks = this.pitch.kickoffDurationTicks;
      this.emitEvent('KICKOFF', this.kickoffTeam, null, `${this.kickoffTeam === 'blue' ? 'Blue' : 'Red'} team takes kickoff`, 0, 0);
    } else if (this.state === 'PAUSED' || this.state === 'HALF_TIME') {
      this.state = this.state === 'HALF_TIME' ? 'KICKOFF' : 'PLAYING';
      if (this.state === 'KICKOFF') {
        this.stateTimerTicks = this.pitch.kickoffDurationTicks;
      }
    }
  }

  public pause(): void {
    if (
      this.state === 'PLAYING' ||
      this.state === 'KICKOFF' ||
      this.state === 'GOAL_RESTART' ||
      this.state === 'SET_PIECE' ||
      this.state === 'VAR_REVIEW'
    ) {
      this.state = 'PAUSED';
    }
  }

  public stop(): void {
    this.state = 'FULL_TIME';
    this.emitEvent('FULL_TIME', null, null, `Full time: Blue ${this.score.blue} - ${this.score.red} Red`, 0, 0);
  }

  public setTeamModifiers(team: TeamSide, modifiers: TacticalModifiers | null): void {
    this.externalModifiers[team] = modifiers;
  }

  public setRules(patch: Partial<MatchRulesConfig>): void {
    this.rules = { ...this.rules, ...patch };
  }

  /**
   * Switches a single team's formation LIVE without resetting the other team, score, or match clock!
   */
  public updateTeamFormationLive(team: TeamSide, formation: FormationId): void {
    const spec = getFormation(formation, this.pitch.mode);
    this.teams[team].formation = spec.id;
    this.teams[team].customSlots = undefined;
    if (team === 'blue') this.config.blueFormation = spec.id;
    else this.config.redFormation = spec.id;

    const teamPlayers = this.players.filter((p) => p.team === team);
    for (let i = 0; i < teamPlayers.length && i < spec.slots.length; i++) {
      const p = teamPlayers[i];
      const slot = spec.slots[i];
      p.slotIndex = i;
      p.role = slot.role;
      p.group = slot.group;
      p.jerseyNumber = slot.jerseyNumber;
      p.customLabel = undefined;
    }
  }

  public applyCustomLineup(team: TeamSide, slots: Array<{
    role: PlayerState['role'];
    group: PlayerState['group'];
    jerseyNumber: number;
    customLabel?: string;
    xNorm: number;
    yNorm: number;
  }>): void {
    const baseSpec = getFormation(this.teams[team].formation, this.pitch.mode);
    const sanitized = baseSpec.slots.map((baseSlot, i) => {
      const incoming = slots[i];
      if (!incoming) return { ...baseSlot };
      return {
        ...baseSlot,
        role: incoming.role ?? baseSlot.role,
        group: incoming.group ?? baseSlot.group,
        jerseyNumber: clamp(Math.round(Number(incoming.jerseyNumber ?? baseSlot.jerseyNumber)), 1, 99),
        customLabel: incoming.customLabel?.trim() ? incoming.customLabel.trim().slice(0, 8) : undefined,
        xNorm: clamp(Number(incoming.xNorm ?? baseSlot.xNorm), -0.96, 0.85),
        yNorm: clamp(Number(incoming.yNorm ?? baseSlot.yNorm), -0.90, 0.90),
      };
    });
    this.teams[team].customSlots = sanitized;

    const attackDir = this.teams[team].attackDirection;
    const teamPlayers = this.players.filter((p) => p.team === team).sort((a, b) => a.slotIndex - b.slotIndex);
    for (let i = 0; i < teamPlayers.length && i < sanitized.length; i++) {
      const p = teamPlayers[i];
      const slot = sanitized[i];
      p.role = slot.role;
      p.group = slot.group;
      p.jerseyNumber = slot.jerseyNumber;
      p.customLabel = slot.customLabel;
      if (this.state === 'READY' || this.state === 'PAUSED') {
        const pos = getKickoffPosition(slot, attackDir, team === this.kickoffTeam, false, this.pitch);
        p.anchorX = pos.x;
        p.anchorY = pos.y;
        if (this.state === 'READY') {
          p.x = pos.x;
          p.y = pos.y;
          p.targetX = pos.x;
          p.targetY = pos.y;
        }
      }
    }
  }

  public updateTeamConfig(team: TeamSide, opts: Partial<Pick<TeamTacticalState, 'controller' | 'modelId' | 'formation'>>): void {
    if (opts.controller) this.teams[team].controller = opts.controller;
    if (opts.modelId !== undefined) this.teams[team].modelId = opts.modelId;
    if (opts.formation) {
      this.updateTeamFormationLive(team, opts.formation);
    }
  }

  public getMaxSubstitutions(): number {
    return this.pitch.mode === '11v11' ? 5 : 3;
  }

  /**
   * Performs or queues a tactical substitution:
   * - During live PLAYING state (unless immediate=true), queues the sub for the next dead ball
   *   so the outgoing player physically walks off and the incoming fresh sub walks on.
   * - During dead-ball states (SET_PIECE, GOAL_RESTART, KICKOFF), starts the walk-off -> walk-on sequence.
   */
  public substitutePlayer(team: TeamSide, outPlayerId?: string, immediate = false): PlayerState | null {
    const used = this.stats[team].substitutions ?? 0;
    const queuedForTeam =
      this.pendingSubs.filter((s) => s.team === team).length +
      (this.activeSubWalk?.team === team ? 1 : 0);
    const maxSubs = this.getMaxSubstitutions();
    if (used + queuedForTeam >= maxSubs) return null;

    const alreadyQueuedIds = new Set(
      this.pendingSubs.filter((s) => s.team === team && s.outPlayerId).map((s) => s.outPlayerId as string),
    );
    if (this.activeSubWalk?.team === team) {
      alreadyQueuedIds.add(this.activeSubWalk.playerId);
    }

    const candidates = this.players.filter(
      (p) => p.team === team && p.group !== 'GK' && !p.sentOff && !p.subWalkPhase && !alreadyQueuedIds.has(p.id),
    );
    if (candidates.length === 0) return null;

    let target: PlayerState | undefined;
    if (outPlayerId) {
      target = candidates.find((p) => p.id === outPlayerId);
    }
    if (!target) {
      target = [...candidates].sort((a, b) => a.stamina - b.stamina)[0];
    }
    if (!target) return null;

    // During live play, queue the substitution until ball goes out / match stops
    if (!immediate && this.state === 'PLAYING') {
      this.pendingSubs.push({ team, outPlayerId: target.id });
      return target;
    }

    // During dead ball, start animated sideline walk-off -> walk-on if no walk is running
    if (!immediate && (this.state === 'SET_PIECE' || this.state === 'GOAL_RESTART' || this.state === 'KICKOFF')) {
      if (!this.activeSubWalk && !target.hasBall) {
        this.startSubWalk(team, target);
        return target;
      }
      this.pendingSubs.push({ team, outPlayerId: target.id });
      return target;
    }

    // Immediate swap (READY, PAUSED, HALF_TIME, or immediate=true)
    return this.applySubSwapInstant(team, target);
  }

  private applySubSwapInstant(team: TeamSide, target: PlayerState): PlayerState {
    const used = this.stats[team].substitutions ?? 0;
    const prevStaminaPct = Math.round(target.stamina * 100);
    const oldJersey = target.jerseyNumber;
    const newJersey = Math.min(99, 20 + used + (team === 'blue' ? 0 : 10));

    target.stamina = 1.0;
    target.isStuck = false;
    target.stuckTicks = 0;
    target.yellowCards = 0;
    target.subWalkPhase = undefined;
    target.substitutionsCount = (target.substitutionsCount ?? 0) + 1;
    target.jerseyNumber = newJersey;
    target.currentAction = `Fresh sub ON (#${newJersey} for #${oldJersey})`;
    target.lastSuccessfulAction = `Substituted on (${prevStaminaPct}%→100%)`;
    target.lastSuccessfulTick = this.tick;

    this.stats[team].substitutions = used + 1;
    this.emitEvent(
      'SUBSTITUTION',
      team,
      target.id,
      `Sub (${team === 'blue' ? 'Blue' : 'Red'}): #${newJersey} ON for #${oldJersey} ${target.role} (${prevStaminaPct}% stamina)`,
      target.x,
      target.y,
    );
    return target;
  }

  private startSubWalk(team: TeamSide, target: PlayerState): void {
    const used = this.stats[team].substitutions ?? 0;
    const prevStaminaPct = Math.round(target.stamina * 100);
    const oldJersey = target.jerseyNumber;
    const newJersey = Math.min(99, 20 + used + (team === 'blue' ? 0 : 10));
    const benchX = clamp(target.x, -this.pitch.halfWidth * 0.42, this.pitch.halfWidth * 0.42);
    const benchY = this.pitch.halfHeight + 0.72;

    target.subWalkPhase = 'WALKING_OFF';
    target.hasBall = false;
    target.isPressing = false;
    target.isCover = false;
    target.targetX = benchX;
    target.targetY = benchY;
    target.rawTargetX = benchX;
    target.rawTargetY = benchY;
    target.currentAction = `Walking off for sub (#${oldJersey})`;

    this.activeSubWalk = {
      team,
      playerId: target.id,
      phase: 'WALKING_OFF',
      benchX,
      benchY,
      newJersey,
      oldJersey,
      prevStaminaPct,
      phaseTicks: 0,
    };
  }

  private drainPendingSubs(allowInstantAtBreak = false): void {
    if (allowInstantAtBreak) {
      if (this.activeSubWalk) {
        const p = getPlayerById(this.players, this.activeSubWalk.playerId);
        if (p) {
          if (this.activeSubWalk.phase === 'WALKING_OFF') {
            this.applySubSwapInstant(this.activeSubWalk.team, p);
          } else {
            p.subWalkPhase = undefined;
          }
        }
        this.activeSubWalk = null;
      }
      while (this.pendingSubs.length > 0) {
        const req = this.pendingSubs.shift()!;
        const used = this.stats[req.team].substitutions ?? 0;
        if (used >= this.getMaxSubstitutions()) continue;
        const p =
          (req.outPlayerId ? getPlayerById(this.players, req.outPlayerId) : undefined) ??
          this.players
            .filter((pl) => pl.team === req.team && pl.group !== 'GK' && !pl.sentOff)
            .sort((a, b) => a.stamina - b.stamina)[0];
        if (p) this.applySubSwapInstant(req.team, p);
      }
      return;
    }

    if (this.activeSubWalk || this.pendingSubs.length === 0) return;
    while (this.pendingSubs.length > 0) {
      const req = this.pendingSubs.shift()!;
      const used = this.stats[req.team].substitutions ?? 0;
      if (used >= this.getMaxSubstitutions()) continue;
      const p =
        (req.outPlayerId ? getPlayerById(this.players, req.outPlayerId) : undefined) ??
        this.players
          .filter((pl) => pl.team === req.team && pl.group !== 'GK' && !pl.sentOff && !pl.subWalkPhase)
          .sort((a, b) => a.stamina - b.stamina)[0];
      if (p && !p.sentOff) {
        this.startSubWalk(req.team, p);
        break;
      }
    }
  }

  private stepSubWalk(): void {
    if (!this.activeSubWalk) {
      this.drainPendingSubs(false);
      return;
    }
    const w = this.activeSubWalk;
    const p = getPlayerById(this.players, w.playerId);
    if (!p || p.sentOff) {
      this.activeSubWalk = null;
      this.drainPendingSubs(false);
      return;
    }

    w.phaseTicks++;
    if (w.phase === 'WALKING_OFF') {
      p.subWalkPhase = 'WALKING_OFF';
      p.targetX = w.benchX;
      p.targetY = w.benchY;
      p.rawTargetX = w.benchX;
      p.rawTargetY = w.benchY;
      p.currentAction = `Walking off (#${w.oldJersey})`;
      stepPlayerMovement(p, { dt: PHYSICS_DT, pitch: this.pitch, allPlayers: this.players, maxSpeedScale: 1.35, staminaDrainScale: 0 }, this.tick);

      if (Math.hypot(p.x - w.benchX, p.y - w.benchY) < 0.85 || w.phaseTicks >= 75) {
        // Player reached touchline bench: fresh substitute swaps in & starts walking onto pitch
        this.applySubSwapInstant(w.team, p);
        w.phase = 'WALKING_ON';
        w.phaseTicks = 0;
        p.subWalkPhase = 'WALKING_ON';
        const enterX = clamp(p.anchorX, -this.pitch.halfWidth + 2.5, this.pitch.halfWidth - 2.5);
        const enterY = clamp(p.anchorY, -this.pitch.halfHeight + 2.5, this.pitch.halfHeight - 2.5);
        p.targetX = enterX;
        p.targetY = enterY;
        p.rawTargetX = enterX;
        p.rawTargetY = enterY;
        p.currentAction = `Walking onto pitch (#${w.newJersey})`;
      }
    } else {
      p.subWalkPhase = 'WALKING_ON';
      const enterX = clamp(p.anchorX, -this.pitch.halfWidth + 2.5, this.pitch.halfWidth - 2.5);
      const enterY = clamp(p.anchorY, -this.pitch.halfHeight + 2.5, this.pitch.halfHeight - 2.5);
      p.targetX = enterX;
      p.targetY = enterY;
      p.rawTargetX = enterX;
      p.rawTargetY = enterY;
      p.currentAction = `Walking onto pitch (#${w.newJersey})`;
      stepPlayerMovement(p, { dt: PHYSICS_DT, pitch: this.pitch, allPlayers: this.players, maxSpeedScale: 1.35, staminaDrainScale: 0 }, this.tick);

      const insidePitch = p.y <= this.pitch.halfHeight - p.radius - 0.6;
      if ((insidePitch && Math.hypot(p.x - enterX, p.y - enterY) < 2.6) || w.phaseTicks >= 65) {
        p.subWalkPhase = undefined;
        p.y = Math.min(p.y, this.pitch.halfHeight - p.radius - 0.4);
        this.activeSubWalk = null;
        this.drainPendingSubs(false);
      }
    }
  }

  private updateStoppageAddedTime(): void {
    const halfDur = this.config.durationSeconds * 0.5;
    if (this.stoppageAccumTicks < 36) return;
    const added = clamp(
      Math.round((this.stoppageAccumTicks / PHYSICS_HZ) * 0.45),
      1,
      Math.max(2, Math.round(halfDur * 0.16)),
    );
    if (!this.halfTimeTriggered) {
      this.addedTimeHalf1 = Math.max(this.addedTimeHalf1, added);
    } else {
      this.addedTimeHalf2 = Math.max(this.addedTimeHalf2, added);
    }
  }

  public issueRedCard(player: PlayerState, reason: string, isSecondYellow = false): boolean {
    if (player.sentOff) return false;
    const activeOutfield = this.players.filter((p) => p.team === player.team && !p.sentOff && p.group !== 'GK').length;
    if (player.group === 'GK' || activeOutfield <= 1) {
      // Protect simulation integrity: fallback to yellow card if GK or only 1 outfielder remains
      this.stats[player.team].yellowCards = (this.stats[player.team].yellowCards ?? 0) + 1;
      player.yellowCards = Math.min(1, (player.yellowCards ?? 0) + 1);
      this.emitEvent('YELLOW_CARD', player.team, player.id, `Yellow card for #${player.jerseyNumber} (${reason})`, player.x, player.y);
      return false;
    }

    player.redCard = true;
    player.sentOff = true;
    player.hasBall = false;
    player.isPressing = false;
    player.isCover = false;
    player.vx = 0;
    player.vy = 0;
    player.currentAction = 'Sent off (Red Card)';
    player.x = (player.team === 'blue' ? -1 : 1) * (this.pitch.halfWidth * 0.25);
    player.y = this.pitch.halfHeight + 0.9;
    if (this.ball.ownerId === player.id) {
      clearBallOwner(this.ball, this.players);
    }

    this.stats[player.team].redCards = (this.stats[player.team].redCards ?? 0) + 1;
    const label = isSecondYellow ? `RED CARD (2nd Yellow) for #${player.jerseyNumber}` : `STRAIGHT RED CARD for #${player.jerseyNumber}`;
    this.emitEvent('RED_CARD', player.team, player.id, `${label} — ${reason}`, player.x, player.y);
    return true;
  }

  private pushMomentumSample(bonus = 0): void {
    const val = clamp(this.momentumWindow + bonus, -100, 100);
    this.momentumSeries.push({
      timeSeconds: Number(this.timeSeconds.toFixed(1)),
      momentum: Number(val.toFixed(1)),
      blueXg: Number((this.stats.blue.xGApprox ?? 0).toFixed(2)),
      redXg: Number((this.stats.red.xGApprox ?? 0).toFixed(2)),
      blueScore: this.score.blue,
      redScore: this.score.red,
    });
    if (this.momentumSeries.length > 60) {
      this.momentumSeries.shift();
    }
    this.momentumWindow *= 0.45;
  }

  private emitEvent(
    type: MatchEventType,
    team: TeamSide | null,
    playerId: string | null,
    description: string,
    x: number,
    y: number,
    targetPlayerId?: string | null,
  ): void {
    this.events.push({
      id: this.nextEventId++,
      tick: this.tick,
      timeSeconds: this.timeSeconds,
      type,
      team,
      playerId,
      targetPlayerId: targetPlayerId ?? null,
      description,
      x,
      y,
    });
    if (this.events.length > this.maxEventsBuffer) {
      const dropIdx = this.events.findIndex(
        (ev) => ev.type !== 'GOAL' && ev.type !== 'RED_CARD' && ev.type !== 'VAR_DECISION' && ev.type !== 'PENALTY_KICK',
      );
      this.events.splice(dropIdx >= 0 ? dropIdx : 0, 1);
    }
  }

  private executeKickoffTouch(): void {
    const kicking = this.kickoffTeam;
    const teamPlayers = this.players.filter((p) => p.team === kicking && !p.sentOff);
    const taker = teamPlayers.find((p) => p.group === 'FWD') ?? teamPlayers[teamPlayers.length - 1];
    const support = teamPlayers.find((p) => p.group === 'MID') ?? teamPlayers.find((p) => p.id !== taker.id && p.group !== 'GK');
    if (taker && support) {
      // Crisp kickoff pass backward/sideways into midfield pivot to start flowing play
      const dx = support.x - this.ball.x;
      const dy = support.y - this.ball.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const speed = Math.min(11.5, Math.max(8.5, d * 0.95));
      this.ball.vx = (dx / d) * speed;
      this.ball.vy = (dy / d) * speed;
      this.ball.state = 'PASSING';
      this.ball.passTargetId = support.id;
      this.ball.passOriginTeam = kicking;
      this.ball.passStartTick = this.tick;
      this.ball.lastToucherId = taker.id;
      this.ball.lastTouchTeam = kicking;
      this.ball.actionCooldownTicks = 6;
      taker.passesAttempted++;
      taker.touches++;
      taker.actionCooldownTicks = 10;
      taker.lastSuccessfulAction = `Kickoff pass to #${support.jerseyNumber}`;
      taker.lastSuccessfulTick = this.tick;
      this.stats[kicking].passesAttempted++;
      this.emitEvent('PASS_ATTEMPTED', kicking, taker.id, `#${taker.jerseyNumber} kicked off to #${support.jerseyNumber}`, 0, 0, support.id);
    }
  }

  public step(): void {
    if (this.state === 'READY' || this.state === 'PAUSED' || this.state === 'FULL_TIME') {
      return;
    }

    this.tick++;

    // Handle kickoff countdown
    if (this.state === 'KICKOFF') {
      this.stateTimerTicks--;
      if (this.stateTimerTicks <= 0) {
        this.state = 'PLAYING';
        this.restartReason = null;
        this.executeKickoffTouch();
      } else {
        // Keep team holding valid positions smoothly during kickoff pause
        runCentralizedTeamAgent('blue', this.teams.blue, this.players, this.ball, 'KICKOFF', this.kickoffTeam, this.pitch, this.tick, this.rng, this.externalModifiers.blue);
        runCentralizedTeamAgent('red', this.teams.red, this.players, this.ball, 'KICKOFF', this.kickoffTeam, this.pitch, this.tick, this.rng, this.externalModifiers.red);
        for (let i = 0; i < this.players.length; i++) {
          stepPlayerMovement(this.players[i], { dt: PHYSICS_DT, pitch: this.pitch, allPlayers: this.players }, this.tick);
        }
        resolvePlayerCollisions(this.players, this.pitch);
        if (this.recordReplay && this.tick % this.replaySampleInterval === 0) this.captureReplayFrame();
        return;
      }
    }

    // Handle VAR review dramatic check state
    if (this.state === 'VAR_REVIEW' && this.varReview) {
      this.stoppageAccumTicks++;
      this.updateStoppageAddedTime();
      this.varReview.ticksRemaining--;
      for (let i = 0; i < this.players.length; i++) {
        this.players[i].vx *= 0.80;
        this.players[i].vy *= 0.80;
      }
      if (this.varReview.ticksRemaining <= 0) {
        this.resolveVarReview(this.varReview);
      }
      if (this.recordReplay && this.tick % this.replaySampleInterval === 0) this.captureReplayFrame();
      return;
    }

    // Handle dead-ball set pieces (Throw-in, Corner Kick, Goal Kick, Free Kick, Penalty Kick)
    // Taker physically runs/walks over to the corner arc or spot before kicking! Queued subs walk off->on here.
    if (this.state === 'SET_PIECE' && this.setPiece) {
      this.stoppageAccumTicks++;
      this.updateStoppageAddedTime();
      this.drainPendingSubs(false);
      if (this.activeSubWalk) {
        this.stepSubWalk();
      } else {
        this.setPiece.ticksRemaining--;
        this.setPiece.maxWaitTicks = (this.setPiece.maxWaitTicks ?? 240) - 1;
      }

      this.ball.x = this.setPiece.x;
      this.ball.y = this.setPiece.y;
      this.ball.z = 0;
      this.ball.vx = 0;
      this.ball.vy = 0;
      this.ball.vz = 0;

      runCentralizedTeamAgent('blue', this.teams.blue, this.players, this.ball, 'SET_PIECE', this.kickoffTeam, this.pitch, this.tick, this.rng, this.externalModifiers.blue, this.setPiece, this.rules.enableLongShots);
      runCentralizedTeamAgent('red', this.teams.red, this.players, this.ball, 'SET_PIECE', this.kickoffTeam, this.pitch, this.tick, this.rng, this.externalModifiers.red, this.setPiece, this.rules.enableLongShots);

      for (let i = 0; i < this.players.length; i++) {
        if (this.players[i].subWalkPhase) continue;
        const isTaker = this.players[i].id === this.setPiece.takerId;
        stepPlayerMovement(
          this.players[i],
          { dt: PHYSICS_DT, pitch: this.pitch, allPlayers: this.players, maxSpeedScale: isTaker ? 1.18 : 1.02 },
          this.tick,
        );
      }
      resolvePlayerCollisions(this.players, this.pitch);

      const taker = getPlayerById(this.players, this.setPiece.takerId);
      const arrivalThresh = this.setPiece.kind === 'PENALTY_KICK' ? 1.85 : this.setPiece.kind === 'CORNER_KICK' ? 1.55 : 1.85;
      const takerReady = taker ? Math.hypot(taker.x - this.setPiece.x, taker.y - this.setPiece.y) <= arrivalThresh : true;
      if (!this.activeSubWalk && ((this.setPiece.ticksRemaining <= 0 && takerReady) || (this.setPiece.maxWaitTicks ?? 0) <= 0)) {
        this.executeSetPieceRestart(this.setPiece);
        this.setPiece = null;
        this.state = 'PLAYING';
        this.restartReason = null;
      }
      if (this.recordReplay && this.tick % this.replaySampleInterval === 0) this.captureReplayFrame();
      return;
    }

    // Handle goal restart pause before next kickoff (also drains queued substitutions)
    if (this.state === 'GOAL_RESTART') {
      this.stoppageAccumTicks++;
      this.updateStoppageAddedTime();
      this.drainPendingSubs(false);
      if (this.activeSubWalk) {
        this.stepSubWalk();
      } else {
        this.stateTimerTicks--;
      }
      for (let i = 0; i < this.players.length; i++) {
        if (this.players[i].subWalkPhase) continue;
        this.players[i].vx *= 0.85;
        this.players[i].vy *= 0.85;
      }
      if (!this.activeSubWalk && this.stateTimerTicks <= 0) {
        this.spawnKickoffFormation(this.kickoffTeam);
        this.state = 'KICKOFF';
        this.stateTimerTicks = this.pitch.kickoffDurationTicks;
        this.restartReason = `Kickoff (${this.kickoffTeam === 'blue' ? 'Blue' : 'Red'})`;
        this.emitEvent('KICKOFF', this.kickoffTeam, null, `${this.kickoffTeam === 'blue' ? 'Blue' : 'Red'} kickoff after goal`, 0, 0);
      }
      if (this.recordReplay && this.tick % this.replaySampleInterval === 0) this.captureReplayFrame();
      return;
    }

    // Advance authoritative match clock strictly from physics ticks
    this.timeSeconds += PHYSICS_DT;

    const halfDur = this.config.durationSeconds * 0.5;
    // Trigger half-time smoothly after added stoppage time (switch kickoff side, process queued subs)
    if (!this.halfTimeTriggered && this.timeSeconds >= halfDur + this.addedTimeHalf1) {
      this.drainPendingSubs(true);
      this.h1StoppageElapsed = Math.max(0, this.timeSeconds - halfDur);
      this.stoppageAccumTicks = 0;
      this.halfTimeTriggered = true;
      this.half = 2;
      this.kickoffTeam = 'red';
      this.emitEvent('HALF_TIME', null, null, `Half-time: Blue ${this.score.blue} - ${this.score.red} Red`, 0, 0);
      this.spawnKickoffFormation(this.kickoffTeam);
      this.state = 'KICKOFF';
      this.stateTimerTicks = this.pitch.kickoffDurationTicks;
      this.restartReason = 'Second half kickoff';
      if (this.recordReplay) this.captureReplayFrame();
      return;
    }

    // Trigger full-time cleanly after second-half added stoppage time
    const fullTimeEnd = this.config.durationSeconds + this.h1StoppageElapsed + this.addedTimeHalf2;
    if (this.timeSeconds >= fullTimeEnd) {
      this.timeSeconds = fullTimeEnd;
      this.pendingSubs = [];
      this.activeSubWalk = null;
      this.state = 'FULL_TIME';
      this.syncAggregateStats();
      this.emitEvent('FULL_TIME', null, null, `Full time: Blue ${this.score.blue} - ${this.score.red} Red`, 0, 0);
      if (this.recordReplay) this.captureReplayFrame();
      return;
    }

    // Decrement per-player action & GK parry cooldowns and reconcile ownership invariant
    for (let i = 0; i < this.players.length; i++) {
      this.players[i].hasBall = this.ball.ownerId === this.players[i].id;
      if (this.players[i].actionCooldownTicks > 0) this.players[i].actionCooldownTicks--;
      if ((this.players[i].gkParryCooldownTicks ?? 0) > 0) {
        this.players[i].gkParryCooldownTicks = (this.players[i].gkParryCooldownTicks ?? 0) - 1;
      }
    }

    const runTacticalNow =
      this.tick % TACTICAL_DECISION_INTERVAL === 0 ||
      (this.ball.state === 'SHOOTING' && this.tick === this.ball.passStartTick + 4) ||
      this.players.some(
        (p) =>
          p.hasBall &&
          ((p.group === 'GK' && (!p.gkHoldingBall || (p.gkHoldTicks ?? 0) <= 0)) ||
            (p.intent !== 'DRIBBLE' && p.intent !== 'GK_RESTART') ||
            (p.receivedPassGround && p.receivedPassTick !== undefined && this.tick - p.receivedPassTick <= 2)),
      );

    if (runTacticalNow) {
      const handleTeamOutcome = (team: TeamSide, res: ReturnType<typeof runCentralizedTeamAgent>) => {
        if (res.phaseChanged) {
          this.stats[team].tacticalTransitions++;
          if (res.phaseChanged.to === 'ATTACKING_TRANSITION' || res.phaseChanged.to === 'DEFENDING_TRANSITION') {
            this.emitEvent(
              'TACTICAL_TRANSITION',
              team,
              null,
              `${team === 'blue' ? 'Blue' : 'Red'} → ${res.phaseChanged.to.replace('_', ' ')}`,
              this.ball.x,
              this.ball.y,
            );
          }
        }
        if (res.gkSwept && this.tick - this.lastGkSweepEventTick[team] > 90) {
          this.lastGkSweepEventTick[team] = this.tick;
          this.stats[team].gkSweeps = (this.stats[team].gkSweeps ?? 0) + 1;
        }
        if (res.passEvent) {
          // Check Offside Law on 7v7 & 11v11 (disabled on 5v5 Futsal)
          const passKind = res.passEvent.kind ?? 'pass';
          if (this.rules.enableOffside && this.pitch.mode !== '5v5' && passKind !== 'cross' && this.tick - this.lastOffsideTick >= 90) {
            const opponents = this.players.filter((pl) => pl.team !== team);
            const off = detectOffside(res.passEvent.passer, res.passEvent.target, opponents, this.teams[team].attackDirection, this.pitch);
            if (off.isOffside && off.marginMeters > 0.75) {
              this.lastOffsideTick = this.tick;
              this.triggerOffsideFreeKick(team, res.passEvent.target, off.offsideLineX);
              return;
            }
          }

          this.stats[team].passesAttempted++;
          const kind = passKind;
          if (kind === 'cross') this.stats[team].crossesAttempted = (this.stats[team].crossesAttempted ?? 0) + 1;
          if (kind === 'through') this.stats[team].throughBallsAttempted = (this.stats[team].throughBallsAttempted ?? 0) + 1;

          const prog = (res.passEvent.target.x - res.passEvent.passer.x) * this.teams[team].attackDirection > 2.5;
          const pr: PassRecord = {
            id: this.nextPassId++,
            tick: this.tick,
            timeSeconds: Number(this.timeSeconds.toFixed(2)),
            team,
            fromId: res.passEvent.passer.id,
            toId: res.passEvent.target.id,
            fromX: Number(res.passEvent.passer.x.toFixed(2)),
            fromY: Number(res.passEvent.passer.y.toFixed(2)),
            toX: Number(res.passEvent.target.x.toFixed(2)),
            toY: Number(res.passEvent.target.y.toFixed(2)),
            progressive: prog || kind === 'through' || kind === 'cross',
            outcome: 'pending',
          };
          this.passRecords.push(pr);
          if (this.passRecords.length > this.maxPassRecords) this.passRecords.shift();
          this.activePassRecordId = pr.id;
          const isOneTouch = Boolean(res.passEvent.oneTouch);
          const reason = isOneTouch
            ? 'Crisp one-touch combination'
            : kind === 'cross'
              ? 'Flank cross / cutback into box'
              : kind === 'through'
                ? 'Weighted through ball into space'
                : prog
                  ? 'Progressive open lane'
                  : 'Safe possession option';
          this.recordDecision(team, res.passEvent.passer.id, isOneTouch ? 'ONE_TOUCH' : 'PASS', res.passEvent.target.id, kind, reason);
          const evType: MatchEventType =
            kind === 'cross' ? 'CROSS_ATTEMPTED' : kind === 'through' ? 'THROUGH_BALL' : 'PASS_ATTEMPTED';
          const evDesc = isOneTouch
            ? `One-touch pass by #${res.passEvent.passer.jerseyNumber} → #${res.passEvent.target.jerseyNumber}`
            : kind === 'cross'
              ? `#${res.passEvent.passer.jerseyNumber} crossed toward #${res.passEvent.target.jerseyNumber}`
              : kind === 'through'
                ? `#${res.passEvent.passer.jerseyNumber} threaded through ball to #${res.passEvent.target.jerseyNumber}`
                : `#${res.passEvent.passer.jerseyNumber} passed to #${res.passEvent.target.jerseyNumber}`;
          this.emitEvent(
            evType,
            team,
            res.passEvent.passer.id,
            evDesc,
            this.ball.x,
            this.ball.y,
            res.passEvent.target.id,
          );
        }
        if (res.shotEvent) {
          this.stats[team].shots++;
          const isOnTarget = Math.abs(res.shotEvent.targetY) <= this.pitch.goalHalfWidth - this.pitch.ballRadius * 0.15;
          if (isOnTarget) {
            this.stats[team].shotsOnTarget++;
          }
          this.stats[team].xGApprox += res.shotEvent.xG;
          this.momentumWindow = clamp(this.momentumWindow + (team === 'blue' ? 1 : -1) * (18 + res.shotEvent.xG * 35), -100, 100);
          if (res.shotEvent.isLongShot) {
            this.stats[team].longShots = (this.stats[team].longShots ?? 0) + 1;
          }
          const sr: ShotRecord = {
            id: this.nextShotId++,
            tick: this.tick,
            timeSeconds: Number(this.timeSeconds.toFixed(2)),
            team,
            shooterId: res.shotEvent.shooter.id,
            shooterJersey: res.shotEvent.shooter.jerseyNumber,
            shooterRole: res.shotEvent.shooter.role,
            x: Number(res.shotEvent.shooter.x.toFixed(2)),
            y: Number(res.shotEvent.shooter.y.toFixed(2)),
            targetX: Number(res.shotEvent.targetX.toFixed(2)),
            targetY: Number(res.shotEvent.targetY.toFixed(2)),
            xG: Number(res.shotEvent.xG.toFixed(3)),
            isLongShot: Boolean(res.shotEvent.isLongShot),
            curved: Boolean(res.shotEvent.curved),
            outcome: 'off_target',
          };
          this.shotRecords.push(sr);
          if (this.shotRecords.length > this.maxShotRecords) this.shotRecords.shift();
          this.activeShotRecordId = sr.id;
          this.recordDecision(team, res.shotEvent.shooter.id, 'SHOT', 'opp-goal', `xG ${res.shotEvent.xG.toFixed(2)}`, res.shotEvent.isLongShot ? 'Open long-range strike corridor' : 'Clear shooting angle & lane');
          this.emitEvent(
            res.shotEvent.isLongShot ? 'LONG_SHOT' : 'SHOT_ATTEMPTED',
            team,
            res.shotEvent.shooter.id,
            res.shotEvent.isLongShot
              ? `#${res.shotEvent.shooter.jerseyNumber} long-range power shot (xG ${res.shotEvent.xG.toFixed(2)})`
              : `#${res.shotEvent.shooter.jerseyNumber} shot (xG ${res.shotEvent.xG.toFixed(2)})`,
            this.ball.x,
            this.ball.y,
          );
        }
        for (let r = 0; r < res.recoveries.length; r++) {
          const rp = res.recoveries[r];
          this.stats[team].stuckRecoveries++;
          this.recordDecision(team, rp.id, 'RECOVERY', rp.role, 're-routed', 'Stuck-progress watchdog triggered');
          this.emitEvent(
            'PLAYER_RECOVERY',
            team,
            rp.id,
            `#${rp.jerseyNumber} ${rp.role} triggered stall recovery`,
            rp.x,
            rp.y,
          );
        }
      };

      const gameplayOpts = {
        shotPower: this.rules.shotPower ?? 1.12,
        finishingAccuracy: this.rules.finishingAccuracy ?? 1.12,
        enableOneTwo: this.rules.enableOneTwo ?? true,
        enableOffsideTrap: this.rules.enableOffsideTrap ?? false,
        enableHighPressTrap: this.rules.enableHighPressTrap ?? true,
        enableEarlyCrosses: this.rules.enableEarlyCrosses ?? false,
        enableDirectLongBalls: this.rules.enableDirectLongBalls ?? false,
        enableCutInside: this.rules.enableCutInside ?? true,
        enableTikiTaka: this.rules.enableTikiTaka ?? false,
        enableOffside: this.rules.enableOffside ?? (this.pitch.mode !== '5v5'),
      };
      // Alternate blue/red evaluation order so neither team systematically enjoys first-mover bias
      const blueFirst = ((Math.floor(this.tick / TACTICAL_DECISION_INTERVAL) + this.config.seed) % 2) === 0;
      const evalOrder: TeamSide[] = blueFirst ? ['blue', 'red'] : ['red', 'blue'];
      for (const side of evalOrder) {
        const res = runCentralizedTeamAgent(
          side,
          this.teams[side],
          this.players,
          this.ball,
          this.state,
          this.kickoffTeam,
          this.pitch,
          this.tick,
          this.rng,
          side === 'blue' ? this.externalModifiers.blue : this.externalModifiers.red,
          null,
          this.rules.enableLongShots,
          gameplayOpts,
        );
        handleTeamOutcome(side, res);
      }
    }

    // Layer C: Movement & Collision Resolution (30 Hz)
    const matchTempo = clamp(this.rules.matchTempo ?? 1.05, 0.75, 1.35);
    const staminaDrainScale = clamp(this.rules.staminaDrain ?? 1.0, 0.0, 2.5);
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.sentOff) {
        p.vx = 0;
        p.vy = 0;
        continue;
      }
      if (p.subWalkPhase) continue;
      const baseScale =
        p.hasBall
          ? 0.94
          : p.intent === 'COUNTER_SPRINT' || p.intent === 'OVERLAP_RUN' || p.intent === 'BOX_RUN' || p.intent === 'WALL_PASS_RUN'
            ? 1.07
            : p.intent === 'GK_INTERCEPT' || p.intent === 'GK_SWEEP'
              ? 1.12
              : p.intent === 'PRESS_PRIMARY' || p.intent === 'PRESS_SCREEN' || p.intent === 'RECEIVE_BALL' || p.intent === 'HALF_SPACE_RUN'
                ? 1.05
                : p.intent === 'FORWARD_RUN'
                  ? 1.02
                  : 0.94;
      stepPlayerMovement(
        p,
        {
          dt: PHYSICS_DT,
          pitch: this.pitch,
          allPlayers: this.players,
          maxSpeedScale: baseScale * matchTempo,
          staminaDrainScale,
        },
        this.tick,
      );
    }
    resolvePlayerCollisions(this.players, this.pitch);

    // Automatic tactical substitutions: queue fatigued players (< 42%) for next stoppage
    if (
      this.rules.enableAutoSubs &&
      this.tick % 150 === 0 &&
      this.timeSeconds > this.config.durationSeconds * 0.25
    ) {
      for (const side of ['blue', 'red'] as TeamSide[]) {
        const tired = this.players
          .filter((p) => p.team === side && p.group !== 'GK' && !p.sentOff && !p.hasBall && !p.subWalkPhase && p.stamina < 0.42)
          .sort((a, b) => a.stamina - b.stamina)[0];
        if (tired) {
          this.substitutePlayer(side, tired.id);
        }
      }
    }

    // Physics & Ball Interaction Resolution (with real dead-ball, GK catch/parry, fouls, red cards & VAR!)
    const ballRes = stepBallPhysicsAndControl(
      this.ball,
      this.players,
      this.pitch,
      PHYSICS_DT,
      this.tick,
      true,
      true,
      {
        enableFouls: this.rules.enableFouls,
        foulRate: this.rules.foulRate * 0.16,
        rngNext: () => this.rng.next(),
        gkReflex: this.rules.gkReflex ?? 0.70,
      },
    );

    if (ballRes.foulCommitted) {
      const { tackler, victim, isInPenaltyArea, isYellowCard, isStraightRed, reason } = ballRes.foulCommitted;
      this.stats[tackler.team].fouls = (this.stats[tackler.team].fouls ?? 0) + 1;
      tackler.foulsCommitted = (tackler.foulsCommitted ?? 0) + 1;
      this.emitEvent('FOUL', tackler.team, tackler.id, `Foul by #${tackler.jerseyNumber} on #${victim.jerseyNumber} (${reason})`, victim.x, victim.y, victim.id);
      if (isStraightRed) {
        this.issueRedCard(tackler, reason, false);
      } else if (isYellowCard) {
        if ((tackler.yellowCards ?? 0) >= 1) {
          this.issueRedCard(tackler, reason, true);
        } else {
          this.stats[tackler.team].yellowCards = (this.stats[tackler.team].yellowCards ?? 0) + 1;
          tackler.yellowCards = 1;
          this.emitEvent('YELLOW_CARD', tackler.team, tackler.id, `Yellow card for #${tackler.jerseyNumber}`, victim.x, victim.y);
        }
      }
      if (isInPenaltyArea) {
        if (this.rules.enableVar && this.rng.next() < this.rules.varChance) {
          this.openVarReview('PENALTY_CHECK', victim.team, victim.x, victim.y, undefined, 'PENALTY_AWARDED', `VAR Penalty check: ${reason}`);
        } else {
          this.triggerPenaltyKick(victim.team);
        }
      } else {
        this.triggerFreeKick(victim.team, victim.x, victim.y, false);
      }
      if (this.recordReplay) this.captureReplayFrame();
      return;
    }

    if (ballRes.passCompleted) {
      const { passerTeam, receiver } = ballRes.passCompleted;
      this.stats[passerTeam].passesCompleted++;
      receiver.passesCompleted++;
      if (this.activePassRecordId !== null) {
        const rec = this.passRecords.find((r) => r.id === this.activePassRecordId);
        if (rec) {
          rec.outcome = 'completed';
          rec.toId = receiver.id;
          rec.toX = Number(receiver.x.toFixed(2));
          rec.toY = Number(receiver.y.toFixed(2));
        }
        this.activePassRecordId = null;
      }
      this.emitEvent(
        'PASS_COMPLETED',
        passerTeam,
        receiver.id,
        `#${receiver.jerseyNumber} ${receiver.role} controlled pass`,
        this.ball.x,
        this.ball.y,
      );
    }

    if (ballRes.passIntercepted) {
      const { interceptor, lostTeam } = ballRes.passIntercepted;
      this.stats[interceptor.team].passInterceptions++;
      this.stats[lostTeam].turnovers++;
      if (this.activePassRecordId !== null) {
        const rec = this.passRecords.find((r) => r.id === this.activePassRecordId);
        if (rec) rec.outcome = 'intercepted';
        this.activePassRecordId = null;
      }
      this.emitEvent(
        'PASS_INTERCEPTED',
        interceptor.team,
        interceptor.id,
        `#${interceptor.jerseyNumber} intercepted pass`,
        this.ball.x,
        this.ball.y,
      );
    }

    if (ballRes.saveMade) {
      const { goalkeeper, caught, parried } = ballRes.saveMade;
      if (this.activeShotRecordId !== null) {
        const sr = this.shotRecords.find((s) => s.id === this.activeShotRecordId);
        if (sr && sr.team !== goalkeeper.team) {
          sr.outcome = 'saved';
          this.activeShotRecordId = null;
        }
      }
      this.stats[goalkeeper.team].saves++;
      if (caught) this.stats[goalkeeper.team].gkCatches = (this.stats[goalkeeper.team].gkCatches ?? 0) + 1;
      if (parried) this.stats[goalkeeper.team].gkParries = (this.stats[goalkeeper.team].gkParries ?? 0) + 1;
      this.recordDecision(goalkeeper.team, goalkeeper.id, 'SAVE', 'shot', caught ? 'caught' : 'parried', caught ? 'GK caught & held ball' : 'GK parried strong shot');
      this.emitEvent(
        caught ? 'GK_CATCH' : parried ? 'GK_PARRY' : 'SAVE',
        goalkeeper.team,
        goalkeeper.id,
        caught
          ? `#${goalkeeper.jerseyNumber} GK caught & held the ball`
          : `#${goalkeeper.jerseyNumber} GK parried the shot away`,
        goalkeeper.x,
        goalkeeper.y,
      );
    }

    if (ballRes.possessionChanged) {
      const { newTeam, player, wasTurnover } = ballRes.possessionChanged;
      if (wasTurnover) {
        this.stats[oppositeTeam(newTeam)].turnovers++;
        this.emitEvent(
          'TURNOVER',
          oppositeTeam(newTeam),
          player.id,
          `Turnover won by #${player.jerseyNumber} (${newTeam === 'blue' ? 'Blue' : 'Red'})`,
          this.ball.x,
          this.ball.y,
        );
      }
      this.emitEvent(
        'POSSESSION_CHANGED',
        newTeam,
        player.id,
        `${newTeam === 'blue' ? 'Blue' : 'Red'} gained possession (#${player.jerseyNumber})`,
        this.ball.x,
        this.ball.y,
      );
    }

    if (ballRes.goalScoredBy) {
      const scorerTeam = ballRes.goalScoredBy;
      const scorer = getPlayerById(this.players, this.ball.lastToucherId);
      // Optional dramatic VAR check on goal (goal-line / offside check)!
      if (this.rules.enableVar && this.rng.next() < this.rules.varChance * 0.65) {
        const varReason = this.pitch.mode === '5v5' ? 'GOAL_LINE_CHECK' : 'OFFSIDE_CHECK';
        const disallowed = varReason === 'OFFSIDE_CHECK' && this.rules.enableOffside && this.rng.next() < 0.24;
        this.openVarReview(
          varReason,
          scorerTeam,
          this.ball.x,
          this.ball.y,
          scorer ? scorer.x - (scorerTeam === 'blue' ? 1.5 : -1.5) : undefined,
          disallowed ? 'NO_GOAL_OFFSIDE' : 'GOAL_CONFIRMED',
          varReason === 'GOAL_LINE_CHECK' ? 'VAR checking ball over goal line' : 'VAR checking possible offside buildup',
          scorer?.id ?? null,
        );
        if (this.recordReplay) this.captureReplayFrame();
        return;
      }
      this.confirmGoalScored(scorerTeam, scorer?.id ?? null);
      if (this.recordReplay) this.captureReplayFrame();
      return;
    }

    // Trigger real Throw-in, Corner Kick, or Goal Kick on out-of-play!
    if (ballRes.outOfPlaySide) {
      this.triggerSetPieceFromOut(ballRes.outOfPlaySide);
      if (this.recordReplay) this.captureReplayFrame();
      return;
    }

    // Track possession ticks & momentum tilt
    const ballTerritory = clamp(this.ball.x / Math.max(10, this.pitch.halfWidth), -1, 1);
    if (this.ball.possessionTeam === 'blue') {
      this.stats.blue.possessionTicks++;
      this.momentumWindow = clamp(this.momentumWindow + 0.55 + Math.max(0, ballTerritory) * 0.45, -100, 100);
    } else if (this.ball.possessionTeam === 'red') {
      this.stats.red.possessionTicks++;
      this.momentumWindow = clamp(this.momentumWindow - 0.55 - Math.max(0, -ballTerritory) * 0.45, -100, 100);
    } else if (this.ball.lastTouchTeam === 'blue') {
      this.stats.blue.possessionTicks++;
      this.momentumWindow = clamp(this.momentumWindow + 0.25, -100, 100);
    } else if (this.ball.lastTouchTeam === 'red') {
      this.stats.red.possessionTicks++;
      this.momentumWindow = clamp(this.momentumWindow - 0.25, -100, 100);
    }

    // Push momentum timeline point every 60 ticks (2.0 s)
    if (this.tick % 60 === 0) {
      this.pushMomentumSample();
    }

    // Sample team shape metrics every 15 ticks (0.5 s)
    if (this.tick % 15 === 0) {
      const bs = computeTeamShapeMetrics(this.players, 'blue', this.teams.blue.attackDirection);
      const rs = computeTeamShapeMetrics(this.players, 'red', this.teams.red.attackDirection);
      this.shapeSamples++;
      this.shapeSums.blue.width += bs.widthSpread;
      this.shapeSums.blue.depth += bs.depthSpread;
      this.shapeSums.blue.sep += bs.avgSeparation;
      this.shapeSums.blue.dev += bs.avgAnchorDeviation;
      this.shapeSums.red.width += rs.widthSpread;
      this.shapeSums.red.depth += rs.depthSpread;
      this.shapeSums.red.sep += rs.avgSeparation;
      this.shapeSums.red.dev += rs.avgAnchorDeviation;
      this.syncAggregateStats();
    }

    if (this.recordReplay && this.tick % this.replaySampleInterval === 0) {
      this.captureReplayFrame();
    }
  }

  public syncAggregateStats(): void {
    const totalPoss = this.stats.blue.possessionTicks + this.stats.red.possessionTicks;
    if (totalPoss === 0) {
      this.stats.blue.possessionPct = 50;
      this.stats.red.possessionPct = 50;
    } else {
      this.stats.blue.possessionPct = (this.stats.blue.possessionTicks / totalPoss) * 100;
      this.stats.red.possessionPct = 100 - this.stats.blue.possessionPct;
    }

    for (const team of ['blue', 'red'] as TeamSide[]) {
      const tPlayers = this.players.filter((p) => p.team === team);
      const totalDist = tPlayers.reduce((sum, p) => sum + p.distanceTraveled, 0);
      const totalStatTicks = tPlayers.reduce((sum, p) => sum + p.stationaryTicks, 0);
      const orbits = tPlayers.reduce((sum, p) => sum + p.orbitCount, 0);
      const denomTicks = Math.max(1, tPlayers.length * Math.max(1, this.tick));
      this.stats[team].distanceTraveled = totalDist;
      this.stats[team].stationaryRatio = totalStatTicks / denomTicks;
      this.stats[team].orbitDetections = orbits;
      this.stats[team].goals = this.score[team];

      if (this.shapeSamples > 0) {
        this.stats[team].avgFormationWidth = this.shapeSums[team].width / this.shapeSamples;
        this.stats[team].avgFormationDepth = this.shapeSums[team].depth / this.shapeSamples;
        this.stats[team].avgPlayerSeparation = this.shapeSums[team].sep / this.shapeSamples;
        this.stats[team].avgAnchorDeviation = this.shapeSums[team].dev / this.shapeSamples;
      }
    }
  }

  private captureReplayFrame(): void {
    this.replayFrames.push({
      tick: this.tick,
      timeSeconds: Number(this.timeSeconds.toFixed(2)),
      state: this.state,
      score: { ...this.score },
      ball: {
        x: Number(this.ball.x.toFixed(2)),
        y: Number(this.ball.y.toFixed(2)),
        z: Number(this.ball.z.toFixed(2)),
        vx: Number(this.ball.vx.toFixed(2)),
        vy: Number(this.ball.vy.toFixed(2)),
        state: this.ball.state,
        ownerId: this.ball.ownerId,
        possessionTeam: this.ball.possessionTeam,
      },
      players: this.players.map((p) => ({
        id: p.id,
        team: p.team,
        jerseyNumber: p.jerseyNumber,
        role: p.role,
        group: p.group,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        vx: Number(p.vx.toFixed(2)),
        vy: Number(p.vy.toFixed(2)),
        anchorX: Number(p.anchorX.toFixed(2)),
        anchorY: Number(p.anchorY.toFixed(2)),
        targetX: Number(p.targetX.toFixed(2)),
        targetY: Number(p.targetY.toFixed(2)),
        intent: p.intent,
        hasBall: p.hasBall,
        isPressing: p.isPressing,
        isCover: p.isCover,
        isStuck: p.isStuck,
        stamina: Number(p.stamina.toFixed(2)),
        yellowCards: p.yellowCards,
        redCard: p.redCard,
        sentOff: p.sentOff,
        gkHoldingBall: p.gkHoldingBall,
        currentAction: p.currentAction,
        lastSuccessfulAction: p.lastSuccessfulAction,
      })),
      phases: {
        blue: this.teams.blue.phase,
        red: this.teams.red.phase,
      },
    });
  }

  public getSnapshot(): MatchSnapshot {
    this.syncAggregateStats();
    const halfDur = this.config.durationSeconds * 0.5;
    const fullRegularEnd = this.config.durationSeconds + this.h1StoppageElapsed;
    const addedTimeSeconds = this.half === 1 ? this.addedTimeHalf1 : this.addedTimeHalf2;
    const inStoppageTime =
      this.state !== 'FULL_TIME' &&
      ((this.half === 1 && this.timeSeconds >= halfDur) ||
        (this.half === 2 && this.timeSeconds >= fullRegularEnd));
    const pendingBlue =
      this.pendingSubs.filter((s) => s.team === 'blue').length + (this.activeSubWalk?.team === 'blue' ? 1 : 0);
    const pendingRed =
      this.pendingSubs.filter((s) => s.team === 'red').length + (this.activeSubWalk?.team === 'red' ? 1 : 0);

    return {
      tick: this.tick,
      timeSeconds: this.timeSeconds,
      durationSeconds: this.config.durationSeconds,
      half: this.half,
      state: this.state,
      mode: this.config.mode,
      seed: this.config.seed,
      pitch: this.pitch,
      score: { ...this.score },
      kickoffTeam: this.kickoffTeam,
      restartReason: this.restartReason,
      setPiece: this.setPiece ? { ...this.setPiece } : null,
      varReview: this.varReview ? { ...this.varReview } : null,
      rules: { ...this.rules },
      ball: {
        ...this.ball,
        trail: this.ball.trail.slice(-20),
      },
      players: this.players.map((p) => ({ ...p })),
      teams: {
        blue: { ...this.teams.blue, passingLanes: [...this.teams.blue.passingLanes], modifiers: { ...this.teams.blue.modifiers } },
        red: { ...this.teams.red, passingLanes: [...this.teams.red.passingLanes], modifiers: { ...this.teams.red.modifiers } },
      },
      stats: {
        blue: { ...this.stats.blue },
        red: { ...this.stats.red },
      },
      events: this.events.slice(-45),
      totalEventsCount: this.nextEventId - 1,
      momentumSeries: this.momentumSeries.slice(-60),
      pendingSubs: { blue: pendingBlue, red: pendingRed },
      addedTimeSeconds,
      inStoppageTime,
    };
  }

  private recordDecision(
    team: TeamSide,
    playerId: string,
    action: TacticalDecisionRecord['action'],
    target: string,
    outcome: string,
    reason: string,
  ): void {
    this.decisionLogs.push({
      id: this.nextDecisionId++,
      tick: this.tick,
      timeSeconds: Number(this.timeSeconds.toFixed(2)),
      team,
      playerId,
      phase: this.teams[team].phase,
      action,
      target,
      outcome,
      reason,
    });
    if (this.decisionLogs.length > this.maxDecisionLogs) {
      this.decisionLogs.shift();
    }
  }

  public getAnalysisData() {
    this.syncAggregateStats();
    return {
      mode: this.config.mode,
      seed: this.config.seed,
      durationSeconds: this.timeSeconds,
      pitch: this.pitch,
      finalScore: { ...this.score },
      stats: {
        blue: { ...this.stats.blue },
        red: { ...this.stats.red },
      },
      players: this.players.map((p) => ({
        id: p.id,
        team: p.team,
        jerseyNumber: p.jerseyNumber,
        role: p.role,
        group: p.group,
        distanceTraveled: Number(p.distanceTraveled.toFixed(1)),
        touches: p.touches,
        passesAttempted: p.passesAttempted,
        passesCompleted: p.passesCompleted,
        shotsAttempted: p.shotsAttempted,
        interceptions: p.interceptions,
        tackles: p.tackles,
        recoveryCount: p.recoveryCount,
      })),
      frames: this.replayFrames,
      passRecords: [...this.passRecords],
      shotRecords: [...this.shotRecords],
      decisionLogs: [...this.decisionLogs],
      events: [...this.events],
      momentumSeries: [...this.momentumSeries],
    };
  }

  public buildSavedReplay(id: string): SavedReplay {
    this.syncAggregateStats();
    return {
      id,
      createdAt: new Date().toISOString(),
      mode: this.config.mode,
      seed: this.config.seed,
      blueController: this.teams.blue.controller,
      redController: this.teams.red.controller,
      blueModelId: this.teams.blue.modelId,
      redModelId: this.teams.red.modelId,
      blueFormation: this.teams.blue.formation,
      redFormation: this.teams.red.formation,
      blueTacticalPreset: this.teams.blue.tacticalPreset,
      redTacticalPreset: this.teams.red.tacticalPreset,
      durationSeconds: this.timeSeconds,
      finalScore: { ...this.score },
      pitch: this.pitch,
      stats: {
        blue: { ...this.stats.blue },
        red: { ...this.stats.red },
      },
      events: [...this.events],
      frames: this.replayFrames,
      sampleRateHz: Math.round(PHYSICS_HZ / this.replaySampleInterval),
      passRecords: [...this.passRecords],
      shotRecords: [...this.shotRecords],
      decisionLogs: [...this.decisionLogs],
      momentumSeries: [...this.momentumSeries],
    };
  }

  private triggerSetPieceFromOut(side: 'top' | 'bottom' | 'left' | 'right'): void {
    const lastTeam: TeamSide = this.ball.lastTouchTeam ?? 'blue';
    const restartTeam: TeamSide = oppositeTeam(lastTeam);
    let kind: SetPieceKind = 'THROW_IN';
    let rx = clamp(this.ball.x, -this.pitch.halfWidth + 1.4, this.pitch.halfWidth - 1.4);
    let ry = clamp(this.ball.y, -this.pitch.halfHeight + 0.35, this.pitch.halfHeight - 0.35);

    if (side === 'top' || side === 'bottom') {
      kind = 'THROW_IN';
      ry = side === 'top' ? -this.pitch.halfHeight + 0.45 : this.pitch.halfHeight - 0.45;
    } else if (side === 'left') {
      // Blue's defending goal line
      if (lastTeam === 'blue') {
        kind = 'CORNER_KICK';
        rx = -this.pitch.halfWidth + 0.55;
        ry = this.ball.y < 0 ? -this.pitch.halfHeight + 0.55 : this.pitch.halfHeight - 0.55;
      } else {
        kind = 'GOAL_KICK';
        rx = -this.pitch.halfWidth + Math.min(4.2, this.pitch.penaltyAreaDepth * 0.42);
        ry = this.ball.y < 0 ? -2.0 : 2.0;
      }
    } else {
      // Red's defending goal line
      if (lastTeam === 'red') {
        kind = 'CORNER_KICK';
        rx = this.pitch.halfWidth - 0.55;
        ry = this.ball.y < 0 ? -this.pitch.halfHeight + 0.55 : this.pitch.halfHeight - 0.55;
      } else {
        kind = 'GOAL_KICK';
        rx = this.pitch.halfWidth - Math.min(4.2, this.pitch.penaltyAreaDepth * 0.42);
        ry = this.ball.y < 0 ? -2.0 : 2.0;
      }
    }

    const candidates = this.players.filter((p) => p.team === restartTeam && !p.sentOff);
    let taker: PlayerState | null = null;
    if (kind === 'GOAL_KICK') {
      taker = candidates.find((p) => p.group === 'GK') ?? candidates[0] ?? null;
    } else {
      const outfield = candidates.filter((p) => p.group !== 'GK');
      taker = outfield.sort((a, b) => Math.hypot(a.x - rx, a.y - ry) - Math.hypot(b.x - rx, b.y - ry))[0] ?? candidates[0] ?? null;
    }

    const prepTicks = kind === 'THROW_IN' ? 20 : kind === 'CORNER_KICK' ? 26 : 24;
    this.setPiece = {
      kind,
      team: restartTeam,
      x: rx,
      y: ry,
      takerId: taker?.id ?? null,
      ticksRemaining: prepTicks,
      maxWaitTicks: 240,
    };
    this.state = 'SET_PIECE';
    this.ball.x = rx;
    this.ball.y = ry;
    this.ball.z = 0;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.ball.spin = 0;
    this.ball.state = 'OUT_OF_PLAY';
    clearBallOwner(this.ball, this.players);

    const teamLabel = restartTeam === 'blue' ? 'Blue' : 'Red';
    if (kind === 'THROW_IN') {
      this.stats[restartTeam].throwIns = (this.stats[restartTeam].throwIns ?? 0) + 1;
      this.restartReason = `Throw-in (${teamLabel})`;
      this.emitEvent('THROW_IN', restartTeam, taker?.id ?? null, `${teamLabel} throw-in`, rx, ry);
    } else if (kind === 'CORNER_KICK') {
      this.stats[restartTeam].corners = (this.stats[restartTeam].corners ?? 0) + 1;
      this.restartReason = `Corner kick (${teamLabel})`;
      this.emitEvent('CORNER_KICK', restartTeam, taker?.id ?? null, `${teamLabel} corner kick`, rx, ry);
    } else {
      this.stats[restartTeam].goalKicks = (this.stats[restartTeam].goalKicks ?? 0) + 1;
      this.restartReason = `Goal kick (${teamLabel})`;
      this.emitEvent('GOAL_KICK', restartTeam, taker?.id ?? null, `${teamLabel} goal kick`, rx, ry);
    }
    this.drainPendingSubs(false);
  }

  private confirmGoalScored(scorerTeam: TeamSide, scorerId: string | null): void {
    const scorer = getPlayerById(this.players, scorerId);
    if (this.activeShotRecordId !== null) {
      const sr = this.shotRecords.find((s) => s.id === this.activeShotRecordId);
      if (sr && sr.team === scorerTeam) {
        sr.outcome = 'goal';
        this.activeShotRecordId = null;
      }
    }
    this.score[scorerTeam]++;
    this.stats[scorerTeam].goals = this.score[scorerTeam];
    this.kickoffTeam = oppositeTeam(scorerTeam);
    this.state = 'GOAL_RESTART';
    this.stateTimerTicks = this.pitch.goalRestartTicks;
    this.setPiece = null;
    this.varReview = null;
    this.restartReason = `Goal scored by ${scorerTeam === 'blue' ? 'Blue' : 'Red'}!`;
    this.emitEvent(
      'GOAL',
      scorerTeam,
      scorer?.id ?? null,
      `GOAL for ${scorerTeam === 'blue' ? 'Blue' : 'Red'}${scorer ? ` (#${scorer.jerseyNumber} ${scorer.role})` : ''} — ${this.score.blue}:${this.score.red}`,
      this.ball.x,
      this.ball.y,
    );
    this.pushMomentumSample(scorerTeam === 'blue' ? 75 : -75);
    this.drainPendingSubs(false);
  }

  public openVarReview(
    reason: VarReviewState['reason'],
    team: TeamSide,
    eventX: number,
    eventY: number,
    lineX: number | undefined,
    finalDecision: VarReviewState['decision'],
    detail: string,
    scorerId?: string | null,
  ): void {
    this.stats[team].varChecks = (this.stats[team].varChecks ?? 0) + 1;
    this.varReview = {
      id: this.nextVarId++,
      reason,
      team,
      decision: finalDecision,
      ticksRemaining: 62,
      totalTicks: 62,
      eventX,
      eventY,
      lineX,
      detail,
      scorerId: scorerId ?? null,
    };
    this.state = 'VAR_REVIEW';
    this.restartReason = `VAR: ${reason.replace(/_/g, ' ')}`;
    this.emitEvent('VAR_CHECK', team, scorerId ?? null, detail, eventX, eventY);
  }

  private resolveVarReview(review: VarReviewState): void {
    this.varReview = null;
    if (review.decision === 'GOAL_CONFIRMED') {
      this.emitEvent('VAR_DECISION', review.team, review.scorerId ?? null, 'VAR Decision: GOAL CONFIRMED', review.eventX, review.eventY);
      this.confirmGoalScored(review.team, review.scorerId ?? null);
    } else if (review.decision === 'NO_GOAL_OFFSIDE') {
      if (this.activeShotRecordId !== null) {
        const sr = this.shotRecords.find((s) => s.id === this.activeShotRecordId);
        if (sr && sr.team === review.team) {
          sr.outcome = 'disallowed';
          this.activeShotRecordId = null;
        }
      }
      this.stats[review.team].offsides = (this.stats[review.team].offsides ?? 0) + 1;
      this.emitEvent('VAR_DECISION', review.team, review.scorerId ?? null, 'VAR Decision: NO GOAL — OFFSIDE', review.eventX, review.eventY);
      const defending = oppositeTeam(review.team);
      this.triggerFreeKick(defending, clamp(review.lineX ?? review.eventX, -this.pitch.halfWidth + 4, this.pitch.halfWidth - 4), review.eventY, true);
    } else if (review.decision === 'PENALTY_AWARDED') {
      this.emitEvent('VAR_DECISION', review.team, null, 'VAR Decision: PENALTY AWARDED', review.eventX, review.eventY);
      this.triggerPenaltyKick(review.team);
    } else {
      this.emitEvent('VAR_DECISION', review.team, null, 'VAR Decision: Play on', review.eventX, review.eventY);
      this.state = 'PLAYING';
      this.restartReason = null;
    }
  }

  private triggerOffsideFreeKick(offsideTeam: TeamSide, target: PlayerState, lineX: number): void {
    this.stats[offsideTeam].offsides = (this.stats[offsideTeam].offsides ?? 0) + 1;
    const defending = oppositeTeam(offsideTeam);
    this.emitEvent('OFFSIDE', offsideTeam, target.id, `Offside called on #${target.jerseyNumber} (${offsideTeam === 'blue' ? 'Blue' : 'Red'})`, lineX, target.y);
    this.triggerFreeKick(defending, clamp(lineX, -this.pitch.halfWidth + 4, this.pitch.halfWidth - 4), clamp(target.y, -this.pitch.halfHeight + 2.5, this.pitch.halfHeight - 2.5), true);
  }

  public triggerFreeKick(team: TeamSide, x: number, y: number, isIndirect = false): void {
    const fx = clamp(x, -this.pitch.halfWidth + 3.0, this.pitch.halfWidth - 3.0);
    const fy = clamp(y, -this.pitch.halfHeight + 2.0, this.pitch.halfHeight - 2.0);
    const outfield = this.players.filter((p) => p.team === team && p.group !== 'GK' && !p.sentOff);
    const taker = outfield.sort((a, b) => Math.hypot(a.x - fx, a.y - fy) - Math.hypot(b.x - fx, b.y - fy))[0] ?? this.players.find((p) => p.team === team && !p.sentOff) ?? null;

    this.stats[team].freeKicks = (this.stats[team].freeKicks ?? 0) + 1;
    this.setPiece = {
      kind: 'FREE_KICK',
      team,
      x: fx,
      y: fy,
      takerId: taker?.id ?? null,
      ticksRemaining: 30,
      maxWaitTicks: 220,
      isIndirect,
    };
    this.state = 'SET_PIECE';
    this.ball.x = fx;
    this.ball.y = fy;
    this.ball.z = 0;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.ball.spin = 0;
    this.ball.state = 'OUT_OF_PLAY';
    clearBallOwner(this.ball, this.players);
    this.restartReason = `${isIndirect ? 'Indirect free kick' : 'Free kick'} (${team === 'blue' ? 'Blue' : 'Red'})`;
    this.emitEvent('FREE_KICK', team, taker?.id ?? null, this.restartReason, fx, fy);
    this.drainPendingSubs(false);
  }

  public triggerPenaltyKick(team: TeamSide): void {
    const attackDir = this.teams[team].attackDirection;
    const spotDist = this.pitch.mode === '5v5' ? 6.0 : this.pitch.mode === '7v7' ? 8.5 : 11.0;
    const px = attackDir * (this.pitch.halfWidth - spotDist);
    const py = 0;
    const candidates = this.players.filter((p) => p.team === team && p.group !== 'GK' && !p.sentOff);
    const taker = candidates.find((p) => p.group === 'FWD') ?? candidates[candidates.length - 1] ?? null;

    this.stats[team].penalties = (this.stats[team].penalties ?? 0) + 1;
    this.setPiece = {
      kind: 'PENALTY_KICK',
      team,
      x: px,
      y: py,
      takerId: taker?.id ?? null,
      ticksRemaining: 42,
      maxWaitTicks: 240,
    };
    this.state = 'SET_PIECE';
    this.ball.x = px;
    this.ball.y = py;
    this.ball.z = 0;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.ball.spin = 0;
    this.ball.state = 'OUT_OF_PLAY';
    clearBallOwner(this.ball, this.players);
    this.restartReason = `Penalty kick (${team === 'blue' ? 'Blue' : 'Red'})`;
    this.emitEvent('PENALTY_KICK', team, taker?.id ?? null, this.restartReason, px, py);
    this.drainPendingSubs(false);
  }

  private executeSetPieceRestart(sp: SetPieceState): void {
    const taker = getPlayerById(this.players, sp.takerId);
    const mates = this.players.filter((p) => p.team === sp.team && p.id !== sp.takerId && !p.sentOff);
    if (!taker || mates.length === 0) return;

    this.ball.x = sp.x;
    this.ball.y = sp.y;
    this.ball.z = 0;
    this.ball.vz = 0;
    this.ball.state = 'LOOSE';
    const attackDir = this.teams[sp.team].attackDirection;

    if (sp.kind === 'PENALTY_KICK') {
      const oppGoalX = attackDir * this.pitch.halfWidth;
      const sideSign = this.rng.next() < 0.5 ? -1 : 1;
      const aimY = sideSign * this.rng.range(this.pitch.goalHalfWidth * 0.42, this.pitch.goalHalfWidth * 0.88);
      executeShot(this.ball, this.players, taker, oppGoalX, aimY, this.pitch, this.tick, 0.96, 1.35, sideSign * -2.2 * attackDir);
      this.stats[sp.team].shots++;
      this.stats[sp.team].shotsOnTarget++;
      this.stats[sp.team].xGApprox += 0.78;
      this.emitEvent('SHOT_ATTEMPTED', sp.team, taker.id, `#${taker.jerseyNumber} struck penalty kick!`, sp.x, sp.y);
      return;
    }

    if (sp.kind === 'FREE_KICK') {
      const oppGoalX = attackDir * this.pitch.halfWidth;
      const distGoal = Math.hypot(oppGoalX - sp.x, -sp.y);
      const canDirectShoot = !sp.isIndirect && distGoal < this.pitch.halfWidth * (this.pitch.mode === '5v5' ? 0.75 : 0.68);
      if (canDirectShoot && this.rng.next() < 0.65) {
        const cornerSign = sp.y >= 0 ? -1 : 1;
        const aimY = cornerSign * this.pitch.goalHalfWidth * 0.68;
        executeShot(this.ball, this.players, taker, oppGoalX, aimY, this.pitch, this.tick, 0.95, 2.8, cornerSign * 3.8 * attackDir);
        this.stats[sp.team].shots++;
        this.stats[sp.team].shotsOnTarget++;
        this.stats[sp.team].longShots = (this.stats[sp.team].longShots ?? 0) + 1;
        this.emitEvent('LONG_SHOT', sp.team, taker.id, `#${taker.jerseyNumber} curled free kick toward goal`, sp.x, sp.y);
        return;
      }
      const opponents = this.players.filter((p) => p.team !== sp.team && !p.sentOff);
      const oppAttXs = opponents.map((o) => o.x * attackDir).sort((a, b) => b - a);
      const offsideLineAttX = oppAttXs.length >= 2 ? Math.max(0, oppAttXs[1], sp.x * attackDir) : this.pitch.halfWidth * 0.9;
      const outfieldMates = mates.filter((p) => p.group !== 'GK');
      const onsideMates =
        this.rules.enableOffside && this.pitch.mode !== '5v5'
          ? outfieldMates.filter((p) => {
              const pAtt = p.x * attackDir;
              return pAtt <= 0.35 || pAtt <= Math.max(sp.x * attackDir + 0.45, offsideLineAttX - 0.15);
            })
          : outfieldMates;
      const candidates = onsideMates.length > 0 ? onsideMates : outfieldMates.length > 0 ? outfieldMates : mates;
      // Prefer open teammates at a clean progressive passing distance rather than forcing straight to the furthest striker
      const scored = candidates
        .map((m) => {
          const d = Math.hypot(m.x - sp.x, m.y - sp.y);
          let space = Infinity;
          for (const o of opponents) {
            const od = Math.hypot(o.x - m.x, o.y - m.y);
            if (od < space) space = od;
          }
          const prog = (m.x - sp.x) * attackDir;
          const distPenalty = Math.abs(d - 16) * 0.08;
          return { m, score: clamp(space / 5.0, 0, 1.5) * 1.4 + clamp(prog / 18, -0.4, 0.8) - distPenalty };
        })
        .sort((a, b) => b.score - a.score);
      const target = scored[0]?.m ?? mates[0];
      const kickDist = Math.hypot(target.x - sp.x, target.y - sp.y);
      executePass(this.ball, this.players, taker, target, this.pitch, this.tick, 1.04, kickDist > 24 ? 3.5 : 0.4);
      this.stats[sp.team].passesAttempted++;
      return;
    }

    if (sp.kind === 'THROW_IN') {
      const target =
        mates
          .filter((p) => p.group !== 'GK')
          .sort((a, b) => Math.hypot(a.x - sp.x, a.y - sp.y) - Math.hypot(b.x - sp.x, b.y - sp.y))[0] ?? mates[0];
      executePass(this.ball, this.players, taker, target, this.pitch, this.tick, 0.96, 1.8);
      this.stats[sp.team].passesAttempted++;
      return;
    }

    if (sp.kind === 'CORNER_KICK') {
      const inDir = Math.sign(-sp.x) || -1;
      const boxTargetX = clamp(sp.x + inDir * this.pitch.penaltyAreaDepth * 0.56, -this.pitch.halfWidth + 2, this.pitch.halfWidth - 2);
      const boxTargetY = this.rng.range(-this.pitch.goalHalfWidth * 0.95, this.pitch.goalHalfWidth * 0.95);
      const target =
        mates
          .filter((p) => p.group !== 'GK')
          .sort((a, b) => Math.hypot(a.x - boxTargetX, a.y - boxTargetY) - Math.hypot(b.x - boxTargetX, b.y - boxTargetY))[0] ?? mates[0];
      executeCross(this.ball, this.players, taker, target.x, target.y, target, this.pitch, this.tick, true);
      this.ball.spin = Math.sign(sp.y) * -2.8 * attackDir; // natural in-swinging corner curl
      this.stats[sp.team].passesAttempted++;
      this.stats[sp.team].crossesAttempted = (this.stats[sp.team].crossesAttempted ?? 0) + 1;
      return;
    }

    // GOAL_KICK: short to open defender or lofted ball up flank
    const shortDef = mates
      .filter((p) => p.group === 'DEF')
      .sort((a, b) => Math.hypot(a.x - sp.x, a.y - sp.y) - Math.hypot(b.x - sp.x, b.y - sp.y))[0];
    const target = shortDef ?? mates[0];
    const longKick = this.rng.next() < 0.42;
    if (longKick) {
      const fwd = mates.filter((p) => p.group === 'FWD' || p.group === 'MID').sort((a, b) => Math.hypot(b.x - sp.x, b.y - sp.y) - Math.hypot(a.x - sp.x, a.y - sp.y))[0] ?? target;
      executePass(this.ball, this.players, taker, fwd, this.pitch, this.tick, 1.12, 5.2);
    } else {
      executePass(this.ball, this.players, taker, target, this.pitch, this.tick, 0.98, 0.8);
    }
    this.stats[sp.team].passesAttempted++;
  }
}
