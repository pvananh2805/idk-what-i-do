import { evaluateChallengeFoul, isInsidePenaltyArea } from './rules';
import {
  BallEntity,
  clamp,
  oppositeTeam,
  PitchConfig,
  PlayerState,
  TeamSide,
} from './types';

export interface BallInteractionResult {
  goalScoredBy: TeamSide | null;
  outOfPlaySide: 'top' | 'bottom' | 'left' | 'right' | null;
  passCompleted: { passerTeam: TeamSide; receiver: PlayerState } | null;
  passIntercepted: { interceptor: PlayerState; lostTeam: TeamSide } | null;
  saveMade: { goalkeeper: PlayerState; caught: boolean; parried: boolean } | null;
  possessionChanged: { newTeam: TeamSide; player: PlayerState; wasTurnover: boolean } | null;
  foulCommitted?: { tackler: PlayerState; victim: PlayerState; isInPenaltyArea: boolean; isYellowCard: boolean; isStraightRed?: boolean; reason: string } | null;
}

const GRAVITY = 15.5;
const MAGNUS_FACTOR = 0.068;

export function getPassConeAlignment(
  facingX: number,
  facingY: number,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): number {
  const tx = toX - fromX;
  const ty = toY - fromY;
  const tMag = Math.hypot(tx, ty);
  if (tMag < 0.05) return 1.0;
  const fMag = Math.hypot(facingX, facingY);
  if (fMag < 0.001) return 1.0;
  return clamp((facingX / fMag) * (tx / tMag) + (facingY / fMag) * (ty / tMag), -1, 1);
}

/**
 * Checks whether a target lies within the carrier's forward passing cone.
 * Default minCos = 0.5 corresponds to cos(60°) => 120° total forward cone (±60°).
 */
export function isWithinPassingCone(
  player: Pick<PlayerState, 'x' | 'y' | 'facingX' | 'facingY'>,
  targetX: number,
  targetY: number,
  minCos = 0.5,
): boolean {
  return getPassConeAlignment(player.facingX, player.facingY, player.x, player.y, targetX, targetY) >= minCos;
}

export function rotateFacingToward(
  facingX: number,
  facingY: number,
  dirX: number,
  dirY: number,
  maxAngleRad: number,
): { facingX: number; facingY: number; angleRemaining: number } {
  const dMag = Math.hypot(dirX, dirY);
  if (dMag < 0.001) {
    const fMag = Math.max(0.001, Math.hypot(facingX, facingY));
    return { facingX: facingX / fMag, facingY: facingY / fMag, angleRemaining: 0 };
  }
  const curAngle = Math.atan2(facingY, facingX);
  const tgtAngle = Math.atan2(dirY, dirX);
  let diff = tgtAngle - curAngle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;

  const step = clamp(diff, -maxAngleRad, maxAngleRad);
  const nextAngle = curAngle + step;
  return {
    facingX: Math.cos(nextAngle),
    facingY: Math.sin(nextAngle),
    angleRemaining: Math.abs(diff - step),
  };
}

function clearPendingPassTurn(p: PlayerState): void {
  p.pendingPassTargetId = null;
  p.pendingPassKind = undefined;
  p.pendingPassTargetX = undefined;
  p.pendingPassTargetY = undefined;
  p.pendingPassStartedTick = undefined;
}

export function setBallOwner(ball: BallEntity, players: PlayerState[], owner: PlayerState | null): void {
  ball.ownerId = owner ? owner.id : null;
  ball.possessionTeam = owner ? owner.team : null;
  if (owner) {
    ball.z = 0;
    ball.vz = 0;
    ball.spin = 0;
    // Another player touching resets GK parry lock so GK may catch next shot
    if (ball.lastParryById && ball.lastParryById !== owner.id) {
      ball.lastParryById = null;
    }
  }
  for (let i = 0; i < players.length; i++) {
    const isOwner = owner !== null && players[i].id === owner.id;
    players[i].hasBall = isOwner;
    if (!isOwner) {
      clearPendingPassTurn(players[i]);
      if (players[i].gkHoldingBall) {
        players[i].gkHoldingBall = false;
        players[i].gkHoldTicks = 0;
      }
    }
  }
}

export function clearBallOwner(ball: BallEntity, players: PlayerState[]): void {
  ball.ownerId = null;
  ball.possessionTeam = null;
  for (let i = 0; i < players.length; i++) {
    players[i].hasBall = false;
    players[i].gkHoldingBall = false;
    players[i].gkHoldTicks = 0;
    clearPendingPassTurn(players[i]);
  }
}

export function getPlayerById(players: PlayerState[], id: string | null): PlayerState | null {
  if (!id) return null;
  for (let i = 0; i < players.length; i++) {
    if (players[i].id === id) return players[i];
  }
  return null;
}

export function executePass(
  ball: BallEntity,
  players: PlayerState[],
  passer: PlayerState,
  target: PlayerState,
  pitch: PitchConfig,
  currentTick: number,
  speedBoost = 1.0,
  loftVz = 0,
): void {
  const dx = target.x - passer.x;
  const dy = target.y - passer.y;
  const d = Math.hypot(dx, dy);

  const travelTimeEst = clamp(d / (pitch.ballMaxSpeed * 0.62), 0.15, 1.25);
  const leadX = clamp(target.x + target.vx * travelTimeEst * 0.60, -pitch.halfWidth + 1.2, pitch.halfWidth - 1.2);
  const leadY = clamp(target.y + target.vy * travelTimeEst * 0.60, -pitch.halfHeight + 1.2, pitch.halfHeight - 1.2);

  const ldx = leadX - ball.x;
  const ldy = leadY - ball.y;
  const ld = Math.max(0.01, Math.hypot(ldx, ldy));

  const basePassSpeed = pitch.mode === '11v11' ? 11.4 : pitch.mode === '7v7' ? 9.8 : 8.8;
  const desiredSpeed = clamp((basePassSpeed + ld * 0.62) * speedBoost, basePassSpeed, pitch.ballMaxSpeed * 0.90);

  ball.vx = (ldx / ld) * desiredSpeed;
  ball.vy = (ldy / ld) * desiredSpeed;
  ball.vz = loftVz;
  ball.state = loftVz > 1.0 ? 'AIRBORNE' : 'PASSING';
  ball.passTargetId = target.id;
  ball.passOriginTeam = passer.team;
  ball.passStartTick = currentTick;
  ball.passOriginX = passer.x;
  ball.passOriginY = passer.y;
  ball.lastToucherId = passer.id;
  ball.lastTouchTeam = passer.team;
  ball.actionCooldownTicks = 9;

  passer.facingX = ldx / ld;
  passer.facingY = ldy / ld;
  passer.passesAttempted++;
  passer.actionCooldownTicks = 13;
  passer.intent = 'PASS';
  passer.intentStartedTick = currentTick;
  if (passer.group !== 'GK' && ld > 3.0) {
    passer.lastPassBurstUntilTick = currentTick + (pitch.mode === '11v11' ? 52 : 42);
  }
  passer.currentAction = `Pass → #${target.jerseyNumber} ${target.role}`;
  passer.lastSuccessfulAction = `Passed to #${target.jerseyNumber}`;
  passer.lastSuccessfulTick = currentTick;

  target.intent = 'RECEIVE_BALL';
  target.intentStartedTick = currentTick;
  target.currentAction = `Receiving from #${passer.jerseyNumber}`;

  clearBallOwner(ball, players);
}

/**
 * Plays a weighted through ball into open space ahead of a sprinting runner.
 */
export function executeThroughBall(
  ball: BallEntity,
  players: PlayerState[],
  passer: PlayerState,
  target: PlayerState,
  attackDirection: 1 | -1,
  pitch: PitchConfig,
  currentTick: number,
  spaceLead?: { x: number; y: number },
): void {
  const defaultLeadX = clamp(
    target.x + attackDirection * (pitch.mode === '5v5' ? 5.2 : pitch.mode === '7v7' ? 7.5 : 11.0),
    -pitch.halfWidth + 2.0,
    pitch.halfWidth - 2.0,
  );
  const defaultLeadY = clamp(
    target.y + target.vy * 0.55,
    -pitch.halfHeight + 1.8,
    pitch.halfHeight - 1.8,
  );
  const tx = spaceLead ? clamp(spaceLead.x, -pitch.halfWidth + 1.8, pitch.halfWidth - 1.8) : defaultLeadX;
  const ty = spaceLead ? clamp(spaceLead.y, -pitch.halfHeight + 1.5, pitch.halfHeight - 1.5) : defaultLeadY;

  const dx = tx - ball.x;
  const dy = ty - ball.y;
  const d = Math.max(0.01, Math.hypot(dx, dy));
  const baseThru = pitch.mode === '11v11' ? 12.0 : pitch.mode === '7v7' ? 10.6 : 9.6;
  const speed = clamp(baseThru + d * 0.58, baseThru + 0.5, pitch.ballMaxSpeed * 0.88);

  ball.vx = (dx / d) * speed;
  ball.vy = (dy / d) * speed;
  ball.vz = d > (pitch.mode === '5v5' ? 14 : pitch.mode === '7v7' ? 21 : 28) ? 3.8 : 0.6;
  ball.state = 'PASSING';
  ball.passTargetId = target.id;
  ball.passOriginTeam = passer.team;
  ball.passStartTick = currentTick;
  ball.passOriginX = passer.x;
  ball.passOriginY = passer.y;
  ball.lastToucherId = passer.id;
  ball.lastTouchTeam = passer.team;
  ball.actionCooldownTicks = 9;

  passer.facingX = dx / d;
  passer.facingY = dy / d;
  passer.passesAttempted++;
  passer.actionCooldownTicks = 14;
  passer.intent = 'THROUGH_BALL';
  passer.intentStartedTick = currentTick;
  if (passer.group !== 'GK') {
    passer.lastPassBurstUntilTick = currentTick + 45;
  }
  passer.currentAction = `Through ball → #${target.jerseyNumber}`;
  passer.lastSuccessfulAction = `Through ball to #${target.jerseyNumber}`;
  passer.lastSuccessfulTick = currentTick;

  target.intent = 'RECEIVE_BALL';
  target.intentStartedTick = currentTick;
  target.currentAction = 'Running onto through ball';

  clearBallOwner(ball, players);
}

/**
 * Whips a lofted cross or sharp cutback from the flank into the penalty area.
 */
export function executeCross(
  ball: BallEntity,
  players: PlayerState[],
  crosser: PlayerState,
  targetX: number,
  targetY: number,
  targetPlayer: PlayerState | null,
  pitch: PitchConfig,
  currentTick: number,
  lofted = true,
): void {
  const dx = targetX - ball.x;
  const dy = targetY - ball.y;
  const d = Math.max(0.01, Math.hypot(dx, dy));
  const baseCross = pitch.mode === '11v11' ? 12.2 : 10.2;
  const speed = clamp(lofted ? baseCross + d * 0.45 : baseCross + 1.4 + d * 0.40, baseCross, pitch.ballMaxSpeed * 0.88);

  ball.vx = (dx / d) * speed;
  ball.vy = (dy / d) * speed;
  ball.vz = lofted ? clamp(3.4 + d * 0.12, 3.6, 6.4) : 0.4;
  ball.state = 'PASSING';
  ball.passTargetId = targetPlayer ? targetPlayer.id : null;
  ball.passOriginTeam = crosser.team;
  ball.passStartTick = currentTick;
  ball.passOriginX = crosser.x;
  ball.passOriginY = crosser.y;
  ball.lastToucherId = crosser.id;
  ball.lastTouchTeam = crosser.team;
  ball.actionCooldownTicks = 10;

  crosser.facingX = dx / d;
  crosser.facingY = dy / d;
  crosser.passesAttempted++;
  crosser.actionCooldownTicks = 16;
  crosser.intent = 'CROSS';
  crosser.intentStartedTick = currentTick;
  crosser.currentAction = lofted ? 'Crossing into box' : 'Cutback into box';
  crosser.lastSuccessfulAction = lofted ? 'Delivered cross' : 'Cutback pass';
  crosser.lastSuccessfulTick = currentTick;

  if (targetPlayer) {
    targetPlayer.intent = 'RECEIVE_BALL';
    targetPlayer.intentStartedTick = currentTick;
    targetPlayer.currentAction = 'Attacking cross';
  }

  clearBallOwner(ball, players);
}

export function executeShot(
  ball: BallEntity,
  players: PlayerState[],
  shooter: PlayerState,
  targetX: number,
  targetY: number,
  pitch: PitchConfig,
  currentTick: number,
  power = 0.92,
  loftVz = 1.6,
  spin = 0,
): void {
  const dx = targetX - ball.x;
  const dy = targetY - ball.y;
  const d = Math.max(0.01, Math.hypot(dx, dy));

  const shotSpeed = clamp(pitch.ballMaxSpeed * clamp(power, 0.65, 1.42), 13.5, pitch.ballMaxSpeed * 1.42);

  ball.vx = (dx / d) * shotSpeed;
  ball.vy = (dy / d) * shotSpeed;
  ball.vz = loftVz;
  ball.spin = clamp(spin, -7.2, 7.2);
  ball.state = 'SHOOTING';
  ball.passTargetId = null;
  ball.passOriginTeam = shooter.team;
  ball.passStartTick = currentTick;
  ball.lastToucherId = shooter.id;
  ball.lastTouchTeam = shooter.team;
  ball.lastParryById = null;
  ball.actionCooldownTicks = 11;

  shooter.facingX = dx / d;
  shooter.facingY = dy / d;
  shooter.shotsAttempted++;
  shooter.actionCooldownTicks = 17;
  shooter.intent = 'SHOOT';
  shooter.intentStartedTick = currentTick;
  shooter.currentAction = d > (pitch.mode === '11v11' ? 22 : pitch.mode === '7v7' ? 16 : 14) ? 'Long-range power shot' : `Shot toward (${targetX.toFixed(1)}, ${targetY.toFixed(1)})`;
  shooter.lastSuccessfulAction = 'Executed shot';
  shooter.lastSuccessfulTick = currentTick;

  clearBallOwner(ball, players);
}

export function stepBallPhysicsAndControl(
  ball: BallEntity,
  players: PlayerState[],
  pitch: PitchConfig,
  dt: number,
  currentTick: number,
  allowControl: boolean,
  triggerDeadBall = false,
  foulOpts?: { enableFouls: boolean; foulRate: number; rngNext: () => number; gkReflex?: number },
): BallInteractionResult {
  const result: BallInteractionResult = {
    goalScoredBy: null,
    outOfPlaySide: null,
    passCompleted: null,
    passIntercepted: null,
    saveMade: null,
    possessionChanged: null,
    foulCommitted: null,
  };

  ball.prevX = ball.x;
  ball.prevY = ball.y;

  if (ball.actionCooldownTicks > 0) ball.actionCooldownTicks--;

  const owner = getPlayerById(players, ball.ownerId);

  if (owner && allowControl) {
    // If goalkeeper is holding the ball in hands, keep it tucked cleanly in front of chest!
    const leadDist = owner.gkHoldingBall ? owner.radius * 0.65 : owner.radius + ball.radius + 0.24;
    const targetBallX = owner.x + owner.facingX * leadDist;
    const targetBallY = owner.y + owner.facingY * leadDist;
    const dx = targetBallX - ball.x;
    const dy = targetBallY - ball.y;
    const distToSpot = Math.hypot(dx, dy);

    if (distToSpot > owner.radius + 2.15 && !owner.gkHoldingBall) {
      clearBallOwner(ball, players);
      ball.state = 'LOOSE';
    } else {
      const spring = owner.gkHoldingBall ? 22.0 : 14.5;
      ball.vx = owner.vx + dx * spring;
      ball.vy = owner.vy + dy * spring;
      ball.z = owner.gkHoldingBall ? 0.95 : 0;
      ball.vz = 0;
      ball.spin = 0;
      const bSpeed = Math.hypot(ball.vx, ball.vy);
      const maxDribbleBall = pitch.maxPlayerSpeed * 1.48;
      if (bSpeed > maxDribbleBall) {
        ball.vx = (ball.vx / bSpeed) * maxDribbleBall;
        ball.vy = (ball.vy / bSpeed) * maxDribbleBall;
      }
      ball.state = 'CONTROLLED';
      ball.lastToucherId = owner.id;
      ball.lastTouchTeam = owner.team;
    }
  } else {
    // Vertical loft physics + Magnus spin lateral curve!
    const isAirborne = ball.z > 0.04 || ball.vz > 0.05;
    if (isAirborne) {
      ball.vz -= GRAVITY * dt;
      ball.z += ball.vz * dt;
      if (ball.z <= 0) {
        ball.z = 0;
        if (Math.abs(ball.vz) > 1.6) {
          ball.vz = -ball.vz * 0.44;
          ball.spin = (ball.spin ?? 0) * 0.65;
        } else {
          ball.vz = 0;
          if (ball.state === 'AIRBORNE') ball.state = 'LOOSE';
        }
      }
    }

    const spinVal = ball.spin ?? 0;
    if (Math.abs(spinVal) > 0.05) {
      const curSpd = Math.hypot(ball.vx, ball.vy);
      if (curSpd > 2.0) {
        // Lateral Magnus acceleration perpendicular to velocity
        const perpX = -ball.vy / curSpd;
        const perpY = ball.vx / curSpd;
        const latAccel = spinVal * curSpd * MAGNUS_FACTOR * (isAirborne ? 1.35 : 0.45);
        ball.vx += perpX * latAccel * dt;
        ball.vy += perpY * latAccel * dt;
      }
      ball.spin = spinVal * Math.pow(isAirborne ? 0.80 : 0.45, dt);
    }

    const dragFactor = isAirborne ? Math.pow(Math.min(0.92, pitch.ballFriction + 0.56), dt) : Math.pow(pitch.ballFriction, dt);
    ball.vx *= dragFactor;
    ball.vy *= dragFactor;
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed < 0.08 && ball.z <= 0.02) {
      ball.vx = 0;
      ball.vy = 0;
      ball.spin = 0;
      if (ball.state === 'PASSING' || ball.state === 'SHOOTING' || ball.state === 'AIRBORNE') {
        ball.state = 'LOOSE';
        ball.passTargetId = null;
      }
    } else if (speed > (ball.state === 'SHOOTING' ? pitch.ballMaxSpeed * 1.42 : pitch.ballMaxSpeed)) {
      const cap = ball.state === 'SHOOTING' ? pitch.ballMaxSpeed * 1.42 : pitch.ballMaxSpeed;
      ball.vx = (ball.vx / speed) * cap;
      ball.vy = (ball.vy / speed) * cap;
    }
  }

  // Integrate ball position
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // Record smooth trail
  if (currentTick % 2 === 0 || ball.trail.length === 0) {
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 26) ball.trail.shift();
  }

  // Continuous Goal Line & Post Check
  const withinGoalMouth = Math.abs(ball.y) < pitch.goalHalfWidth - ball.radius * 0.15;
  const nearGoalPost =
    Math.abs(Math.abs(ball.y) - pitch.goalHalfWidth) <= ball.radius * 0.85 &&
    Math.abs(ball.x) >= pitch.halfWidth - ball.radius;

  if (nearGoalPost && !withinGoalMouth) {
    const postY = Math.sign(ball.y) * pitch.goalHalfWidth;
    const postX = Math.sign(ball.x) * pitch.halfWidth;
    const nx = ball.x - postX;
    const ny = ball.y - postY;
    const nm = Math.max(0.001, Math.hypot(nx, ny));
    const ux = nx / nm;
    const uy = ny / nm;
    const dot = ball.vx * ux + ball.vy * uy;
    if (dot < 0) {
      ball.vx = ball.vx - 1.75 * dot * ux;
      ball.vy = ball.vy - 1.75 * dot * uy;
    }
    ball.x = postX + ux * (ball.radius + 0.05);
    ball.y = postY + uy * (ball.radius + 0.05);
    ball.state = 'LOOSE';
    clearBallOwner(ball, players);
  }

  if (withinGoalMouth) {
    if (ball.x > pitch.halfWidth + ball.radius * 0.35 && ball.prevX <= pitch.halfWidth + ball.radius) {
      result.goalScoredBy = 'blue';
      ball.state = 'GOAL_RESTART';
      clearBallOwner(ball, players);
      return result;
    }
    if (ball.x < -pitch.halfWidth - ball.radius * 0.35 && ball.prevX >= -pitch.halfWidth - ball.radius) {
      result.goalScoredBy = 'red';
      ball.state = 'GOAL_RESTART';
      clearBallOwner(ball, players);
      return result;
    }
  }

  // Touchline check (real out-of-play for throw-ins when triggerDeadBall = true)
  const maxY = pitch.halfHeight;
  if (ball.y < -maxY) {
    result.outOfPlaySide = 'top';
    clearBallOwner(ball, players);
    if (triggerDeadBall) {
      ball.y = -maxY;
      ball.vx *= 0.15;
      ball.vy = 0;
      ball.vz = 0;
      ball.z = 0;
      ball.state = 'OUT_OF_PLAY';
      return result;
    }
    ball.y = -maxY + ball.radius;
    ball.vy = Math.abs(ball.vy) * 0.62 + 0.8;
    ball.state = 'LOOSE';
  } else if (ball.y > maxY) {
    result.outOfPlaySide = 'bottom';
    clearBallOwner(ball, players);
    if (triggerDeadBall) {
      ball.y = maxY;
      ball.vx *= 0.15;
      ball.vy = 0;
      ball.vz = 0;
      ball.z = 0;
      ball.state = 'OUT_OF_PLAY';
      return result;
    }
    ball.y = maxY - ball.radius;
    ball.vy = -Math.abs(ball.vy) * 0.62 - 0.8;
    ball.state = 'LOOSE';
  }

  // Endline check outside goal mouth (real out-of-play for corners & goal kicks)
  if (!withinGoalMouth) {
    const maxX = pitch.halfWidth;
    if (ball.x < -maxX) {
      result.outOfPlaySide = 'left';
      clearBallOwner(ball, players);
      if (triggerDeadBall) {
        ball.x = -maxX;
        ball.vx = 0;
        ball.vy *= 0.15;
        ball.vz = 0;
        ball.z = 0;
        ball.state = 'OUT_OF_PLAY';
        return result;
      }
      ball.x = -maxX + ball.radius;
      ball.vx = Math.abs(ball.vx) * 0.55 + 1.2;
      ball.state = 'LOOSE';
    } else if (ball.x > maxX) {
      result.outOfPlaySide = 'right';
      clearBallOwner(ball, players);
      if (triggerDeadBall) {
        ball.x = maxX;
        ball.vx = 0;
        ball.vy *= 0.15;
        ball.vz = 0;
        ball.z = 0;
        ball.state = 'OUT_OF_PLAY';
        return result;
      }
      ball.x = maxX - ball.radius;
      ball.vx = -Math.abs(ball.vx) * 0.55 - 1.2;
      ball.state = 'LOOSE';
    }
  }

  if (!allowControl) return result;

  const ballSpeed = Math.hypot(ball.vx, ball.vy);
  const currentOwner = getPlayerById(players, ball.ownerId);

  // Opponent clean tackle on carrier
  if (currentOwner && ball.actionCooldownTicks === 0) {
    let closestTackler: PlayerState | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.team === currentOwner.team || p.actionCooldownTicks > 0 || p.sentOff || p.subWalkPhase) continue;
      const d = Math.hypot(p.x - ball.x, p.y - ball.y);
      const tackleRange = p.radius + ball.radius + 0.38;
      if (d < tackleRange && d < bestDist) {
        bestDist = d;
        closestTackler = p;
      }
    }
    if (closestTackler) {
      // Goalkeeper holding the ball inside their own penalty area cannot be tackled!
      if (currentOwner.gkHoldingBall && isInsidePenaltyArea(currentOwner.x, currentOwner.y, currentOwner.team, pitch)) {
        return result;
      }

      // Evaluate foul / penalty kick challenge rule
      if (foulOpts?.enableFouls) {
        const foul = evaluateChallengeFoul(
          closestTackler,
          currentOwner,
          ball,
          pitch,
          foulOpts.rngNext,
          foulOpts.foulRate,
          true,
        );
        if (foul.isFoul) {
          result.foulCommitted = {
            tackler: closestTackler,
            victim: currentOwner,
            isInPenaltyArea: foul.isInPenaltyArea,
            isYellowCard: foul.isYellowCard,
            isStraightRed: foul.isStraightRed,
            reason: foul.reason,
          };
          closestTackler.actionCooldownTicks = 18;
          return result;
        }
      }

      const oldTeam = currentOwner.team;
      const nearTouchline = Math.abs(ball.y) > pitch.halfHeight - 2.8;
      const nearEndline = Math.abs(ball.x) > pitch.halfWidth - 2.8;
      // Realistic deflection out of play on fierce tackles right on the chalk line
      if ((nearTouchline || nearEndline) && (currentTick % 3 === 0)) {
        ball.lastToucherId = closestTackler.id;
        ball.lastTouchTeam = closestTackler.team;
        if (nearTouchline) {
          ball.vy = (ball.y >= 0 ? 1 : -1) * 7.8;
          ball.vx *= 0.5;
        } else {
          ball.vx = (ball.x >= 0 ? 1 : -1) * 8.2;
          ball.vy *= 0.6;
        }
        ball.state = 'LOOSE';
        ball.actionCooldownTicks = 12;
        closestTackler.tackles++;
        closestTackler.actionCooldownTicks = 12;
        currentOwner.actionCooldownTicks = 14;
        clearBallOwner(ball, players);
        return result;
      }

      currentOwner.actionCooldownTicks = 16;
      closestTackler.tackles++;
      closestTackler.touches++;
      closestTackler.lastSuccessfulAction = `Tackled #${currentOwner.jerseyNumber}`;
      closestTackler.lastSuccessfulTick = currentTick;
      setBallOwner(ball, players, closestTackler);
      ball.state = 'CONTROLLED';
      ball.actionCooldownTicks = 10;
      ball.lastToucherId = closestTackler.id;
      ball.lastTouchTeam = closestTackler.team;
      ball.passTargetId = null;
      result.possessionChanged = {
        newTeam: closestTackler.team,
        player: closestTackler,
        wasTurnover: oldTeam !== closestTackler.team,
      };
      return result;
    }
  }

  // Reception, interception, aerial header/claim, & GK saves
  if (!currentOwner) {
    const prevTeam = ball.lastTouchTeam;
    const prevPassTargetId = ball.passTargetId;
    const wasPassing = ball.state === 'PASSING' || ball.state === 'AIRBORNE';
    const wasShooting = ball.state === 'SHOOTING';
    const passOriginTeam = ball.passOriginTeam;

    let bestReceiver: PlayerState | null = null;
    let bestScore = Infinity;

    const gkReflex = clamp(foulOpts?.gkReflex ?? 0.70, 0.2, 1.0);
    const speedNorm = clamp(ballSpeed / Math.max(10, pitch.ballMaxSpeed), 0, 1.25);

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.sentOff || p.subWalkPhase) continue;
      if (p.id === ball.lastToucherId && ball.actionCooldownTicks > 0) continue;
      if (p.actionCooldownTicks > 8 && p.group !== 'GK') continue;

      // High airborne crosses/shots sail over outfield players
      const maxReachHeight = p.group === 'GK' ? 2.55 : (wasShooting ? 1.35 : 1.75);
      if (ball.z > maxReachHeight) continue;

      const d = Math.hypot(p.x - ball.x, p.y - ball.y);
      let controlRange: number;
      if (p.group === 'GK' && wasShooting && p.team !== passOriginTeam) {
        // Realistic diving reach scaled by gkReflex & shot speed so fierce corner shots can beat the keeper
        controlRange = p.radius + ball.radius * 0.9 + 0.24 * gkReflex - speedNorm * 0.22;
      } else if (wasShooting) {
        // Outfield defenders only block shots that strike their physical body, not magnetic reception reach
        controlRange = p.radius + ball.radius * 0.85;
      } else if (p.group === 'GK') {
        controlRange = p.radius + ball.radius + 0.48;
      } else {
        controlRange = p.radius + ball.radius + 0.46;
      }
      if (d <= controlRange && d < bestScore) {
        bestScore = d;
        bestReceiver = p;
      }
    }

    if (bestReceiver) {
      const receiverIsGk = bestReceiver.group === 'GK';
      const gkInOwnBox = receiverIsGk && isInsidePenaltyArea(bestReceiver.x, bestReceiver.y, bestReceiver.team, pitch);
      const gkJustParried =
        receiverIsGk &&
        ((bestReceiver.gkParryCooldownTicks ?? 0) > 0 || ball.lastParryById === bestReceiver.id);

      // GK save against shot: CATCH & HOLD moderate shots in box; PARRY hard shots (and CANNOT immediately re-catch!)
      if (wasShooting && receiverIsGk && bestReceiver.team !== passOriginTeam) {
        const mustParry = ballSpeed > pitch.ballMaxSpeed * 0.64 || !gkInOwnBox || gkJustParried;
        result.saveMade = { goalkeeper: bestReceiver, caught: !mustParry, parried: mustParry };
        bestReceiver.lastSuccessfulTick = currentTick;

        if (mustParry) {
          bestReceiver.lastSuccessfulAction = 'Parried shot away';
          bestReceiver.gkParryCooldownTicks = 42;
          bestReceiver.gkHoldingBall = false;
          bestReceiver.gkHoldTicks = 0;
          const ownEndDir = bestReceiver.team === 'blue' ? -1 : 1;
          const pushOut = currentTick % 2 === 0;
          ball.vx = pushOut ? ownEndDir * 9.8 : -ownEndDir * 6.5;
          ball.vy = (ball.y >= 0 ? 1 : -1) * 8.4;
          ball.vz = 1.6;
          ball.spin = 0;
          ball.state = 'LOOSE';
          ball.lastToucherId = bestReceiver.id;
          ball.lastTouchTeam = bestReceiver.team;
          ball.lastParryById = bestReceiver.id;
          ball.lastParryTick = currentTick;
          ball.actionCooldownTicks = 12;
          clearBallOwner(ball, players);
          return result;
        }
        // Clean GK catch in hands! Quick hold on hard saves, near-instant distribute on easy catches
        const easyCatch = ballSpeed < pitch.ballMaxSpeed * 0.52;
        bestReceiver.lastSuccessfulAction = easyCatch ? 'Caught easy ball & kicking out' : 'Caught shot';
        bestReceiver.gkHoldingBall = true;
        bestReceiver.gkHoldTicks = easyCatch ? 5 : 12;
        bestReceiver.actionCooldownTicks = 0;
        bestReceiver.touches++;
        ball.vx = 0;
        ball.vy = 0;
        ball.z = 0.95;
        ball.vz = 0;
        ball.spin = 0;
        setBallOwner(ball, players, bestReceiver);
        ball.state = 'CONTROLLED';
        ball.actionCooldownTicks = 4;
        ball.lastToucherId = bestReceiver.id;
        ball.lastTouchTeam = bestReceiver.team;
        ball.passTargetId = null;
        ball.passOriginTeam = null;
        result.possessionChanged = {
          newTeam: bestReceiver.team,
          player: bestReceiver,
          wasTurnover: prevTeam !== null && prevTeam !== bestReceiver.team,
        };
        return result;
      }

      // If GK just parried the ball and tries to touch it again before another player touches it: deflect away, DO NOT catch!
      if (receiverIsGk && gkJustParried && ball.lastParryById === bestReceiver.id) {
        const ownEndDir = bestReceiver.team === 'blue' ? -1 : 1;
        ball.vx = -ownEndDir * 5.8;
        ball.vy = (bestReceiver.y >= 0 ? -1 : 1) * 4.5;
        ball.state = 'LOOSE';
        ball.actionCooldownTicks = 10;
        bestReceiver.currentAction = 'Cannot re-catch parried ball';
        clearBallOwner(ball, players);
        return result;
      }

      ball.vx *= 0.25;
      ball.vy *= 0.25;
      ball.z = 0;
      ball.vz = 0;
      ball.spin = 0;

      const isPassCompletion =
        wasPassing &&
        passOriginTeam === bestReceiver.team &&
        bestReceiver.id !== ball.lastToucherId &&
        (prevPassTargetId === bestReceiver.id || prevPassTargetId !== null);

      const isInterception =
        wasPassing && passOriginTeam !== null && passOriginTeam !== bestReceiver.team;

      if (isPassCompletion) {
        result.passCompleted = { passerTeam: bestReceiver.team, receiver: bestReceiver };
        bestReceiver.lastSuccessfulAction = 'Received pass';
        bestReceiver.lastSuccessfulTick = currentTick;
        bestReceiver.receivedPassTick = currentTick;
        bestReceiver.receivedPassGround = !wasShooting && (ball.z ?? 0) <= 0.48;
      } else if (isInterception) {
        bestReceiver.interceptions++;
        result.passIntercepted = { interceptor: bestReceiver, lostTeam: oppositeTeam(bestReceiver.team) };
        bestReceiver.lastSuccessfulAction = 'Intercepted pass';
        bestReceiver.lastSuccessfulTick = currentTick;
        bestReceiver.receivedPassTick = undefined;
        bestReceiver.receivedPassGround = false;
      } else {
        bestReceiver.lastSuccessfulAction = 'Controlled loose ball';
        bestReceiver.lastSuccessfulTick = currentTick;
        bestReceiver.receivedPassTick = undefined;
        bestReceiver.receivedPassGround = false;
      }

      bestReceiver.touches++;
      const teamChanged = prevTeam !== null && prevTeam !== bestReceiver.team;
      setBallOwner(ball, players, bestReceiver);

      // Backpass rule: GK cannot pick up a deliberate teammate pass with hands — must play with feet!
      const isTeammateBackpass = wasPassing && passOriginTeam === bestReceiver.team;
      if (
        receiverIsGk &&
        gkInOwnBox &&
        !gkJustParried &&
        !isTeammateBackpass &&
        (wasPassing || ball.state === 'AIRBORNE' || ballSpeed > 2.5)
      ) {
        bestReceiver.gkHoldingBall = true;
        bestReceiver.gkHoldTicks = 5;
        bestReceiver.actionCooldownTicks = 0;
        bestReceiver.lastSuccessfulAction = 'Claimed ball & distributing';
        result.saveMade = { goalkeeper: bestReceiver, caught: true, parried: false };
      }

      ball.state = 'CONTROLLED';
      ball.actionCooldownTicks = receiverIsGk ? 3 : 6;
      ball.lastToucherId = bestReceiver.id;
      ball.lastTouchTeam = bestReceiver.team;
      ball.passTargetId = null;
      ball.passOriginTeam = null;

      if (teamChanged || prevTeam === null) {
        result.possessionChanged = {
          newTeam: bestReceiver.team,
          player: bestReceiver,
          wasTurnover: teamChanged && !isInterception,
        };
      }
    }
  }

  return result;
}
