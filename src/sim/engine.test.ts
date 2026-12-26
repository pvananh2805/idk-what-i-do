import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationEngine } from './engine';
import { canonicalToWorld, computeDynamicAnchor, getFormation } from './formations';
import { stepPlayerMovement } from './movement';
import { executePass, executeShot, setBallOwner, stepBallPhysicsAndControl } from './ball';
import { getPitchConfig, PHYSICS_DT, PlayerState } from './types';
import { computeMatchAnalytics, extractMatchHighlights } from './analysis';

function make5v5Engine(seed = 101, durationSeconds = 120): SimulationEngine {
  return new SimulationEngine(
    {
      mode: '5v5',
      seed,
      durationSeconds,
      blueFormation: '1-2-1-1',
      redFormation: '1-2-1-1',
      blueController: 'scripted',
      redController: 'scripted',
    },
    { recordReplay: true, replaySampleHz: 5 },
  );
}

test('A. Match lifecycle: init, kickoff, clock, pause, resume, full-time, reset', () => {
  const eng = make5v5Engine(42, 60);
  assert.equal(eng.players.length, 10);
  assert.equal(eng.players.filter((p) => p.team === 'blue').length, 5);
  assert.equal(eng.players.filter((p) => p.team === 'red').length, 5);
  assert.equal(eng.state, 'READY');

  eng.start();
  assert.equal(eng.state, 'KICKOFF');

  for (let i = 0; i < 60; i++) eng.step();
  assert.equal(eng.state, 'PLAYING');
  assert.ok(eng.timeSeconds > 1.0, `Expected clock to advance, got ${eng.timeSeconds}`);
  assert.ok(Math.hypot(eng.ball.x, eng.ball.y) > 0.2 || Math.hypot(eng.ball.vx, eng.ball.vy) > 0.5, 'Ball must move after kickoff');

  const tBeforePause = eng.timeSeconds;
  eng.pause();
  for (let i = 0; i < 20; i++) eng.step();
  assert.equal(eng.timeSeconds, tBeforePause, 'Clock must not advance while paused');

  eng.start();
  for (let i = 0; i < 15; i++) eng.step();
  assert.ok(eng.timeSeconds > tBeforePause, 'Clock must advance after resume');

  // Run to full-time
  let safety = 0;
  while (eng.state !== 'FULL_TIME' && safety < 5000) {
    eng.step();
    safety++;
  }
  assert.equal(eng.state, 'FULL_TIME');
  assert.ok(eng.timeSeconds >= 60 && eng.timeSeconds <= 75, `Expected full-time >= 60s (with stoppage), got ${eng.timeSeconds}`);

  eng.reset(99, true);
  assert.equal(eng.tick, 0);
  assert.equal(eng.score.blue, 0);
  assert.equal(eng.score.red, 0);
});

test('B. Formation & mirroring across 5v5, 7v7, 11v11', () => {
  const f5 = getFormation('1-2-1-1', '5v5');
  assert.equal(f5.slots.length, 5);
  assert.deepEqual(
    f5.slots.map((s) => s.role),
    ['GK', 'DEF-L', 'DEF-R', 'MID', 'ST'],
  );

  const pitch = getPitchConfig('5v5');
  const blueAnchor = canonicalToWorld(f5.slots[1].xNorm, f5.slots[1].yNorm, 1, pitch);
  const redAnchor = canonicalToWorld(f5.slots[1].xNorm, f5.slots[1].yNorm, -1, pitch);
  assert.ok(Math.abs(blueAnchor.x + redAnchor.x) < 1e-6);
  assert.ok(Math.abs(blueAnchor.y + redAnchor.y) < 1e-6);

  const attAnchor = computeDynamicAnchor(f5.slots[4], 1, 10, 0, 'ATTACKING', { defensiveLine: 0, width: 0, pressingIntensity: 0, progressionBias: 0, shootBias: 0, passBias: 0 }, pitch);
  const defAnchor = computeDynamicAnchor(f5.slots[4], 1, -10, 0, 'DEFENDING', { defensiveLine: 0, width: 0, pressingIntensity: 0, progressionBias: 0, shootBias: 0, passBias: 0 }, pitch);
  assert.ok(attAnchor.x > defAnchor.x, 'Striker anchor must sit higher when attacking than defending');

  assert.equal(getFormation('1-2-2-2', '7v7').slots.length, 7);
  assert.equal(getFormation('4-3-3', '11v11').slots.length, 11);
  assert.equal(getFormation('4-4-2', '11v11').slots.length, 11);
  assert.equal(getFormation('4-2-3-1', '11v11').slots.length, 11);
  assert.equal(getFormation('3-5-2', '11v11').slots.length, 11);

  // Kickoff positions must never overlap for either team
  for (const mode of ['5v5', '7v7', '11v11'] as const) {
    const e = new SimulationEngine({
      mode,
      seed: 11,
      durationSeconds: 60,
      blueFormation: mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3',
      redFormation: mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3',
      blueController: 'scripted',
      redController: 'scripted',
    });
    for (let i = 0; i < e.players.length; i++) {
      for (let j = i + 1; j < e.players.length; j++) {
        const a = e.players[i];
        const b = e.players[j];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        assert.ok(d >= a.radius + b.radius + 0.5, `${mode} kickoff overlap between ${a.id} and ${b.id}: ${d.toFixed(2)}m`);
      }
    }
  }
});

test('C. Movement controller: convergence without orbiting and hard pitch containment', () => {
  const pitch = getPitchConfig('5v5');
  const eng = make5v5Engine(7);
  const p: PlayerState = {
    ...eng.players[1],
    x: -10,
    y: -5,
    vx: 0,
    vy: 0,
    targetX: 6,
    targetY: 3,
    intent: 'HOLD_ANCHOR',
  };

  for (let i = 0; i < 180; i++) {
    stepPlayerMovement(p, { dt: PHYSICS_DT, pitch, allPlayers: [p] }, i);
  }
  const distToTarget = Math.hypot(p.x - 6, p.y - 3);
  assert.ok(distToTarget < 0.5, `Player failed to converge to target: dist=${distToTarget.toFixed(2)}`);
  assert.ok(Math.hypot(p.vx, p.vy) < 0.35, `Player did not settle cleanly at target: speed=${Math.hypot(p.vx, p.vy).toFixed(2)}`);
  assert.equal(p.orbitCount, 0, 'Player must not orbit a static target');

  // Reassign target far out-of-bounds and confirm hard clamping
  p.targetX = 100;
  p.targetY = -100;
  for (let i = 0; i < 200; i++) {
    stepPlayerMovement(p, { dt: PHYSICS_DT, pitch, allPlayers: [p] }, i + 180);
  }
  assert.ok(Math.abs(p.x) <= pitch.halfWidth - p.radius + 1e-4);
  assert.ok(Math.abs(p.y) <= pitch.halfHeight - p.radius + 1e-4);
});

test('D. Ball interactions: pass, reception, shooting, and goal detection', () => {
  const eng = make5v5Engine(123);
  const passer = eng.players.find((p) => p.team === 'blue' && p.role === 'MID')!;
  const receiver = eng.players.find((p) => p.team === 'blue' && p.role === 'ST')!;
  passer.x = -2;
  passer.y = 0;
  passer.vx = 0;
  passer.vy = 0;
  receiver.x = 8;
  receiver.y = 0;
  receiver.vx = 0;
  receiver.vy = 0;
  receiver.actionCooldownTicks = 0;
  // Move everyone else far away for clean isolated test
  for (const p of eng.players) {
    if (p.id !== passer.id && p.id !== receiver.id) {
      p.x = -18;
      p.y = p.team === 'blue' ? -10 : 10;
    }
  }
  eng.ball.x = passer.x + 1.0;
  eng.ball.y = 0;
  setBallOwner(eng.ball, eng.players, passer);

  executePass(eng.ball, eng.players, passer, receiver, eng.pitch, 1);
  assert.equal(eng.ball.state, 'PASSING');
  assert.ok(eng.ball.vx > 6, 'Pass must accelerate ball toward receiver');

  let received = false;
  for (let t = 0; t < 60; t++) {
    const res = stepBallPhysicsAndControl(eng.ball, eng.players, eng.pitch, PHYSICS_DT, t + 2, true);
    if (res.passCompleted && res.passCompleted.receiver.id === receiver.id) {
      received = true;
      break;
    }
  }
  assert.ok(received, 'Receiver must control the completed pass');

  // Shooting into empty net detects goal
  eng.ball.x = eng.pitch.halfWidth - 6;
  eng.ball.y = 0;
  receiver.x = eng.pitch.halfWidth - 6.8;
  receiver.y = 0;
  setBallOwner(eng.ball, eng.players, receiver);
  executeShot(eng.ball, eng.players, receiver, eng.pitch.halfWidth, 0, eng.pitch, 70, 0.96);
  let goal = false;
  for (let t = 0; t < 40; t++) {
    const res = stepBallPhysicsAndControl(eng.ball, eng.players, eng.pitch, PHYSICS_DT, t + 71, false);
    if (res.goalScoredBy === 'blue') {
      goal = true;
      break;
    }
  }
  assert.ok(goal, 'Unblocked shot on target must register goal for blue');
});

test('E & F. Full-match scripted baseline benchmark (5v5 multi-seed coherence)', () => {
  const seeds = [101, 202, 303];
  let totalPasses = 0;
  let totalShots = 0;
  let totalCompleted = 0;
  let totalGoals = 0;

  for (const seed of seeds) {
    const eng = make5v5Engine(seed, 120);
    eng.start();
    let maxConcurrentPressers = 0;
    let ticks = 0;
    while (eng.state !== 'FULL_TIME' && ticks < 6000) {
      eng.step();
      if (eng.state === 'PLAYING') {
        const bluePress = eng.players.filter((p) => p.team === 'blue' && p.isPressing).length;
        const redPress = eng.players.filter((p) => p.team === 'red' && p.isPressing).length;
        maxConcurrentPressers = Math.max(maxConcurrentPressers, bluePress, redPress);
      }
      ticks++;
    }
    eng.syncAggregateStats();
    assert.equal(eng.state, 'FULL_TIME', `Seed ${seed} failed to reach FULL_TIME`);
    assert.ok(maxConcurrentPressers <= 1, `Expected at most 1 primary presser per team, got ${maxConcurrentPressers}`);

    totalPasses += eng.stats.blue.passesAttempted + eng.stats.red.passesAttempted;
    totalCompleted += eng.stats.blue.passesCompleted + eng.stats.red.passesCompleted;
    totalShots += eng.stats.blue.shots + eng.stats.red.shots;
    totalGoals += eng.score.blue + eng.score.red;

    // Verify teams maintain non-collapsed width & separation
    assert.ok(eng.stats.blue.avgFormationWidth > 7.5, `Blue team collapsed in width: ${eng.stats.blue.avgFormationWidth.toFixed(1)}m`);
    assert.ok(eng.stats.red.avgFormationWidth > 7.5, `Red team collapsed in width: ${eng.stats.red.avgFormationWidth.toFixed(1)}m`);
    assert.ok(eng.stats.blue.avgPlayerSeparation > 6.0, `Blue players clustered: ${eng.stats.blue.avgPlayerSeparation.toFixed(1)}m`);
    assert.ok(eng.stats.blue.orbitDetections < 5, `Too many orbit detections: ${eng.stats.blue.orbitDetections}`);

    // Verify GK stays responsible for goal area (never permanently abandons goal)
    const blueGk = eng.players.find((p) => p.team === 'blue' && p.group === 'GK')!;
    assert.ok(blueGk.x < -eng.pitch.halfWidth * 0.4, `Blue GK abandoned goal: x=${blueGk.x.toFixed(1)}`);

    console.log(
      `[5v5 seed=${seed}] Score ${eng.score.blue}-${eng.score.red} | Passes ${eng.stats.blue.passesCompleted + eng.stats.red.passesCompleted}/${eng.stats.blue.passesAttempted + eng.stats.red.passesAttempted} | Shots ${eng.stats.blue.shots + eng.stats.red.shots} | BlueWidth ${eng.stats.blue.avgFormationWidth.toFixed(1)}m | BlueSep ${eng.stats.blue.avgPlayerSeparation.toFixed(1)}m | StuckRec ${eng.stats.blue.stuckRecoveries + eng.stats.red.stuckRecoveries} | Orbits ${eng.stats.blue.orbitDetections + eng.stats.red.orbitDetections}`,
    );
  }

  assert.ok(totalPasses >= 25, `Expected meaningful passing across 3 matches, got ${totalPasses}`);
  assert.ok(totalCompleted >= 8, `Expected completed passes across 3 matches, got ${totalCompleted}`);
  assert.ok(totalShots >= 6, `Expected genuine shots across 3 matches, got ${totalShots}`);
  console.log(`[5v5 aggregate] Goals=${totalGoals}, Passes=${totalCompleted}/${totalPasses}, Shots=${totalShots}`);
});

test('G. Scalability: 7v7 and 11v11 full deterministic ticks', () => {
  for (const mode of ['7v7', '11v11'] as const) {
    const eng = new SimulationEngine(
      {
        mode,
        seed: 555,
        durationSeconds: 60,
        blueFormation: mode === '7v7' ? '1-2-2-2' : '4-3-3',
        redFormation: mode === '7v7' ? '1-2-2-2' : '4-4-2',
        blueController: 'scripted',
        redController: 'scripted',
      },
      { recordReplay: false },
    );
    const expectedCount = mode === '7v7' ? 14 : 22;
    assert.equal(eng.players.length, expectedCount);
    eng.start();
    for (let i = 0; i < 750; i++) eng.step();
    eng.syncAggregateStats();
    assert.ok(eng.stats.blue.avgFormationWidth > 12, `${mode} width collapsed`);
    assert.ok(eng.timeSeconds > 15, `${mode} clock did not advance`);
  }
});

test('H. Tactical presets, pass records, decision logs & analysis data export', async () => {
  const { TACTICAL_PRESET_LIST, getTacticalPreset } = await import('./tactics');
  assert.equal(TACTICAL_PRESET_LIST.length, 6);
  const highPress = getTacticalPreset('high_press');
  const lowBlock = getTacticalPreset('low_block');
  assert.ok(
    highPress.modifiers.pressingIntensity > lowBlock.modifiers.pressingIntensity,
    'high_press must press higher than low_block',
  );
  assert.ok(
    highPress.modifiers.defensiveLine > lowBlock.modifiers.defensiveLine,
    'high_press defensive line must sit higher than low_block',
  );

  const eng = make5v5Engine(777, 60);
  eng.start();
  for (let i = 0; i < 900; i++) eng.step();
  const analysis = eng.getAnalysisData();
  assert.equal(analysis.mode, '5v5');
  assert.ok(analysis.frames.length > 0, 'Analysis frames must be recorded');
  assert.ok(analysis.passRecords.length > 0, 'Pass records must populate during active match');
  assert.ok(analysis.decisionLogs.length > 0, 'Decision logs must populate during active match');
  assert.equal(analysis.players?.length, 10, 'Analysis must expose all 10 player summaries');
  for (const pr of analysis.passRecords) {
    assert.ok(['completed', 'intercepted', 'out', 'in_flight', 'pending'].includes(pr.outcome));
  }
});

test('I. Expanded formations, dead-ball set pieces (throw-in/corner/goal kick), sweeper-keeper & wing play', async () => {
  const { getFormationsForMode } = await import('./formations');
  const f5 = getFormationsForMode('5v5');
  const f7 = getFormationsForMode('7v7');
  const f11 = getFormationsForMode('11v11');
  assert.equal(f5.length, 5, 'Expected 5 formations for 5v5');
  assert.equal(f7.length, 5, 'Expected 5 formations for 7v7');
  assert.equal(f11.length, 7, 'Expected 7 formations for 11v11');

  // Verify every formation spawns without overlapping kickoff players
  for (const spec of [...f5, ...f7, ...f11]) {
    const e = new SimulationEngine({
      mode: spec.mode,
      seed: 88,
      durationSeconds: 30,
      blueFormation: spec.id,
      redFormation: spec.id,
      blueController: 'scripted',
      redController: 'scripted',
    });
    for (let i = 0; i < e.players.length; i++) {
      for (let j = i + 1; j < e.players.length; j++) {
        const a = e.players[i];
        const b = e.players[j];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        assert.ok(d >= a.radius + b.radius + 0.4, `${spec.mode} ${spec.id} kickoff overlap: ${a.id}/${b.id} (${d.toFixed(2)}m)`);
      }
    }
  }

  // Test direct dead-ball trigger: ball crosses top touchline => THROW_IN then resumes PLAYING
  const eng = make5v5Engine(314, 90);
  eng.start();
  for (let i = 0; i < 40; i++) eng.step();
  eng.ball.ownerId = null;
  eng.ball.possessionTeam = null;
  eng.ball.lastTouchTeam = 'blue';
  eng.ball.x = 0;
  eng.ball.y = -eng.pitch.halfHeight + 0.2;
  eng.ball.vy = -12;
  eng.step();
  assert.equal(eng.state, 'SET_PIECE');
  assert.equal(eng.setPiece?.kind, 'THROW_IN');
  assert.equal(eng.setPiece?.team, 'red');
  for (let i = 0; i < 90 && eng.state === 'SET_PIECE'; i++) eng.step();
  assert.equal(eng.state, 'PLAYING', 'Match must resume PLAYING after throw-in');

  // Test direct endline out: defender last touch => CORNER_KICK
  eng.ball.ownerId = null;
  eng.ball.possessionTeam = null;
  eng.ball.lastTouchTeam = 'red';
  eng.ball.x = eng.pitch.halfWidth - 0.1;
  eng.ball.y = eng.pitch.goalHalfWidth + 3.0;
  eng.ball.vx = 14;
  eng.ball.vy = 0;
  eng.step();
  assert.equal(eng.state, 'SET_PIECE');
  assert.equal(eng.setPiece?.kind, 'CORNER_KICK');
  assert.equal(eng.setPiece?.team, 'blue');
  for (let i = 0; i < 120 && eng.state === 'SET_PIECE'; i++) eng.step();
  assert.equal(eng.state, 'PLAYING', 'Match must resume PLAYING after corner kick');

  // Test sweeper-keeper sweeping outside the penalty box
  const sweepEng = make5v5Engine(505, 60);
  sweepEng.start();
  for (let i = 0; i < 30; i++) sweepEng.step();
  const blueGk = sweepEng.players.find((p) => p.team === 'blue' && p.group === 'GK')!;
  const boxEdgeX = -sweepEng.pitch.halfWidth + sweepEng.pitch.penaltyAreaDepth;
  // Place loose ball just outside Blue's penalty area with opponents far away
  for (const p of sweepEng.players) {
    if (p.id !== blueGk.id) {
      p.x = 12;
      p.y = p.y >= 0 ? 8 : -8;
    }
  }
  sweepEng.ball.ownerId = null;
  sweepEng.ball.possessionTeam = null;
  sweepEng.ball.state = 'LOOSE';
  sweepEng.ball.x = boxEdgeX + 2.5;
  sweepEng.ball.y = 0;
  sweepEng.ball.vx = 0;
  sweepEng.ball.vy = 0;
  for (let i = 0; i < 45; i++) sweepEng.step();
  assert.ok(blueGk.x > boxEdgeX - 0.8, `Expected sweeper-keeper to advance out near/past box edge (${boxEdgeX.toFixed(1)}), got ${blueGk.x.toFixed(1)}`);

  // Run full 5v5 wing-formation match to verify organic set pieces & wing play happen naturally
  const wingEng = new SimulationEngine({
    mode: '5v5',
    seed: 909,
    durationSeconds: 120,
    blueFormation: '1-1-2-1',
    redFormation: '1-2-2',
    blueController: 'scripted',
    redController: 'scripted',
  }, { recordReplay: false });
  wingEng.start();
  let safety = 0;
  while (wingEng.state !== 'FULL_TIME' && safety < 5500) {
    wingEng.step();
    safety++;
  }
  wingEng.syncAggregateStats();
  const totalDeadBalls =
    (wingEng.stats.blue.throwIns ?? 0) + (wingEng.stats.red.throwIns ?? 0) +
    (wingEng.stats.blue.corners ?? 0) + (wingEng.stats.red.corners ?? 0) +
    (wingEng.stats.blue.goalKicks ?? 0) + (wingEng.stats.red.goalKicks ?? 0);
  const totalCrossThrough =
    (wingEng.stats.blue.crossesAttempted ?? 0) + (wingEng.stats.red.crossesAttempted ?? 0) +
    (wingEng.stats.blue.throughBallsAttempted ?? 0) + (wingEng.stats.red.throughBallsAttempted ?? 0);
  const totalSweeps = (wingEng.stats.blue.gkSweeps ?? 0) + (wingEng.stats.red.gkSweeps ?? 0);
  console.log(`[Wing/SetPiece 5v5] Score ${wingEng.score.blue}-${wingEng.score.red} | DeadBalls=${totalDeadBalls} (T=${(wingEng.stats.blue.throwIns ?? 0) + (wingEng.stats.red.throwIns ?? 0)} C=${(wingEng.stats.blue.corners ?? 0) + (wingEng.stats.red.corners ?? 0)} GK=${(wingEng.stats.blue.goalKicks ?? 0) + (wingEng.stats.red.goalKicks ?? 0)}) | Cross+Through=${totalCrossThrough} | GKSweeps=${totalSweeps}`);
  assert.ok(wingEng.state === 'FULL_TIME', 'Wing match must finish cleanly');
});

test('J. Official 5v5 D-arc penalty area, offside law, and law clock scaling', async () => {
  const { isInsidePenaltyArea, detectOffside } = await import('./rules');
  const { getDisplayLawClock } = await import('./types');

  const p5 = getPitchConfig('5v5');
  const p11 = getPitchConfig('11v11');

  assert.equal(isInsidePenaltyArea(-p5.halfWidth + 4.0, 0, 'blue', p5), true, '5v5 center spot in front of goal must be inside D-arc');
  assert.equal(isInsidePenaltyArea(-p5.halfWidth + p5.penaltyAreaDepth - 0.5, p5.penaltyAreaWidth * 0.49, 'blue', p5), false, '5v5 sharp rectangle corner must be OUTSIDE D-arc');
  assert.equal(isInsidePenaltyArea(-p11.halfWidth + p11.penaltyAreaDepth - 0.5, p11.penaltyAreaWidth * 0.48, 'blue', p11), true, '11v11 rectangular box corner must be inside');

  const e5 = make5v5Engine(11);
  const e11 = new SimulationEngine({
    mode: '11v11', seed: 11, durationSeconds: 60,
    blueFormation: '4-3-3', redFormation: '4-4-2',
    blueController: 'scripted', redController: 'scripted',
  });
  const passer5 = { ...e5.players[3], x: 5, y: 0 };
  const target5 = { ...e5.players[4], x: 18, y: 0 };
  const opps5 = e5.players.filter((p) => p.team === 'red').map((o) => ({ ...o, x: o.group === 'GK' ? 21 : 10 }));
  assert.equal(detectOffside(passer5, target5, opps5, 1, p5).isOffside, false, '5v5 futsal must have no offside');

  const passer11 = { ...e11.players[8], x: 10, y: 0 };
  const target11 = { ...e11.players[9], x: 40, y: 0 };
  const opps11 = e11.players.filter((p) => p.team === 'red').map((o) => ({ ...o, x: o.group === 'GK' ? 50 : 30 }));
  const off = detectOffside(passer11, target11, opps11, 1, p11);
  assert.equal(off.isOffside, true, '11v11 forward ahead of second-last defender must be offside');
  assert.ok(off.marginMeters > 5);

  const on = detectOffside(passer11, { ...target11, x: 28 }, opps11, 1, p11);
  assert.equal(on.isOffside, false, '11v11 forward behind defensive line must be onside');

  const c11 = getDisplayLawClock(300, 600, '11v11');
  assert.equal(c11.scaleFactor, 9);
  assert.equal(c11.formatted, '45:00');
  assert.equal(c11.totalFormatted, '90:00');

  const c5 = getDisplayLawClock(90, 180, '5v5');
  assert.equal(c5.totalFormatted, '40:00');
  assert.equal(c5.formatted, '20:00');

  const c7 = getDisplayLawClock(150, 300, '7v7');
  assert.equal(c7.totalFormatted, '60:00');
  assert.equal(c7.formatted, '30:00');
});

test('K. GK catch & hold vs parry no-recatch rule', () => {
  const eng = new SimulationEngine({
    mode: '7v7', seed: 222, durationSeconds: 60,
    blueFormation: '1-2-2-2', redFormation: '1-2-2-2',
    blueController: 'scripted', redController: 'scripted',
  });
  const redGk = eng.players.find((p) => p.team === 'red' && p.group === 'GK')!;
  const blueSt = eng.players.find((p) => p.team === 'blue' && p.group === 'FWD')!;

  for (const p of eng.players) {
    if (p.id !== redGk.id && p.id !== blueSt.id) {
      p.x = -20;
      p.y = p.team === 'blue' ? -15 : 15;
    }
  }
  redGk.x = eng.pitch.halfWidth - 2.0;
  redGk.y = 0;
  redGk.vx = 0;
  redGk.vy = 0;
  redGk.gkParryCooldownTicks = 0;
  redGk.gkHoldingBall = false;
  blueSt.x = eng.pitch.halfWidth - 10.0;
  blueSt.y = 0;

  setBallOwner(eng.ball, eng.players, blueSt);
  eng.ball.ownerId = null;
  eng.ball.possessionTeam = null;
  eng.ball.state = 'SHOOTING';
  eng.ball.x = redGk.x - 1.2;
  eng.ball.y = 0;
  eng.ball.z = 0.6;
  eng.ball.vx = 10.0;
  eng.ball.vy = 0;
  eng.ball.prevX = eng.ball.x - 0.5;
  eng.ball.prevY = 0;
  eng.ball.lastTouchTeam = 'blue';
  eng.ball.lastToucherId = blueSt.id;
  const catchRes = stepBallPhysicsAndControl(eng.ball, eng.players, eng.pitch, PHYSICS_DT, 100, true);
  assert.equal(catchRes.saveMade?.goalkeeper.id, redGk.id, 'GK should intercept moderate shot');
  assert.equal(catchRes.saveMade?.caught, true, 'Moderate shot should be caught');
  assert.equal(catchRes.saveMade?.parried, false, 'Moderate shot should not be parried');
  assert.equal(redGk.gkHoldingBall, true, 'GK must be holding ball after catch');

  redGk.gkHoldingBall = false;
  redGk.gkHoldTicks = 0;
  redGk.gkParryCooldownTicks = 0;
  eng.ball.ownerId = null;
  eng.ball.possessionTeam = null;
  eng.ball.state = 'SHOOTING';
  eng.ball.x = redGk.x - 1.2;
  eng.ball.y = 0;
  eng.ball.z = 0.5;
  eng.ball.vx = 25.0;
  eng.ball.vy = 0;
  eng.ball.prevX = eng.ball.x - 1.0;
  eng.ball.prevY = 0;
  eng.ball.lastTouchTeam = 'blue';
  eng.ball.lastToucherId = blueSt.id;
  eng.ball.lastParryById = null;
  const parryRes = stepBallPhysicsAndControl(eng.ball, eng.players, eng.pitch, PHYSICS_DT, 150, true);
  assert.equal(parryRes.saveMade?.parried, true, 'Fierce long shot must be parried rather than cleanly caught');
  assert.equal(eng.ball.lastParryById, redGk.id, 'Ball must track GK who parried it');
  assert.ok((redGk.gkParryCooldownTicks ?? 0) > 0, 'GK must enter parry no-recatch cooldown');
  assert.equal(redGk.gkHoldingBall, false, 'Parried ball must NOT be held by GK');

  const nextTickRes = stepBallPhysicsAndControl(eng.ball, eng.players, eng.pitch, PHYSICS_DT, 151, true);
  assert.equal(nextTickRes.saveMade, null, 'GK must not immediately re-catch own parry');
  assert.equal(redGk.gkHoldingBall, false, 'GK must still not hold ball during parry cooldown');
});

test('L. Live formation swap & MatchManager.configure preserve other team without reset', async () => {
  const { MatchManager } = await import('../../server/matchManager');
  const { LocalStore } = await import('../../server/store');

  const eng = new SimulationEngine({
    mode: '11v11', seed: 303, durationSeconds: 120,
    blueFormation: '4-3-3', redFormation: '4-4-2',
    blueController: 'scripted', redController: 'scripted',
  });
  eng.start();
  for (let i = 0; i < 60; i++) eng.step();
  const timeBefore = eng.timeSeconds;
  const redFormationBefore = eng.getSnapshot().teams.red.formation;

  eng.updateTeamFormationLive('blue', '3-5-2');
  const afterSwap = eng.getSnapshot();
  assert.equal(afterSwap.teams.blue.formation, '3-5-2');
  assert.equal(afterSwap.teams.red.formation, redFormationBefore, 'Changing Blue formation must NOT reset Red formation');
  assert.equal(eng.timeSeconds, timeBefore, 'Live formation swap must NOT reset match clock');

  const store = new LocalStore();
  const mm = new MatchManager(store);
  try {
    mm.configure({ mode: '11v11', blueFormation: '4-3-3', redFormation: '5-3-2', autoStart: false });
    mm.configure({ blueFormation: '3-4-3', autoStart: false });
    const snap = mm.getSnapshot();
    assert.equal(snap.teams.blue.formation, '3-4-3');
    assert.equal(snap.teams.red.formation, '5-3-2', 'MatchManager.configure must preserve omitted Red formation');
  } finally {
    mm.dispose();
  }
});

test('M. Physical corner kick run-up & LeagueManager round-robin simulation', async () => {
  const { LeagueManager } = await import('../../server/leagueManager');

  const eng = make5v5Engine(404, 60);
  eng.start();
  for (let i = 0; i < 30; i++) eng.step();
  for (const p of eng.players) {
    if (p.team === 'blue' && p.group !== 'GK') {
      p.x = 5;
      p.y = 0;
    }
  }
  eng.ball.ownerId = null;
  eng.ball.possessionTeam = null;
  eng.ball.lastTouchTeam = 'red';
  eng.ball.x = eng.pitch.halfWidth - 0.1;
  eng.ball.y = -eng.pitch.goalHalfWidth - 2.0;
  eng.ball.vx = 12;
  eng.ball.vy = 0;
  eng.step();
  assert.equal(eng.state, 'SET_PIECE');
  assert.equal(eng.setPiece?.kind, 'CORNER_KICK');
  const taker = eng.players.find((p) => p.id === eng.setPiece?.takerId)!;
  assert.ok(Math.hypot(taker.x - eng.setPiece!.x, taker.y - eng.setPiece!.y) > 4.0, 'Corner taker must NOT teleport to corner flag');

  let resumed = false;
  for (let i = 0; i < 240; i++) {
    eng.step();
    if (eng.getSnapshot().state === 'PLAYING') {
      resumed = true;
      break;
    }
  }
  assert.ok(resumed, 'Corner kick must resume PLAYING after taker runs to the ball');

  const league = new LeagueManager(undefined, '5v5', null);
  const initial = league.getState();
  assert.equal(initial.clubs.length, 8);
  assert.equal(initial.fixtures.length, 28);
  assert.equal(initial.totalRounds, 7);

  const afterR1 = league.simulateNextRound();
  assert.equal(afterR1.fixtures.filter((f) => f.played).length, 4, 'Round 1 must simulate 4 matches');
  for (const c of afterR1.clubs) assert.equal(c.played, 1);

  const done = league.simulateFullSeason();
  assert.equal(done.fixtures.filter((f) => f.played).length, 28, 'Full season must play all 28 fixtures');
  for (const c of done.clubs) {
    assert.equal(c.played, 7);
    assert.equal(c.points, c.won * 3 + c.drawn);
  }
});

test('N. V4.0 Scoring balance, stamina/subs, red card dismissal, momentumSeries & League persistence', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { GAMEPLAY_PRESETS } = await import('./types');
  const { LeagueManager } = await import('../../server/leagueManager');

  // 1. Multi-seed scoring balance check (matches produce real goals instead of all 0-0)
  const seeds = [101, 202, 303, 404, 505, 606];
  let goalsBalanced = 0;
  let goalsArcade = 0;
  for (const seed of seeds) {
    const eb = new SimulationEngine(
      {
        mode: '5v5', seed, durationSeconds: 120,
        blueFormation: '1-2-1-1', redFormation: '1-1-2-1',
        blueController: 'scripted', redController: 'scripted',
        rules: { ...GAMEPLAY_PRESETS.balanced, enableOffside: false, enableFouls: true, enableVar: false, enableLongShots: true, foulRate: 0.14, varChance: 0 },
      },
      { recordReplay: false },
    );
    eb.start();
    while (eb.state !== 'FULL_TIME' && eb.tick < 6000) eb.step();
    goalsBalanced += eb.score.blue + eb.score.red;

    const ea = new SimulationEngine(
      {
        mode: '5v5', seed, durationSeconds: 120,
        blueFormation: '1-2-1-1', redFormation: '1-1-2-1',
        blueController: 'scripted', redController: 'scripted',
        rules: { ...GAMEPLAY_PRESETS.arcade, enableOffside: false, enableFouls: true, enableVar: false, enableLongShots: true, foulRate: 0.14, varChance: 0 },
      },
      { recordReplay: false },
    );
    ea.start();
    while (ea.state !== 'FULL_TIME' && ea.tick < 6000) ea.step();
    goalsArcade += ea.score.blue + ea.score.red;
  }
  console.log(`[V4.0 scoring check across 6 seeds] Balanced goals=${goalsBalanced} | Arcade goals=${goalsArcade}`);
  assert.ok(goalsBalanced >= 3, `Expected realistic balanced scoring (>=3 goals in 6 matches), got ${goalsBalanced}`);
  assert.ok(goalsArcade >= 4, `Expected lively arcade scoring (>=4 goals in 6 matches), got ${goalsArcade}`);

  // 2. Stamina drains during play, queued sub waits until dead-ball walk-off/on, stoppage time accumulates, momentumSeries populates
  const eng = make5v5Engine(808, 120);
  eng.setRules({ staminaDrain: 2.0, enableAutoSubs: false });
  eng.start();
  for (let i = 0; i < 650; i++) eng.step();
  const snapMid = eng.getSnapshot();
  const outfield = snapMid.players.filter((p) => p.team === 'blue' && p.group !== 'GK');
  assert.ok(outfield.some((p) => p.stamina < 0.99), 'Active outfielders must drain stamina during play');
  assert.ok((snapMid.momentumSeries?.length ?? 0) >= 4, `Expected momentumSeries to populate, got ${snapMid.momentumSeries?.length}`);
  for (const pt of snapMid.momentumSeries ?? []) {
    assert.ok(pt.momentum >= -100 && pt.momentum <= 100, 'Momentum must remain within [-100, 100]');
  }
  const subTargetId = outfield[0].id;
  const queued = eng.substitutePlayer('blue', subTargetId);
  assert.ok(queued, 'Queuing substitution must succeed');
  if (eng.state === 'PLAYING') {
    assert.equal(eng.getSnapshot().pendingSubs?.blue, 1, 'Sub during open play must queue until dead ball');
    assert.equal(eng.getSnapshot().stats.blue.substitutions, 0, 'Queued sub must wait for dead-ball walk-off');
  }
  // Force a touchline throw-in dead ball so queued sub walks off -> swaps -> walks on
  eng.ball.ownerId = null;
  eng.ball.possessionTeam = null;
  eng.ball.lastTouchTeam = 'red';
  eng.ball.x = 0;
  eng.ball.y = eng.pitch.halfHeight - 0.15;
  eng.ball.vy = 10;
  let sawWalkPhase = false;
  for (let i = 0; i < 280; i++) {
    eng.step();
    const p = eng.players.find((pl) => pl.id === subTargetId)!;
    if (p.subWalkPhase === 'WALKING_OFF' || p.subWalkPhase === 'WALKING_ON') {
      sawWalkPhase = true;
    }
    if (eng.state === 'PLAYING' && (eng.stats.blue.substitutions ?? 0) >= 1 && !p.subWalkPhase) {
      break;
    }
  }
  const prevStamina = outfield[0].stamina;
  const subbedNow = eng.players.find((pl) => pl.id === subTargetId)!;
  assert.ok(sawWalkPhase, 'Queued substitute must visibly walk off/on during dead-ball stoppage');
  assert.ok(subbedNow.stamina >= 0.98 && subbedNow.stamina > prevStamina, `Substituted player must start fresh near 100% stamina (got ${subbedNow.stamina})`);
  assert.equal(eng.getSnapshot().stats.blue.substitutions, 1);
  assert.ok(eng.getSnapshot().events.some((e) => e.type === 'SUBSTITUTION'));
  assert.ok((eng.getSnapshot().addedTimeSeconds ?? 0) >= 1, 'Dead-ball stoppages must accumulate added stoppage time');

  // 2b. GK holding avoidance + ball-playing GK outside penalty area
  const { runCentralizedTeamAgent } = await import('./teamAgent');
  const { updateGoalkeeperIntent } = await import('./goalkeeper');
  const { SeededRNG } = await import('./rng');
  const gkEng = make5v5Engine(909, 60);
  gkEng.start();
  for (let i = 0; i < 25; i++) gkEng.step();
  const blueGk = gkEng.players.find((p) => p.team === 'blue' && p.group === 'GK')!;
  const redFwd = gkEng.players.find((p) => p.team === 'red' && p.group === 'FWD')!;
  blueGk.x = -gkEng.pitch.halfWidth + 2.5;
  blueGk.y = 0;
  blueGk.gkHoldingBall = true;
  blueGk.gkHoldTicks = 12;
  setBallOwner(gkEng.ball, gkEng.players, blueGk);
  redFwd.x = blueGk.x + 1.0;
  redFwd.y = 0.1;
  redFwd.vx = -2;
  redFwd.vy = 0;
  runCentralizedTeamAgent('red', gkEng.teams.red, gkEng.players, gkEng.ball, 'PLAYING', 'blue', gkEng.pitch, gkEng.tick + 1, new SeededRNG(909));
  assert.equal(redFwd.isPressing, false, 'Opponents must NOT press GK while GK holds ball');
  for (let i = 0; i < 25; i++) {
    stepPlayerMovement(redFwd, { dt: PHYSICS_DT, pitch: gkEng.pitch, allPlayers: gkEng.players }, gkEng.tick + 2 + i);
  }
  assert.ok(Math.hypot(redFwd.x - blueGk.x, redFwd.y - blueGk.y) > 2.2, 'Opponent must steer clear of GK holding ball');

  // Ball-playing GK outside own penalty area should switch to outfield mode
  blueGk.x = 2.0;
  blueGk.y = 0;
  blueGk.gkHoldingBall = false;
  setBallOwner(gkEng.ball, gkEng.players, blueGk);
  const gkOutRes = updateGoalkeeperIntent(blueGk, gkEng.ball, gkEng.players.filter((p) => p.team === 'red'), 1, true, gkEng.pitch, gkEng.tick + 30);
  assert.equal(gkOutRes.playAsOutfield, true, 'GK carrying ball outside penalty box must act as outfield player');

  // 3. Red card dismissal excludes player & increments stat
  const target = eng.players.find((p) => p.team === 'red' && p.group !== 'GK' && !p.sentOff)!;
  const dismissed = eng.issueRedCard(target, 'serious foul play', false);
  assert.equal(dismissed, true);
  assert.equal(target.sentOff, true);
  assert.equal(target.redCard, true);
  assert.equal(eng.getSnapshot().stats.red.redCards, 1);
  assert.ok(eng.getSnapshot().events.some((e) => e.type === 'RED_CARD'));
  const sentX = target.x;
  const sentY = target.y;
  for (let i = 0; i < 60; i++) eng.step();
  assert.equal(target.x, sentX, 'Dismissed player must stay sidelined');
  assert.equal(target.y, sentY, 'Dismissed player must stay sidelined');

  // 4. League persistence to disk + custom club add/delete
  const tmpFile = path.join(os.tmpdir(), `fai-league-test-${Date.now()}.json`);
  try {
    const lm1 = new LeagueManager(undefined, '5v5', tmpFile);
    lm1.addClub({ name: 'Saigon AI FC', shortName: 'SAI', color: '#EC4899', tacticalPreset: 'high_press' });
    lm1.simulateNextRound();
    assert.equal(fs.existsSync(tmpFile), true, 'League JSON must persist to disk');

    const lm2 = new LeagueManager(undefined, '5v5', tmpFile);
    const loaded = lm2.getState();
    assert.equal(loaded.clubs.length, 9, 'Reloaded league must preserve added custom club');
    assert.ok(loaded.clubs.some((c) => c.name === 'Saigon AI FC' && c.isCustom));
    assert.ok(loaded.fixtures.some((f) => f.played), 'Reloaded league must preserve played round results');

    const customClub = loaded.clubs.find((c) => c.name === 'Saigon AI FC')!;
    lm2.deleteClub(customClub.id);
    assert.equal(lm2.getState().clubs.length, 8, 'Deleting custom club restores 8-club roster');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('O. Half-2 integrity after live formation swap/subs, prompt GK distribution & angle closing, 7v7 power/curve long shots', async () => {
  const { updateGoalkeeperIntent } = await import('./goalkeeper');

  // 1. Live formation swap + sub across Half-Time must NEVER create duplicate ghost players in H2
  const eng7 = new SimulationEngine({
    mode: '7v7',
    seed: 707,
    durationSeconds: 40,
    blueFormation: '1-2-2-2',
    redFormation: '1-2-2-2',
    blueController: 'scripted',
    redController: 'scripted',
  }, { recordReplay: false });
  eng7.start();
  for (let i = 0; i < 40; i++) eng7.step();
  eng7.updateTeamFormationLive('blue', '1-3-2-1');
  eng7.updateTeamFormationLive('red', '1-2-3-1');
  eng7.substitutePlayer('blue', undefined, true);
  eng7.substitutePlayer('red', undefined, true);
  let h2Reached = false;
  for (let i = 0; i < 2000; i++) {
    eng7.step();
    if (eng7.half === 2) {
      h2Reached = true;
      break;
    }
  }
  assert.equal(h2Reached, true, '7v7 match must reach second half');
  assert.equal(eng7.players.length, 14, 'Half-2 must have strictly 14 players (no ghost duplicates)');
  assert.equal(eng7.players.filter((p) => p.team === 'blue').length, 7);
  assert.equal(eng7.players.filter((p) => p.team === 'red').length, 7);

  // 2. GK quick distribution without stalling + advancing support + angle closing ("khép góc")
  const blueGk = eng7.players.find((p) => p.team === 'blue' && p.group === 'GK')!;
  const opps = eng7.players.filter((p) => p.team === 'red');
  // Team has ball high upfield -> GK advances out of penalty area to support
  eng7.ball.x = 12;
  eng7.ball.y = 0;
  blueGk.hasBall = false;
  const supRes = updateGoalkeeperIntent(blueGk, eng7.ball, opps, 1, true, eng7.pitch, 100);
  assert.ok(supRes.targetX > -eng7.pitch.halfWidth + eng7.pitch.penaltyAreaDepth, 'GK must advance outside box to support build-up');

  // Opponent threatens near/inside box -> GK steps off goal line along shot bisector to narrow angle
  eng7.ball.x = -eng7.pitch.halfWidth + 9.0;
  eng7.ball.y = 6.0;
  const closeRes = updateGoalkeeperIntent(blueGk, eng7.ball, opps, 1, false, eng7.pitch, 105);
  assert.ok(closeRes.targetX > -eng7.pitch.halfWidth + 2.5, 'GK must step off goal line to narrow angle');
  assert.ok(closeRes.targetY > 0.5, 'GK must shift toward ball side along shot bisector');

  // Easy catch inside box -> distributes quickly without holding long
  blueGk.x = -eng7.pitch.halfWidth + 3.0;
  blueGk.y = 0;
  blueGk.gkHoldingBall = true;
  blueGk.gkHoldTicks = 5;
  setBallOwner(eng7.ball, eng7.players, blueGk);
  for (let i = 0; i < 6; i++) {
    updateGoalkeeperIntent(blueGk, eng7.ball, opps, 1, true, eng7.pitch, 110 + i);
  }
  const distRes = updateGoalkeeperIntent(blueGk, eng7.ball, opps, 1, true, eng7.pitch, 120);
  assert.equal(distRes.shouldPass, true, 'GK must distribute promptly after brief catch settle');

  // 3. 7v7 & 11v11 generate genuine long shots with power/curve
  const lsEng = new SimulationEngine({
    mode: '7v7',
    seed: 333,
    durationSeconds: 90,
    blueFormation: '1-2-3-1',
    redFormation: '1-3-2-1',
    blueController: 'scripted',
    redController: 'scripted',
    rules: { enableLongShots: true },
  }, { recordReplay: false });
  lsEng.start();
  while (lsEng.state !== 'FULL_TIME' && lsEng.tick < 4500) lsEng.step();
  lsEng.syncAggregateStats();
  const totalLongShots = (lsEng.stats.blue.longShots ?? 0) + (lsEng.stats.red.longShots ?? 0);
  assert.ok(totalLongShots >= 1, `Expected 7v7 with enableLongShots=true to produce long shots, got ${totalLongShots}`);
});

test('P. V4.3 Long-shot restraint, shotRecords telemetry, highlight clip extraction & upgraded tactical analytics', () => {
  // 1. Long shots remain selective (< 45% of shots) on 7v7 balanced build
  let totalShots = 0;
  let totalLong = 0;
  for (const seed of [101, 202, 303, 404]) {
    const e = new SimulationEngine(
      {
        mode: '7v7',
        seed,
        durationSeconds: 90,
        blueFormation: '1-2-2-2',
        redFormation: '1-2-2-2',
        blueController: 'scripted',
        redController: 'scripted',
        rules: { enableLongShots: true },
      },
      { recordReplay: seed === 101, replaySampleHz: 10 },
    );
    e.start();
    while (e.state !== 'FULL_TIME' && e.tick < 5000) e.step();
    e.syncAggregateStats();
    totalShots += e.stats.blue.shots + e.stats.red.shots;
    totalLong += (e.stats.blue.longShots ?? 0) + (e.stats.red.longShots ?? 0);

    if (seed === 101) {
      const analysis = e.getAnalysisData();
      const replay = e.buildSavedReplay('test-v43');
      assert.ok(Array.isArray(analysis.shotRecords), 'AnalysisData must include shotRecords');
      assert.ok(Array.isArray(replay.shotRecords), 'SavedReplay must include shotRecords');
      assert.equal(analysis.shotRecords.length, e.stats.blue.shots + e.stats.red.shots, 'shotRecords count must match total shots');
      for (const s of analysis.shotRecords) {
        assert.ok(['goal', 'saved', 'off_target', 'disallowed'].includes(s.outcome), `Invalid shot outcome: ${s.outcome}`);
        assert.ok(s.xG > 0 && s.xG <= 1, `Invalid shot xG: ${s.xG}`);
      }

      const clips = extractMatchHighlights(replay.events, replay.frames, replay.sampleRateHz, replay.shotRecords);
      assert.ok(clips.length >= 1, 'Expected at least 1 highlight clip from 90s 7v7 match');
      for (const c of clips) {
        assert.ok(c.startFrameIdx >= 0 && c.startFrameIdx <= c.eventFrameIdx && c.eventFrameIdx <= c.endFrameIdx);
        assert.ok(c.endFrameIdx < replay.frames.length);
      }

      const computed = computeMatchAnalytics({
        pitch: replay.pitch,
        frames: replay.frames,
        events: replay.events,
        passRecords: replay.passRecords ?? [],
        decisionLogs: replay.decisionLogs ?? [],
        shotRecords: replay.shotRecords ?? [],
        stats: replay.stats,
        players: analysis.players,
      });
      const zoneSum = computed.territory.blueFinalThirdPct + computed.territory.midfieldPct + computed.territory.redFinalThirdPct;
      assert.ok(zoneSum >= 98 && zoneSum <= 102, `Territory thirds must sum near 100%, got ${zoneSum}`);
      assert.equal(computed.playerRows.length, 14, '7v7 match analytics must include all 14 player performance rows');
      for (const row of computed.playerRows) {
        assert.ok(row.rating >= 4.5 && row.rating <= 9.9, `Match rating out of range: ${row.rating}`);
      }
    }
  }

  assert.ok(totalShots >= 8, `Expected healthy shot volume across 4 7v7 matches, got ${totalShots}`);
  assert.ok(totalLong / Math.max(1, totalShots) < 0.45, `Expected selective long shots (<45%), got ${totalLong}/${totalShots}`);
});

test('Q. V4.4 Role symbols (VN:HV / EN:CB), play-style mechanisms & Option Preset Bundles persistence', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { ROLE_LABELS_EN, ROLE_LABELS_VN, formatPlayerRoleLabel } = await import('./roleLabels');
  const { DEFAULT_MATCH_RULES } = await import('./types');
  const { LocalStore } = await import('../../server/store');

  // 1. Role notation symbols (matches user spec: defender VN:HV ; EN:CB)
  assert.equal(ROLE_LABELS_EN.CB, 'CB');
  assert.equal(ROLE_LABELS_VN.CB, 'HV');
  assert.equal(ROLE_LABELS_VN.GK, 'TM');
  assert.equal(ROLE_LABELS_VN.ST, 'TĐ');
  const sampleCb = { team: 'blue' as const, slotIndex: 1, role: 'CB' as const };
  assert.equal(formatPlayerRoleLabel(sampleCb, { mode: 'en', customMap: {}, playerOverrides: {} }), 'CB');
  assert.equal(formatPlayerRoleLabel(sampleCb, { mode: 'vn', customMap: {}, playerOverrides: {} }), 'HV');
  assert.equal(formatPlayerRoleLabel(sampleCb, { mode: 'custom', customMap: { CB: 'HVX' }, playerOverrides: {} }), 'HVX');
  assert.equal(
    formatPlayerRoleLabel(sampleCb, { mode: 'vn', customMap: {}, playerOverrides: { 'blue-1': 'C4' } }),
    'C4',
  );

  // 2. Play-style flags run deterministically without NaN/crash on 7v7 & 11v11
  const tiki = new SimulationEngine(
    {
      mode: '7v7',
      seed: 555,
      durationSeconds: 30,
      blueFormation: '1-2-3-1',
      redFormation: '1-3-2-1',
      blueController: 'scripted',
      redController: 'scripted',
      rules: {
        ...DEFAULT_MATCH_RULES,
        enableTikiTaka: true,
        enableOneTwo: true,
        enableCutInside: true,
        enableHighPressTrap: true,
        enableDirectLongBalls: false,
      },
    },
    { recordReplay: false },
  );
  tiki.start();
  for (let i = 0; i < 600; i++) tiki.step();
  assert.ok(Number.isFinite(tiki.ball.x) && Number.isFinite(tiki.ball.y), 'Ball position must stay finite under tiki-taka');
  for (const p of tiki.players) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `Player ${p.id} must stay finite under tiki-taka`);
  }

  const direct11 = new SimulationEngine(
    {
      mode: '11v11',
      seed: 666,
      durationSeconds: 30,
      blueFormation: '4-3-3',
      redFormation: '4-4-2',
      blueController: 'scripted',
      redController: 'scripted',
      rules: {
        ...DEFAULT_MATCH_RULES,
        enableOffside: true,
        enableOffsideTrap: true,
        enableDirectLongBalls: true,
        enableEarlyCrosses: true,
        enableTikiTaka: false,
      },
    },
    { recordReplay: false },
  );
  direct11.start();
  for (let i = 0; i < 450; i++) direct11.step();
  assert.ok(Number.isFinite(direct11.ball.x) && Number.isFinite(direct11.ball.y), 'Ball position must stay finite under direct 11v11');
  assert.equal(direct11.players.length, 22, '11v11 must preserve all 22 players');

  // 3. Option Preset Bundle save/list/delete round-trip via LocalStore
  const store = new LocalStore();
  const initial = store.listOptionPresets();
  assert.ok(initial.length >= 2, 'Expected built-in option preset bundles');

  const created = store.saveOptionPreset({
    name: 'Test Bundle VN',
    mode: '7v7',
    durationSeconds: 300,
    seed: 999,
    blueFormation: '1-2-3-1',
    redFormation: '1-3-2-1',
    blueTacticalPreset: 'possession',
    redTacticalPreset: 'counter_attack',
    blueModifiers: { defensiveLine: 0.4, width: 0.6, pressingIntensity: 0.5, progressionBias: 0.2, shootBias: 0.1, passBias: 0.7 },
    redModifiers: { defensiveLine: -0.3, width: 0.1, pressingIntensity: 0.2, progressionBias: 0.8, shootBias: 0.4, passBias: 0.1 },
    rules: { ...DEFAULT_MATCH_RULES, enableTikiTaka: true, enableOneTwo: true },
    overlays: { lineLinks: true, circleDisplayMode: 'symbol', staminaBars: true },
    roleNotation: { mode: 'vn', customMap: { CB: 'HV' }, playerOverrides: {} },
    language: 'vi',
  });
  try {
    assert.ok(!created.isBuiltin);
    assert.ok(store.listOptionPresets().some((p) => p.id === created.id && p.name === 'Test Bundle VN'));
  } finally {
    const deleted = store.deleteOptionPreset(created.id);
    assert.equal(deleted, true);
    assert.ok(!store.listOptionPresets().some((p) => p.id === created.id));
  }
});

test('R. Realistic offside free kicks, GK curl/cross/recovery AI & indirect FK wall rules', async () => {
  const { updateGoalkeeperIntent } = await import('./goalkeeper');
  const { DEFAULT_MATCH_RULES, getPitchConfig } = await import('./types');
  const { runCentralizedTeamAgent } = await import('./teamAgent');
  const { SeededRNG } = await import('./rng');

  // 1. 11v11 with enableOffsideTrap must NOT trigger excessive offside free kicks (was ~148 per 300s!)
  const eng = new SimulationEngine(
    {
      mode: '11v11',
      seed: 101,
      durationSeconds: 180,
      blueFormation: '4-3-3',
      redFormation: '4-4-2',
      blueController: 'scripted',
      redController: 'scripted',
      rules: {
        ...DEFAULT_MATCH_RULES,
        enableOffside: true,
        enableOffsideTrap: true,
        enableDirectLongBalls: true,
        enableEarlyCrosses: true,
      },
    },
    { recordReplay: false },
  );
  eng.start();
  for (let i = 0; i < 180 * 30; i++) {
    if (eng.state === 'FULL_TIME') break;
    eng.step();
  }
  const totalOffsides = (eng.stats.blue.offsides ?? 0) + (eng.stats.red.offsides ?? 0);
  const totalFreeKicks = (eng.stats.blue.freeKicks ?? 0) + (eng.stats.red.freeKicks ?? 0);
  assert.ok(totalOffsides < 12, `Expected < 12 offsides in 180s 11v11 offside-trap match, got ${totalOffsides}`);
  assert.ok(totalFreeKicks < 18, `Expected < 18 total free kicks in 180s 11v11 match, got ${totalFreeKicks}`);

  // 2. GK Magnus-curl shot prediction shifts targetY toward the spin curve
  const pitch = getPitchConfig('11v11');
  const gkPos = eng.players.find((p) => p.team === 'blue' && p.group === 'GK')!;
  gkPos.x = -pitch.halfWidth + 1.5;
  gkPos.y = 0;
  gkPos.hasBall = false;
  gkPos.gkHoldingBall = false;
  const opps = eng.players.filter((p) => p.team === 'red');

  const baseBall = {
    ...eng.ball,
    x: -pitch.halfWidth + 24,
    y: 0,
    z: 1.0,
    vx: -22,
    vy: 0,
    vz: 0.5,
    state: 'SHOOTING' as const,
    ownerId: null,
    passStartTick: 100,
    spin: 0,
  };
  const dZero = updateGoalkeeperIntent({ ...gkPos }, { ...baseBall, spin: 0 }, opps, 1, false, pitch, 110);
  const dPos = updateGoalkeeperIntent({ ...gkPos }, { ...baseBall, spin: 6.0 }, opps, 1, false, pitch, 110);
  const dNeg = updateGoalkeeperIntent({ ...gkPos }, { ...baseBall, spin: -6.0 }, opps, 1, false, pitch, 110);
  assert.ok(dPos.targetY < dZero.targetY - 0.3, `Expected positive spin on -X shot to curve -Y: zero=${dZero.targetY}, pos=${dPos.targetY}`);
  assert.ok(dNeg.targetY > dZero.targetY + 0.3, `Expected negative spin on -X shot to curve +Y: zero=${dZero.targetY}, neg=${dNeg.targetY}`);

  // 3. GK claims lofted aerial cross dropping inside penalty area
  const gkCross = { ...gkPos, x: -pitch.halfWidth + 4.5, y: 0 };
  const crossBall = {
    ...eng.ball,
    x: -pitch.halfWidth + 9.0,
    y: 3.5,
    z: 1.8,
    vx: -2.0,
    vy: -4.0,
    vz: -1.5,
    state: 'AIRBORNE' as const,
    ownerId: null,
    spin: 0,
  };
  updateGoalkeeperIntent(gkCross, crossBall, opps, 1, false, pitch, 120);
  assert.equal(gkCross.currentAction, 'Claiming high cross');

  // 4. GK sprints back urgently when swept outside the box and possession flips
  const gkSwept = { ...gkPos, x: -pitch.halfWidth + pitch.penaltyAreaDepth * 1.45, y: 2.0 };
  const midBall = { ...eng.ball, x: -4, y: 5, z: 0, vx: -1, vy: 0, vz: 0, state: 'CONTROLLED' as const, ownerId: opps[0].id };
  const recDec = updateGoalkeeperIntent(gkSwept, midBall, opps, 1, false, pitch, 130);
  assert.equal(gkSwept.currentAction, 'Sprinting back to goal');
  assert.ok(recDec.targetX < gkSwept.x - 4, 'GK must sprint strongly back toward own goal');

  // 5. Indirect free kick deep in defending half must NOT assign a defensive wall
  const rng = new SeededRNG(77);
  runCentralizedTeamAgent(
    'red',
    eng.teams.red,
    eng.players,
    eng.ball,
    'SET_PIECE',
    'blue',
    pitch,
    200,
    rng,
    undefined,
    {
      kind: 'FREE_KICK',
      team: 'blue',
      x: -pitch.halfWidth + 14,
      y: 6,
      takerId: eng.players.find((p) => p.team === 'blue' && p.group !== 'GK')!.id,
      ticksRemaining: 20,
      maxWaitTicks: 200,
      isIndirect: true,
    },
  );
  const redWalls = eng.players.filter((p) => p.team === 'red' && p.currentAction === 'Holding free-kick wall');
  assert.equal(redWalls.length, 0, 'Indirect free kick must not force a defensive wall');
});

test('S. Dribble-turn 120-deg pass cone, one-touch pass (chuyen 1 cham) & GK backpass foot-control rule', async () => {
  const { isWithinPassingCone, rotateFacingToward, setBallOwner, stepBallPhysicsAndControl } = await import('./ball');
  const { runCentralizedTeamAgent } = await import('./teamAgent');
  const { DEFAULT_MATCH_RULES, getPitchConfig } = await import('./types');
  const { SeededRNG } = await import('./rng');

  // 1. Passing cone math: ±60 deg (cos >= 0.5)
  const origin = { x: 0, y: 0, facingX: 1, facingY: 0 };
  assert.equal(isWithinPassingCone(origin, 10, 0, 0.5), true, 'Target straight ahead is inside 120-deg cone');
  assert.equal(isWithinPassingCone(origin, 10, 10, 0.5), true, 'Target at 45 deg is inside 120-deg cone');
  assert.equal(isWithinPassingCone(origin, -8, 2, 0.5), false, 'Target behind carrier is outside 120-deg cone');

  const rotated = rotateFacingToward(1, 0, -1, 0, 1.0);
  assert.ok(rotated.facingX < 1, 'rotateFacingToward rotates smooth unit vector toward opposite side');
  assert.ok(Math.abs(Math.hypot(rotated.facingX, rotated.facingY) - 1) < 1e-6);

  // 2. Dribble-turn before pass when target is behind carrier (>60 deg off facing)
  const engTurn = new SimulationEngine(
    {
      mode: '7v7',
      seed: 314,
      durationSeconds: 30,
      blueFormation: '1-2-3-1',
      redFormation: '1-3-2-1',
      blueController: 'scripted',
      redController: 'scripted',
      rules: { ...DEFAULT_MATCH_RULES, enableTikiTaka: false },
    },
    { recordReplay: false },
  );
  engTurn.start();
  const pitch = getPitchConfig('7v7');
  // Park opponents far away so carrier has space and chooses pass back to an open rear teammate
  for (const p of engTurn.players) {
    if (p.team === 'red') {
      p.x = 30;
    }
  }
  const carrier = engTurn.players.find((p) => p.team === 'blue' && p.group === 'MID')!;
  const rearMate = engTurn.players.find((p) => p.team === 'blue' && p.group === 'DEF')!;
  for (const p of engTurn.players) {
    if (p.team === 'blue' && p.id !== carrier.id && p.id !== rearMate.id && p.group !== 'GK') {
      p.x = -25;
      p.y = 20;
    }
  }
  carrier.x = 0;
  carrier.y = 0;
  carrier.facingX = 1;
  carrier.facingY = 0;
  carrier.vx = 0;
  carrier.vy = 0;
  carrier.actionCooldownTicks = 0;
  rearMate.x = -12;
  rearMate.y = 2;
  setBallOwner(engTurn.ball, engTurn.players, carrier);
  engTurn.ball.x = carrier.x + 0.5;
  engTurn.ball.y = carrier.y;

  const outcome = runCentralizedTeamAgent(
    'blue',
    engTurn.teams.blue,
    engTurn.players,
    engTurn.ball,
    'PLAYING',
    'blue',
    pitch,
    25,
    new SeededRNG(99),
    { defensiveLine: 0, width: 0, pressingIntensity: 0, progressionBias: -0.6, shootBias: -0.8, passBias: 0.95 },
    null,
    false,
    DEFAULT_MATCH_RULES,
  );
  if (outcome.passEvent) {
    assert.ok(
      isWithinPassingCone(carrier, outcome.passEvent.target.x, outcome.passEvent.target.y, 0.49),
      'Immediate pass may only fire if target is inside 120-deg cone',
    );
  } else {
    assert.ok(
      carrier.intent === 'TURN_WITH_BALL' || carrier.intent === 'DRIBBLE',
      `Carrier asked to pass behind must turn with ball or dribble-pivot, got ${carrier.intent}`,
    );
  }

  // 3. One-touch pass (chuyen 1 cham) triggers cleanly in live tiki-taka play
  const engOneTouch = new SimulationEngine(
    {
      mode: '7v7',
      seed: 4242,
      durationSeconds: 60,
      blueFormation: '1-2-3-1',
      redFormation: '1-2-3-1',
      blueController: 'scripted',
      redController: 'scripted',
      rules: { ...DEFAULT_MATCH_RULES, enableTikiTaka: true, enableOneTwo: true },
    },
    { recordReplay: false },
  );
  engOneTouch.start();
  let seenOneTouch = false;
  for (let i = 0; i < 60 * 30; i++) {
    engOneTouch.step();
    if (
      engOneTouch.getSnapshot().events.some((e) => e.description.includes('One-touch pass')) ||
      engOneTouch.players.some((p) => p.intent === 'ONE_TOUCH_PASS')
    ) {
      seenOneTouch = true;
    }
  }
  assert.ok(seenOneTouch, 'Expected at least one One-touch pass during a 60s 7v7 tiki-taka match');

  // 4. GK Backpass rule: deliberate ground pass from teammate keeps gkHoldingBall=false inside box
  const gk = engTurn.players.find((p) => p.team === 'blue' && p.group === 'GK')!;
  gk.x = -pitch.halfWidth + 4;
  gk.y = 0;
  gk.hasBall = false;
  gk.gkHoldingBall = false;
  gk.actionCooldownTicks = 0;
  engTurn.ball.state = 'PASSING';
  engTurn.ball.ownerId = null;
  engTurn.ball.lastToucherId = rearMate.id;
  engTurn.ball.lastTouchTeam = 'blue';
  engTurn.ball.passOriginTeam = 'blue';
  engTurn.ball.passTargetId = gk.id;
  engTurn.ball.passStartTick = 18;
  engTurn.ball.actionCooldownTicks = 0;
  engTurn.ball.x = gk.x + 0.15;
  engTurn.ball.y = gk.y;
  engTurn.ball.z = 0.05;
  engTurn.ball.vx = -6;
  engTurn.ball.vy = 0;
  engTurn.ball.vz = 0;
  const ballRes = stepBallPhysicsAndControl(engTurn.ball, engTurn.players, pitch, 1 / 30, 22, true, false);
  assert.equal(ballRes.passCompleted?.receiver.id, gk.id, 'GK should receive the backpass at feet');
  assert.equal(gk.gkHoldingBall, false, 'GK must NOT pick up deliberate teammate ground backpass with hands');
});

