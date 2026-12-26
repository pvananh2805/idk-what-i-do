import type { TacticalModifiers } from './types';

export type TacticalPresetId =
  | 'balanced'
  | 'possession'
  | 'direct_play'
  | 'high_press'
  | 'low_block'
  | 'counter_attack';

export interface TacticalPresetSpec {
  id: TacticalPresetId;
  name: string;
  description: string;
  modifiers: TacticalModifiers;
}

export const TACTICAL_PRESETS: Record<TacticalPresetId, TacticalPresetSpec> = {
  balanced: {
    id: 'balanced',
    name: 'Balanced',
    description: 'Neutral line height, moderate pressing, balanced width and directness.',
    modifiers: {
      defensiveLine: 0.0,
      width: 0.0,
      pressingIntensity: 0.0,
      progressionBias: 0.0,
      shootBias: 0.0,
      passBias: 0.0,
    },
  },
  possession: {
    id: 'possession',
    name: 'Possession',
    description: 'Wide build-up, patient passing triangles, restrained low-risk progression.',
    modifiers: {
      defensiveLine: 0.35,
      width: 0.65,
      pressingIntensity: 0.25,
      progressionBias: -0.35,
      shootBias: -0.25,
      passBias: 0.70,
    },
  },
  direct_play: {
    id: 'direct_play',
    name: 'Direct Play',
    description: 'Fast vertical ball progression toward strikers and assertive shooting.',
    modifiers: {
      defensiveLine: 0.15,
      width: -0.10,
      pressingIntensity: 0.10,
      progressionBias: 0.80,
      shootBias: 0.45,
      passBias: 0.15,
    },
  },
  high_press: {
    id: 'high_press',
    name: 'High Press',
    description: 'Aggressive high defensive line and intense front-foot ball recovery.',
    modifiers: {
      defensiveLine: 0.75,
      width: 0.20,
      pressingIntensity: 0.90,
      progressionBias: 0.45,
      shootBias: 0.25,
      passBias: 0.10,
    },
  },
  low_block: {
    id: 'low_block',
    name: 'Low Block',
    description: 'Deep compact defensive block protecting central space and goal angles.',
    modifiers: {
      defensiveLine: -0.75,
      width: -0.55,
      pressingIntensity: -0.65,
      progressionBias: -0.10,
      shootBias: -0.15,
      passBias: 0.20,
    },
  },
  counter_attack: {
    id: 'counter_attack',
    name: 'Counter Attack',
    description: 'Compact mid-low defense with rapid vertical transitions and early shots.',
    modifiers: {
      defensiveLine: -0.45,
      width: 0.15,
      pressingIntensity: -0.20,
      progressionBias: 0.90,
      shootBias: 0.55,
      passBias: -0.20,
    },
  },
};

export const TACTICAL_PRESET_LIST: TacticalPresetSpec[] = Object.values(TACTICAL_PRESETS);

export function getTacticalPreset(id: TacticalPresetId | string | undefined): TacticalPresetSpec {
  if (id && id in TACTICAL_PRESETS) {
    return TACTICAL_PRESETS[id as TacticalPresetId];
  }
  return TACTICAL_PRESETS.balanced;
}
