// Pure, DOM-free audio helper logic for Football AI Lab 2D.
// Tested cleanly via node:test alongside the main simulation engine.

export type SoundActionKind =
  | 'goal'
  | 'whistle_card'
  | 'whistle_fulltime'
  | 'whistle_foul'
  | 'whistle_kickoff'
  | 'save_parry'
  | 'save_catch'
  | 'kick_long'
  | 'kick_shot'
  | 'kick_cross'
  | 'kick_setpiece'
  | 'kick_pass'
  | 'sub';

export function clampAudioIntensity(value: number, min = 0.15, max = 1.25): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeCrowdCheerEnvelope(intensity: number): {
  intensity: number;
  peakGain: number;
  attackSec: number;
  sustainSec: number;
  tailSec: number;
  totalSec: number;
} {
  const norm = clampAudioIntensity(intensity, 0.2, 1.0);
  const attackSec = 0.14 + (1 - norm) * 0.08;
  const sustainSec = 0.65 + norm * 1.15;
  const tailSec = 0.75 + norm * 0.95;
  return {
    intensity: norm,
    peakGain: Number((0.032 + norm * 0.048).toFixed(4)),
    attackSec: Number(attackSec.toFixed(3)),
    sustainSec: Number(sustainSec.toFixed(3)),
    tailSec: Number(tailSec.toFixed(3)),
    totalSec: Number((attackSec + sustainSec + tailSec).toFixed(3)),
  };
}

export function shouldThrottleAudioEvent(lastPlayedMs: number, nowMs: number, minIntervalMs: number): boolean {
  if (!Number.isFinite(lastPlayedMs) || lastPlayedMs <= 0) return false;
  return nowMs - lastPlayedMs < minIntervalMs;
}

export function selectPrioritySoundEvent(
  events: ReadonlyArray<{ id: number; type: string }>,
): { id: number; action: SoundActionKind } | null {
  if (!events || events.length === 0) return null;

  const priorityMatchers: Array<{ match: (type: string) => boolean; action: SoundActionKind }> = [
    { match: (t) => t === 'GOAL', action: 'goal' },
    { match: (t) => t === 'RED_CARD' || t === 'YELLOW_CARD', action: 'whistle_card' },
    { match: (t) => t === 'FULL_TIME', action: 'whistle_fulltime' },
    { match: (t) => t === 'FOUL' || t === 'OFFSIDE', action: 'whistle_foul' },
    { match: (t) => t === 'KICKOFF', action: 'whistle_kickoff' },
    { match: (t) => t === 'GK_PARRY', action: 'save_parry' },
    { match: (t) => t === 'GK_CATCH', action: 'save_catch' },
    { match: (t) => t === 'LONG_SHOT', action: 'kick_long' },
    { match: (t) => t === 'SHOT_ATTEMPTED', action: 'kick_shot' },
    { match: (t) => t === 'PENALTY_KICK' || t === 'FREE_KICK' || t === 'CORNER_KICK' || t === 'GOAL_KICK', action: 'kick_setpiece' },
    { match: (t) => t === 'CROSS_ATTEMPTED' || t === 'THROUGH_BALL', action: 'kick_cross' },
    { match: (t) => t === 'PASS_ATTEMPTED', action: 'kick_pass' },
    { match: (t) => t === 'SUBSTITUTION', action: 'sub' },
  ];

  for (const rule of priorityMatchers) {
    const found = events.find((e) => rule.match(e.type));
    if (found) {
      return { id: found.id, action: rule.action };
    }
  }
  return null;
}
