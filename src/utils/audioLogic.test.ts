import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampAudioIntensity,
  computeCrowdCheerEnvelope,
  selectPrioritySoundEvent,
  shouldThrottleAudioEvent,
} from './audioLogic';

test('audioLogic clamps intensity and builds realistic crowd cheer envelopes', () => {
  assert.equal(clampAudioIntensity(Number.NaN), 0.15);
  assert.equal(clampAudioIntensity(-5, 0.2, 1.0), 0.2);
  assert.equal(clampAudioIntensity(3.4, 0.2, 1.0), 1.0);

  const lowEnv = computeCrowdCheerEnvelope(0.2);
  const goalEnv = computeCrowdCheerEnvelope(1.0);
  assert.ok(goalEnv.peakGain > lowEnv.peakGain, 'Goal cheer should peak louder than light cheer');
  assert.ok(goalEnv.totalSec > lowEnv.totalSec, 'Goal cheer should sustain longer than light cheer');
  assert.ok(goalEnv.attackSec > 0 && goalEnv.tailSec > 0);
});

test('audioLogic throttles rapid burst audio events without dropping first event', () => {
  assert.equal(shouldThrottleAudioEvent(0, 1000, 95), false);
  assert.equal(shouldThrottleAudioEvent(1000, 1040, 95), true);
  assert.equal(shouldThrottleAudioEvent(1000, 1100, 95), false);
});

test('audioLogic picks highest priority sound action from simultaneous match events', () => {
  const res = selectPrioritySoundEvent([
    { id: 1, type: 'PASS_ATTEMPTED' },
    { id: 2, type: 'SHOT_ATTEMPTED' },
    { id: 3, type: 'GOAL' },
  ]);
  assert.deepEqual(res, { id: 3, action: 'goal' });

  const foul = selectPrioritySoundEvent([
    { id: 8, type: 'CROSS_ATTEMPTED' },
    { id: 9, type: 'FOUL' },
  ]);
  assert.deepEqual(foul, { id: 9, action: 'whistle_foul' });

  const kick = selectPrioritySoundEvent([{ id: 12, type: 'PASS_ATTEMPTED' }]);
  assert.deepEqual(kick, { id: 12, action: 'kick_pass' });

  assert.equal(selectPrioritySoundEvent([]), null);
});
