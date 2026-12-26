export type GameMode = '5v5' | '7v7' | '11v11';

export type TeamSide = 'blue' | 'red';

export type PlayerRole =
  | 'GK'
  | 'DEF-L'
  | 'DEF-R'
  | 'CB-L'
  | 'CB-R'
  | 'CB'
  | 'LB'
  | 'RB'
  | 'LWB'
  | 'RWB'
  | 'MID'
  | 'MID-L'
  | 'MID-R'
  | 'DM'
  | 'CM-L'
  | 'CM-R'
  | 'CM'
  | 'CAM'
  | 'LW'
  | 'RW'
  | 'LM'
  | 'RM'
  | 'FW-L'
  | 'FW-R'
  | 'ST';

export type RoleGroup = 'GK' | 'DEF' | 'MID' | 'FWD';

export type FormationId =
  | '1-2-1-1'
  | '1-1-2-1'
  | '1-3-1'
  | '1-2-2'
  | '1-1-1-2'
  | '1-2-2-2'
  | '1-3-2-1'
  | '1-2-3-1'
  | '1-3-1-2'
  | '1-2-1-3'
  | '4-3-3'
  | '4-4-2'
  | '4-2-3-1'
  | '3-5-2'
  | '3-4-3'
  | '5-3-2'
  | '4-1-4-1';

export type SetPieceKind = 'THROW_IN' | 'CORNER_KICK' | 'GOAL_KICK' | 'FREE_KICK' | 'PENALTY_KICK';

export interface SetPieceState {
  kind: SetPieceKind;
  team: TeamSide;
  x: number;
  y: number;
  takerId: string | null;
  ticksRemaining: number;
  maxWaitTicks?: number;
  isIndirect?: boolean;
}

export type VarReason = 'OFFSIDE_CHECK' | 'PENALTY_CHECK' | 'GOAL_LINE_CHECK';
export type VarDecision = 'PENDING' | 'GOAL_CONFIRMED' | 'NO_GOAL_OFFSIDE' | 'PENALTY_AWARDED' | 'NO_PENALTY' | 'FREE_KICK';

export interface VarReviewState {
  id: number;
  reason: VarReason;
  team: TeamSide;
  decision: VarDecision;
  ticksRemaining: number;
  totalTicks: number;
  eventX: number;
  eventY: number;
  lineX?: number;
  detail: string;
  scorerId?: string | null;
}

export interface MatchRulesConfig {
  enableOffside: boolean;
  enableFouls: boolean;
  enableVar: boolean;
  enableLongShots: boolean;
  foulRate: number;
  varChance: number;
  // Realism vs Arcade gameplay balance sliders
  gkReflex: number;          // 0.35 (easy to beat) -> 1.40 (wall keeper)
  shotPower: number;         // 0.70 -> 1.40
  finishingAccuracy: number; // 0.40 -> 1.50
  matchTempo: number;        // 0.75 -> 1.35
  staminaDrain: number;      // 0.00 -> 2.00
  enableAutoSubs: boolean;
  // Play-style mechanisms
  enableOneTwo?: boolean;          // Bật tường 1-2 (give-and-go)
  enableOffsideTrap?: boolean;     // Bẫy việt vị đồng bộ hàng thủ
  enableHighPressTrap?: boolean;   // Bẫy pressing kèm người sàng lọc tuyến 2
  enableEarlyCrosses?: boolean;    // Tạt sớm từ biên sâu
  enableDirectLongBalls?: boolean; // Bóng dài vượt tuyến / đổi cánh bổng
  enableCutInside?: boolean;       // Tiền đạo cánh cắt vào trung lộ sút
  enableTikiTaka?: boolean;        // Phối hợp ngắn nhanh, giữ cự ly tam giác
}

export type GameplayPresetId = 'realistic' | 'balanced' | 'arcade';

export const GAMEPLAY_PRESETS: Record<GameplayPresetId, Pick<MatchRulesConfig, 'gkReflex' | 'shotPower' | 'finishingAccuracy' | 'matchTempo' | 'staminaDrain'>> = {
  realistic: { gkReflex: 0.82, shotPower: 1.05, finishingAccuracy: 1.02, matchTempo: 1.0, staminaDrain: 1.15 },
  balanced: { gkReflex: 0.70, shotPower: 1.12, finishingAccuracy: 1.12, matchTempo: 1.05, staminaDrain: 1.0 },
  arcade: { gkReflex: 0.48, shotPower: 1.32, finishingAccuracy: 1.38, matchTempo: 1.22, staminaDrain: 0.35 },
};

export interface MomentumPoint {
  timeSeconds: number;
  /** -100 (Red dominance) to +100 (Blue dominance) */
  momentum: number;
  blueXg: number;
  redXg: number;
  blueScore: number;
  redScore: number;
}

export const DEFAULT_MATCH_RULES: MatchRulesConfig = {
  enableOffside: true,
  enableFouls: true,
  enableVar: true,
  enableLongShots: true,
  foulRate: 0.16,
  varChance: 0.42,
  gkReflex: 0.70,
  shotPower: 1.12,
  finishingAccuracy: 1.12,
  matchTempo: 1.05,
  staminaDrain: 1.0,
  enableAutoSubs: true,
  enableOneTwo: true,
  enableOffsideTrap: false,
  enableHighPressTrap: true,
  enableEarlyCrosses: false,
  enableDirectLongBalls: false,
  enableCutInside: true,
  enableTikiTaka: false,
};

export const OFFICIAL_MATCH_MINUTES: Record<GameMode, number> = {
  '5v5': 40,
  '7v7': 60,
  '11v11': 90,
};

export function getDisplayLawClock(timeSeconds: number, durationSeconds: number, mode: GameMode): {
  displaySeconds: number;
  totalDisplaySeconds: number;
  scaleFactor: number;
  formatted: string;
  totalFormatted: string;
} {
  const totalDisplaySeconds = OFFICIAL_MATCH_MINUTES[mode] * 60;
  const safeDur = Math.max(1, durationSeconds);
  const scaleFactor = totalDisplaySeconds / safeDur;
  const displaySeconds = Math.min(totalDisplaySeconds, Math.max(0, timeSeconds * scaleFactor));
  const fmt = (sec: number) => {
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };
  return {
    displaySeconds,
    totalDisplaySeconds,
    scaleFactor,
    formatted: fmt(displaySeconds),
    totalFormatted: `${OFFICIAL_MATCH_MINUTES[mode]}:00`,
  };
}

export type MatchState =
  | 'READY'
  | 'KICKOFF'
  | 'PLAYING'
  | 'SET_PIECE'
  | 'VAR_REVIEW'
  | 'GOAL_RESTART'
  | 'PAUSED'
  | 'HALF_TIME'
  | 'FULL_TIME';

export type MatchPhase =
  | 'KICKOFF'
  | 'ATTACKING'
  | 'DEFENDING'
  | 'ATTACKING_TRANSITION'
  | 'DEFENDING_TRANSITION'
  | 'SET_PIECE'
  | 'GOAL_RESTART'
  | 'HALF_TIME'
  | 'FULL_TIME';

export type BallState =
  | 'LOOSE'
  | 'APPROACHING_CONTROL'
  | 'CONTROLLED'
  | 'PASSING'
  | 'SHOOTING'
  | 'AIRBORNE'
  | 'OUT_OF_PLAY'
  | 'GOAL_RESTART';

export type PlayerIntent =
  | 'HOLD_ANCHOR'
  | 'SUPPORT_RUN'
  | 'WIDTH_HOLD'
  | 'FORWARD_RUN'
  | 'OVERLAP_RUN'
  | 'DROP_DEEP'
  | 'BOX_RUN'
  | 'WALL_PASS_RUN'
  | 'HALF_SPACE_RUN'
  | 'COUNTER_SPRINT'
  | 'RECEIVE_BALL'
  | 'DRIBBLE'
  | 'TURN_WITH_BALL'
  | 'ONE_TOUCH_PASS'
  | 'PASS'
  | 'CROSS'
  | 'THROUGH_BALL'
  | 'SHOOT'
  | 'PRESS_PRIMARY'
  | 'PRESS_SCREEN'
  | 'COVER'
  | 'MARK_OPPONENT'
  | 'RECOVER_SHAPE'
  | 'GK_GUARD'
  | 'GK_SWEEP'
  | 'GK_INTERCEPT'
  | 'GK_RESTART'
  | 'SET_PIECE_TAKE'
  | 'SET_PIECE_HOLD'
  | 'KICKOFF_HOLD'
  | 'KICKOFF_TAKE'
  | 'STUCK_RECOVERY';

export type ControllerKind = 'scripted' | 'ppo';

export interface Vec2 {
  x: number;
  y: number;
}

export interface PitchConfig {
  mode: GameMode;
  playersPerTeam: number;
  width: number; // X span in meters
  height: number; // Y span in meters
  halfWidth: number;
  halfHeight: number;
  goalWidth: number;
  goalHalfWidth: number;
  goalDepth: number;
  centerCircleRadius: number;
  penaltyAreaDepth: number;
  penaltyAreaWidth: number;
  playerRadius: number;
  ballRadius: number;
  defaultFormation: FormationId;
  maxPlayerSpeed: number;
  playerAccel: number;
  playerDecel: number;
  ballFriction: number; // speed multiplier per second decay factor
  ballMaxSpeed: number;
  kickoffDurationTicks: number;
  goalRestartTicks: number;
  matchDurationSeconds: number;
}

export interface FormationSlot {
  role: PlayerRole;
  group: RoleGroup;
  jerseyNumber: number;
  customLabel?: string;
  /** Canonical attacking normalized anchor: x in [-1, 1] (-1 own goal, +1 opp goal), y in [-1, 1] (-1 top/left, +1 bottom/right) */
  xNorm: number;
  yNorm: number;
  /** Attack shift multipliers relative to ball */
  attackShiftX: number;
  attackShiftY: number;
  /** Defense shift multipliers relative to ball */
  defenseShiftX: number;
  defenseShiftY: number;
}

export interface FormationSpec {
  id: FormationId;
  name: string;
  mode: GameMode;
  slots: FormationSlot[];
}

export interface TacticalModifiers {
  /** -1 (deep compact block) to +1 (high aggressive line) */
  defensiveLine: number;
  /** -1 (narrow) to +1 (wide) */
  width: number;
  /** -1 (contain/low press) to +1 (intense high press) */
  pressingIntensity: number;
  /** -1 (safe possession) to +1 (direct forward progression) */
  progressionBias: number;
  /** -1 (patient shot selection) to +1 (shoot more readily) */
  shootBias: number;
  /** -1 (dribble/carry bias) to +1 (quick pass bias) */
  passBias: number;
}

export const DEFAULT_TACTICAL_MODIFIERS: TacticalModifiers = {
  defensiveLine: 0,
  width: 0,
  pressingIntensity: 0,
  progressionBias: 0,
  shootBias: 0,
  passBias: 0,
};

export interface PlayerState {
  id: string;
  team: TeamSide;
  slotIndex: number;
  jerseyNumber: number;
  role: PlayerRole;
  customLabel?: string;
  group: RoleGroup;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingX: number;
  facingY: number;
  radius: number;
  stamina: number;
  /** Logical home anchor in world meters (computed from formation + attack dir) */
  anchorX: number;
  anchorY: number;
  /** Smoothed active movement destination in world meters */
  targetX: number;
  targetY: number;
  /** Previous decision raw target for hysteresis */
  rawTargetX: number;
  rawTargetY: number;
  intent: PlayerIntent;
  intentStartedTick: number;
  currentAction: string;
  actionCooldownTicks: number;
  lastSuccessfulAction: string;
  lastSuccessfulTick: number;
  /** Stuck detection bookkeeping */
  stuckTicks: number;
  lastProgressDist: number;
  lastProgressTick: number;
  isStuck: boolean;
  recoveryCount: number;
  /** Orbit detection bookkeeping */
  angleAccum: number;
  lastAngleToTarget: number;
  orbitTicks: number;
  orbitCount: number;
  hasBall: boolean;
  isPressing: boolean;
  isCover: boolean;
  markingPlayerId: string | null;
  distanceTraveled: number;
  stationaryTicks: number;
  touches: number;
  passesAttempted: number;
  passesCompleted: number;
  shotsAttempted: number;
  interceptions: number;
  tackles: number;
  gkHoldingBall?: boolean;
  gkHoldTicks?: number;
  gkParryCooldownTicks?: number;
  foulsCommitted?: number;
  yellowCards?: number;
  redCard?: boolean;
  sentOff?: boolean;
  substitutionsCount?: number;
  subWalkPhase?: 'WALKING_OFF' | 'WALKING_ON';
  lastPassBurstUntilTick?: number;
  receivedPassTick?: number;
  receivedPassGround?: boolean;
  pendingPassTargetId?: string | null;
  pendingPassKind?: 'pass' | 'cross' | 'through';
  pendingPassTargetX?: number;
  pendingPassTargetY?: number;
  pendingPassStartedTick?: number;
}

export interface BallEntity {
  x: number;
  y: number;
  z: number; // height above turf in meters (0 = ground)
  vx: number;
  vy: number;
  vz: number;
  spin?: number; // rad/s lateral magnus spin for curved shots & crosses
  radius: number;
  state: BallState;
  ownerId: string | null;
  possessionTeam: TeamSide | null;
  lastToucherId: string | null;
  lastTouchTeam: TeamSide | null;
  lastParryById?: string | null;
  lastParryTick?: number;
  passTargetId: string | null;
  passOriginTeam: TeamSide | null;
  passStartTick: number;
  passOriginX: number;
  passOriginY: number;
  actionCooldownTicks: number;
  trail: Vec2[];
  /** Previous position for continuous goal-line crossing detection */
  prevX: number;
  prevY: number;
}

export type MatchEventType =
  | 'KICKOFF'
  | 'PASS_ATTEMPTED'
  | 'PASS_COMPLETED'
  | 'PASS_INTERCEPTED'
  | 'CROSS_ATTEMPTED'
  | 'THROUGH_BALL'
  | 'SHOT_ATTEMPTED'
  | 'LONG_SHOT'
  | 'SAVE'
  | 'GK_CATCH'
  | 'GK_PARRY'
  | 'GOAL'
  | 'THROW_IN'
  | 'CORNER_KICK'
  | 'GOAL_KICK'
  | 'FREE_KICK'
  | 'PENALTY_KICK'
  | 'OFFSIDE'
  | 'FOUL'
  | 'YELLOW_CARD'
  | 'RED_CARD'
  | 'SUBSTITUTION'
  | 'VAR_CHECK'
  | 'VAR_DECISION'
  | 'TURNOVER'
  | 'POSSESSION_CHANGED'
  | 'TACTICAL_TRANSITION'
  | 'PLAYER_RECOVERY'
  | 'OUT_OF_PLAY'
  | 'HALF_TIME'
  | 'FULL_TIME';

export interface MatchEvent {
  id: number;
  tick: number;
  timeSeconds: number;
  type: MatchEventType;
  team: TeamSide | null;
  playerId: string | null;
  targetPlayerId?: string | null;
  description: string;
  x: number;
  y: number;
}

export interface PassRecord {
  id: number;
  tick: number;
  timeSeconds: number;
  team: TeamSide;
  fromId: string;
  toId: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  progressive: boolean;
  outcome: 'pending' | 'completed' | 'intercepted' | 'incomplete';
}

export interface TacticalDecisionRecord {
  id: number;
  tick: number;
  timeSeconds: number;
  team: TeamSide;
  playerId: string;
  phase: MatchPhase;
  action: 'PASS' | 'ONE_TOUCH' | 'SHOT' | 'RECOVERY' | 'TRANSITION' | 'SAVE' | 'GOAL';
  target: string;
  outcome: string;
  reason: string;
}

export interface ShotRecord {
  id: number;
  tick: number;
  timeSeconds: number;
  team: TeamSide;
  shooterId: string;
  shooterJersey: number;
  shooterRole: PlayerRole;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  xG: number;
  isLongShot: boolean;
  curved: boolean;
  outcome: 'goal' | 'saved' | 'off_target' | 'disallowed';
}

export interface PassingLaneDebug {
  fromId: string;
  toId: string;
  team: TeamSide;
  score: number;
  blocked: boolean;
}

export interface TeamTacticalState {
  team: TeamSide;
  phase: MatchPhase;
  previousPhase: MatchPhase;
  phaseEnteredTick: number;
  controller: ControllerKind;
  modelId: string | null;
  formation: FormationId;
  customSlots?: FormationSlot[];
  tacticalPreset?: string;
  attackDirection: 1 | -1; // +1 attacks +X (right), -1 attacks -X (left)
  primaryPresserId: string | null;
  coverPlayerId: string | null;
  defensiveLineX: number;
  widthSpread: number;
  depthSpread: number;
  avgSeparation: number;
  modifiers: TacticalModifiers;
  passingLanes: PassingLaneDebug[];
  collapseWarnings: number;
}

export interface TeamMatchStats {
  goals: number;
  shots: number;
  shotsOnTarget: number;
  saves: number;
  passesAttempted: number;
  passesCompleted: number;
  passInterceptions: number;
  turnovers: number;
  possessionTicks: number;
  possessionPct: number;
  distanceTraveled: number;
  stationaryRatio: number;
  avgFormationWidth: number;
  avgFormationDepth: number;
  avgPlayerSeparation: number;
  avgAnchorDeviation: number;
  stuckRecoveries: number;
  orbitDetections: number;
  tacticalTransitions: number;
  xGApprox: number;
  crossesAttempted?: number;
  throughBallsAttempted?: number;
  throwIns?: number;
  corners?: number;
  goalKicks?: number;
  gkSweeps?: number;
  gkCatches?: number;
  gkParries?: number;
  fouls?: number;
  offsides?: number;
  freeKicks?: number;
  penalties?: number;
  yellowCards?: number;
  redCards?: number;
  substitutions?: number;
  varChecks?: number;
  longShots?: number;
}

export interface MatchConfig {
  mode: GameMode;
  seed: number;
  durationSeconds: number;
  blueFormation: FormationId;
  redFormation: FormationId;
  blueController: ControllerKind;
  redController: ControllerKind;
  blueModelId?: string | null;
  redModelId?: string | null;
  blueTacticalPreset?: string;
  redTacticalPreset?: string;
  blueTacticalModifiers?: TacticalModifiers;
  redTacticalModifiers?: TacticalModifiers;
  speedMultiplier?: number;
  rules?: Partial<MatchRulesConfig>;
}

export interface MatchSnapshot {
  tick: number;
  timeSeconds: number;
  durationSeconds: number;
  half: 1 | 2;
  state: MatchState;
  mode: GameMode;
  seed: number;
  pitch: PitchConfig;
  score: { blue: number; red: number };
  kickoffTeam: TeamSide;
  restartReason: string | null;
  setPiece?: SetPieceState | null;
  varReview?: VarReviewState | null;
  rules?: MatchRulesConfig;
  ball: BallEntity;
  players: PlayerState[];
  teams: {
    blue: TeamTacticalState;
    red: TeamTacticalState;
  };
  stats: {
    blue: TeamMatchStats;
    red: TeamMatchStats;
  };
  events: MatchEvent[];
  totalEventsCount: number;
  momentumSeries?: MomentumPoint[];
  pendingSubs?: { blue: number; red: number };
  addedTimeSeconds?: number;
  inStoppageTime?: boolean;
}

export interface ReplayFrame {
  tick: number;
  timeSeconds: number;
  state: MatchState;
  score: { blue: number; red: number };
  ball: { x: number; y: number; z?: number; vx: number; vy: number; state: BallState; ownerId: string | null; possessionTeam: TeamSide | null };
  players: Array<{
    id: string;
    team: TeamSide;
    jerseyNumber: number;
    role: PlayerRole;
    group: RoleGroup;
    x: number;
    y: number;
    vx: number;
    vy: number;
    anchorX: number;
    anchorY: number;
    targetX: number;
    targetY: number;
    intent: PlayerIntent;
    hasBall: boolean;
    isPressing: boolean;
    isCover: boolean;
    isStuck: boolean;
    stamina?: number;
    yellowCards?: number;
    redCard?: boolean;
    sentOff?: boolean;
    gkHoldingBall?: boolean;
    currentAction: string;
    lastSuccessfulAction: string;
  }>;
  phases: { blue: MatchPhase; red: MatchPhase };
}

export interface SavedReplay {
  id: string;
  createdAt: string;
  mode: GameMode;
  seed: number;
  blueController: ControllerKind;
  redController: ControllerKind;
  blueModelId: string | null;
  redModelId: string | null;
  blueFormation: FormationId;
  redFormation: FormationId;
  blueTacticalPreset?: string;
  redTacticalPreset?: string;
  durationSeconds: number;
  finalScore: { blue: number; red: number };
  pitch: PitchConfig;
  stats: { blue: TeamMatchStats; red: TeamMatchStats };
  events: MatchEvent[];
  frames: ReplayFrame[];
  sampleRateHz: number;
  passRecords?: PassRecord[];
  shotRecords?: ShotRecord[];
  decisionLogs?: TacticalDecisionRecord[];
  momentumSeries?: MomentumPoint[];
}

export const PHYSICS_HZ = 30;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export const TACTICAL_DECISION_INTERVAL = 5; // 6 Hz tactical updates

export function getPitchConfig(mode: GameMode): PitchConfig {
  switch (mode) {
    case '5v5':
      return {
        mode: '5v5',
        playersPerTeam: 5,
        width: 44,
        height: 26,
        halfWidth: 22,
        halfHeight: 13,
        goalWidth: 5.4,
        goalHalfWidth: 2.7,
        goalDepth: 1.8,
        centerCircleRadius: 4.0,
        penaltyAreaDepth: 7.5,
        penaltyAreaWidth: 13.5,
        playerRadius: 0.78,
        ballRadius: 0.34,
        defaultFormation: '1-2-1-1',
        maxPlayerSpeed: 6.4,
        playerAccel: 17.5,
        playerDecel: 20.0,
        ballFriction: 0.28, // ~72% speed retained per sec -> rolls smoothly ~18-24m on strong pass
        ballMaxSpeed: 21.0,
        kickoffDurationTicks: 18,
        goalRestartTicks: 42,
        matchDurationSeconds: 180, // 3-min fast tactical match
      };
    case '7v7':
      return {
        mode: '7v7',
        playersPerTeam: 7,
        width: 64,
        height: 40,
        halfWidth: 32,
        halfHeight: 20,
        goalWidth: 6.4,
        goalHalfWidth: 3.2,
        goalDepth: 2.0,
        centerCircleRadius: 5.5,
        penaltyAreaDepth: 10.5,
        penaltyAreaWidth: 18.0,
        playerRadius: 0.82,
        ballRadius: 0.36,
        defaultFormation: '1-2-2-2',
        maxPlayerSpeed: 7.2,
        playerAccel: 18.0,
        playerDecel: 20.5,
        ballFriction: 0.25,
        ballMaxSpeed: 29.0,
        kickoffDurationTicks: 18,
        goalRestartTicks: 42,
        matchDurationSeconds: 240,
      };
    case '11v11':
      return {
        mode: '11v11',
        playersPerTeam: 11,
        width: 105,
        height: 68,
        halfWidth: 52.5,
        halfHeight: 34,
        goalWidth: 7.32,
        goalHalfWidth: 3.66,
        goalDepth: 2.4,
        centerCircleRadius: 9.15,
        penaltyAreaDepth: 16.5,
        penaltyAreaWidth: 40.3,
        playerRadius: 0.92,
        ballRadius: 0.42,
        defaultFormation: '4-3-3',
        maxPlayerSpeed: 8.6,
        playerAccel: 21.5,
        playerDecel: 23.5,
        ballFriction: 0.26,
        ballMaxSpeed: 34.5,
        kickoffDurationTicks: 20,
        goalRestartTicks: 45,
        matchDurationSeconds: 300,
      };
  }
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

export function oppositeTeam(team: TeamSide): TeamSide {
  return team === 'blue' ? 'red' : 'blue';
}
