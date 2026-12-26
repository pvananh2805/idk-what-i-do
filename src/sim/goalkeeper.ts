import { applyTargetHysteresis } from './movement';
import { isInsidePenaltyArea } from './rules';
import {
  BallEntity,
  clamp,
  PitchConfig,
  PlayerState,
} from './types';

export interface GoalkeeperDecision {
  targetX: number;
  targetY: number;
  shouldPass: boolean;
  shouldClear: boolean;
  isSweepingOutOfBox: boolean;
  playAsOutfield?: boolean;
}

/**
 * Modern Sweeper-Keeper AI.
 * - Guards goal mouth & respects official 5v5 circular D-arc / 7v7+11v11 rectangular box.
 * - Catches & holds soft/moderate shots and crosses in hands briefly before distributing.
 * - When parrying a fierce shot, cannot immediately re-catch until another touch or cooldown clears.
 * - Steps up as a ball-playing sweeper outside the box when team attacks high.
 */
export function updateGoalkeeperIntent(
  gk: PlayerState,
  ball: BallEntity,
  opponents: PlayerState[],
  attackDirection: 1 | -1,
  teamHasBall: boolean,
  pitch: PitchConfig,
  currentTick: number,
): GoalkeeperDecision {
  const ownGoalX = -attackDirection * pitch.halfWidth;
  const minLineX = -attackDirection * (pitch.halfWidth - 1.15);
  // Sweeper-keeper can advance well outside the box to support build-up & midfield pivot play
  const maxSweepX = -attackDirection * Math.max(2.0, pitch.halfWidth * 0.34);
  const lowX = Math.min(minLineX, maxSweepX);
  const highX = Math.max(minLineX, maxSweepX);
  const boxHalfY = pitch.penaltyAreaWidth * 0.50;
  const sweepHalfY = Math.min(pitch.halfHeight * 0.84, pitch.penaltyAreaWidth * 0.82);

  const ballDistFromGoal = Math.hypot(ball.x - ownGoalX, ball.y);
  const ballInsideBox = isInsidePenaltyArea(ball.x, ball.y, gk.team, pitch);
  const ballInSweepZone =
    Math.abs(ball.x - ownGoalX) < Math.min(pitch.halfWidth * 0.92, pitch.penaltyAreaDepth * 2.25) &&
    Math.abs(ball.y) < sweepHalfY;
  const ballHeadingToGoal = ball.vx * (-attackDirection) > 2.2;

  if (gk.hasBall) {
    const gkOutOfBox = !isInsidePenaltyArea(gk.x, gk.y, gk.team, pitch);
    if (gkOutOfBox) {
      // Outside the penalty area: goalkeeper plays like a true outfielder (cannot hold in hands, can dribble/pass/play out!)
      gk.gkHoldingBall = false;
      gk.gkHoldTicks = 0;
      return {
        targetX: gk.targetX,
        targetY: gk.targetY,
        shouldPass: false,
        shouldClear: false,
        isSweepingOutOfBox: true,
        playAsOutfield: true,
      };
    }
    if (gk.gkHoldingBall && (gk.gkHoldTicks ?? 0) > 0) {
      gk.gkHoldTicks = (gk.gkHoldTicks ?? 0) - 1;
      gk.intent = 'GK_RESTART';
      gk.currentAction = 'Looking to distribute quickly';
      const stepX = clamp(ownGoalX + attackDirection * Math.min(pitch.penaltyAreaDepth * 0.82, 7.5), lowX, highX);
      applyTargetHysteresis(gk, stepX, clamp(ball.y, -pitch.goalHalfWidth * 1.1, pitch.goalHalfWidth * 1.1), pitch, 0.25, 0.72);
      return {
        targetX: gk.targetX,
        targetY: gk.targetY,
        shouldPass: false,
        shouldClear: false,
        isSweepingOutOfBox: false,
      };
    }

    // Never waste time holding the ball: immediately distribute / clear upfield!
    gk.gkHoldingBall = false;
    gk.gkHoldTicks = 0;
    gk.actionCooldownTicks = 0;
    gk.intent = 'GK_RESTART';
    gk.intentStartedTick = currentTick;
    gk.currentAction = 'Distributing quickly upfield';
    applyTargetHysteresis(
      gk,
      gk.x + attackDirection * 1.5,
      clamp(ball.y, -pitch.halfHeight * 0.5, pitch.halfHeight * 0.5),
      pitch,
      0.3,
      0.65,
    );
    return {
      targetX: gk.targetX,
      targetY: gk.targetY,
      shouldPass: true,
      shouldClear: true,
      isSweepingOutOfBox: false,
    };
  }

  // React to shots after a realistic symmetric human reaction delay (4 ticks ~= 133ms)
  if (ballHeadingToGoal && ball.state === 'SHOOTING' && currentTick >= ball.passStartTick + 4 && Math.abs(ball.x - ownGoalX) < pitch.halfWidth * 1.1) {
    const tToLine = clamp(Math.abs((minLineX - ball.x) / Math.max(0.5, Math.abs(ball.vx))), 0, 1.8);
    // Predict Magnus lateral curl from spin matching physics in ball.ts (MAGNUS_FACTOR = 0.068)
    const curSpd = Math.hypot(ball.vx, ball.vy);
    const spinVal = ball.spin ?? 0;
    let curveOffsetY = 0;
    if (Math.abs(spinVal) > 0.05 && curSpd > 2.0) {
      const isAirborne = ball.z > 0.04 || ball.vz > 0.05;
      const perpY = ball.vx / curSpd;
      const latAccel = spinVal * curSpd * 0.068 * (isAirborne ? 1.35 : 0.45);
      // 0.38 factor models spin/drag decay and realistic human anticipation (not superhuman)
      curveOffsetY = clamp(0.38 * perpY * latAccel * tToLine * tToLine, -pitch.goalHalfWidth * 0.75, pitch.goalHalfWidth * 0.75);
    }
    const rawPredY = ball.y + ball.vy * tToLine + curveOffsetY;
    const predictedY = clamp(rawPredY, -pitch.goalHalfWidth * 1.02, pitch.goalHalfWidth * 1.02);
    // Slightly step forward to cut down shooting angle on close/mid-range strikes
    const shotDist = Math.abs(ball.x - ownGoalX);
    const cutDepth = shotDist < pitch.penaltyAreaDepth * 1.2 ? Math.min(2.6, Math.max(0, (shotDist - 4.0) * 0.14)) : 0;
    const targetX = clamp(minLineX + attackDirection * cutDepth, lowX, highX);
    gk.intent = 'GK_INTERCEPT';
    gk.intentStartedTick = currentTick;
    gk.currentAction = Math.abs(curveOffsetY) > 0.35 ? 'Reading curved shot' : 'Reacting to shot';
    applyTargetHysteresis(gk, targetX, predictedY, pitch, 0.14, 0.96);
    return { targetX, targetY: predictedY, shouldPass: false, shouldClear: false, isSweepingOutOfBox: false };
  }

  // Urgent sprint-back recovery when possession flips while sweeper-keeper is caught far outside the box
  const gkDistFromGoalX = Math.abs(gk.x - ownGoalX);
  if (!teamHasBall && gkDistFromGoalX > pitch.penaltyAreaDepth * 1.15 && ball.x * attackDirection < pitch.halfWidth * 0.25) {
    const recoveryDepth = clamp(ballDistFromGoal * 0.22, 1.8, Math.min(pitch.penaltyAreaDepth * 0.58, 7.2));
    const recX = clamp(ownGoalX + attackDirection * recoveryDepth, lowX, highX);
    const recY = clamp((ball.y / Math.max(3.5, ballDistFromGoal)) * recoveryDepth, -pitch.goalHalfWidth * 0.92, pitch.goalHalfWidth * 0.92);
    gk.intent = 'GK_SWEEP';
    gk.intentStartedTick = currentTick;
    gk.currentAction = 'Sprinting back to goal';
    applyTargetHysteresis(gk, recX, recY, pitch, 0.16, 0.98);
    return { targetX: recX, targetY: recY, shouldPass: false, shouldClear: false, isSweepingOutOfBox: gkDistFromGoalX > pitch.penaltyAreaDepth };
  }

  // Loose/through ball & aerial cross claim — decisively claim balls inside/entering big box OR sweep outside!
  if (!ball.ownerId && ball.state !== 'SHOOTING') {
    const ballSpeed = Math.hypot(ball.vx, ball.vy);
    const isLoftedCross = ball.z > 0.25 && ball.z < 2.65 && (ball.state === 'AIRBORNE' || Math.abs(ball.vz) > 0.35);
    const lookahead = isLoftedCross ? 0.48 : 0.34;
    const predX = clamp(ball.x + ball.vx * lookahead, -pitch.halfWidth + 1.1, pitch.halfWidth - 1.1);
    const predY = clamp(ball.y + ball.vy * lookahead, -pitch.halfHeight + 1.1, pitch.halfHeight - 1.1);
    const gkDist = Math.hypot(predX - gk.x, predY - gk.y);
    const predCrossInsideBox = isInsidePenaltyArea(predX, predY, gk.team, pitch);

    let closestOppDist = Infinity;
    for (let i = 0; i < opponents.length; i++) {
      const o = opponents[i];
      if (o.group === 'GK') continue;
      const od = Math.hypot(predX - o.x, predY - o.y);
      if (od < closestOppDist) closestOppDist = od;
    }

    // Decisive high-cross / aerial claim inside the penalty area
    if (isLoftedCross && (ballInsideBox || predCrossInsideBox) && ballSpeed < 20.5 && gkDist < pitch.penaltyAreaDepth * 1.15) {
      const tx = clamp(predX, lowX, highX);
      const ty = clamp(predY, -boxHalfY, boxHalfY);
      gk.intent = 'GK_INTERCEPT';
      gk.intentStartedTick = currentTick;
      gk.currentAction = 'Claiming high cross';
      applyTargetHysteresis(gk, tx, ty, pitch, 0.14, 0.96);
      return { targetX: tx, targetY: ty, shouldPass: false, shouldClear: true, isSweepingOutOfBox: false };
    }

    if ((ballInsideBox || predCrossInsideBox) && ballSpeed < 18.0 && (gkDist < closestOppDist * 1.24 || ballInsideBox)) {
      const tx = clamp(predX, lowX, highX);
      const ty = clamp(predY, -boxHalfY, boxHalfY);
      gk.intent = 'GK_INTERCEPT';
      gk.intentStartedTick = currentTick;
      gk.currentAction = 'Rushing to claim ball in box';
      applyTargetHysteresis(gk, tx, ty, pitch, 0.14, 0.96);
      return { targetX: tx, targetY: ty, shouldPass: false, shouldClear: true, isSweepingOutOfBox: false };
    }

    // Sweeper rush OUTSIDE the box when through ball enters defensive zone & GK beats or matches attacker
    const canSweepOut =
      ballInSweepZone &&
      !teamHasBall &&
      ballSpeed < 14.5 &&
      (gkDist < closestOppDist * 1.06 || gkDist < pitch.penaltyAreaDepth * 0.68);

    if (canSweepOut) {
      const tx = clamp(predX, lowX, highX);
      const ty = clamp(predY, -sweepHalfY, sweepHalfY);
      gk.intent = 'GK_SWEEP';
      gk.intentStartedTick = currentTick;
      gk.currentAction = 'Sweeper rushing out of box';
      applyTargetHysteresis(gk, tx, ty, pitch, 0.18, 0.96);
      return { targetX: tx, targetY: ty, shouldPass: false, shouldClear: true, isSweepingOutOfBox: true };
    }
  }

  // Ball-playing sweeper positioning: advance visibly out of the box to support build-up!
  const ballXAtt = ball.x * attackDirection;
  if (teamHasBall && ballXAtt > -pitch.halfWidth * 0.45) {
    const pushFactor = clamp((ballXAtt + pitch.halfWidth * 0.45) / (pitch.halfWidth * 1.35), 0, 1);
    const baseDepth = pitch.penaltyAreaDepth * (1.02 + pushFactor * 0.92);
    const sweepX = clamp(ownGoalX + attackDirection * baseDepth, lowX, highX);
    const sweepY = clamp(ball.y * 0.36, -pitch.goalHalfWidth * 2.2, pitch.goalHalfWidth * 2.2);
    const isOut = Math.abs(sweepX - ownGoalX) > pitch.penaltyAreaDepth;
    gk.intent = isOut ? 'GK_SWEEP' : 'GK_GUARD';
    gk.intentStartedTick = currentTick;
    gk.currentAction = isOut ? 'Advancing outside box to support' : 'Stepping up for build-up';
    applyTargetHysteresis(gk, sweepX, sweepY, pitch, 0.35, 0.78);
    return { targetX: sweepX, targetY: sweepY, shouldPass: false, shouldClear: false, isSweepingOutOfBox: isOut };
  }

  // Angle-bisecting shot-narrowing guard ("khép góc"): step off goal line along goal-to-ball ray on 1v1/box threats
  const toBallY = ball.y;
  const attackerInBox = !teamHasBall && isInsidePenaltyArea(ball.x, ball.y, gk.team, pitch);
  const attackerEdgeBox = !teamHasBall && ballDistFromGoal < pitch.penaltyAreaDepth * 1.35;
  const depthRatio = attackerInBox ? 0.44 : attackerEdgeBox ? 0.30 : 0.20;
  const maxDepth = attackerInBox
    ? Math.min(pitch.penaltyAreaDepth * 0.72, 9.5)
    : attackerEdgeBox
      ? Math.min(pitch.penaltyAreaDepth * 0.62, 7.8)
      : Math.min(pitch.penaltyAreaDepth * 0.50, 5.8);
  const desiredDepth = clamp(ballDistFromGoal * depthRatio, 1.5, maxDepth);
  const guardX = clamp(ownGoalX + attackDirection * desiredDepth, lowX, highX);
  const guardY = clamp(
    (toBallY / Math.max(3.2, ballDistFromGoal)) * desiredDepth,
    -pitch.goalHalfWidth * 0.96,
    pitch.goalHalfWidth * 0.96,
  );

  gk.intent = 'GK_GUARD';
  gk.intentStartedTick = currentTick;
  gk.currentAction = attackerEdgeBox ? 'Closing shooting angle' : 'Guarding goal angle';
  applyTargetHysteresis(gk, guardX, guardY, pitch, 0.18, attackerEdgeBox ? 0.88 : 0.68);
  return { targetX: guardX, targetY: guardY, shouldPass: false, shouldClear: false, isSweepingOutOfBox: false };
}
