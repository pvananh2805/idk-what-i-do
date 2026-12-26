import {
  executeCross,
  executePass,
  executeShot,
  executeThroughBall,
  getPlayerById,
  isWithinPassingCone,
} from './ball';
import {
  computeDynamicAnchor,
  computeTeamShapeMetrics,
  getFormation,
  isWideRole,
  isWingbackRole,
} from './formations';
import { updateGoalkeeperIntent } from './goalkeeper';
import { applyTargetHysteresis } from './movement';
import { SeededRNG } from './rng';
import { isInsidePenaltyArea } from './rules';
import {
  BallEntity,
  clamp,
  DEFAULT_TACTICAL_MODIFIERS,
  MatchPhase,
  MatchState,
  PassingLaneDebug,
  PitchConfig,
  PlayerState,
  SetPieceState,
  TacticalModifiers,
  TeamSide,
  TeamTacticalState,
} from './types';

export interface DecisionOutcome {
  phaseChanged: { from: MatchPhase; to: MatchPhase } | null;
  passEvent: { passer: PlayerState; target: PlayerState; kind?: 'pass' | 'cross' | 'through'; oneTouch?: boolean } | null;
  shotEvent: { shooter: PlayerState; targetX: number; targetY: number; xG: number; isLongShot?: boolean; curved?: boolean } | null;
  recoveries: PlayerState[];
  gkSwept?: boolean;
}

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

export function sanitizeModifiers(raw?: Partial<TacticalModifiers> | null): TacticalModifiers {
  if (!raw) return { ...DEFAULT_TACTICAL_MODIFIERS };
  const s = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, -1, 1) : 0);
  return {
    defensiveLine: s(raw.defensiveLine),
    width: s(raw.width),
    pressingIntensity: s(raw.pressingIntensity),
    progressionBias: s(raw.progressionBias),
    shootBias: s(raw.shootBias),
    passBias: s(raw.passBias),
  };
}

function computeOffsideLineAttX(
  opponents: PlayerState[],
  ballX: number,
  attackDirection: 1 | -1,
  pitch: PitchConfig,
): number {
  if (pitch.mode === '5v5') return pitch.halfWidth;
  const oppAttXs = opponents
    .filter((o) => !o.sentOff)
    .map((o) => o.x * attackDirection)
    .sort((a, b) => b - a);
  const secondLast = oppAttXs.length >= 2 ? oppAttXs[1] : pitch.halfWidth * 0.9;
  return Math.max(0, secondLast, ballX * attackDirection);
}

function clampOnsideX(
  desiredX: number,
  attackDirection: 1 | -1,
  offsideLineAttX: number,
  pitch: PitchConfig,
  enabled: boolean,
): { x: number; heldOnside: boolean } {
  if (!enabled || pitch.mode === '5v5') return { x: desiredX, heldOnside: false };
  const maxAttX = Math.max(0, offsideLineAttX - 0.85);
  const desiredAttX = desiredX * attackDirection;
  if (desiredAttX > maxAttX) {
    return { x: maxAttX * attackDirection, heldOnside: true };
  }
  return { x: desiredX, heldOnside: false };
}

/**
 * Evaluates all teammates as passing options from carrier.
 * Rewards open lanes, forward progression, wide switches of play, offside discipline, and safe GK recycling under pressure.
 */
export function evaluatePassingOptions(
  carrier: PlayerState,
  teammates: PlayerState[],
  opponents: PlayerState[],
  attackDirection: 1 | -1,
  pitch: PitchConfig,
  modifiers: TacticalModifiers,
  underHeavyPressure = false,
  offsideCheck?: { enabled: boolean; lineAttX: number },
): { best: PlayerState | null; bestScore: number; lanes: PassingLaneDebug[] } {
  const lanes: PassingLaneDebug[] = [];
  let best: PlayerState | null = null;
  let bestScore = -Infinity;

  const minPassDist = pitch.mode === '5v5' ? 3.2 : pitch.mode === '7v7' ? 4.2 : 5.5;
  const maxPassDist = pitch.halfWidth * (pitch.mode === '11v11' ? 1.05 : 1.25);

  for (let i = 0; i < teammates.length; i++) {
    const t = teammates[i];
    if (t.id === carrier.id) continue;

    const d = Math.hypot(t.x - carrier.x, t.y - carrier.y);
    if (d < minPassDist || d > maxPassDist) continue;

    // Allow passing back to sweeper-keeper under pressure or from DEF/MID in own half
    const carrierInOwnHalf = carrier.x * attackDirection < pitch.halfWidth * 0.15;
    if (t.group === 'GK' && !(carrier.group === 'DEF' || (underHeavyPressure && carrierInOwnHalf))) {
      continue;
    }

    let minOppLaneDist = Infinity;
    for (let j = 0; j < opponents.length; j++) {
      const opp = opponents[j];
      const ld = pointToSegmentDistance(opp.x, opp.y, carrier.x, carrier.y, t.x, t.y);
      if (ld < minOppLaneDist) minOppLaneDist = ld;
    }
    const laneClearThresh = pitch.playerRadius * 2.05;
    let blocked = minOppLaneDist < laneClearThresh;

    const tAttX = t.x * attackDirection;
    const cAttX = carrier.x * attackDirection;
    const isOffsidePass =
      Boolean(offsideCheck?.enabled && pitch.mode !== '5v5' && t.group !== 'GK') &&
      tAttX > 0.35 &&
      tAttX > Math.max(cAttX + 0.45, (offsideCheck?.lineAttX ?? pitch.halfWidth) + 0.20);
    if (isOffsidePass) {
      blocked = true;
    }

    let receiverSpace = Infinity;
    for (let j = 0; j < opponents.length; j++) {
      const opp = opponents[j];
      const od = Math.hypot(opp.x - t.x, opp.y - t.y);
      if (od < receiverSpace) receiverSpace = od;
    }

    const prog = (t.x - carrier.x) * attackDirection;
    const progNorm = prog / Math.max(10, pitch.halfWidth);

    // Switch-of-play bonus: rewarding diagonal balls to open wide flank teammates (boosted when ball-side is congested)
    const latSpan = Math.abs(t.y - carrier.y) / pitch.halfHeight;
    let ballSideOpps = 0;
    for (let j = 0; j < opponents.length; j++) {
      if (Math.hypot(opponents[j].x - carrier.x, opponents[j].y - carrier.y) < (pitch.mode === '5v5' ? 6.5 : 10.5)) {
        ballSideOpps++;
      }
    }
    const isFlankSwitch = latSpan > 0.72 && Math.abs(t.y) > pitch.halfHeight * 0.42 && receiverSpace > pitch.playerRadius * 4.5;
    // Wide outlet bonus: encourages actually using the wings instead of forcing center
    const isWideOutlet = Math.abs(t.y) > pitch.halfHeight * 0.46 && Math.abs(carrier.y) < pitch.halfHeight * 0.36;

    const idealDist = pitch.mode === '5v5' ? 12 : pitch.mode === '7v7' ? 16 : 24;
    const distScore = 1.0 - Math.abs(d - idealDist) / maxPassDist;

    let score =
      distScore * 0.62 +
      clamp(minOppLaneDist / 4.2, 0, 1.35) * 1.15 +
      clamp(receiverSpace / 4.8, 0, 1.25) * 0.95 +
      progNorm * (1.2 + modifiers.progressionBias * 0.60);

    if (t.group === 'FWD') score += 0.32;
    if (t.intent === 'OVERLAP_RUN' || t.intent === 'COUNTER_SPRINT' || t.intent === 'BOX_RUN' || t.intent === 'WALL_PASS_RUN' || t.intent === 'HALF_SPACE_RUN') {
      score += 0.48;
    }
    if (isFlankSwitch) score += 0.42 + Math.max(0, modifiers.width) * 0.25 + (ballSideOpps >= 2 ? 0.28 : 0);
    if (isWideOutlet) score += 0.28 + Math.max(0, modifiers.width) * 0.20;
    // GK distribution prefers unmarked wide defenders/FBs as clean build-up outlets
    if (carrier.group === 'GK' && !blocked && receiverSpace > 5.5 && (t.group === 'DEF' || t.group === 'MID')) {
      score += 0.42 + (Math.abs(t.y) > pitch.halfHeight * 0.32 ? 0.22 : 0);
    }
    if (t.group === 'GK') score -= underHeavyPressure ? 0.10 : 0.78;
    if (blocked && !isOffsidePass) score -= 1.85;
    if (isOffsidePass) score -= 4.2;
    if (receiverSpace < pitch.playerRadius * 2.6) score -= 1.05;

    lanes.push({
      fromId: carrier.id,
      toId: t.id,
      team: carrier.team,
      score,
      blocked,
    });

    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }

  return { best, bestScore, lanes };
}

/**
 * Finds the best through-ball opportunity ahead of a sprinting runner into open space.
 */
function findThroughBallOption(
  carrier: PlayerState,
  teammates: PlayerState[],
  opponents: PlayerState[],
  attackDirection: 1 | -1,
  pitch: PitchConfig,
  isCounter: boolean,
  offsideEnabled = true,
): { target: PlayerState; leadX: number; leadY: number } | null {
  let best: { target: PlayerState; leadX: number; leadY: number; score: number } | null = null;
  const leadDist = pitch.mode === '5v5' ? 5.6 : pitch.mode === '7v7' ? 8.0 : 11.2;

  // Offside line check for 7v7/11v11 so players time runs instead of gifting offside turnovers
  const secondLastOppAttX =
    offsideEnabled && pitch.mode !== '5v5'
      ? computeOffsideLineAttX(opponents, carrier.x, attackDirection, pitch)
      : pitch.halfWidth * 0.92;

  const minSpaceAtTarget = pitch.playerRadius * (pitch.mode === '11v11' ? 3.8 : 3.1);
  const minLaneDist = pitch.playerRadius * (pitch.mode === '11v11' ? 2.2 : 1.8);

  for (const t of teammates) {
    if (t.id === carrier.id || t.group === 'GK') continue;
    const isRunner =
      t.intent === 'FORWARD_RUN' ||
      t.intent === 'COUNTER_SPRINT' ||
      t.intent === 'OVERLAP_RUN' ||
      t.intent === 'WALL_PASS_RUN' ||
      t.intent === 'HALF_SPACE_RUN' ||
      t.group === 'FWD' ||
      (isWideRole(t.role) && t.x * attackDirection > carrier.x * attackDirection - 1.5);
    if (!isRunner) continue;

    // Avoid playing through balls when runner is offside in opponent half
    const tAttX = t.x * attackDirection;
    if (offsideEnabled && pitch.mode !== '5v5' && tAttX > 0.35 && tAttX > secondLastOppAttX + 0.15) {
      continue;
    }

    const prog = (t.x - carrier.x) * attackDirection;
    if (prog < (pitch.mode === '5v5' ? 3.5 : pitch.mode === '7v7' ? 5.5 : 7.0) || prog > pitch.halfWidth * 0.95) continue;

    const leadX = clamp(t.x + attackDirection * leadDist, -pitch.halfWidth + 2.5, pitch.halfWidth - 2.2);
    const leadY = clamp(t.y + t.vy * 0.45, -pitch.halfHeight + 1.8, pitch.halfHeight - 1.8);
    if (Math.abs(leadX - carrier.x) < 5.0) continue;

    // Ensure target space and passing corridor are genuinely open
    let spaceAtTarget = Infinity;
    let laneMinDist = Infinity;
    for (const o of opponents) {
      const sd = Math.hypot(o.x - leadX, o.y - leadY);
      if (sd < spaceAtTarget) spaceAtTarget = sd;
      const ld = pointToSegmentDistance(o.x, o.y, carrier.x, carrier.y, leadX, leadY);
      if (ld < laneMinDist) laneMinDist = ld;
    }

    if (spaceAtTarget < minSpaceAtTarget) continue;
    if (laneMinDist < minLaneDist) continue;

    const score = (leadX * attackDirection) / pitch.halfWidth + clamp(spaceAtTarget / 7.5, 0, 1.1) + (isCounter ? 0.45 : 0);
    if (!best || score > best.score) {
      best = { target: t, leadX, leadY, score };
    }
  }

  return best ? { target: best.target, leadX: best.leadX, leadY: best.leadY } : null;
}

/**
 * Finds the best cross or cutback from a wide final-third channel into the penalty area.
 */
function findCrossOption(
  carrier: PlayerState,
  teammates: PlayerState[],
  opponents: PlayerState[],
  attackDirection: 1 | -1,
  pitch: PitchConfig,
  earlyCrosses = false,
  offsideCheck?: { enabled: boolean; lineAttX: number },
): { target: PlayerState; tx: number; ty: number; lofted: boolean } | null {
  const cAttX = carrier.x * attackDirection;
  const inWideChannel = Math.abs(carrier.y) > pitch.halfHeight * (earlyCrosses ? 0.38 : 0.44);
  const baseDepth = pitch.mode === '11v11' ? 0.52 : pitch.mode === '7v7' ? 0.40 : 0.28;
  const minCrossDepth = earlyCrosses ? Math.max(0.18, baseDepth - 0.18) : baseDepth;
  const inCrossZone = cAttX > pitch.halfWidth * minCrossDepth;
  if (!inWideChannel || !inCrossZone) return null;

  const oppGoalX = attackDirection * pitch.halfWidth;
  let best: { target: PlayerState; tx: number; ty: number; lofted: boolean; score: number } | null = null;

  for (const t of teammates) {
    if (t.id === carrier.id || t.group === 'GK') continue;
    const tAttX = t.x * attackDirection;
    const inBoxZone = tAttX > pitch.halfWidth - pitch.penaltyAreaDepth * 1.38 && Math.abs(t.y) < pitch.penaltyAreaWidth * 0.56;
    if (!inBoxZone) continue;
    if (
      offsideCheck?.enabled &&
      pitch.mode !== '5v5' &&
      tAttX > 0.35 &&
      tAttX > Math.max(cAttX + 0.45, offsideCheck.lineAttX + 0.35)
    ) {
      continue;
    }

    // Predict teammate's run slightly toward goal
    const tx = clamp(t.x + attackDirection * 2.2, -pitch.halfWidth + 2.2, pitch.halfWidth - 2.2);
    const ty = clamp(t.y + (0 - t.y) * 0.14, -pitch.penaltyAreaWidth * 0.44, pitch.penaltyAreaWidth * 0.44);
    const distToGoal = Math.hypot(oppGoalX - tx, -ty);

    let oppSpace = Infinity;
    for (const o of opponents) {
      const od = Math.hypot(o.x - tx, o.y - ty);
      if (od < oppSpace) oppSpace = od;
    }

    const lofted = cAttX > pitch.halfWidth * 0.68 || Math.hypot(carrier.x - tx, carrier.y - ty) > pitch.penaltyAreaWidth * 0.46;
    const score = (1.0 - distToGoal / pitch.halfWidth) * 1.25 + clamp(oppSpace / 5.0, 0, 1.0);
    if (!best || score > best.score) {
      best = { target: t, tx, ty, lofted, score };
    }
  }

  return best ? { target: best.target, tx: best.tx, ty: best.ty, lofted: best.lofted } : null;
}

export function evaluateShotOpportunity(
  shooter: PlayerState,
  opponents: PlayerState[],
  attackDirection: 1 | -1,
  pitch: PitchConfig,
  modifiers: TacticalModifiers,
  enableLongShots = true,
): { shouldShoot: boolean; targetX: number; targetY: number; xG: number; score: number; isLongShot: boolean } {
  const goalX = attackDirection * pitch.halfWidth;
  const dx = goalX - shooter.x;
  const dy = -shooter.y;
  const distToGoal = Math.hypot(dx, dy);

  const inAttackingSide = shooter.x * attackDirection > 0;
  // Allow true long-range power & curved shots on 7v7 & 11v11 pitches, without midfield spam
  const allowLong = enableLongShots && pitch.mode !== '5v5';
  const maxShotDist = pitch.halfWidth * (pitch.mode === '5v5' ? 0.78 : allowLong ? (pitch.mode === '7v7' ? 0.72 : 0.62) : (pitch.mode === '7v7' ? 0.56 : 0.44));
  const longDistThreshold = pitch.mode === '11v11' ? 22.5 : pitch.mode === '7v7' ? 16.5 : 13.5;
  const isLongShot = distToGoal >= longDistThreshold;

  if (!inAttackingSide || distToGoal > maxShotDist || (shooter.group === 'GK' && shooter.x * attackDirection < pitch.halfWidth * 0.25)) {
    return { shouldShoot: false, targetX: goalX, targetY: 0, xG: 0, score: 0, isLongShot: false };
  }

  const oppGK = opponents.find((o) => o.group === 'GK');
  const postMargin = pitch.ballRadius * 1.15;
  const topCornerY = -pitch.goalHalfWidth + postMargin;
  const bottomCornerY = pitch.goalHalfWidth - postMargin;
  const gkY = oppGK ? oppGK.y : 0;
  const targetY =
    Math.abs(gkY) < 0.20
      ? (Math.abs(shooter.y) > 0.05 ? (shooter.y > 0 ? topCornerY : bottomCornerY) : (shooter.jerseyNumber % 2 === 0 ? topCornerY : bottomCornerY))
      : Math.abs(gkY - topCornerY) > Math.abs(gkY - bottomCornerY)
        ? topCornerY
        : bottomCornerY;

  const vTopX = goalX - shooter.x;
  const vTopY = -pitch.goalHalfWidth - shooter.y;
  const vBotX = goalX - shooter.x;
  const vBotY = pitch.goalHalfWidth - shooter.y;
  const mTop = Math.max(0.1, Math.hypot(vTopX, vTopY));
  const mBot = Math.max(0.1, Math.hypot(vBotX, vBotY));
  const cosAngle = clamp((vTopX * vBotX + vTopY * vBotY) / (mTop * mBot), -1, 1);
  const angleRad = Math.acos(cosAngle);

  let laneBlock = 0;
  for (let i = 0; i < opponents.length; i++) {
    const opp = opponents[i];
    if (opp.group === 'GK') continue;
    const ld = pointToSegmentDistance(opp.x, opp.y, shooter.x, shooter.y, goalX, targetY);
    if (ld < pitch.playerRadius * 1.45) laneBlock += 0.36;
  }

  // Catch sweeper-keeper out of goal! Higher xG when GK is far from line
  const oppGKDistFromLine = oppGK ? Math.abs(goalX - oppGK.x) : 0;
  const openGoalBonus = oppGKDistFromLine > pitch.penaltyAreaDepth * 1.1 ? 0.26 : 0;

  const distFactor = clamp(1.0 - distToGoal / maxShotDist, 0, 1);
  const angleFactor = clamp(angleRad / 0.55, 0, 1);
  const xG = clamp(distFactor * 0.52 + angleFactor * 0.42 - laneBlock * 0.46 + openGoalBonus, 0.02, 0.90);
  // Long shots are selective: require an open lane & good central sightline instead of firing blindly
  const cleanLongCorridor = allowLong && isLongShot && laneBlock < 0.22 && Math.abs(shooter.y) < pitch.halfHeight * 0.48;
  const longShotBonus = cleanLongCorridor ? (openGoalBonus > 0 ? 0.08 : 0.02) : isLongShot ? -0.12 : 0;
  const score = xG + modifiers.shootBias * 0.16 + longShotBonus;

  const inBoxArea = distToGoal < pitch.penaltyAreaDepth * 1.05 && Math.abs(shooter.y) < pitch.penaltyAreaWidth * 0.48;
  const threshold = pitch.mode === '5v5' ? 0.26 : isLongShot ? 0.35 : inBoxArea ? 0.21 : 0.24;
  const maxLaneBlock = isLongShot ? 0.24 : 0.72;
  const shouldShoot = score >= threshold && distToGoal < maxShotDist * 0.98 && laneBlock < maxLaneBlock;
  return { shouldShoot, targetX: goalX, targetY, xG, score, isLongShot };
}

/**
 * Coordinates player positioning during dead-ball set pieces (Throw-in, Corner Kick, Goal Kick).
 */
function assignSetPiecePositions(
  team: TeamSide,
  teammates: PlayerState[],
  setPiece: SetPieceState,
  attackDir: 1 | -1,
  pitch: PitchConfig,
  currentTick: number,
): void {
  const isAttackingTeam = team === setPiece.team;

  for (let i = 0; i < teammates.length; i++) {
    const p = teammates[i];
    if (p.subWalkPhase) continue;
    if (p.id === setPiece.takerId && isAttackingTeam) {
      p.intent = 'SET_PIECE_TAKE';
      p.intentStartedTick = currentTick;
      p.currentAction =
        setPiece.kind === 'THROW_IN'
          ? 'Taking throw-in'
          : setPiece.kind === 'CORNER_KICK'
            ? 'Running to corner arc'
            : setPiece.kind === 'PENALTY_KICK'
              ? 'Stepping up for penalty'
              : setPiece.kind === 'FREE_KICK'
                ? 'Setting up free kick'
                : 'Taking goal kick';
      const approachOffset = setPiece.kind === 'PENALTY_KICK' ? -attackDir * 0.9 : 0;
      applyTargetHysteresis(p, setPiece.x + approachOffset, setPiece.y, pitch, 0.1, 1.0);
      continue;
    }

    if (p.group === 'GK') {
      const ownGoalX = -attackDir * (pitch.halfWidth - 1.5);
      p.intent = 'GK_GUARD';
      p.currentAction = setPiece.kind === 'PENALTY_KICK' && !isAttackingTeam ? 'Facing penalty kick' : 'Setting up for restart';
      applyTargetHysteresis(
        p,
        ownGoalX,
        setPiece.kind === 'PENALTY_KICK' && !isAttackingTeam ? 0 : clamp(setPiece.y * 0.2, -pitch.goalHalfWidth * 0.7, pitch.goalHalfWidth * 0.7),
        pitch,
        0.2,
        0.9,
      );
      continue;
    }

    p.intent = 'SET_PIECE_HOLD';
    p.currentAction = isAttackingTeam ? 'Setting up restart' : 'Marking for restart';

    if (setPiece.kind === 'PENALTY_KICK') {
      const spotGoalDir = Math.sign(setPiece.x) || 1;
      const outsideX = setPiece.x - spotGoalDir * (pitch.penaltyAreaDepth * 0.62 + 3.2);
      const spreadY = ((i - teammates.length * 0.5) / Math.max(1, teammates.length * 0.5)) * (pitch.penaltyAreaWidth * 0.58);
      applyTargetHysteresis(
        p,
        clamp(outsideX, -pitch.halfWidth + 3.0, pitch.halfWidth - 3.0),
        clamp(spreadY, -pitch.halfHeight + 2.5, pitch.halfHeight - 2.5),
        pitch,
        0.25,
        0.85,
      );
      continue;
    }

    if (setPiece.kind === 'FREE_KICK') {
      const oppGoalX = (setPiece.team === 'blue' ? 1 : -1) * pitch.halfWidth;
      const toGoalX = oppGoalX - setPiece.x;
      const toGoalY = -setPiece.y;
      const d = Math.max(0.1, Math.hypot(toGoalX, toGoalY));
      const needsWall = !setPiece.isIndirect && d < pitch.halfWidth * 0.78;
      if (!isAttackingTeam && needsWall) {
        // Place a compact 2-player wall only on direct free kicks within shooting range
        const wallDist = Math.min(pitch.mode === '5v5' ? 5.0 : 9.15, Math.max(3.5, d * 0.45));
        if (i <= 2) {
          const perpX = -toGoalY / d;
          const perpY = toGoalX / d;
          const offset = (i - 1.5) * (pitch.playerRadius * 2.15);
          const wx = clamp(setPiece.x + (toGoalX / d) * wallDist + perpX * offset, -pitch.halfWidth + 2, pitch.halfWidth - 2);
          const wy = clamp(setPiece.y + (toGoalY / d) * wallDist + perpY * offset, -pitch.halfHeight + 2, pitch.halfHeight - 2);
          applyTargetHysteresis(p, wx, wy, pitch, 0.25, 0.85);
          p.currentAction = 'Holding free-kick wall';
          continue;
        }
      }
      let laneX = clamp(p.anchorX * 0.65 + (isAttackingTeam ? oppGoalX * 0.35 : -oppGoalX * 0.15), -pitch.halfWidth + 3, pitch.halfWidth - 3);
      if (isAttackingTeam && setPiece.isIndirect && pitch.mode !== '5v5') {
        // Pull attackers back to an onside/support depth on indirect restarts to prevent repeat offsides
        const maxAttRestartX = Math.max(0, setPiece.x * attackDir + pitch.halfWidth * 0.16);
        if (laneX * attackDir > maxAttRestartX) {
          laneX = maxAttRestartX * attackDir;
        }
      }
      const laneY = clamp(p.anchorY * 0.9, -pitch.halfHeight + 2.5, pitch.halfHeight - 2.5);
      applyTargetHysteresis(p, laneX, laneY, pitch, 0.35, 0.78);
      continue;
    }

    if (setPiece.kind === 'CORNER_KICK') {
      const cornerGoalX = setPiece.x;
      const inDir = Math.sign(-cornerGoalX) || -1;
      if (isAttackingTeam) {
        const boxTargets = [
          { dx: inDir * pitch.penaltyAreaDepth * 0.45, dy: Math.sign(setPiece.y) * pitch.goalHalfWidth * 0.75 },
          { dx: inDir * pitch.penaltyAreaDepth * 0.62, dy: 0 },
          { dx: inDir * pitch.penaltyAreaDepth * 0.55, dy: -Math.sign(setPiece.y) * pitch.goalHalfWidth * 0.9 },
          { dx: inDir * pitch.penaltyAreaDepth * 1.15, dy: Math.sign(setPiece.y) * pitch.goalHalfWidth * 0.4 },
          { dx: inDir * pitch.halfWidth * 0.78, dy: 0 },
        ];
        const spot = boxTargets[i % boxTargets.length];
        applyTargetHysteresis(
          p,
          clamp(cornerGoalX + spot.dx, -pitch.halfWidth + 2, pitch.halfWidth - 2),
          clamp(spot.dy, -pitch.halfHeight + 2.5, pitch.halfHeight - 2.5),
          pitch,
          0.3,
          0.85,
        );
      } else {
        const defSpots = [
          { dx: inDir * pitch.penaltyAreaDepth * 0.30, dy: Math.sign(setPiece.y) * pitch.goalHalfWidth * 0.6 },
          { dx: inDir * pitch.penaltyAreaDepth * 0.42, dy: 0 },
          { dx: inDir * pitch.penaltyAreaDepth * 0.35, dy: -Math.sign(setPiece.y) * pitch.goalHalfWidth * 0.75 },
          { dx: inDir * pitch.penaltyAreaDepth * 0.85, dy: Math.sign(setPiece.y) * pitch.goalHalfWidth * 0.9 },
        ];
        const spot = defSpots[i % defSpots.length];
        applyTargetHysteresis(
          p,
          clamp(cornerGoalX + spot.dx, -pitch.halfWidth + 2, pitch.halfWidth - 2),
          clamp(spot.dy, -pitch.halfHeight + 2.5, pitch.halfHeight - 2.5),
          pitch,
          0.3,
          0.85,
        );
      }
      continue;
    }

    if (setPiece.kind === 'THROW_IN') {
      const inward = setPiece.y < 0 ? 1 : -1;
      const offsetSpread = ((i % 3) - 1) * (pitch.mode === '5v5' ? 6.0 : 9.0);
      const distIn = isAttackingTeam ? 4.8 + (i % 2) * 3.8 : 6.2 + (i % 2) * 4.5;
      const tx = clamp(setPiece.x + offsetSpread + attackDir * (isAttackingTeam ? 2.5 : -2.5), -pitch.halfWidth + 2.5, pitch.halfWidth - 2.5);
      const ty = clamp(setPiece.y + inward * distIn, -pitch.halfHeight + 2.2, pitch.halfHeight - 2.2);
      applyTargetHysteresis(p, tx, ty, pitch, 0.35, 0.75);
      continue;
    }

    // GOAL_KICK: defending team splits wide to build out; attacking team pushes to mid-high press
    const slotAnchor = computeDynamicAnchor(
      getFormation(setPiece.team === 'blue' ? '1-2-1-1' : '1-2-1-1', pitch.mode).slots[0],
      attackDir,
      setPiece.x,
      setPiece.y,
      isAttackingTeam ? 'ATTACKING' : 'DEFENDING',
      DEFAULT_TACTICAL_MODIFIERS,
      pitch,
    );
    void slotAnchor;
    if (isAttackingTeam) {
      const side = (i % 2 === 0 ? -1 : 1);
      const pushX = p.group === 'DEF' ? -0.62 : p.group === 'MID' ? -0.22 : 0.14;
      const tx = clamp(pushX * attackDir * pitch.halfWidth, -pitch.halfWidth + 3.0, pitch.halfWidth - 3.0);
      const ty = clamp(side * (p.group === 'DEF' ? 0.62 : 0.45) * pitch.halfHeight, -pitch.halfHeight + 2.5, pitch.halfHeight - 2.5);
      applyTargetHysteresis(p, tx, ty, pitch, 0.35, 0.78);
    } else {
      const side = (i % 2 === 0 ? -1 : 1);
      const blockX = p.group === 'FWD' ? 0.25 : p.group === 'MID' ? -0.05 : -0.45;
      const tx = clamp(blockX * attackDir * pitch.halfWidth, -pitch.halfWidth + 3.0, pitch.halfWidth - 3.0);
      const ty = clamp(side * 0.40 * pitch.halfHeight, -pitch.halfHeight + 2.5, pitch.halfHeight - 2.5);
      applyTargetHysteresis(p, tx, ty, pitch, 0.35, 0.72);
    }
  }
}

export function runCentralizedTeamAgent(
  team: TeamSide,
  teamState: TeamTacticalState,
  players: PlayerState[],
  ball: BallEntity,
  matchState: MatchState,
  kickoffTeam: TeamSide,
  pitch: PitchConfig,
  currentTick: number,
  rng: SeededRNG,
  modifiersInput?: Partial<TacticalModifiers> | null,
  setPiece?: SetPieceState | null,
  enableLongShots = true,
  gameplayOpts?: {
    shotPower?: number;
    finishingAccuracy?: number;
    enableOneTwo?: boolean;
    enableOffsideTrap?: boolean;
    enableHighPressTrap?: boolean;
    enableEarlyCrosses?: boolean;
    enableDirectLongBalls?: boolean;
    enableCutInside?: boolean;
    enableTikiTaka?: boolean;
    enableOffside?: boolean;
  },
): DecisionOutcome {
  const outcome: DecisionOutcome = {
    phaseChanged: null,
    passEvent: null,
    shotEvent: null,
    recoveries: [],
    gkSwept: false,
  };

  const attackDir = teamState.attackDirection;
  const styleOneTwo = gameplayOpts?.enableOneTwo ?? true;
  const styleOffsideTrap = gameplayOpts?.enableOffsideTrap ?? false;
  const styleHighPressTrap = gameplayOpts?.enableHighPressTrap ?? true;
  const styleEarlyCrosses = gameplayOpts?.enableEarlyCrosses ?? false;
  const styleDirectLongBalls = gameplayOpts?.enableDirectLongBalls ?? false;
  const styleCutInside = gameplayOpts?.enableCutInside ?? true;
  const styleTikiTaka = gameplayOpts?.enableTikiTaka ?? false;
  const offsideEnabled = (gameplayOpts?.enableOffside ?? (pitch.mode !== '5v5')) && pitch.mode !== '5v5';
  const modsBase = sanitizeModifiers(modifiersInput ?? teamState.modifiers);
  const mods: TacticalModifiers = {
    ...modsBase,
    passBias: clamp(modsBase.passBias + (styleTikiTaka ? 0.45 : 0), -1, 1),
    progressionBias: clamp(modsBase.progressionBias + (styleDirectLongBalls ? 0.22 : styleTikiTaka ? -0.15 : 0), -1, 1),
    pressingIntensity: clamp(modsBase.pressingIntensity + (styleHighPressTrap ? 0.25 : -0.25), -1, 1),
    defensiveLine: clamp(modsBase.defensiveLine + (styleOffsideTrap ? 0.24 : 0), -1, 1),
  };
  teamState.modifiers = modsBase;

  const teammates = players.filter((p) => p.team === team && !p.sentOff);
  const opponents = players.filter((p) => p.team !== team && !p.sentOff);
  const formation = getFormation(teamState.formation, pitch.mode);

  // 1. Update Match Phase State Machine
  const prevPhase = teamState.phase;
  let nextPhase: MatchPhase = prevPhase;

  if (matchState === 'KICKOFF') {
    nextPhase = 'KICKOFF';
  } else if (matchState === 'SET_PIECE') {
    nextPhase = 'SET_PIECE';
  } else if (matchState === 'GOAL_RESTART') {
    nextPhase = 'GOAL_RESTART';
  } else if (matchState === 'HALF_TIME') {
    nextPhase = 'HALF_TIME';
  } else if (matchState === 'FULL_TIME') {
    nextPhase = 'FULL_TIME';
  } else if (matchState === 'PLAYING') {
    const weHaveBall = ball.possessionTeam === team || (ball.possessionTeam === null && ball.lastTouchTeam === team);
    const ticksSinceTransition = currentTick - teamState.phaseEnteredTick;

    if (weHaveBall) {
      if (
        prevPhase === 'DEFENDING' ||
        prevPhase === 'DEFENDING_TRANSITION' ||
        prevPhase === 'KICKOFF' ||
        prevPhase === 'GOAL_RESTART' ||
        prevPhase === 'SET_PIECE'
      ) {
        nextPhase = 'ATTACKING_TRANSITION';
      } else if (prevPhase === 'ATTACKING_TRANSITION' && ticksSinceTransition < 90) {
        nextPhase = 'ATTACKING_TRANSITION'; // keep counter-attack surge alive for 3 full seconds!
      } else {
        nextPhase = 'ATTACKING';
      }
    } else {
      if (
        prevPhase === 'ATTACKING' ||
        prevPhase === 'ATTACKING_TRANSITION' ||
        prevPhase === 'KICKOFF' ||
        prevPhase === 'GOAL_RESTART' ||
        prevPhase === 'SET_PIECE'
      ) {
        nextPhase = 'DEFENDING_TRANSITION';
      } else if (prevPhase === 'DEFENDING_TRANSITION' && ticksSinceTransition < 75) {
        nextPhase = 'DEFENDING_TRANSITION';
      } else {
        nextPhase = 'DEFENDING';
      }
    }
  }

  if (nextPhase !== prevPhase) {
    teamState.previousPhase = prevPhase;
    teamState.phase = nextPhase;
    teamState.phaseEnteredTick = currentTick;
    outcome.phaseChanged = { from: prevPhase, to: nextPhase };
  }

  teamState.primaryPresserId = null;
  teamState.coverPlayerId = null;
  teamState.passingLanes = [];
  for (let i = 0; i < teammates.length; i++) {
    teammates[i].isPressing = false;
    teammates[i].isCover = false;
    teammates[i].markingPlayerId = null;
  }

  if (matchState === 'SET_PIECE' && setPiece) {
    assignSetPiecePositions(team, teammates, setPiece, attackDir, pitch, currentTick);
    return outcome;
  }

  if (matchState === 'KICKOFF' || matchState === 'READY') {
    const taker = teammates.find((p) => p.group === 'FWD') ?? teammates[teammates.length - 1];
    for (let i = 0; i < teammates.length; i++) {
      const p = teammates[i];
      p.anchorX = p.x;
      p.anchorY = p.y;
      if (matchState === 'KICKOFF' && team === kickoffTeam && p.id === taker?.id) {
        p.intent = 'KICKOFF_TAKE';
        p.currentAction = 'Taking kickoff';
        applyTargetHysteresis(p, ball.x, ball.y, pitch, 0.1, 1.0);
      } else {
        p.intent = 'KICKOFF_HOLD';
        p.currentAction = 'Holding kickoff position';
        applyTargetHysteresis(p, p.x, p.y, pitch, 0.1, 1.0);
      }
    }
    return outcome;
  }

  if (matchState === 'GOAL_RESTART' || matchState === 'HALF_TIME' || matchState === 'FULL_TIME') {
    for (let i = 0; i < teammates.length; i++) {
      const p = teammates[i];
      p.intent = 'HOLD_ANCHOR';
      p.currentAction = matchState === 'GOAL_RESTART' ? 'Resetting after goal' : 'Match stopped';
      applyTargetHysteresis(p, p.x, p.y, pitch, 0.2, 0.5);
    }
    return outcome;
  }

  const activeSlots = teamState.customSlots && teamState.customSlots.length === pitch.playersPerTeam ? teamState.customSlots : formation.slots;

  // 2. Compute fluid formation anchors for entire team block
  for (let i = 0; i < teammates.length; i++) {
    const p = teammates[i];
    const slot = activeSlots[p.slotIndex] ?? activeSlots[0];
    const anchor = computeDynamicAnchor(slot, attackDir, ball.x, ball.y, nextPhase, mods, pitch);
    p.anchorX = anchor.x;
    p.anchorY = anchor.y;
  }

  const shape = computeTeamShapeMetrics(players, team, attackDir);
  teamState.widthSpread = shape.widthSpread;
  teamState.depthSpread = shape.depthSpread;
  teamState.avgSeparation = shape.avgSeparation;
  teamState.defensiveLineX = shape.defensiveLineX;
  const collapseThreshold = pitch.height * 0.24;
  const isCollapsed = teammates.length >= 4 && shape.avgSeparation < pitch.playerRadius * 5.2 && shape.widthSpread < collapseThreshold;
  if (isCollapsed) teamState.collapseWarnings++;

  const carrier = teammates.find((p) => p.hasBall) ?? null;
  const oppCarrier = opponents.find((p) => p.hasBall) ?? null;
  const oppGkHolding =
    oppCarrier !== null &&
    oppCarrier.group === 'GK' &&
    (Boolean(oppCarrier.gkHoldingBall) || isInsidePenaltyArea(oppCarrier.x, oppCarrier.y, oppCarrier.team, pitch));
  const ballOwnerIsOurs = carrier !== null;
  const isCounter = nextPhase === 'ATTACKING_TRANSITION';
  const isLoose = ball.ownerId === null;
  const passReceiver =
    (ball.state === 'PASSING' || ball.state === 'AIRBORNE') && ball.passOriginTeam === team
      ? getPlayerById(teammates, ball.passTargetId)
      : null;

  // Coordinated defensive press: primary presser + cover + 2nd-line lane screener on 7v7/11v11
  let primaryPresser: PlayerState | null = null;
  let coverPlayer: PlayerState | null = null;
  let pressScreener: PlayerState | null = null;

  if (!ballOwnerIsOurs && !passReceiver) {
    const outfield = teammates.filter((p) => p.group !== 'GK' && !p.subWalkPhase);
    const scored = outfield
      .map((p) => {
        const dBall = Math.hypot(p.x - ball.x, p.y - ball.y);
        const dAnchor = Math.hypot(p.anchorX - ball.x, p.anchorY - ball.y);
        const roleBias = p.group === 'DEF' ? 1.5 : p.group === 'MID' ? 0.3 : 0.0;
        const pressAdjust = -mods.pressingIntensity * 1.6;
        return { p, score: dBall + dAnchor * 0.16 + roleBias + pressAdjust };
      })
      .sort((a, b) => a.score - b.score);

    if (scored.length > 0 && !oppGkHolding) {
      primaryPresser = scored[0].p;
      primaryPresser.isPressing = true;
      teamState.primaryPresserId = primaryPresser.id;
    }
    const ballInDanger = ball.x * attackDir < pitch.halfWidth * 0.42;
    if (scored.length > 1 && (oppCarrier !== null || isLoose || ballInDanger)) {
      coverPlayer = scored[1].p;
      coverPlayer.isCover = true;
      teamState.coverPlayerId = coverPlayer.id;
    }
    if (
      styleHighPressTrap &&
      pitch.mode !== '5v5' &&
      scored.length > 2 &&
      !oppGkHolding &&
      oppCarrier !== null &&
      (mods.pressingIntensity > -0.2 || nextPhase === 'DEFENDING_TRANSITION')
    ) {
      pressScreener = scored[2].p;
    }
  }

  // Track which striker is closest to ball for false-9 drop-in link play
  let boxRunSlot = 0;
  const oppOffsideLineAttX = computeOffsideLineAttX(opponents, ball.x, attackDir, pitch);
  const offsideCheck = { enabled: offsideEnabled, lineAttX: oppOffsideLineAttX };

  for (let i = 0; i < teammates.length; i++) {
    const p = teammates[i];
    if (p.subWalkPhase) continue;

    // Stuck recovery
    if (p.isStuck) {
      p.isStuck = false;
      p.stuckTicks = 0;
      p.recoveryCount++;
      p.intent = 'STUCK_RECOVERY';
      p.intentStartedTick = currentTick;
      p.currentAction = 'Recovering from stall';
      applyTargetHysteresis(p, p.anchorX + rng.range(-2.0, 2.0), p.anchorY + rng.range(-2.0, 2.0), pitch, 0.1, 0.9);
      outcome.recoveries.push(p);
      continue;
    }

    // Sweeper-Keeper AI (can rush out of box & play like an outfield player!)
    if (p.group === 'GK') {
      const gkDecision = updateGoalkeeperIntent(p, ball, opponents, attackDir, ballOwnerIsOurs, pitch, currentTick);
      if (gkDecision.isSweepingOutOfBox) {
        outcome.gkSwept = true;
      }
      if (gkDecision.playAsOutfield && p.hasBall) {
        // Fall through into outfield ball-carrier decision stack so GK passes/dribbles naturally!
      } else {
        if (gkDecision.shouldPass && p.hasBall) {
          p.actionCooldownTicks = 0;
          if (styleDirectLongBalls && !styleTikiTaka && rng.next() < 0.55) {
            const targetFwd = teammates
              .filter(
                (t) =>
                  t.id !== p.id &&
                  t.group !== 'GK' &&
                  (!offsideEnabled || t.x * attackDir <= Math.max(0.35, oppOffsideLineAttX + 0.15)),
              )
              .sort((a, b) => b.x * attackDir - a.x * attackDir)[0];
            if (targetFwd) {
              executePass(ball, players, p, targetFwd, pitch, currentTick, 1.18, 4.8);
              outcome.passEvent = { passer: p, target: targetFwd, kind: 'pass' };
              continue;
            }
          }
          const evalPass = evaluatePassingOptions(
            p,
            teammates,
            opponents,
            attackDir,
            pitch,
            {
              ...mods,
              width: Math.max(0.55, mods.width),
              progressionBias: styleTikiTaka ? 0.12 : 0.45,
            },
            false,
            offsideCheck,
          );
          if (evalPass.best && evalPass.bestScore > -0.25) {
            const distP = Math.hypot(evalPass.best.x - p.x, evalPass.best.y - p.y);
            const isLong = !styleTikiTaka && distP > pitch.halfWidth * 0.45;
            executePass(ball, players, p, evalPass.best, pitch, currentTick, isLong ? 1.12 : 1.0, isLong ? 4.2 : 0);
            outcome.passEvent = { passer: p, target: evalPass.best, kind: 'pass' };
          } else {
            // Crisp lofted clearance / punt upfield toward open flank
            const clearX = attackDir * pitch.halfWidth * 0.45;
            const clearY = (p.y >= 0 ? -1 : 1) * pitch.halfHeight * 0.52;
            executeShot(ball, players, p, clearX, clearY, pitch, currentTick, 1.02, 5.2);
          }
        }
        continue;
      }
    }

    // === Ball Carrier Decision Stack (Lively Wing Play, Crosses, Through Balls, Dribbles!) ===
    if (p.hasBall) {
      let nearestOppDist = Infinity;
      let nearestOpp: PlayerState | null = null;
      let openAheadDist = Infinity;
      for (let j = 0; j < opponents.length; j++) {
        const opp = opponents[j];
        const od = Math.hypot(opp.x - p.x, opp.y - p.y);
        if (od < nearestOppDist) {
          nearestOppDist = od;
          nearestOpp = opp;
        }
        const aheadX = (opp.x - p.x) * attackDir;
        if (aheadX > 0.5 && Math.abs(opp.y - p.y) < aheadX * 0.72 + 2.2) {
          if (od < openAheadDist) openAheadDist = od;
        }
      }
      const pressureUnit = pitch.mode === '5v5' ? 1.0 : pitch.mode === '7v7' ? 1.25 : 1.5;
      const underHeavyPressure = nearestOppDist < 3.2 * pressureUnit;
      const underModPressure = nearestOppDist < 5.2 * pressureUnit;
      const hasOpenRunway = openAheadDist > (pitch.mode === '11v11' ? 10.5 : pitch.mode === '7v7' ? 7.2 : 5.0) && p.x * attackDir < pitch.halfWidth * 0.72;
      const ticksWithBall = currentTick - p.intentStartedTick;
      const stalledHolding = p.intent === 'DRIBBLE' && ticksWithBall > (pitch.mode === '11v11' ? 42 : 36);

      const clearTurnState = (pl: PlayerState) => {
        pl.pendingPassTargetId = null;
        pl.pendingPassKind = undefined;
        pl.pendingPassTargetX = undefined;
        pl.pendingPassTargetY = undefined;
        pl.pendingPassStartedTick = undefined;
      };

      const queueDribbleTurn = (
        pl: PlayerState,
        kind: 'pass' | 'cross' | 'through',
        target: PlayerState | null,
        kickX: number,
        kickY: number,
      ) => {
        if (pl.intent !== 'TURN_WITH_BALL') {
          pl.intent = 'TURN_WITH_BALL';
          pl.intentStartedTick = currentTick;
          pl.pendingPassStartedTick = currentTick;
        }
        pl.pendingPassTargetId = target?.id ?? null;
        pl.pendingPassKind = kind;
        pl.pendingPassTargetX = kickX;
        pl.pendingPassTargetY = kickY;
        pl.currentAction = 'Dribbling & turning to pass';
        const turnAng = Math.atan2(kickY - pl.y, kickX - pl.x);
        const pivotStep = pitch.mode === '5v5' ? 1.6 : 2.1;
        const turnDtx = clamp(pl.x + Math.cos(turnAng) * pivotStep, -pitch.halfWidth + 1.6, pitch.halfWidth - 1.6);
        const turnDty = clamp(pl.y + Math.sin(turnAng) * pivotStep, -pitch.halfHeight + 1.6, pitch.halfHeight - 1.6);
        applyTargetHysteresis(pl, turnDtx, turnDty, pitch, 0.22, 0.92);
      };

      const evalPass = evaluatePassingOptions(p, teammates, opponents, attackDir, pitch, mods, underHeavyPressure, offsideCheck);
      teamState.passingLanes = evalPass.lanes;
      const evalShot = evaluateShotOpportunity(p, opponents, attackDir, pitch, mods, enableLongShots);
      const crossOpt = findCrossOption(p, teammates, opponents, attackDir, pitch, styleEarlyCrosses, offsideCheck);
      const throughOpt = findThroughBallOption(p, teammates, opponents, attackDir, pitch, isCounter, offsideEnabled);

      // Avoid spamming speculative long shots when a great forward pass, through-ball, cross, or open dribble ahead exists
      const hasBetterTeamOption =
        evalShot.isLongShot &&
        evalShot.score < 0.46 &&
        mods.shootBias <= 0.25 &&
        (Boolean(throughOpt) ||
          Boolean(crossOpt && p.x * attackDir > pitch.halfWidth * 0.54) ||
          Boolean(evalPass.best && evalPass.bestScore >= (isCounter ? 0.80 : 1.10) && (evalPass.best.x - p.x) * attackDir > 0.9) ||
          (!underModPressure && p.x * attackDir < pitch.halfWidth * 0.49));

      // 0A. Complete queued dribble-turn-pass once aligned inside 120° facing cone (±60°)
      if (
        p.intent === 'TURN_WITH_BALL' &&
        p.pendingPassTargetX !== undefined &&
        p.pendingPassTargetY !== undefined
      ) {
        // Urgent clear shot overrides queued recycle turn
        if (evalShot.shouldShoot && !hasBetterTeamOption && p.actionCooldownTicks === 0 && isWithinPassingCone(p, evalShot.targetX, evalShot.targetY, 0.35)) {
          clearTurnState(p);
        } else {
          const liveTarget = getPlayerById(teammates, p.pendingPassTargetId ?? null);
          const turnKind = p.pendingPassKind ?? 'pass';
          const destX = liveTarget && turnKind === 'pass' ? liveTarget.x : p.pendingPassTargetX;
          const destY = liveTarget && turnKind === 'pass' ? liveTarget.y : p.pendingPassTargetY;
          const turnTicks = currentTick - (p.pendingPassStartedTick ?? currentTick);
          const aligned = isWithinPassingCone(p, destX, destY, 0.5);

          if ((aligned || turnTicks >= 16) && p.actionCooldownTicks === 0 && liveTarget) {
            if (turnKind === 'through') {
              executeThroughBall(ball, players, p, liveTarget, attackDir, pitch, currentTick, { x: destX, y: destY });
              clearTurnState(p);
              outcome.passEvent = { passer: p, target: liveTarget, kind: 'through' };
              continue;
            }
            if (turnKind === 'cross') {
              executeCross(ball, players, p, destX, destY, liveTarget, pitch, currentTick, Math.hypot(destX - p.x, destY - p.y) > pitch.halfHeight * 0.72);
              clearTurnState(p);
              outcome.passEvent = { passer: p, target: liveTarget, kind: 'cross' };
              continue;
            }
            const dTurn = Math.hypot(liveTarget.x - p.x, liveTarget.y - p.y);
            const isProgTurn = (liveTarget.x - p.x) * attackDir > (pitch.mode === '11v11' ? 2.5 : 1.8);
            const loftTurn = !styleTikiTaka && Math.abs(liveTarget.y - p.y) > pitch.halfHeight * 0.72 && dTurn > pitch.halfWidth * 0.62 ? 3.8 : 0;
            executePass(ball, players, p, liveTarget, pitch, currentTick, isProgTurn || isCounter || styleTikiTaka ? 1.08 : 0.98, loftTurn);
            clearTurnState(p);
            outcome.passEvent = { passer: p, target: liveTarget, kind: 'pass' };
            continue;
          }

          // Continue turning & dribbling until inside the 120° passing cone
          if (turnTicks < 18 && liveTarget) {
            queueDribbleTurn(p, turnKind, liveTarget, destX, destY);
            continue;
          }
          clearTurnState(p);
        }
      }

      // 0B. Crisp One-Touch Pass ("chuyền 1 chạm") immediately upon receiving a ground pass
      const freshReception =
        p.group !== 'GK' &&
        p.actionCooldownTicks === 0 &&
        Boolean(p.receivedPassGround) &&
        p.receivedPassTick !== undefined &&
        currentTick - p.receivedPassTick <= 7 &&
        p.intent !== 'TURN_WITH_BALL';

      if (freshReception && !(evalShot.shouldShoot && evalShot.xG >= 0.30)) {
        if (
          throughOpt &&
          (isCounter || styleOneTwo || styleTikiTaka || underModPressure) &&
          isWithinPassingCone(p, throughOpt.leadX, throughOpt.leadY, 0.38)
        ) {
          p.receivedPassTick = undefined;
          p.receivedPassGround = false;
          executeThroughBall(ball, players, p, throughOpt.target, attackDir, pitch, currentTick, {
            x: throughOpt.leadX,
            y: throughOpt.leadY,
          });
          p.intent = 'ONE_TOUCH_PASS';
          p.currentAction = `One-touch through → #${throughOpt.target.jerseyNumber}`;
          clearTurnState(p);
          outcome.passEvent = { passer: p, target: throughOpt.target, kind: 'through', oneTouch: true };
          continue;
        }
        const oneTouchThresh = styleTikiTaka || styleOneTwo ? 0.48 : underModPressure ? 0.28 : 1.02;
        if (
          evalPass.best &&
          evalPass.bestScore >= oneTouchThresh &&
          isWithinPassingCone(p, evalPass.best.x, evalPass.best.y, 0.38)
        ) {
          const isProgOne = (evalPass.best.x - p.x) * attackDir > 1.6;
          if (styleTikiTaka || styleOneTwo || underModPressure || isProgOne || evalPass.bestScore >= 1.25) {
            p.receivedPassTick = undefined;
            p.receivedPassGround = false;
            executePass(ball, players, p, evalPass.best, pitch, currentTick, 1.12, 0);
            p.intent = 'ONE_TOUCH_PASS';
            p.currentAction = `One-touch pass → #${evalPass.best.jerseyNumber}`;
            clearTurnState(p);
            outcome.passEvent = { passer: p, target: evalPass.best, kind: 'pass', oneTouch: true };
            continue;
          }
        }
      }

      // 1. Shooting opportunity (close-range clinical finishes + selective power/curved long shots)
      if (evalShot.shouldShoot && !hasBetterTeamOption && p.actionCooldownTicks === 0) {
        const isBigPitch = pitch.mode !== '5v5';
        const powerScale = clamp(gameplayOpts?.shotPower ?? 1.12, 0.7, 1.45);
        const finishingScale = clamp(gameplayOpts?.finishingAccuracy ?? 1.12, 0.6, 1.6);
        const powerBoost = isBigPitch ? (evalShot.isLongShot ? 0.18 : 0.10) : (evalShot.isLongShot ? 0.08 : 0.0);
        const shotPower = clamp((0.88 + powerBoost + rng.range(-0.04, 0.10) + evalShot.xG * 0.08) * powerScale, 0.75, isBigPitch ? 1.40 : 1.32);
        const shotLoft = isBigPitch && evalShot.isLongShot ? rng.range(2.2, 4.2) : evalShot.isLongShot ? rng.range(1.6, 3.6) : rng.range(0.6, 2.2);
        // Add crisp Magnus curl on 7v7/11v11 power curlers & angled shots (symmetric wrt attackDir!)
        const curlTowardCenterY = evalShot.targetY <= 0 ? 1 : -1;
        const spinSign = (Math.abs(p.y) > pitch.goalHalfWidth * 0.6 ? (p.y >= 0 ? -1 : 1) : curlTowardCenterY) * attackDir;
        const applyCurve = (isBigPitch && enableLongShots) || evalShot.isLongShot || Math.abs(p.y) > pitch.goalHalfWidth * 0.85;
        const shotSpin = applyCurve
          ? spinSign * rng.range(isBigPitch ? 3.2 : 1.8, isBigPitch ? 6.4 : 4.6)
          : rng.range(-1.0, 1.0);
        // Lead aim slightly opposite lateral curl so curved ball bends back inside the far post
        const curveCompY = applyCurve ? -Math.sign(shotSpin * attackDir) * (isBigPitch ? 0.55 : 0.25) : 0;
        const pressureSpread = underHeavyPressure ? 1.15 : underModPressure ? 0.70 : 0.30;
        const maxMissOffset = ((1 - evalShot.xG) * pitch.goalHalfWidth * (evalShot.isLongShot ? 0.68 : 0.54) * pressureSpread) / finishingScale;
        const aimedY = evalShot.targetY + curveCompY + rng.range(-maxMissOffset, maxMissOffset);
        clearTurnState(p);
        executeShot(ball, players, p, evalShot.targetX, aimedY, pitch, currentTick, shotPower, shotLoft, shotSpin);
        outcome.shotEvent = { shooter: p, targetX: evalShot.targetX, targetY: aimedY, xG: evalShot.xG, isLongShot: evalShot.isLongShot, curved: applyCurve };
        continue;
      }

      // 2. Wing Cross / Cutback (or Early Cross from deeper wide flank!)
      if (
        crossOpt &&
        p.actionCooldownTicks === 0 &&
        (
          (styleEarlyCrosses && p.x * attackDir > pitch.halfWidth * 0.25 && rng.next() < 0.55) ||
          underModPressure ||
          p.x * attackDir > pitch.halfWidth * 0.64 ||
          rng.next() < 0.42
        )
      ) {
        if (!isWithinPassingCone(p, crossOpt.tx, crossOpt.ty, 0.5)) {
          queueDribbleTurn(p, 'cross', crossOpt.target, crossOpt.tx, crossOpt.ty);
          continue;
        }
        clearTurnState(p);
        executeCross(ball, players, p, crossOpt.tx, crossOpt.ty, crossOpt.target, pitch, currentTick, crossOpt.lofted);
        outcome.passEvent = { passer: p, target: crossOpt.target, kind: 'cross' };
        continue;
      }

      // 3. Direct Long Ball over the press toward highest onside forward runner with space
      if (
        styleDirectLongBalls &&
        p.actionCooldownTicks === 0 &&
        !hasOpenRunway &&
        (p.group === 'DEF' || p.group === 'MID') &&
        p.x * attackDir < pitch.halfWidth * 0.12 &&
        rng.next() < 0.035
      ) {
        const longTarget = teammates
          .filter(
            (t) =>
              t.id !== p.id &&
              t.group === 'FWD' &&
              (t.x - p.x) * attackDir > pitch.halfWidth * 0.42 &&
              (!offsideEnabled || t.x * attackDir <= Math.max(0.35, oppOffsideLineAttX + 0.15)),
          )
          .sort((a, b) => b.x * attackDir - a.x * attackDir)[0];
        if (longTarget) {
          const leadX = clamp(longTarget.x + attackDir * (pitch.mode === '11v11' ? 11 : 6), -pitch.halfWidth + 2.5, pitch.halfWidth - 2.5);
          const leadY = longTarget.y;
          let targetSpace = Infinity;
          for (const o of opponents) {
            const od = Math.hypot(o.x - leadX, o.y - leadY);
            if (od < targetSpace) targetSpace = od;
          }
          if (targetSpace > pitch.playerRadius * 4.2) {
            if (!isWithinPassingCone(p, leadX, leadY, 0.5)) {
              queueDribbleTurn(p, 'through', longTarget, leadX, leadY);
              continue;
            }
            clearTurnState(p);
            executeThroughBall(ball, players, p, longTarget, attackDir, pitch, currentTick, {
              x: leadX,
              y: leadY,
            });
            outcome.passEvent = { passer: p, target: longTarget, kind: 'through' };
            continue;
          }
        }
      }

      // 4. Through Ball into open space ahead of a runner (selective on 11v11 so pass completion stays crisp)
      const wantThrough =
        isCounter ||
        (styleDirectLongBalls && !hasOpenRunway && rng.next() < 0.55) ||
        (modifiersPositive(mods.progressionBias) && rng.next() < 0.50) ||
        (!hasOpenRunway && rng.next() < (pitch.mode === '11v11' ? 0.32 : 0.28));
      if (throughOpt && p.actionCooldownTicks === 0 && wantThrough) {
        if (!isWithinPassingCone(p, throughOpt.leadX, throughOpt.leadY, 0.5)) {
          queueDribbleTurn(p, 'through', throughOpt.target, throughOpt.leadX, throughOpt.leadY);
          continue;
        }
        clearTurnState(p);
        executeThroughBall(ball, players, p, throughOpt.target, attackDir, pitch, currentTick, {
          x: throughOpt.leadX,
          y: throughOpt.leadY,
        });
        outcome.passEvent = { passer: p, target: throughOpt.target, kind: 'through' };
        continue;
      }

      // 5. Safe / progressive / flank-switch / tiki-taka quick pass / pressure-release recycle
      const tikiBonus = styleTikiTaka ? 0.42 : 0;
      const passThresh = underHeavyPressure
        ? 0.05
        : stalledHolding
          ? 0.36
          : styleTikiTaka && !hasOpenRunway
            ? 0.62 - mods.passBias * 0.20
            : hasOpenRunway
              ? 1.72 - mods.passBias * 0.35
              : isCounter
                ? 0.90 - mods.passBias * 0.30
                : (underModPressure ? 0.88 : 1.38) - mods.passBias * 0.45 - tikiBonus * 0.35;

      if (evalPass.best && evalPass.bestScore >= passThresh && p.actionCooldownTicks === 0) {
        const isProgressive = (evalPass.best.x - p.x) * attackDir > (pitch.mode === '11v11' ? 2.5 : 1.8);
        const isSwitch = Math.abs(evalPass.best.y - p.y) > pitch.halfHeight * 0.72;
        const isSafeRecycle = underHeavyPressure && (evalPass.best.group === 'MID' || evalPass.best.group === 'DEF' || evalPass.best.group === 'GK');
        if (styleTikiTaka || isSafeRecycle || underHeavyPressure || isProgressive || isSwitch || stalledHolding || evalPass.bestScore > 1.55) {
          if (!isWithinPassingCone(p, evalPass.best.x, evalPass.best.y, 0.5)) {
            queueDribbleTurn(p, 'pass', evalPass.best, evalPass.best.x, evalPass.best.y);
            continue;
          }
          clearTurnState(p);
          const d = Math.hypot(evalPass.best.x - p.x, evalPass.best.y - p.y);
          const loft = !styleTikiTaka && isSwitch && d > pitch.halfWidth * 0.62 ? 3.8 : 0;
          executePass(ball, players, p, evalPass.best, pitch, currentTick, isProgressive || isCounter || styleTikiTaka ? 1.08 : 0.98, loft);
          if (styleOneTwo && isProgressive && d < pitch.halfWidth * 0.48 && p.group !== 'GK') {
            p.lastPassBurstUntilTick = currentTick + 54;
          }
          outcome.passEvent = { passer: p, target: evalPass.best, kind: 'pass' };
          continue;
        }
      }

      // 6. Dynamic Dribble: wing drives, Cut-Inside inverted wingers, and evasion
      const goalX = attackDir * pitch.halfWidth;
      const absY = Math.abs(p.y);
      const inWideLane = absY > pitch.halfHeight * 0.40;
      const pAttX = p.x * attackDir;
      let dribbleTargetY = p.y * 0.85; // keep wing lane by default when carrying forward!

      if (styleCutInside && inWideLane && pAttX >= pitch.halfWidth * 0.42 && (p.group === 'FWD' || isWideRole(p.role))) {
        // Cut diagonally inside onto shooting foot toward the D-edge!
        dribbleTargetY = p.y * 0.32;
      } else if (inWideLane && pAttX < pitch.halfWidth * 0.65) {
        // Carry straight down the touchline channel to stretch defense & set up a cross/overlap
        dribbleTargetY = clamp(p.y + Math.sign(p.y) * 1.4, -pitch.halfHeight + 2.0, pitch.halfHeight - 2.0);
      } else if (pAttX >= pitch.halfWidth * 0.62) {
        // Near final byline: cut inside smoothly toward shooting angle or cutback lane
        dribbleTargetY = p.y * 0.52;
      } else if (!inWideLane && rng.next() < 0.25 && absY < pitch.halfHeight * 0.25) {
        // Occasionally break out toward an open flank instead of running into central congestion
        const wingSign = p.id.charCodeAt(p.id.length - 1) % 2 === 0 ? 1 : -1;
        dribbleTargetY = wingSign * pitch.halfHeight * 0.58;
      }

      let dribbleAngle = Math.atan2(dribbleTargetY - p.y, goalX - p.x);

      // Evade immediate tackler smoothly
      if (nearestOpp && nearestOppDist < 7.2) {
        const awayY = p.y - nearestOpp.y;
        const dodgeSign = Math.abs(awayY) > 0.35 ? Math.sign(awayY) : p.y > 0 ? -1 : 1;
        dribbleAngle += dodgeSign * (attackDir === 1 ? 0.52 : -0.52) * clamp(1 - nearestOppDist / 7.2, 0, 1);
      }

      const dribbleDist = pitch.mode === '5v5' ? 6.5 : 8.5;
      const dtx = clamp(p.x + Math.cos(dribbleAngle) * dribbleDist, -pitch.halfWidth + 1.8, pitch.halfWidth - 1.8);
      const dty = clamp(p.y + Math.sin(dribbleAngle) * dribbleDist, -pitch.halfHeight + 1.8, pitch.halfHeight - 1.8);

      if (p.intent !== 'DRIBBLE') {
        p.intent = 'DRIBBLE';
        p.intentStartedTick = currentTick;
      }
      p.currentAction = inWideLane ? 'Driving down the flank' : underHeavyPressure ? 'Beating pressure' : 'Carrying into space';
      applyTargetHysteresis(p, dtx, dty, pitch, 0.30, 0.78);
      continue;
    }

    // Incoming pass / cross / through-ball receiver
    if (passReceiver && passReceiver.id === p.id) {
      const interceptX = clamp(ball.x + ball.vx * 0.28, -pitch.halfWidth + 1.5, pitch.halfWidth - 1.5);
      const interceptY = clamp(ball.y + ball.vy * 0.28, -pitch.halfHeight + 1.5, pitch.halfHeight - 1.5);
      p.intent = 'RECEIVE_BALL';
      p.intentStartedTick = currentTick;
      p.currentAction = 'Attacking the pass';
      applyTargetHysteresis(p, interceptX, interceptY, pitch, 0.18, 0.92);
      continue;
    }

    // Primary Presser
    if (primaryPresser && primaryPresser.id === p.id) {
      const targetX = oppCarrier
        ? oppCarrier.x + oppCarrier.vx * 0.14 - attackDir * 0.42
        : ball.x + ball.vx * 0.18;
      const targetY = oppCarrier ? oppCarrier.y + oppCarrier.vy * 0.14 : ball.y + ball.vy * 0.18;
      p.intent = isLoose ? 'RECEIVE_BALL' : 'PRESS_PRIMARY';
      p.intentStartedTick = currentTick;
      p.currentAction = isLoose ? 'Contesting loose ball' : nextPhase === 'DEFENDING_TRANSITION' ? 'Counter-pressing' : 'Pressing ball carrier';
      applyTargetHysteresis(p, targetX, targetY, pitch, 0.22, 0.90);
      continue;
    }

    // Cover Player
    if (coverPlayer && coverPlayer.id === p.id) {
      const ownGoalX = -attackDir * pitch.halfWidth;
      const coverDepth = pitch.mode === '5v5' ? 4.2 : 6.0;
      const toGoalX = ownGoalX - ball.x;
      const toGoalY = -ball.y;
      const d = Math.max(0.1, Math.hypot(toGoalX, toGoalY));
      const cx = clamp(ball.x + (toGoalX / d) * coverDepth, -pitch.halfWidth + 3.0, pitch.halfWidth - 3.0);
      const cy = clamp(ball.y + (toGoalY / d) * coverDepth, -pitch.halfHeight + 2.2, pitch.halfHeight - 2.2);
      const tx = cx * 0.62 + p.anchorX * 0.38;
      const ty = cy * 0.62 + p.anchorY * 0.38;
      p.intent = 'COVER';
      p.intentStartedTick = currentTick;
      p.currentAction = 'Providing defensive cover';
      applyTargetHysteresis(p, tx, ty, pitch, 0.42, 0.64);
      continue;
    }

    // 2nd-line Pressing Trap / Passing-Lane Screener (7v7 & 11v11)
    if (pressScreener && pressScreener.id === p.id && oppCarrier) {
      const oppPivot = opponents.find((o) => o.id !== oppCarrier.id && o.group === 'MID') ?? opponents.find((o) => o.id !== oppCarrier.id && o.group !== 'GK');
      const sx = oppPivot
        ? oppCarrier.x * 0.48 + oppPivot.x * 0.52
        : oppCarrier.x - attackDir * (pitch.mode === '11v11' ? 8.5 : 5.5);
      const sy = oppPivot
        ? oppCarrier.y * 0.48 + oppPivot.y * 0.52
        : clamp(oppCarrier.y * 0.65, -pitch.halfHeight * 0.75, pitch.halfHeight * 0.75);
      p.intent = 'PRESS_SCREEN';
      p.intentStartedTick = currentTick;
      p.currentAction = 'Screening passing lane';
      applyTargetHysteresis(p, sx, sy, pitch, 0.35, 0.78);
      continue;
    }

    if (isCollapsed) {
      p.intent = 'RECOVER_SHAPE';
      p.intentStartedTick = currentTick;
      p.currentAction = 'Recovering team shape';
      applyTargetHysteresis(p, p.anchorX, p.anchorY, pitch, 0.35, 0.68);
      continue;
    }

    // === Off-ball Attacking Fluidity (Wall-pass 1-2s, Half-spaces, Counter sprints, Overlaps, Box runs, Width) ===
    if (ballOwnerIsOurs && carrier) {
      let tx = p.anchorX;
      let ty = p.anchorY;
      const ballAttX = ball.x * attackDir;
      const sameFlankAsBall = Math.sign(p.anchorY) === Math.sign(ball.y) && Math.abs(ball.y) > pitch.halfHeight * 0.30;

      // 0. Give-and-Go / Wall-Pass ("bật tường") forward burst right after playing a progressive pass
      if (styleOneTwo && p.lastPassBurstUntilTick && currentTick <= p.lastPassBurstUntilTick && p.group !== 'GK') {
        const laneY = Math.abs(p.y - carrier.y) < 3.5
          ? clamp(p.y + (p.y >= 0 ? -4.2 : 4.2), -pitch.halfHeight * 0.78, pitch.halfHeight * 0.78)
          : p.y;
        const rawTx = clamp(p.x + attackDir * (pitch.mode === '11v11' ? 14.0 : 8.5), -pitch.halfWidth + 2.5, pitch.halfWidth * 0.88);
        const onside = clampOnsideX(rawTx, attackDir, oppOffsideLineAttX, pitch, offsideEnabled);
        tx = onside.x;
        ty = laneY;
        p.intent = 'WALL_PASS_RUN';
        p.currentAction = onside.heldOnside ? 'Timing run onside' : '1-2 wall-pass forward burst';
        applyTargetHysteresis(p, tx, ty, pitch, 0.35, 0.84);
        continue;
      }

      // 1. Box runs when ball is wide in the final third (near post, penalty spot, far post!)
      if (ballAttX > pitch.halfWidth * 0.36 && Math.abs(ball.y) > pitch.halfHeight * 0.42 && (p.group === 'FWD' || p.group === 'MID')) {
        const oppGoalX = attackDir * (pitch.halfWidth - pitch.penaltyAreaDepth * 0.52);
        const lanes = [
          Math.sign(ball.y) * pitch.goalHalfWidth * 0.85, // near post
          0, // penalty spot
          -Math.sign(ball.y) * pitch.goalHalfWidth * 0.95, // far post
        ];
        const onside = clampOnsideX(oppGoalX, attackDir, oppOffsideLineAttX, pitch, offsideEnabled);
        tx = onside.x;
        ty = lanes[boxRunSlot % lanes.length];
        boxRunSlot++;
        p.intent = 'BOX_RUN';
        p.currentAction = onside.heldOnside ? 'Timing run onside' : 'Attacking penalty box';
        applyTargetHysteresis(p, tx, ty, pitch, 0.40, 0.72);
        continue;
      }

      // 2. Instant Counter-Attack Sprints into wide/forward channels!
      if (isCounter && (p.group === 'FWD' || (isWideRole(p.role) && p.x * attackDir > -pitch.halfWidth * 0.25))) {
        const sprintX = clamp(Math.max(p.anchorX * attackDir, ballAttX + pitch.halfWidth * 0.42), 0, pitch.halfWidth * 0.86) * attackDir;
        const onside = clampOnsideX(sprintX, attackDir, oppOffsideLineAttX, pitch, offsideEnabled);
        const laneY = isWideRole(p.role)
          ? Math.sign(p.anchorY || (i % 2 === 0 ? -1 : 1)) * pitch.halfHeight * 0.76
          : p.anchorY * 1.15;
        tx = onside.x;
        ty = clamp(laneY, -pitch.halfHeight + 2.0, pitch.halfHeight - 2.0);
        p.intent = 'COUNTER_SPRINT';
        p.currentAction = onside.heldOnside ? 'Timing run onside' : 'Counter-attack sprint';
        applyTargetHysteresis(p, tx, ty, pitch, 0.35, 0.82);
        continue;
      }

      // 3. Overlapping Wingback / Fullback run past ball-side teammate!
      if (isWingbackRole(p.role) && sameFlankAsBall && ballAttX > -pitch.halfWidth * 0.15 && carrier.id !== p.id) {
        const rawTx = clamp(ball.x + attackDir * (pitch.mode === '5v5' ? 7.5 : pitch.mode === '7v7' ? 12.0 : 18.0), -pitch.halfWidth + 2.5, pitch.halfWidth - 2.2);
        const onside = clampOnsideX(rawTx, attackDir, oppOffsideLineAttX, pitch, offsideEnabled);
        tx = onside.x;
        ty = clamp(Math.sign(ball.y) * pitch.halfHeight * 0.86, -pitch.halfHeight + 1.8, pitch.halfHeight - 1.8);
        p.intent = 'OVERLAP_RUN';
        p.currentAction = onside.heldOnside ? 'Timing run onside' : 'Overlapping down touchline';
        applyTargetHysteresis(p, tx, ty, pitch, 0.40, 0.74);
        continue;
      }

      // 4. Half-Space Pocket Run by attacking/central midfielders between opp lines!
      if (
        pitch.mode !== '5v5' &&
        (p.role === 'CAM' || p.role === 'CM-L' || p.role === 'CM-R') &&
        carrier.id !== p.id &&
        ballAttX > -pitch.halfWidth * 0.20
      ) {
        const halfSpaceSign = p.role === 'CM-L' ? -1 : p.role === 'CM-R' ? 1 : (ball.y >= 0 ? -1 : 1);
        const rawPocketX = clamp(ballAttX + pitch.halfWidth * 0.22, -pitch.halfWidth * 0.05, pitch.halfWidth * 0.68) * attackDir;
        const onside = clampOnsideX(rawPocketX, attackDir, oppOffsideLineAttX, pitch, offsideEnabled);
        const pocketY = halfSpaceSign * pitch.halfHeight * 0.38;
        p.intent = 'HALF_SPACE_RUN';
        p.currentAction = onside.heldOnside ? 'Timing run onside' : 'Finding half-space pocket';
        applyTargetHysteresis(p, onside.x, pocketY, pitch, 0.45, 0.70);
        continue;
      }

      // 5. Unmarking shadow check so teammates create clear triangles
      let inShadow = false;
      for (let j = 0; j < opponents.length; j++) {
        const opp = opponents[j];
        if (Math.hypot(opp.x - tx, opp.y - ty) < (pitch.mode === '11v11' ? 3.8 : 2.6)) {
          inShadow = true;
          const nudgeY = tx > opp.x ? 3.0 : -3.0;
          ty = clamp(ty + (ty >= opp.y ? Math.abs(nudgeY) : -Math.abs(nudgeY)), -pitch.halfHeight + 1.9, pitch.halfHeight - 1.9);
        }
      }

      // 6. False-9 drop deep to link midfield play occasionally
      if (p.group === 'FWD' && Math.abs(p.anchorY) < pitch.halfHeight * 0.25 && ballAttX < pitch.halfWidth * 0.05 && (currentTick >> 7) % 2 === 0) {
        tx = (ballAttX + pitch.halfWidth * 0.26) * attackDir;
        p.intent = 'DROP_DEEP';
        p.currentAction = 'Dropping deep to link play';
      } else if (p.group === 'FWD') {
        const runX = clamp(Math.max(p.anchorX * attackDir, ballAttX + pitch.halfWidth * 0.28), 0, pitch.halfWidth * 0.84) * attackDir;
        const blendedX = tx * 0.35 + runX * 0.65;
        const onside = clampOnsideX(blendedX, attackDir, oppOffsideLineAttX, pitch, offsideEnabled);
        tx = onside.x;
        p.intent = 'FORWARD_RUN';
        p.currentAction = onside.heldOnside ? 'Timing run onside' : 'Running behind defense';
      } else if (isWideRole(p.role)) {
        // Actively hug touchline on weak side for diagonal switches!
        const touchlineSign = Math.sign(p.anchorY || 1);
        ty = clamp(touchlineSign * Math.max(Math.abs(ty), pitch.halfHeight * 0.72), -pitch.halfHeight + 1.8, pitch.halfHeight - 1.8);
        p.intent = 'WIDTH_HOLD';
        p.currentAction = inShadow ? 'Unmarking on wing' : 'Stretching touchline width';
      } else if (p.group === 'MID' && Math.hypot(p.anchorX - carrier.x, p.anchorY - carrier.y) > pitch.halfWidth * 0.56) {
        tx = p.anchorX * 0.50 + (carrier.x + attackDir * (pitch.mode === '11v11' ? 8.5 : 5.2)) * 0.50;
        ty = p.anchorY * 0.58 + (carrier.y + (p.y >= carrier.y ? 6.2 : -6.2)) * 0.42;
        p.intent = 'SUPPORT_RUN';
        p.currentAction = 'Offering passing triangle';
      } else {
        p.intent = 'SUPPORT_RUN';
        p.currentAction = inShadow ? 'Finding open lane' : 'Supporting possession';
      }

      // Final offside guard for non-GK attackers moving off-ball
      if (offsideEnabled && p.group !== 'GK') {
        const finalOnside = clampOnsideX(tx, attackDir, oppOffsideLineAttX, pitch, true);
        if (finalOnside.heldOnside) {
          tx = finalOnside.x;
          if (p.group === 'FWD') p.currentAction = 'Timing run onside';
        }
      }

      applyTargetHysteresis(p, tx, ty, pitch, 0.50, 0.58);
      continue;
    }

    // === Off-ball Defensive Organization (Ball-side compact block + marking + realistic offside line + counter outlet!) ===
    const ballSideShiftY = pitch.mode === '5v5' ? 0 : clamp(ball.y * 0.22, -pitch.halfHeight * 0.24, pitch.halfHeight * 0.24);
    let tx = p.anchorX;
    let ty = clamp(p.anchorY * (pitch.mode === '11v11' ? 0.88 : 0.94) + ballSideShiftY, -pitch.halfHeight + 2.0, pitch.halfHeight - 2.0);
    let marked: PlayerState | null = null;
    if (p.group === 'DEF' || p.group === 'MID') {
      // Realistic Synchronized Offside Trap line ("bẫy việt vị") on 7v7/11v11 only in the middle third
      const ballAttX = ball.x * attackDir;
      const ballInMiddleThird = ballAttX > -pitch.halfWidth * 0.12 && ballAttX < pitch.halfWidth * 0.35;
      const oppHasDeepRunner = opponents.some(
        (o) => !o.sentOff && o.group === 'FWD' && o.x * attackDir < -pitch.halfWidth * 0.22 && Math.abs(o.vx) > 2.2,
      );
      if (styleOffsideTrap && pitch.mode !== '5v5' && p.group === 'DEF' && ballInMiddleThird && !oppGkHolding && !oppHasDeepRunner) {
        const capX = Math.min(pitch.halfWidth * 0.08, ballAttX - 6.0);
        const trapLineX = clamp(ballAttX - pitch.halfWidth * 0.24, -pitch.halfWidth * 0.42, capX) * attackDir;
        tx = trapLineX;
        p.intent = 'HOLD_ANCHOR';
        p.currentAction = 'Holding synchronized offside trap';
      } else {
        let bestThreatDist = pitch.mode === '5v5' ? 10.0 : pitch.mode === '7v7' ? 14.5 : 18.0;
        for (let j = 0; j < opponents.length; j++) {
          const opp = opponents[j];
          if (opp.group === 'GK' || opp.id === oppCarrier?.id) continue;
          const d = Math.hypot(opp.x - p.anchorX, opp.y - p.anchorY);
          if (d < bestThreatDist) {
            bestThreatDist = d;
            marked = opp;
          }
        }
        if (marked) {
          p.markingPlayerId = marked.id;
          tx = marked.x * 0.44 + p.anchorX * 0.56 - attackDir * 1.4;
          ty = marked.y * 0.42 + ty * 0.58;
          p.intent = 'MARK_OPPONENT';
          p.currentAction = `Marking #${marked.jerseyNumber} ${marked.role}`;
        } else {
          p.intent = nextPhase === 'DEFENDING_TRANSITION' ? 'RECOVER_SHAPE' : 'HOLD_ANCHOR';
          p.currentAction = nextPhase === 'DEFENDING_TRANSITION' ? 'Urgent recovery run' : 'Holding compact defensive block';
        }
      }
    } else {
      // Forward counter-attack outlet when team uses direct play/counter
      if ((mods.progressionBias > 0.35 || styleDirectLongBalls) && i === teammates.length - 1) {
        tx = clamp(Math.max(p.anchorX * attackDir, pitch.halfWidth * 0.06), -pitch.halfWidth * 0.08, pitch.halfWidth * 0.44) * attackDir;
        ty = clamp(p.anchorY + Math.sign(ball.y) * -2.0, -pitch.halfHeight * 0.72, pitch.halfHeight * 0.72);
        p.intent = 'HOLD_ANCHOR';
        p.currentAction = 'Counter-attack outlet';
      } else {
        p.intent = nextPhase === 'DEFENDING_TRANSITION' ? 'RECOVER_SHAPE' : 'HOLD_ANCHOR';
        p.currentAction = 'Blocking passing lane';
      }
    }

    if (oppGkHolding && oppCarrier) {
      // Never crowd or crash into the opposing goalkeeper holding the ball; hold edge of box!
      const dxGk = tx - oppCarrier.x;
      const dyGk = ty - oppCarrier.y;
      const dGk = Math.hypot(dxGk, dyGk);
      const minStandOff = Math.max(4.6, pitch.penaltyAreaDepth * 0.85);
      if (dGk < minStandOff) {
        const nx = dGk > 0.05 ? dxGk / dGk : -attackDir;
        const ny = dGk > 0.05 ? dyGk / dGk : 0;
        tx = clamp(oppCarrier.x + nx * minStandOff, -pitch.halfWidth + 2.0, pitch.halfWidth - 2.0);
        ty = clamp(oppCarrier.y + ny * minStandOff, -pitch.halfHeight + 1.8, pitch.halfHeight - 1.8);
      }
      p.currentAction = 'Respecting GK box hold';
    }

    applyTargetHysteresis(p, tx, ty, pitch, 0.50, 0.55);
  }

  return outcome;
}

function modifiersPositive(v: number): boolean {
  return v > 0.25;
}
