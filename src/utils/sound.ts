// Procedural Web Audio API synthesizer for Football AI Lab 2D broadcast feedback.
// Zero external audio files required — runs 100% offline in the browser.

import {
  clampAudioIntensity,
  computeCrowdCheerEnvelope,
  shouldThrottleAudioEvent,
  type SoundActionKind,
} from './audioLogic';

const STORAGE_KEY = 'fai_sound_muted';

class FootballSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private listenersInstalled = false;
  private lastKickAtMs = 0;
  private lastCheerAtMs = 0;

  constructor() {
    try {
      this.muted = typeof window !== 'undefined' && window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
      }
    } catch {
      // Ignore storage failures
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) this.unlock();
    return this.muted;
  }

  public installUnlockListeners(): void {
    if (this.listenersInstalled || typeof window === 'undefined') return;
    this.listenersInstalled = true;
    const onGesture = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('pointerdown', onGesture);
        window.removeEventListener('keydown', onGesture);
      }
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Browser blocked audio context
    }
  }

  private getReadyContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    // 2.0s pink-tilted procedural noise buffer (warm stadium crowd character + percussive transient)
    const length = Math.floor(ctx.sampleRate * 2.0);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.2));
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  public playWhistle(kind: 'kickoff' | 'foul' | 'card' | 'fulltime'): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer(ctx);

    const blast = (startOffset: number, dur: number, freq: number, gainPeak: number) => {
      const t0 = now + startOffset;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const masterGain = ctx.createGain();
      const overtoneGain = ctx.createGain();

      // Pea-whistle core tone + upper resonant harmonic + FM trill
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(freq * 1.49, t0);
      overtoneGain.gain.setValueAtTime(0.18, t0);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(38, t0);
      lfoGain.gain.setValueAtTime(105, t0);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      // Breath air noise layer through tight highpass/bandpass
      const breath = ctx.createBufferSource();
      breath.buffer = noiseBuf;
      breath.loop = true;
      const breathFilter = ctx.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.frequency.setValueAtTime(freq, t0);
      breathFilter.Q.setValueAtTime(6.0, t0);
      const breathGain = ctx.createGain();
      breathGain.gain.setValueAtTime(0.24, t0);

      masterGain.gain.setValueAtTime(0.0001, t0);
      masterGain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.016);
      masterGain.gain.setValueAtTime(gainPeak * 0.88, t0 + Math.max(0.025, dur - 0.04));
      masterGain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(masterGain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(masterGain);
      breath.connect(breathFilter);
      breathFilter.connect(breathGain);
      breathGain.connect(masterGain);
      masterGain.connect(ctx.destination);

      osc.start(t0);
      overtone.start(t0);
      lfo.start(t0);
      breath.start(t0);

      const stopAt = t0 + dur + 0.025;
      osc.stop(stopAt);
      overtone.stop(stopAt);
      lfo.stop(stopAt);
      breath.stop(stopAt);
    };

    if (kind === 'kickoff') {
      blast(0, 0.24, 2780, 0.048);
    } else if (kind === 'foul') {
      blast(0, 0.30, 2860, 0.052);
    } else if (kind === 'card') {
      blast(0, 0.14, 2940, 0.052);
      blast(0.18, 0.24, 2880, 0.050);
    } else {
      blast(0, 0.15, 2750, 0.048);
      blast(0.19, 0.15, 2750, 0.048);
      blast(0.39, 0.40, 2720, 0.054);
    }
  }

  public playKick(power = 0.6): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const nowMs = Date.now();
    if (shouldThrottleAudioEvent(this.lastKickAtMs, nowMs, 95)) return;
    this.lastKickAtMs = nowMs;

    const now = ctx.currentTime;
    const clamped = clampAudioIntensity(power, 0.25, 1.25);

    // 1. Sub-bass ball thump
    const osc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 + clamped * 60, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.085);

    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.058 * clamped, now + 0.006);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

    osc.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.105);

    // 2. Crisp leather snap transient
    const snap = ctx.createBufferSource();
    snap.buffer = this.ensureNoiseBuffer(ctx);
    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.frequency.setValueAtTime(750 + clamped * 450, now);
    snapFilter.Q.setValueAtTime(1.4, now);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.0001, now);
    snapGain.gain.exponentialRampToValueAtTime(0.032 * clamped, now + 0.004);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    snap.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(ctx.destination);
    snap.start(now);
    snap.stop(now + 0.055);
  }

  public playSave(parried = false): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = parried ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(parried ? 320 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(parried ? 130 : 95, now + 0.12);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(parried ? 0.042 : 0.034, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);

    if (parried) {
      this.playCrowdCheer(0.42);
    }
  }

  public playCrowdCheer(intensity = 0.8): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const nowMs = Date.now();
    if (shouldThrottleAudioEvent(this.lastCheerAtMs, nowMs, 900)) return;
    this.lastCheerAtMs = nowMs;

    const env = computeCrowdCheerEnvelope(intensity);
    const now = ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer(ctx);

    // Dual-band filtered stadium crowd noise + gentle swell LFO
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    const lowRoar = ctx.createBiquadFilter();
    lowRoar.type = 'bandpass';
    lowRoar.frequency.setValueAtTime(420, now);
    lowRoar.Q.setValueAtTime(0.85, now);

    const cheerBright = ctx.createBiquadFilter();
    cheerBright.type = 'bandpass';
    cheerBright.frequency.setValueAtTime(1180, now);
    cheerBright.frequency.exponentialRampToValueAtTime(920, now + env.totalSec);
    cheerBright.Q.setValueAtTime(1.1, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(env.peakGain, now + env.attackSec);
    masterGain.gain.setValueAtTime(env.peakGain * 0.85, now + env.attackSec + env.sustainSec);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + env.totalSec);

    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.7, now);
    const brightGain = ctx.createGain();
    brightGain.gain.setValueAtTime(0.55, now);

    // Undulating stadium crowd wave
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(3.6, now);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(env.peakGain * 0.18, now);
    lfo.connect(lfoGain);
    lfoGain.connect(masterGain.gain);

    src.connect(lowRoar);
    src.connect(cheerBright);
    lowRoar.connect(roarGain);
    cheerBright.connect(brightGain);
    roarGain.connect(masterGain);
    brightGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    src.start(now);
    lfo.start(now);
    const stopAt = now + env.totalSec + 0.05;
    src.stop(stopAt);
    lfo.stop(stopAt);
  }

  public playGoal(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Stadium crowd eruption + celebratory brass fanfare chord progression
    this.playCrowdCheer(1.0);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      harm.type = 'sine';
      const t0 = now + idx * 0.085;
      osc.frequency.setValueAtTime(freq, t0);
      harm.frequency.setValueAtTime(freq * 0.5, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.052, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(gain);
      harm.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      harm.start(t0);
      osc.stop(t0 + 0.45);
      harm.stop(t0 + 0.45);
    });
  }

  public playSub(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.setValueAtTime(660, now + 0.075);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.032, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public triggerAction(action: SoundActionKind): void {
    switch (action) {
      case 'goal':
        this.playGoal();
        break;
      case 'whistle_card':
        this.playWhistle('card');
        break;
      case 'whistle_fulltime':
        this.playWhistle('fulltime');
        break;
      case 'whistle_foul':
        this.playWhistle('foul');
        break;
      case 'whistle_kickoff':
        this.playWhistle('kickoff');
        break;
      case 'save_parry':
        this.playSave(true);
        break;
      case 'save_catch':
        this.playSave(false);
        break;
      case 'kick_long':
        this.playKick(1.08);
        break;
      case 'kick_shot':
        this.playKick(0.84);
        break;
      case 'kick_setpiece':
        this.playKick(0.68);
        break;
      case 'kick_cross':
        this.playKick(0.58);
        break;
      case 'kick_pass':
        this.playKick(0.36);
        break;
      case 'sub':
        this.playSub();
        break;
    }
  }
}

export const soundEngine = new FootballSoundEngine();
