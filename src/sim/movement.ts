import { rotateFacingToward } from './ball';
import { clamp, PitchConfig, PlayerState } from './types';

export interface MovementStepOptions {
  dt: number;
  pitch: PitchConfig;
  allPlayers: PlayerState[];
  maxSpeedScale?: number;
  isUrgent?: boolean;
  /** Disable separation force slightly when carrier or GK is diving for ball */
  separationWeight?: number;
  /** Allow smooth deceleration inside arrival radius */
  arrivalRadius?: number;
  /** Deadzone where player smoothly halts to eliminate jitter/orbiting */
  stopRadius?: number;
  /** Multiplier for stamina drain rate (0 = infinite stamina, 1 = realistic, 2 = harsh fatigue) */
  staminaDrainScale?: number;
}

/**
 * Smoothly updates a player's smoothed target using hysteresis so tactical targets
 * don't jitter every decision tick and cause directional oscillation.
 */
export function applyTargetHysteresis(
  player: PlayerState,
  newX: number,
  newY: number,
  pitch: PitchConfig,
  threshold = 0.65,
  smoothing = 0.52,
): void {
  const marginX = pitch.playerRadius + 0.35;
  const marginY = pitch.playerRadius + 0.35;
  const clampedX = clamp(newX, -pitch.halfWidth + marginX, pitch.halfWidth - marginX);
  const clampedY = clamp(newY, -pitch.halfHeight + marginY, pitch.halfHeight - marginY);

  player.rawTargetX = clampedX;
  player.rawTargetY = clampedY;

  const delta = Math.hypot(clampedX - player.targetX, clampedY - player.targetY);
  if (delta < threshold && player.intent !== 'DRIBBLE' && player.intent !== 'RECEIVE_BALL' && player.intent !== 'PRESS_PRIMARY') {
    return;
  }

  // Faster response for urgent ball actions, smoother for off-ball shape
  const alpha =
    player.intent === 'RECEIVE_BALL' ||
    player.intent === 'GK_INTERCEPT' ||
    player.intent === 'PRESS_PRIMARY' ||
    player.intent === 'DRIBBLE'
      ? 0.85
      : smoothing;

  player.targetX = clamp(player.targetX + (clampedX - player.targetX) * alpha, -pitch.halfWidth + marginX, pitch.halfWidth - marginX);
  player.targetY = clamp(player.targetY + (clampedY - player.targetY) * alpha, -pitch.halfHeight + marginY, pitch.halfHeight - marginY);
}

/**
 * Stable damped arrival (PD-like) steering controller with:
 * - Smooth braking inside arrival radius (zero overshoot)
 * - Clean stop inside stop radius (zero micro-orbiting)
 * - Bounded local player-player separation
 * - Stuck-player and orbiting detection with non-teleport recovery
 */
export function stepPlayerMovement(player: PlayerState, opts: MovementStepOptions, currentTick: number): void {
  if (player.sentOff) {
    player.vx = 0;
    player.vy = 0;
    player.hasBall = false;
    return;
  }
  const { dt, pitch, allPlayers } = opts;
  const staminaFactor = 0.68 + 0.32 * player.stamina;
  const maxSpeed = pitch.maxPlayerSpeed * (opts.maxSpeedScale ?? 1.0) * staminaFactor;
  const arrivalRadius = opts.arrivalRadius ?? (player.intent === 'RECEIVE_BALL' || player.intent === 'PRESS_PRIMARY' ? 1.0 : 2.1);
  const stopRadius = opts.stopRadius ?? (player.intent === 'HOLD_ANCHOR' || player.intent === 'KICKOFF_HOLD' || player.intent === 'GK_GUARD' ? 0.38 : 0.28);

  const dx = player.targetX - player.x;
  const dy = player.targetY - player.y;
  const targetDist = Math.hypot(dx, dy);

  // Desired velocity toward target with smooth arrival ramp
  let desVx = 0;
  let desVy = 0;
  if (targetDist > stopRadius) {
    const dirX = dx / targetDist;
    const dirY = dy / targetDist;
    let speed = maxSpeed;
    if (targetDist < arrivalRadius) {
      // Smooth concave braking curve prevents overshoot and target circling
      speed = maxSpeed * Math.pow(targetDist / arrivalRadius, 0.85);
    }
    desVx = dirX * speed;
    desVy = dirY * speed;
  }

  // Bounded local separation force (prevents clustering without destroying formation)
  const sepWeight = opts.separationWeight ?? (player.hasBall ? 0.35 : 0.82);
  let sepX = 0;
  let sepY = 0;
  const minComfort = player.radius * (player.group === 'GK' ? 2.4 : 3.2);
  const minComfortSq = minComfort * minComfort;

  for (let i = 0; i < allPlayers.length; i++) {
    const other = allPlayers[i];
    if (other.id === player.id || other.sentOff || other.subWalkPhase) continue;
    const ox = player.x - other.x;
    const oy = player.y - other.y;
    const dSq = ox * ox + oy * oy;
    const otherGkHolding = other.group === 'GK' && Boolean(other.gkHoldingBall);
    const localComfort = otherGkHolding ? player.radius * 5.6 : minComfort;
    const localComfortSq = localComfort * localComfort;
    if (dSq > 0.0001 && dSq < localComfortSq) {
      const d = Math.sqrt(dSq);
      const strength = (localComfort - d) / localComfort;
      // Stronger push away from GK holding ball so players steer cleanly around the keeper
      const roleFactor = otherGkHolding ? 2.4 : other.team === player.team ? 1.0 : 0.42;
      sepX += (ox / d) * strength * roleFactor;
      sepY += (oy / d) * strength * roleFactor;
    }
  }

  // Cap separation magnitude so it never throws players off the pitch
  const sepMag = Math.hypot(sepX, sepY);
  if (sepMag > 0.001) {
    const capped = Math.min(sepMag, 1.0) * maxSpeed * 0.55 * sepWeight;
    desVx += (sepX / sepMag) * capped;
    desVy += (sepY / sepMag) * capped;
  }

  // If player is recovering from a stuck state, apply a small tangential detour
  if (player.intent === 'STUCK_RECOVERY' && targetDist > stopRadius) {
    const perpX = -dy / targetDist;
    const perpY = dx / targetDist;
    const side = player.slotIndex % 2 === 0 ? 1 : -1;
    desVx += perpX * side * maxSpeed * 0.45;
    desVy += perpY * side * maxSpeed * 0.45;
  }

  // Damp desired speed back down if we're already almost stopped at destination
  if (targetDist <= stopRadius && sepMag < 0.25) {
    desVx = 0;
    desVy = 0;
  }

  // Clamp combined desired velocity to maxSpeed
  const desMag = Math.hypot(desVx, desVy);
  if (desMag > maxSpeed) {
    desVx = (desVx / desMag) * maxSpeed;
    desVy = (desVy / desMag) * maxSpeed;
  }

  // Damped acceleration/deceleration integration (critically damped feel)
  const dvx = desVx - player.vx;
  const dvy = desVy - player.vy;
  const dvMag = Math.hypot(dvx, dvy);
  const accelRate = desMag < Math.hypot(player.vx, player.vy) ? pitch.playerDecel : pitch.playerAccel;
  const maxDv = accelRate * dt;

  if (dvMag > maxDv && dvMag > 0.0001) {
    player.vx += (dvx / dvMag) * maxDv;
    player.vy += (dvy / dvMag) * maxDv;
  } else {
    player.vx = desVx;
    player.vy = desVy;
  }

  // Kill tiny residual drift when arrived
  if (targetDist <= stopRadius && Math.hypot(player.vx, player.vy) < 0.22 && sepMag < 0.25) {
    player.vx = 0;
    player.vy = 0;
  }

  // Anti-orbit angular damping: if velocity is nearly perpendicular to target while close, damp tangential velocity
  if (targetDist > stopRadius && targetDist < arrivalRadius * 1.4) {
    const speedNow = Math.hypot(player.vx, player.vy);
    if (speedNow > 0.35) {
      const toX = dx / targetDist;
      const toY = dy / targetDist;
      const radial = player.vx * toX + player.vy * toY;
      const tangX = player.vx - toX * radial;
      const tangY = player.vy - toY * radial;
      // Strongly damp tangential swirl so player converges straight in
      player.vx = toX * Math.max(0, radial) + tangX * 0.45;
      player.vy = toY * Math.max(0, radial) + tangY * 0.45;
    }
  }

  const prevX = player.x;
  const prevY = player.y;

  player.x += player.vx * dt;
  player.y += player.vy * dt;

  // Hard pitch containment (sub walk-off/on may step slightly beyond touchline bench)
  const boundX = pitch.halfWidth - player.radius;
  const boundY = player.subWalkPhase ? pitch.halfHeight + 0.95 : pitch.halfHeight - player.radius;
  if (player.x < -boundX) {
    player.x = -boundX;
    if (player.vx < 0) player.vx = 0;
  } else if (player.x > boundX) {
    player.x = boundX;
    if (player.vx > 0) player.vx = 0;
  }
  if (player.y < -boundY) {
    player.y = -boundY;
    if (player.vy < 0) player.vy = 0;
  } else if (player.y > boundY) {
    player.y = boundY;
    if (player.vy > 0) player.vy = 0;
  }

  const stepDist = Math.hypot(player.x - prevX, player.y - prevY);
  player.distanceTraveled += stepDist;

  // Facing direction rotates smoothly toward queued pass target when turning with ball, or tracks velocity
  const newSpeed = Math.hypot(player.vx, player.vy);
  if (
    player.hasBall &&
    player.intent === 'TURN_WITH_BALL' &&
    player.pendingPassTargetX !== undefined &&
    player.pendingPassTargetY !== undefined
  ) {
    const rot = rotateFacingToward(
      player.facingX,
      player.facingY,
      player.pendingPassTargetX - player.x,
      player.pendingPassTargetY - player.y,
      6.4 * opts.dt,
    );
    player.facingX = rot.facingX;
    player.facingY = rot.facingY;
  } else if (newSpeed > 0.35) {
    player.facingX = player.facingX * 0.7 + (player.vx / newSpeed) * 0.3;
    player.facingY = player.facingY * 0.7 + (player.vy / newSpeed) * 0.3;
    const fMag = Math.hypot(player.facingX, player.facingY);
    if (fMag > 0.001) {
      player.facingX /= fMag;
      player.facingY /= fMag;
    }
  }

  // Stationary / stamina bookkeeping (noticeable tactical fatigue curve!)
  const drainScale = opts.staminaDrainScale ?? 1.0;
  if (newSpeed < 0.25) {
    player.stationaryTicks++;
    player.stamina = Math.min(1.0, player.stamina + 0.022 * dt);
  } else {
    const effort = newSpeed / pitch.maxPlayerSpeed;
    const pressExtra = player.isPressing ? 1.35 : 1.0;
    const baseDrain = effort > 0.80 ? 0.026 : effort > 0.50 ? 0.011 : 0.004;
    player.stamina = Math.max(0.22, player.stamina - baseDrain * pressExtra * drainScale * dt);
  }

  // Orbit detection: monitor cumulative angle swept around target within moderate radius
  if (targetDist > 0.5 && targetDist < 4.5 && newSpeed > 1.2) {
    const angle = Math.atan2(player.y - player.targetY, player.x - player.targetX);
    let diff = angle - player.lastAngleToTarget;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    player.angleAccum += Math.abs(diff);
    player.lastAngleToTarget = angle;
    player.orbitTicks++;
    if (player.orbitTicks > 30) {
      if (player.angleAccum > Math.PI * 1.9) {
        player.orbitCount++;
        // Damp tangential velocity immediately
        player.vx *= 0.35;
        player.vy *= 0.35;
      }
      player.angleAccum = 0;
      player.orbitTicks = 0;
    }
  } else {
    player.angleAccum = 0;
    player.orbitTicks = 0;
    player.lastAngleToTarget = Math.atan2(player.y - player.targetY, player.x - player.targetX);
  }

  // Stuck detection: target is far (>3.2m), player is nearly stationary, not holding kickoff/anchor
  const validHold =
    player.intent === 'KICKOFF_HOLD' ||
    player.intent === 'GK_GUARD' ||
    player.intent === 'HOLD_ANCHOR';
  if (!validHold && targetDist > 3.2 && newSpeed < 0.55) {
    player.stuckTicks++;
    if (player.stuckTicks >= 40) {
      player.isStuck = true;
    }
  } else {
    const progressed = targetDist < player.lastProgressDist - 0.35;
    if (progressed || currentTick - player.lastProgressTick > 45) {
      player.lastProgressDist = targetDist;
      player.lastProgressTick = currentTick;
    }
    if (newSpeed > 1.0 || targetDist <= 2.4) {
      player.stuckTicks = Math.max(0, player.stuckTicks - 2);
      if (player.stuckTicks === 0) player.isStuck = false;
    }
  }
}

/**
 * Resolves solid physical overlaps between players after movement integration.
 * Prevents players from overlapping into identical coordinates.
 */
export function resolvePlayerCollisions(players: PlayerState[], pitch: PitchConfig): void {
  const n = players.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = players[i];
      const b = players[j];
      if (a.sentOff || b.sentOff || a.subWalkPhase || b.subWalkPhase) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const aHold = a.group === 'GK' && Boolean(a.gkHoldingBall);
      const bHold = b.group === 'GK' && Boolean(b.gkHoldingBall);
      const minDist = aHold || bHold ? a.radius + b.radius + 1.15 : a.radius + b.radius + 0.06;
      const dSq = dx * dx + dy * dy;
      if (dSq < minDist * minDist) {
        const d = Math.sqrt(dSq);
        const nx = d > 0.0001 ? dx / d : 1;
        const ny = d > 0.0001 ? dy / d : 0;
        const totalPush = minDist - d;
        const aShare = aHold ? 0 : bHold ? 1.0 : 0.5;
        const bShare = bHold ? 0 : aHold ? 1.0 : 0.5;
        a.x -= nx * totalPush * aShare;
        a.y -= ny * totalPush * aShare;
        b.x += nx * totalPush * bShare;
        b.y += ny * totalPush * bShare;

        // Re-clamp inside pitch
        const bx = pitch.halfWidth - a.radius;
        const by = pitch.halfHeight - a.radius;
        a.x = clamp(a.x, -bx, bx);
        a.y = clamp(a.y, -by, by);
        b.x = clamp(b.x, -bx, bx);
        b.y = clamp(b.y, -by, by);
      }
    }
  }
}
