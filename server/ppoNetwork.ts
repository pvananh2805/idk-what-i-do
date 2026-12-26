import { SeededRNG } from '../src/sim/rng';

export interface SerializedPPOWeights {
  architecture: string;
  obsDim: number;
  hiddenDim: number;
  actionDim: number;
  /** Layer 1: [hiddenDim][obsDim], bias [hiddenDim] */
  w1: number[];
  b1: number[];
  /** Layer 2: [hiddenDim][hiddenDim], bias [hiddenDim] */
  w2: number[];
  b2: number[];
  /** Policy head mean: [actionDim][hiddenDim], bias [actionDim] */
  wMu: number[];
  bMu: number[];
  /** Policy log std: [actionDim] */
  logStd: number[];
  /** Value head: [hiddenDim], bias scalar */
  wV: number[];
  bV: number;
}

export interface Transition {
  obs: number[];
  action: number[];
  rawAction: number[];
  logProb: number;
  reward: number;
  value: number;
  done: boolean;
}

export interface PPOUpdateStats {
  actorLoss: number;
  criticLoss: number;
  entropy: number;
  gradNorm: number;
  clipFraction: number;
}

interface AdamMoments {
  m: Float64Array;
  v: Float64Array;
}

const LOG_2PI = Math.log(2 * Math.PI);

function xavierInit(outDim: number, inDim: number, rng: SeededRNG, scale = 1.0): Float64Array {
  const limit = Math.sqrt(6 / (inDim + outDim)) * scale;
  const arr = new Float64Array(outDim * inDim);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = rng.range(-limit, limit);
  }
  return arr;
}

function tanhApprox(x: number): number {
  return Math.tanh(x);
}

/**
 * Genuine pure-TypeScript Actor-Critic MLP with Adam optimizer,
 * Gaussian continuous policy (tanh-squashed to [-1, 1]), GAE,
 * clipped PPO surrogate objective, entropy bonus, and gradient clipping.
 */
export class PPOActorCritic {
  public readonly obsDim: number;
  public readonly hiddenDim: number;
  public readonly actionDim: number;

  public w1: Float64Array;
  public b1: Float64Array;
  public w2: Float64Array;
  public b2: Float64Array;
  public wMu: Float64Array;
  public bMu: Float64Array;
  public logStd: Float64Array;
  public wV: Float64Array;
  public bV: number;

  private adamStep = 0;
  private moments: Map<string, AdamMoments> = new Map();

  constructor(obsDim: number, hiddenDim = 64, actionDim = 6, seed = 42) {
    this.obsDim = obsDim;
    this.hiddenDim = hiddenDim;
    this.actionDim = actionDim;
    const rng = new SeededRNG(seed);

    this.w1 = xavierInit(hiddenDim, obsDim, rng);
    this.b1 = new Float64Array(hiddenDim);
    this.w2 = xavierInit(hiddenDim, hiddenDim, rng);
    this.b2 = new Float64Array(hiddenDim);
    // Small initial policy head keeps early exploration close to safe baseline (0.0 modifiers)
    this.wMu = xavierInit(actionDim, hiddenDim, rng, 0.08);
    this.bMu = new Float64Array(actionDim);
    this.logStd = new Float64Array(actionDim).fill(-0.7); // std ~ 0.50
    this.wV = xavierInit(1, hiddenDim, rng, 0.25);
    this.bV = 0;

    this.initAdam();
  }

  private initAdam(): void {
    const add = (k: string, len: number) => {
      this.moments.set(k, { m: new Float64Array(len), v: new Float64Array(len) });
    };
    add('w1', this.w1.length);
    add('b1', this.b1.length);
    add('w2', this.w2.length);
    add('b2', this.b2.length);
    add('wMu', this.wMu.length);
    add('bMu', this.bMu.length);
    add('logStd', this.logStd.length);
    add('wV', this.wV.length);
    add('bV', 1);
  }

  public getParameterCount(): number {
    return (
      this.w1.length +
      this.b1.length +
      this.w2.length +
      this.b2.length +
      this.wMu.length +
      this.bMu.length +
      this.logStd.length +
      this.wV.length +
      1
    );
  }

  public forward(obs: number[]): { h1: Float64Array; h2: Float64Array; mu: Float64Array; value: number } {
    const H = this.hiddenDim;
    const O = this.obsDim;
    const A = this.actionDim;

    const h1 = new Float64Array(H);
    for (let i = 0; i < H; i++) {
      let s = this.b1[i];
      const off = i * O;
      for (let j = 0; j < O; j++) {
        s += this.w1[off + j] * (obs[j] ?? 0);
      }
      h1[i] = tanhApprox(s);
    }

    const h2 = new Float64Array(H);
    for (let i = 0; i < H; i++) {
      let s = this.b2[i];
      const off = i * H;
      for (let j = 0; j < H; j++) {
        s += this.w2[off + j] * h1[j];
      }
      h2[i] = tanhApprox(s);
    }

    const mu = new Float64Array(A);
    for (let i = 0; i < A; i++) {
      let s = this.bMu[i];
      const off = i * H;
      for (let j = 0; j < H; j++) {
        s += this.wMu[off + j] * h2[j];
      }
      mu[i] = tanhApprox(s);
    }

    let value = this.bV;
    for (let j = 0; j < H; j++) {
      value += this.wV[j] * h2[j];
    }

    return { h1, h2, mu, value };
  }

  public selectAction(
    obs: number[],
    rng: SeededRNG,
    deterministic = false,
  ): { action: number[]; rawAction: number[]; logProb: number; value: number } {
    const { mu, value } = this.forward(obs);
    const action = new Array<number>(this.actionDim);
    const rawAction = new Array<number>(this.actionDim);
    let logProb = 0;

    for (let i = 0; i < this.actionDim; i++) {
      const std = Math.exp(Math.max(-2.5, Math.min(0.4, this.logStd[i])));
      const eps = deterministic ? 0 : rng.gaussian();
      const raw = mu[i] + eps * std;
      rawAction[i] = raw;
      action[i] = Math.max(-1, Math.min(1, raw));
      const diff = raw - mu[i];
      logProb += -0.5 * ((diff * diff) / (std * std) + 2 * Math.log(std) + LOG_2PI);
    }

    return { action, rawAction, logProb, value };
  }

  public static computeGAE(
    transitions: Transition[],
    lastValue: number,
    gamma = 0.99,
    lambda = 0.95,
  ): { advantages: number[]; returns: number[] } {
    const n = transitions.length;
    const advantages = new Array<number>(n).fill(0);
    const returns = new Array<number>(n).fill(0);
    let lastGae = 0;

    for (let t = n - 1; t >= 0; t--) {
      const tr = transitions[t];
      const nextValue = t === n - 1 ? lastValue : transitions[t + 1].value;
      const mask = tr.done ? 0 : 1;
      const delta = tr.reward + gamma * nextValue * mask - tr.value;
      lastGae = delta + gamma * lambda * mask * lastGae;
      advantages[t] = lastGae;
      returns[t] = lastGae + tr.value;
    }

    return { advantages, returns };
  }

  public updatePPO(
    transitions: Transition[],
    advantagesRaw: number[],
    returns: number[],
    opts: {
      epochs: number;
      minibatchSize: number;
      learningRate: number;
      clipRange?: number;
      entropyCoef?: number;
      valueCoef?: number;
      maxGradNorm?: number;
      rng: SeededRNG;
    },
  ): PPOUpdateStats {
    const n = transitions.length;
    if (n === 0) {
      return { actorLoss: 0, criticLoss: 0, entropy: 0, gradNorm: 0, clipFraction: 0 };
    }

    // Normalize advantages
    let meanAdv = 0;
    for (let i = 0; i < n; i++) meanAdv += advantagesRaw[i];
    meanAdv /= n;
    let varAdv = 0;
    for (let i = 0; i < n; i++) {
      const d = advantagesRaw[i] - meanAdv;
      varAdv += d * d;
    }
    const stdAdv = Math.sqrt(varAdv / n + 1e-8);
    const advNorm = advantagesRaw.map((a) => (a - meanAdv) / stdAdv);

    const clipRange = opts.clipRange ?? 0.2;
    const entropyCoef = opts.entropyCoef ?? 0.01;
    const valueCoef = opts.valueCoef ?? 0.5;
    const maxGradNorm = opts.maxGradNorm ?? 0.5;
    const batchSize = Math.max(8, Math.min(n, opts.minibatchSize));

    let totalActorLoss = 0;
    let totalCriticLoss = 0;
    let totalEntropy = 0;
    let totalGradNorm = 0;
    let totalClipCount = 0;
    let updateCount = 0;

    const H = this.hiddenDim;
    const O = this.obsDim;
    const A = this.actionDim;

    for (let epoch = 0; epoch < opts.epochs; epoch++) {
      const indices = Array.from({ length: n }, (_, i) => i);
      // Deterministic Fisher-Yates shuffle
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(opts.rng.next() * (i + 1));
        const tmp = indices[i];
        indices[i] = indices[j];
        indices[j] = tmp;
      }

      for (let start = 0; start < n; start += batchSize) {
        const end = Math.min(n, start + batchSize);
        const mbLen = end - start;
        if (mbLen < 4) continue;

        const gW1 = new Float64Array(this.w1.length);
        const gB1 = new Float64Array(this.b1.length);
        const gW2 = new Float64Array(this.w2.length);
        const gB2 = new Float64Array(this.b2.length);
        const gWMu = new Float64Array(this.wMu.length);
        const gBMu = new Float64Array(this.bMu.length);
        const gLogStd = new Float64Array(this.logStd.length);
        const gWV = new Float64Array(this.wV.length);
        let gBV = 0;

        let mbActorLoss = 0;
        let mbCriticLoss = 0;
        let mbEntropy = 0;

        for (let k = start; k < end; k++) {
          const idx = indices[k];
          const tr = transitions[idx];
          const adv = advNorm[idx];
          const ret = returns[idx];

          const { h1, h2, mu, value } = this.forward(tr.obs);

          // New logProb & entropy
          let newLogProb = 0;
          const dMu = new Float64Array(A);
          const dLogStdLocal = new Float64Array(A);

          for (let i = 0; i < A; i++) {
            const logS = Math.max(-2.5, Math.min(0.4, this.logStd[i]));
            const std = Math.exp(logS);
            const invVar = 1 / (std * std);
            const diff = tr.rawAction[i] - mu[i];
            newLogProb += -0.5 * (diff * diff * invVar + 2 * logS + LOG_2PI);
            mbEntropy += 0.5 + 0.5 * LOG_2PI + logS;
            // d(logProb)/d(mu_pre_tanh) = (raw - mu)/std^2 * (1 - mu^2)
            dMu[i] = diff * invVar * (1 - mu[i] * mu[i]);
            dLogStdLocal[i] = diff * diff * invVar - 1;
          }

          const ratio = Math.exp(Math.max(-10, Math.min(10, newLogProb - tr.logProb)));
          const surr1 = ratio * adv;
          const clippedRatio = Math.max(1 - clipRange, Math.min(1 + clipRange, ratio));
          const surr2 = clippedRatio * adv;
          const actorTerm = -Math.min(surr1, surr2);
          mbActorLoss += actorTerm;

          const isClipped = Math.abs(ratio - clippedRatio) > 1e-6;
          if (isClipped) totalClipCount++;

          // Policy gradient sign (zero out when clipped and worsening objective)
          const useUnclipped = surr1 <= surr2;
          const dLogProbCoeff = useUnclipped ? (-ratio * adv) / mbLen : 0;

          // Critic MSE loss gradient
          const vErr = value - ret;
          mbCriticLoss += 0.5 * vErr * vErr;
          const dValue = (valueCoef * vErr) / mbLen;

          const dH2 = new Float64Array(H);

          // Policy head grads
          for (let i = 0; i < A; i++) {
            const gPre = dLogProbCoeff * dMu[i];
            gBMu[i] += gPre;
            const off = i * H;
            for (let j = 0; j < H; j++) {
              gWMu[off + j] += gPre * h2[j];
              dH2[j] += gPre * this.wMu[off + j];
            }
            gLogStd[i] += dLogProbCoeff * dLogStdLocal[i] - entropyCoef / mbLen;
          }

          // Value head grads
          gBV += dValue;
          for (let j = 0; j < H; j++) {
            gWV[j] += dValue * h2[j];
            dH2[j] += dValue * this.wV[j];
          }

          // Backprop Layer 2 (tanh)
          const dH1 = new Float64Array(H);
          for (let i = 0; i < H; i++) {
            const gPre2 = dH2[i] * (1 - h2[i] * h2[i]);
            gB2[i] += gPre2;
            const off = i * H;
            for (let j = 0; j < H; j++) {
              gW2[off + j] += gPre2 * h1[j];
              dH1[j] += gPre2 * this.w2[off + j];
            }
          }

          // Backprop Layer 1 (tanh)
          for (let i = 0; i < H; i++) {
            const gPre1 = dH1[i] * (1 - h1[i] * h1[i]);
            gB1[i] += gPre1;
            const off = i * O;
            for (let j = 0; j < O; j++) {
              gW1[off + j] += gPre1 * (tr.obs[j] ?? 0);
            }
          }
        }

        // Compute global L2 gradient norm & clip
        const arrays = [gW1, gB1, gW2, gB2, gWMu, gBMu, gLogStd, gWV];
        let normSq = gBV * gBV;
        for (const arr of arrays) {
          for (let i = 0; i < arr.length; i++) normSq += arr[i] * arr[i];
        }
        const gradNorm = Math.sqrt(normSq);
        const clipScale = gradNorm > maxGradNorm ? maxGradNorm / gradNorm : 1.0;

        this.adamStep++;
        const lr = opts.learningRate;
        this.applyAdam('w1', this.w1, gW1, clipScale, lr);
        this.applyAdam('b1', this.b1, gB1, clipScale, lr);
        this.applyAdam('w2', this.w2, gW2, clipScale, lr);
        this.applyAdam('b2', this.b2, gB2, clipScale, lr);
        this.applyAdam('wMu', this.wMu, gWMu, clipScale, lr);
        this.applyAdam('bMu', this.bMu, gBMu, clipScale, lr);
        this.applyAdam('logStd', this.logStd, gLogStd, clipScale, lr * 0.5);
        this.applyAdam('wV', this.wV, gWV, clipScale, lr);
        // Clamp logStd to safe exploration range
        for (let i = 0; i < this.logStd.length; i++) {
          this.logStd[i] = Math.max(-2.5, Math.min(0.4, this.logStd[i]));
        }
        const mBV = this.moments.get('bV')!;
        const gBVc = gBV * clipScale;
        mBV.m[0] = 0.9 * mBV.m[0] + 0.1 * gBVc;
        mBV.v[0] = 0.999 * mBV.v[0] + 0.001 * gBVc * gBVc;
        const mHat = mBV.m[0] / (1 - Math.pow(0.9, this.adamStep));
        const vHat = mBV.v[0] / (1 - Math.pow(0.999, this.adamStep));
        this.bV -= (lr * mHat) / (Math.sqrt(vHat) + 1e-8);

        totalActorLoss += mbActorLoss / mbLen;
        totalCriticLoss += mbCriticLoss / mbLen;
        totalEntropy += mbEntropy / (mbLen * A);
        totalGradNorm += gradNorm;
        updateCount++;
      }
    }

    const denom = Math.max(1, updateCount);
    return {
      actorLoss: totalActorLoss / denom,
      criticLoss: totalCriticLoss / denom,
      entropy: totalEntropy / denom,
      gradNorm: totalGradNorm / denom,
      clipFraction: totalClipCount / Math.max(1, opts.epochs * n),
    };
  }

  private applyAdam(key: string, param: Float64Array, grad: Float64Array, scale: number, lr: number): void {
    const mom = this.moments.get(key)!;
    const b1 = 0.9;
    const b2 = 0.999;
    const eps = 1e-8;
    const b1t = 1 - Math.pow(b1, this.adamStep);
    const b2t = 1 - Math.pow(b2, this.adamStep);

    for (let i = 0; i < param.length; i++) {
      const g = grad[i] * scale;
      mom.m[i] = b1 * mom.m[i] + (1 - b1) * g;
      mom.v[i] = b2 * mom.v[i] + (1 - b2) * g * g;
      const mHat = mom.m[i] / b1t;
      const vHat = mom.v[i] / b2t;
      param[i] -= (lr * mHat) / (Math.sqrt(vHat) + eps);
    }
  }

  public serialize(): SerializedPPOWeights {
    return {
      architecture: `MLP-${this.obsDim}-${this.hiddenDim}-${this.hiddenDim}-${this.actionDim}`,
      obsDim: this.obsDim,
      hiddenDim: this.hiddenDim,
      actionDim: this.actionDim,
      w1: Array.from(this.w1),
      b1: Array.from(this.b1),
      w2: Array.from(this.w2),
      b2: Array.from(this.b2),
      wMu: Array.from(this.wMu),
      bMu: Array.from(this.bMu),
      logStd: Array.from(this.logStd),
      wV: Array.from(this.wV),
      bV: this.bV,
    };
  }

  public static deserialize(data: SerializedPPOWeights): PPOActorCritic {
    const net = new PPOActorCritic(data.obsDim, data.hiddenDim, data.actionDim, 1);
    net.w1 = Float64Array.from(data.w1);
    net.b1 = Float64Array.from(data.b1);
    net.w2 = Float64Array.from(data.w2);
    net.b2 = Float64Array.from(data.b2);
    net.wMu = Float64Array.from(data.wMu);
    net.bMu = Float64Array.from(data.bMu);
    net.logStd = Float64Array.from(data.logStd);
    net.wV = Float64Array.from(data.wV);
    net.bV = data.bV;
    return net;
  }

  public cloneWeights(): SerializedPPOWeights {
    return this.serialize();
  }
}
