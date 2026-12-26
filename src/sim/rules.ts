import { BallEntity, clamp, MatchPhase, PitchConfig, PlayerState, TacticalModifiers, TeamSide } from './types';

export interface OffsideCheckResult {
  isOffside: boolean;
  offsideLineX: number;
  receiverX: number;
  marginMeters: number;
}

export interface FoulCheckResult {
  isFoul: boolean;
  isInPenaltyArea: boolean;
  isYellowCard: boolean;
  isStraightRed?: boolean;
  reason: string;
}

/**
 * Checks whether a world coordinate is inside a team's defending penalty area.
 * - 5v5 Futsal: official semicircular/rounded D-shaped arc centered on goal mouth.
 * - 7v7 / 11v11: official rectangular penalty area.
 */
export function isInsidePenaltyArea(
  x: number,
  y: number,
  defendingTeam: TeamSide,
  pitch: PitchConfig,
): boolean {
  const goalX = defendingTeam === 'blue' ? -pitch.halfWidth : pitch.halfWidth;
  const dx = Math.abs(x - goalX);
  const inFront = defendingTeam === 'blue' ? x >= goalX - 0.1 : x <= goalX + 0.1;
  if (!inFront) return false;

  if (pitch.mode === '5v5') {
    // Official Futsal D-shape: 2 quarter-circles of radius R centered at goalposts, joined by a straight segment
    const R = pitch.penaltyAreaDepth;
    const halfPost = Math.max(0.5, pitch.goalHalfWidth * 0.72);
    if (Math.abs(y) <= halfPost) {
      return dx <= R;
    }
    const postY = Math.sign(y) * halfPost;
    return Math.hypot(x - goalX, y - postY) <= R;
  }

  return dx <= pitch.penaltyAreaDepth && Math.abs(y) <= pitch.penaltyAreaWidth * 0.5;
}

/**
 * Evaluates FIFA Law 11 Offside for 7v7 & 11v11.
 * Disabled in 5v5 Futsal (no offside rule in futsal).
 */
export function detectOffside(
  passer: PlayerState,
  target: PlayerState,
  opponents: PlayerState[],
  attackDirection: 1 | -1,
  pitch: PitchConfig,
): OffsideCheckResult {
  if (pitch.mode === '5v5' || target.group === 'GK') {
    return { isOffside: false, offsideLineX: 0, receiverX: target.x, marginMeters: 0 };
  }

  const targetAttX = target.x * attackDirection;
  const passerAttX = passer.x * attackDirection;

  // Must be in opponent's half AND ahead of the ball
  if (targetAttX <= 0.35 || targetAttX <= passerAttX + 0.45) {
    return { isOffside: false, offsideLineX: 0, receiverX: target.x, marginMeters: 0 };
  }

  // Second-last opponent (normally last outfield defender, since GK is last)
  const oppAttXs = opponents.filter((o) => !o.sentOff).map((o) => o.x * attackDirection).sort((a, b) => b - a);
  const secondLastOppX = oppAttXs.length >= 2 ? oppAttXs[1] : pitch.halfWidth * 0.9;
  const offsideLineAttX = Math.max(0, secondLastOppX, passerAttX);
  const margin = targetAttX - offsideLineAttX;

  return {
    isOffside: margin > 0.55,
    offsideLineX: offsideLineAttX * attackDirection,
    receiverX: target.x,
    marginMeters: margin,
  };
}

/**
 * Evaluates whether a defensive challenge results in a foul, yellow card, straight red card, or penalty kick.
 */
export function evaluateChallengeFoul(
  tackler: PlayerState,
  carrier: PlayerState,
  ball: BallEntity,
  pitch: PitchConfig,
  rngNext: () => number,
  foulRate: number,
  enableFouls: boolean,
): FoulCheckResult {
  if (!enableFouls || tackler.group === 'GK' || tackler.sentOff) {
    return { isFoul: false, isInPenaltyArea: false, isYellowCard: false, isStraightRed: false, reason: '' };
  }

  const inBox = isInsidePenaltyArea(carrier.x, carrier.y, tackler.team, pitch);
  // Higher foul probability when tackling from behind or at high sprint speed
  const moveSpeed = Math.hypot(tackler.vx, tackler.vy);
  const behindDot =
    moveSpeed > 0.2
      ? (tackler.vx * carrier.facingX + tackler.vy * carrier.facingY) / moveSpeed
      : 0;
  const fromBehind = behindDot > 0.45;
  const baseProb = clamp(foulRate * (inBox ? 0.55 : 1.0) * (fromBehind ? 1.55 : 1.0) * (moveSpeed > pitch.maxPlayerSpeed * 0.72 ? 1.25 : 0.85), 0, 0.45);

  if (rngNext() < baseProb) {
    const roll = rngNext();
    const isStraightRed = fromBehind && moveSpeed > pitch.maxPlayerSpeed * 0.78 && roll < 0.09;
    const isYellow = !isStraightRed && roll < (fromBehind ? 0.42 : 0.22);
    const reason = isStraightRed
      ? 'Serious foul play from behind'
      : inBox
        ? 'Late challenge inside penalty area'
        : fromBehind
          ? 'Trip from behind'
          : 'Reckless tackle';
    void ball;
    return { isFoul: true, isInPenaltyArea: inBox, isYellowCard: isYellow, isStraightRed, reason };
  }

  return { isFoul: false, isInPenaltyArea: false, isYellowCard: false, isStraightRed: false, reason: '' };
}

/**
 * Human-readable summary of how the centralized AI football algorithm selects actions.
 */
export interface AlgorithmInsight {
  phase: MatchPhase;
  pressingMode: string;
  lineHeight: string;
  tempo: string;
  passingStrategy: string;
  offsideTrapActive: boolean;
  sweeperKeeperActive: boolean;
  longShotsEnabled: boolean;
}

export function describeTeamAlgorithm(
  phase: MatchPhase,
  mods: TacticalModifiers,
  mode: PitchConfig['mode'],
  enableLongShots: boolean,
): AlgorithmInsight {
  const pressingMode =
    mods.pressingIntensity > 0.45 ? 'Gegenpress (High)' : mods.pressingIntensity < -0.35 ? 'Mid/Low Contain' : 'Balanced 1+1';
  const lineHeight =
    mods.defensiveLine > 0.4 ? 'High Line' : mods.defensiveLine < -0.4 ? 'Deep Block' : 'Compact Mid';
  const tempo =
    mods.progressionBias > 0.45 ? 'Direct Vertical' : mods.progressionBias < -0.25 ? 'Patient Build-up' : 'Adaptive Tempo';
  const passingStrategy =
    mods.width > 0.35 ? 'Wing Switch & Crosses' : mods.passBias > 0.4 ? 'Short Triangles' : 'Hybrid Lanes';

  return {
    phase,
    pressingMode,
    lineHeight,
    tempo,
    passingStrategy,
    offsideTrapActive: mode !== '5v5' && mods.defensiveLine > 0.30,
    sweeperKeeperActive: mods.defensiveLine >= -0.1,
    longShotsEnabled: enableLongShots && mode !== '5v5',
  };
}
