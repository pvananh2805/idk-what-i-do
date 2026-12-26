import { parentPort, workerData } from 'node:worker_threads';
import { actionVectorToModifiers, CurriculumStage, FootballRLEnv } from '../src/sim/env';
import { SeededRNG } from '../src/sim/rng';
import { GameMode } from '../src/sim/types';
import { PPOActorCritic, SerializedPPOWeights, Transition } from './ppoNetwork';

interface WorkerInit {
  workerId: number;
  seed: number;
  mode: GameMode;
  stage: CurriculumStage;
}

interface CollectCommand {
  type: 'collect';
  steps: number;
  weights: SerializedPPOWeights;
  opponentWeights?: SerializedPPOWeights | null;
  deterministic?: boolean;
  episodeDurationSeconds: number;
}

interface ShutdownCommand {
  type: 'shutdown';
}

const init = workerData as WorkerInit;
const rng = new SeededRNG(init.seed);
const env = new FootballRLEnv({
  mode: init.mode,
  seed: init.seed,
  controlledTeam: 'blue',
  stage: init.stage,
  durationSeconds: 90,
  decisionSkip: 15,
});

let currentObs = env.reset(init.seed);
let episodesCompleted = 0;
let episodeRewardAccum = 0;
let seedCounter = init.seed + 1;

parentPort?.on('message', (msg: CollectCommand | ShutdownCommand) => {
  if (msg.type === 'shutdown') {
    process.exit(0);
  }

  if (msg.type === 'collect') {
    const startMs = Date.now();
    try {
      const policy = PPOActorCritic.deserialize(msg.weights);
      const opponentPolicy = msg.opponentWeights
        ? PPOActorCritic.deserialize(msg.opponentWeights)
        : null;

      const transitions: Transition[] = [];
      const completedRewards: number[] = [];
      let totalSteps = 0;

      for (let i = 0; i < msg.steps; i++) {
        const { action, rawAction, logProb, value } = policy.selectAction(
          currentObs,
          rng,
          msg.deterministic ?? false,
        );

        let oppMods = null;
        if (opponentPolicy) {
          // Optional self-play opponent decision
          const oppObs = env.engine.teams.red
            ? currentObs // Mirror approximation kept safe inside worker; baseline handles legality
            : currentObs;
          const oppAct = opponentPolicy.selectAction(oppObs, rng, true);
          oppMods = actionVectorToModifiers(oppAct.action);
        }

        const stepRes = env.step(action, oppMods);
        episodeRewardAccum += stepRes.reward;
        totalSteps++;

        transitions.push({
          obs: currentObs,
          action,
          rawAction,
          logProb,
          reward: stepRes.reward,
          value,
          done: stepRes.terminated || stepRes.truncated,
        });

        if (stepRes.terminated || stepRes.truncated) {
          episodesCompleted++;
          completedRewards.push(episodeRewardAccum);
          episodeRewardAccum = 0;
          currentObs = env.reset(seedCounter++);
        } else {
          currentObs = stepRes.observation;
        }
      }

      // Bootstrap value for truncated rollout horizon
      const { value: lastValue } = policy.forward(currentObs);
      const elapsedSec = Math.max(0.001, (Date.now() - startMs) / 1000);

      parentPort?.postMessage({
        type: 'rollout',
        workerId: init.workerId,
        transitions,
        lastValue,
        steps: totalSteps,
        episodesCompleted,
        completedRewards,
        fps: totalSteps / elapsedSec,
        elapsedMs: Date.now() - startMs,
      });
    } catch (err) {
      parentPort?.postMessage({
        type: 'error',
        workerId: init.workerId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
});
