import test from 'node:test';
import assert from 'node:assert/strict';
import { actionVectorToModifiers, FootballRLEnv, getObservationDim, PPO_ACTION_DIM } from './env';
import { SeededRNG } from './rng';
import { PPOActorCritic } from '../../server/ppoNetwork';
import { ParallelPPOTrainer } from '../../server/trainer';
import { LocalStore } from '../../server/store';

test('RL env: observation shape, normalization bounds, valid action mapping, reward, termination', () => {
  const env = new FootballRLEnv({ mode: '5v5', seed: 101, durationSeconds: 20, decisionSkip: 15 });
  const obs = env.reset(101);
  assert.equal(obs.length, getObservationDim('5v5'));
  assert.ok(obs.every((v) => Number.isFinite(v) && v >= -1.001 && v <= 1.001), 'All obs features must be normalized to [-1,1]');

  // Invalid actions safely fall back to baseline 0s
  const safeMods = actionVectorToModifiers([NaN, 99, -50, Infinity, 0.2, -0.3]);
  assert.equal(safeMods.defensiveLine, 0);
  assert.equal(safeMods.width, 1);
  assert.equal(safeMods.pressingIntensity, -1);
  assert.equal(safeMods.progressionBias, 0);
  assert.equal(safeMods.shootBias, 0.2);

  let steps = 0;
  let done = false;
  while (!done && steps < 200) {
    const res = env.step([0.1, 0.2, 0.3, 0.2, 0.1, 0.1]);
    assert.equal(res.observation.length, obs.length);
    assert.ok(Number.isFinite(res.reward));
    done = res.terminated || res.truncated;
    steps++;
  }
  assert.ok(done, 'Episode must terminate at full-time');
});

test('PPO network: GAE, clipped surrogate update, finite losses, serialization round-trip', () => {
  const obsDim = getObservationDim('5v5');
  const net = new PPOActorCritic(obsDim, 32, PPO_ACTION_DIM, 77);
  const rng = new SeededRNG(77);

  const transitions = Array.from({ length: 24 }, (_, idx) => {
    const obs = Array.from({ length: obsDim }, () => rng.range(-0.5, 0.5));
    const sel = net.selectAction(obs, rng, false);
    return {
      obs,
      action: sel.action,
      rawAction: sel.rawAction,
      logProb: sel.logProb,
      reward: idx === 23 ? 1.0 : 0.05,
      value: sel.value,
      done: idx === 23,
    };
  });

  const { advantages, returns } = PPOActorCritic.computeGAE(transitions, 0, 0.99, 0.95);
  assert.equal(advantages.length, 24);
  assert.equal(returns.length, 24);
  assert.ok(advantages.every(Number.isFinite));

  const upd = net.updatePPO(transitions, advantages, returns, {
    epochs: 2,
    minibatchSize: 12,
    learningRate: 0.001,
    rng,
  });
  assert.ok(Number.isFinite(upd.actorLoss));
  assert.ok(Number.isFinite(upd.criticLoss));
  assert.ok(Number.isFinite(upd.entropy));

  const ser = net.serialize();
  const restored = PPOActorCritic.deserialize(ser);
  const testObs = Array.from({ length: obsDim }, () => 0.1);
  const o1 = net.forward(testObs);
  const o2 = restored.forward(testObs);
  assert.ok(Math.abs(o1.value - o2.value) < 1e-9);
});

test('Parallel PPO Trainer: real 2-worker worker_threads rollout, aggregation, checkpoint, stop', async () => {
  const store = new LocalStore();
  const beforeIds = new Set(store.listModels().map((m) => m.id));
  const trainer = new ParallelPPOTrainer(store);
  const snapStart = await trainer.start({
    mode: '5v5',
    numWorkers: 2,
    totalTimesteps: 64,
    stepsPerRollout: 16,
    minibatchSize: 16,
    ppoEpochs: 2,
    evalFrequencyRollouts: 2,
    evalMatches: 2,
    checkpointFrequencyRollouts: 2,
    baseSeed: 888,
  });
  assert.ok(snapStart.status === 'RUNNING' || snapStart.status === 'STARTING');

  // Wait up to 20s for real 2-worker training job to finish
  const startWait = Date.now();
  while (Date.now() - startWait < 20000) {
    const s = trainer.getSnapshot();
    if (s.status === 'COMPLETED' || s.status === 'FAILED') break;
    await new Promise((r) => setTimeout(r, 150));
  }

  const finalSnap = trainer.getSnapshot();
  assert.equal(finalSnap.status, 'COMPLETED', `Training failed: ${finalSnap.error}`);
  assert.ok(finalSnap.totalSteps >= 64, `Expected >= 64 steps, got ${finalSnap.totalSteps}`);
  assert.ok(finalSnap.currentRollout >= 2);
  assert.ok(finalSnap.workers.length === 2);
  assert.ok(finalSnap.workers.every((w) => w.globalContribution >= 32));
  assert.ok(finalSnap.envFps > 0);
  assert.ok(finalSnap.latestCheckpointId !== null);

  // Verify checkpoint exists & cleanup ALL test checkpoints created in this test
  const saved = store.getModel(finalSnap.latestCheckpointId!);
  assert.ok(saved !== null);
  assert.ok(saved!.totalSteps >= 64);
  for (const m of store.listModels()) {
    if (!beforeIds.has(m.id)) {
      store.deleteModel(m.id);
    }
  }
  console.log(`[PPO 2-worker] steps=${finalSnap.totalSteps} rollouts=${finalSnap.currentRollout} envFps=${finalSnap.envFps} actorLoss=${finalSnap.actorLoss} criticLoss=${finalSnap.criticLoss}`);
});
