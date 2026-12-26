import {
  clamp,
  FormationId,
  FormationSlot,
  FormationSpec,
  GameMode,
  MatchPhase,
  PitchConfig,
  PlayerState,
  TacticalModifiers,
  TeamSide,
} from './types';

export const FORMATIONS: Record<FormationId, FormationSpec> = {
  // ===== 5v5 FORMATIONS (5) =====
  '1-2-1-1': {
    id: '1-2-1-1',
    name: '1-2-1-1 Diamond',
    mode: '5v5',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.92, yNorm: 0.0, attackShiftX: 0.14, attackShiftY: 0.14, defenseShiftX: 0.04, defenseShiftY: 0.12 },
      { role: 'DEF-L', group: 'DEF', jerseyNumber: 2, xNorm: -0.48, yNorm: -0.66, attackShiftX: 0.34, attackShiftY: 0.22, defenseShiftX: 0.24, defenseShiftY: 0.26 },
      { role: 'DEF-R', group: 'DEF', jerseyNumber: 3, xNorm: -0.48, yNorm: 0.66, attackShiftX: 0.34, attackShiftY: 0.22, defenseShiftX: 0.24, defenseShiftY: 0.26 },
      { role: 'MID', group: 'MID', jerseyNumber: 8, xNorm: -0.10, yNorm: 0.0, attackShiftX: 0.42, attackShiftY: 0.34, defenseShiftX: 0.30, defenseShiftY: 0.30 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.34, yNorm: 0.0, attackShiftX: 0.36, attackShiftY: 0.32, defenseShiftX: 0.28, defenseShiftY: 0.24 },
    ],
  },
  '1-1-2-1': {
    id: '1-1-2-1',
    name: '1-1-2-1 Wings',
    mode: '5v5',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.92, yNorm: 0.0, attackShiftX: 0.16, attackShiftY: 0.14, defenseShiftX: 0.04, defenseShiftY: 0.12 },
      { role: 'CB', group: 'DEF', jerseyNumber: 4, xNorm: -0.52, yNorm: 0.0, attackShiftX: 0.30, attackShiftY: 0.24, defenseShiftX: 0.22, defenseShiftY: 0.28 },
      { role: 'LW', group: 'MID', jerseyNumber: 7, xNorm: -0.02, yNorm: -0.78, attackShiftX: 0.44, attackShiftY: 0.18, defenseShiftX: 0.34, defenseShiftY: 0.24 },
      { role: 'RW', group: 'MID', jerseyNumber: 11, xNorm: -0.02, yNorm: 0.78, attackShiftX: 0.44, attackShiftY: 0.18, defenseShiftX: 0.34, defenseShiftY: 0.24 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.36, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.34, defenseShiftX: 0.28, defenseShiftY: 0.26 },
    ],
  },
  '1-3-1': {
    id: '1-3-1',
    name: '1-3-1 Block',
    mode: '5v5',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.92, yNorm: 0.0, attackShiftX: 0.12, attackShiftY: 0.12, defenseShiftX: 0.04, defenseShiftY: 0.12 },
      { role: 'LB', group: 'DEF', jerseyNumber: 2, xNorm: -0.44, yNorm: -0.72, attackShiftX: 0.42, attackShiftY: 0.20, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'CB', group: 'DEF', jerseyNumber: 5, xNorm: -0.58, yNorm: 0.0, attackShiftX: 0.28, attackShiftY: 0.22, defenseShiftX: 0.20, defenseShiftY: 0.26 },
      { role: 'RB', group: 'DEF', jerseyNumber: 3, xNorm: -0.44, yNorm: 0.72, attackShiftX: 0.42, attackShiftY: 0.20, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.32, yNorm: 0.0, attackShiftX: 0.38, attackShiftY: 0.34, defenseShiftX: 0.30, defenseShiftY: 0.28 },
    ],
  },
  '1-2-2': {
    id: '1-2-2',
    name: '1-2-2 Twin',
    mode: '5v5',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.92, yNorm: 0.0, attackShiftX: 0.16, attackShiftY: 0.14, defenseShiftX: 0.04, defenseShiftY: 0.12 },
      { role: 'DEF-L', group: 'DEF', jerseyNumber: 2, xNorm: -0.46, yNorm: -0.60, attackShiftX: 0.38, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.28 },
      { role: 'DEF-R', group: 'DEF', jerseyNumber: 3, xNorm: -0.46, yNorm: 0.60, attackShiftX: 0.38, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.28 },
      { role: 'FW-L', group: 'FWD', jerseyNumber: 9, xNorm: 0.24, yNorm: -0.58, attackShiftX: 0.38, attackShiftY: 0.24, defenseShiftX: 0.32, defenseShiftY: 0.26 },
      { role: 'FW-R', group: 'FWD', jerseyNumber: 10, xNorm: 0.24, yNorm: 0.58, attackShiftX: 0.38, attackShiftY: 0.24, defenseShiftX: 0.32, defenseShiftY: 0.26 },
    ],
  },
  '1-1-1-2': {
    id: '1-1-1-2',
    name: '1-1-1-2 Counter',
    mode: '5v5',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.92, yNorm: 0.0, attackShiftX: 0.15, attackShiftY: 0.14, defenseShiftX: 0.04, defenseShiftY: 0.12 },
      { role: 'CB', group: 'DEF', jerseyNumber: 4, xNorm: -0.58, yNorm: 0.0, attackShiftX: 0.28, attackShiftY: 0.24, defenseShiftX: 0.20, defenseShiftY: 0.26 },
      { role: 'CAM', group: 'MID', jerseyNumber: 10, xNorm: -0.14, yNorm: 0.0, attackShiftX: 0.42, attackShiftY: 0.36, defenseShiftX: 0.32, defenseShiftY: 0.30 },
      { role: 'LW', group: 'FWD', jerseyNumber: 11, xNorm: 0.30, yNorm: -0.68, attackShiftX: 0.36, attackShiftY: 0.20, defenseShiftX: 0.30, defenseShiftY: 0.24 },
      { role: 'RW', group: 'FWD', jerseyNumber: 7, xNorm: 0.30, yNorm: 0.68, attackShiftX: 0.36, attackShiftY: 0.20, defenseShiftX: 0.30, defenseShiftY: 0.24 },
    ],
  },

  // ===== 7v7 FORMATIONS (5) =====
  '1-2-2-2': {
    id: '1-2-2-2',
    name: '1-2-2-2 Balanced',
    mode: '7v7',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.93, yNorm: 0.0, attackShiftX: 0.14, attackShiftY: 0.12, defenseShiftX: 0.04, defenseShiftY: 0.10 },
      { role: 'DEF-L', group: 'DEF', jerseyNumber: 2, xNorm: -0.54, yNorm: -0.52, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.28 },
      { role: 'DEF-R', group: 'DEF', jerseyNumber: 3, xNorm: -0.54, yNorm: 0.52, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.28 },
      { role: 'MID-L', group: 'MID', jerseyNumber: 6, xNorm: -0.14, yNorm: -0.68, attackShiftX: 0.40, attackShiftY: 0.24, defenseShiftX: 0.30, defenseShiftY: 0.28 },
      { role: 'MID-R', group: 'MID', jerseyNumber: 8, xNorm: -0.14, yNorm: 0.68, attackShiftX: 0.40, attackShiftY: 0.24, defenseShiftX: 0.30, defenseShiftY: 0.28 },
      { role: 'FW-L', group: 'FWD', jerseyNumber: 9, xNorm: 0.28, yNorm: -0.36, attackShiftX: 0.36, attackShiftY: 0.28, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'FW-R', group: 'FWD', jerseyNumber: 11, xNorm: 0.28, yNorm: 0.36, attackShiftX: 0.36, attackShiftY: 0.28, defenseShiftX: 0.28, defenseShiftY: 0.24 },
    ],
  },
  '1-3-2-1': {
    id: '1-3-2-1',
    name: '1-3-2-1 Wingback',
    mode: '7v7',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.93, yNorm: 0.0, attackShiftX: 0.14, attackShiftY: 0.12, defenseShiftX: 0.04, defenseShiftY: 0.10 },
      { role: 'LWB', group: 'DEF', jerseyNumber: 3, xNorm: -0.44, yNorm: -0.78, attackShiftX: 0.46, attackShiftY: 0.16, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'CB', group: 'DEF', jerseyNumber: 4, xNorm: -0.62, yNorm: 0.0, attackShiftX: 0.26, attackShiftY: 0.20, defenseShiftX: 0.20, defenseShiftY: 0.26 },
      { role: 'RWB', group: 'DEF', jerseyNumber: 2, xNorm: -0.44, yNorm: 0.78, attackShiftX: 0.46, attackShiftY: 0.16, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 8, xNorm: -0.08, yNorm: -0.34, attackShiftX: 0.38, attackShiftY: 0.28, defenseShiftX: 0.28, defenseShiftY: 0.28 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 10, xNorm: -0.08, yNorm: 0.34, attackShiftX: 0.38, attackShiftY: 0.28, defenseShiftX: 0.28, defenseShiftY: 0.28 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.34, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.30, defenseShiftX: 0.26, defenseShiftY: 0.24 },
    ],
  },
  '1-2-3-1': {
    id: '1-2-3-1',
    name: '1-2-3-1 Wing Play',
    mode: '7v7',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.93, yNorm: 0.0, attackShiftX: 0.14, attackShiftY: 0.12, defenseShiftX: 0.04, defenseShiftY: 0.10 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.58, yNorm: -0.36, attackShiftX: 0.28, attackShiftY: 0.22, defenseShiftX: 0.22, defenseShiftY: 0.26 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 5, xNorm: -0.58, yNorm: 0.36, attackShiftX: 0.28, attackShiftY: 0.22, defenseShiftX: 0.22, defenseShiftY: 0.26 },
      { role: 'LW', group: 'MID', jerseyNumber: 11, xNorm: -0.04, yNorm: -0.78, attackShiftX: 0.44, attackShiftY: 0.16, defenseShiftX: 0.32, defenseShiftY: 0.24 },
      { role: 'CAM', group: 'MID', jerseyNumber: 10, xNorm: -0.10, yNorm: 0.0, attackShiftX: 0.40, attackShiftY: 0.32, defenseShiftX: 0.28, defenseShiftY: 0.28 },
      { role: 'RW', group: 'MID', jerseyNumber: 7, xNorm: -0.04, yNorm: 0.78, attackShiftX: 0.44, attackShiftY: 0.16, defenseShiftX: 0.32, defenseShiftY: 0.24 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.34, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.32, defenseShiftX: 0.28, defenseShiftY: 0.24 },
    ],
  },
  '1-3-1-2': {
    id: '1-3-1-2',
    name: '1-3-1-2 Counter',
    mode: '7v7',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.93, yNorm: 0.0, attackShiftX: 0.14, attackShiftY: 0.12, defenseShiftX: 0.04, defenseShiftY: 0.10 },
      { role: 'LB', group: 'DEF', jerseyNumber: 3, xNorm: -0.52, yNorm: -0.68, attackShiftX: 0.38, attackShiftY: 0.20, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CB', group: 'DEF', jerseyNumber: 4, xNorm: -0.64, yNorm: 0.0, attackShiftX: 0.24, attackShiftY: 0.20, defenseShiftX: 0.18, defenseShiftY: 0.26 },
      { role: 'RB', group: 'DEF', jerseyNumber: 2, xNorm: -0.52, yNorm: 0.68, attackShiftX: 0.38, attackShiftY: 0.20, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'DM', group: 'MID', jerseyNumber: 6, xNorm: -0.22, yNorm: 0.0, attackShiftX: 0.36, attackShiftY: 0.30, defenseShiftX: 0.26, defenseShiftY: 0.28 },
      { role: 'FW-L', group: 'FWD', jerseyNumber: 9, xNorm: 0.28, yNorm: -0.44, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.30, defenseShiftY: 0.24 },
      { role: 'FW-R', group: 'FWD', jerseyNumber: 10, xNorm: 0.28, yNorm: 0.44, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.30, defenseShiftY: 0.24 },
    ],
  },
  '1-2-1-3': {
    id: '1-2-1-3',
    name: '1-2-1-3 Attack',
    mode: '7v7',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.93, yNorm: 0.0, attackShiftX: 0.16, attackShiftY: 0.14, defenseShiftX: 0.04, defenseShiftY: 0.12 },
      { role: 'DEF-L', group: 'DEF', jerseyNumber: 2, xNorm: -0.52, yNorm: -0.42, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.26 },
      { role: 'DEF-R', group: 'DEF', jerseyNumber: 3, xNorm: -0.52, yNorm: 0.42, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.26 },
      { role: 'DM', group: 'MID', jerseyNumber: 6, xNorm: -0.18, yNorm: 0.0, attackShiftX: 0.36, attackShiftY: 0.32, defenseShiftX: 0.28, defenseShiftY: 0.28 },
      { role: 'LW', group: 'FWD', jerseyNumber: 11, xNorm: 0.24, yNorm: -0.74, attackShiftX: 0.38, attackShiftY: 0.18, defenseShiftX: 0.32, defenseShiftY: 0.24 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.36, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.28, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'RW', group: 'FWD', jerseyNumber: 7, xNorm: 0.24, yNorm: 0.74, attackShiftX: 0.38, attackShiftY: 0.18, defenseShiftX: 0.32, defenseShiftY: 0.24 },
    ],
  },

  // ===== 11v11 FORMATIONS (7) =====
  '4-3-3': {
    id: '4-3-3',
    name: '4-3-3',
    mode: '11v11',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.94, yNorm: 0.0, attackShiftX: 0.12, attackShiftY: 0.10, defenseShiftX: 0.04, defenseShiftY: 0.08 },
      { role: 'LB', group: 'DEF', jerseyNumber: 3, xNorm: -0.52, yNorm: -0.74, attackShiftX: 0.38, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.64, yNorm: -0.24, attackShiftX: 0.28, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 5, xNorm: -0.64, yNorm: 0.24, attackShiftX: 0.28, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'RB', group: 'DEF', jerseyNumber: 2, xNorm: -0.52, yNorm: 0.74, attackShiftX: 0.38, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'DM', group: 'MID', jerseyNumber: 6, xNorm: -0.30, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.24, defenseShiftY: 0.26 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 8, xNorm: -0.06, yNorm: -0.40, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.28 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 10, xNorm: -0.06, yNorm: 0.40, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.28 },
      { role: 'LW', group: 'FWD', jerseyNumber: 11, xNorm: 0.28, yNorm: -0.76, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.38, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.26, defenseShiftY: 0.22 },
      { role: 'RW', group: 'FWD', jerseyNumber: 7, xNorm: 0.28, yNorm: 0.76, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.28, defenseShiftY: 0.24 },
    ],
  },
  '4-4-2': {
    id: '4-4-2',
    name: '4-4-2',
    mode: '11v11',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.94, yNorm: 0.0, attackShiftX: 0.12, attackShiftY: 0.10, defenseShiftX: 0.04, defenseShiftY: 0.08 },
      { role: 'LB', group: 'DEF', jerseyNumber: 3, xNorm: -0.56, yNorm: -0.74, attackShiftX: 0.34, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.64, yNorm: -0.24, attackShiftX: 0.26, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 5, xNorm: -0.64, yNorm: 0.24, attackShiftX: 0.26, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'RB', group: 'DEF', jerseyNumber: 2, xNorm: -0.56, yNorm: 0.74, attackShiftX: 0.34, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'LM', group: 'MID', jerseyNumber: 11, xNorm: -0.14, yNorm: -0.78, attackShiftX: 0.38, attackShiftY: 0.18, defenseShiftX: 0.30, defenseShiftY: 0.24 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 6, xNorm: -0.20, yNorm: -0.24, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 8, xNorm: -0.20, yNorm: 0.24, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'RM', group: 'MID', jerseyNumber: 7, xNorm: -0.14, yNorm: 0.78, attackShiftX: 0.38, attackShiftY: 0.18, defenseShiftX: 0.30, defenseShiftY: 0.24 },
      { role: 'FW-L', group: 'FWD', jerseyNumber: 9, xNorm: 0.30, yNorm: -0.32, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.22 },
      { role: 'FW-R', group: 'FWD', jerseyNumber: 10, xNorm: 0.30, yNorm: 0.32, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.22 },
    ],
  },
  '4-2-3-1': {
    id: '4-2-3-1',
    name: '4-2-3-1',
    mode: '11v11',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.94, yNorm: 0.0, attackShiftX: 0.12, attackShiftY: 0.10, defenseShiftX: 0.04, defenseShiftY: 0.08 },
      { role: 'LB', group: 'DEF', jerseyNumber: 3, xNorm: -0.56, yNorm: -0.74, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.66, yNorm: -0.24, attackShiftX: 0.26, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 5, xNorm: -0.66, yNorm: 0.24, attackShiftX: 0.26, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'RB', group: 'DEF', jerseyNumber: 2, xNorm: -0.56, yNorm: 0.74, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 6, xNorm: -0.32, yNorm: -0.24, attackShiftX: 0.32, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.26 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 8, xNorm: -0.32, yNorm: 0.24, attackShiftX: 0.32, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.26 },
      { role: 'LM', group: 'MID', jerseyNumber: 11, xNorm: 0.08, yNorm: -0.72, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'CAM', group: 'MID', jerseyNumber: 10, xNorm: 0.10, yNorm: 0.0, attackShiftX: 0.36, attackShiftY: 0.28, defenseShiftX: 0.26, defenseShiftY: 0.24 },
      { role: 'RM', group: 'MID', jerseyNumber: 7, xNorm: 0.08, yNorm: 0.72, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.38, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.26, defenseShiftY: 0.20 },
    ],
  },
  '3-5-2': {
    id: '3-5-2',
    name: '3-5-2',
    mode: '11v11',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.94, yNorm: 0.0, attackShiftX: 0.12, attackShiftY: 0.10, defenseShiftX: 0.04, defenseShiftY: 0.08 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.62, yNorm: -0.44, attackShiftX: 0.28, attackShiftY: 0.20, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'CB', group: 'DEF', jerseyNumber: 5, xNorm: -0.66, yNorm: 0.0, attackShiftX: 0.24, attackShiftY: 0.18, defenseShiftX: 0.18, defenseShiftY: 0.22 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 6, xNorm: -0.62, yNorm: 0.44, attackShiftX: 0.28, attackShiftY: 0.20, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'LWB', group: 'MID', jerseyNumber: 3, xNorm: -0.18, yNorm: -0.84, attackShiftX: 0.40, attackShiftY: 0.14, defenseShiftX: 0.32, defenseShiftY: 0.22 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 8, xNorm: -0.22, yNorm: -0.28, attackShiftX: 0.36, attackShiftY: 0.24, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'DM', group: 'MID', jerseyNumber: 14, xNorm: -0.34, yNorm: 0.0, attackShiftX: 0.30, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 10, xNorm: -0.22, yNorm: 0.28, attackShiftX: 0.36, attackShiftY: 0.24, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'RWB', group: 'MID', jerseyNumber: 2, xNorm: -0.18, yNorm: 0.84, attackShiftX: 0.40, attackShiftY: 0.14, defenseShiftX: 0.32, defenseShiftY: 0.22 },
      { role: 'FW-L', group: 'FWD', jerseyNumber: 9, xNorm: 0.30, yNorm: -0.32, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.22 },
      { role: 'FW-R', group: 'FWD', jerseyNumber: 11, xNorm: 0.30, yNorm: 0.32, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.22 },
    ],
  },
  '3-4-3': {
    id: '3-4-3',
    name: '3-4-3',
    mode: '11v11',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.94, yNorm: 0.0, attackShiftX: 0.14, attackShiftY: 0.12, defenseShiftX: 0.04, defenseShiftY: 0.08 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.60, yNorm: -0.44, attackShiftX: 0.28, attackShiftY: 0.20, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'CB', group: 'DEF', jerseyNumber: 5, xNorm: -0.66, yNorm: 0.0, attackShiftX: 0.26, attackShiftY: 0.18, defenseShiftX: 0.18, defenseShiftY: 0.22 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 6, xNorm: -0.60, yNorm: 0.44, attackShiftX: 0.28, attackShiftY: 0.20, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'LWB', group: 'MID', jerseyNumber: 3, xNorm: -0.14, yNorm: -0.84, attackShiftX: 0.42, attackShiftY: 0.14, defenseShiftX: 0.32, defenseShiftY: 0.22 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 8, xNorm: -0.22, yNorm: -0.22, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 10, xNorm: -0.22, yNorm: 0.22, attackShiftX: 0.34, attackShiftY: 0.24, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'RWB', group: 'MID', jerseyNumber: 2, xNorm: -0.14, yNorm: 0.84, attackShiftX: 0.42, attackShiftY: 0.14, defenseShiftX: 0.32, defenseShiftY: 0.22 },
      { role: 'LW', group: 'FWD', jerseyNumber: 11, xNorm: 0.26, yNorm: -0.58, attackShiftX: 0.36, attackShiftY: 0.22, defenseShiftX: 0.28, defenseShiftY: 0.24 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.38, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.22 },
      { role: 'RW', group: 'FWD', jerseyNumber: 7, xNorm: 0.26, yNorm: 0.58, attackShiftX: 0.36, attackShiftY: 0.22, defenseShiftX: 0.28, defenseShiftY: 0.24 },
    ],
  },
  '5-3-2': {
    id: '5-3-2',
    name: '5-3-2',
    mode: '11v11',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.94, yNorm: 0.0, attackShiftX: 0.10, attackShiftY: 0.10, defenseShiftX: 0.03, defenseShiftY: 0.08 },
      { role: 'LWB', group: 'DEF', jerseyNumber: 3, xNorm: -0.46, yNorm: -0.82, attackShiftX: 0.44, attackShiftY: 0.14, defenseShiftX: 0.26, defenseShiftY: 0.22 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.64, yNorm: -0.40, attackShiftX: 0.24, attackShiftY: 0.18, defenseShiftX: 0.18, defenseShiftY: 0.22 },
      { role: 'CB', group: 'DEF', jerseyNumber: 5, xNorm: -0.68, yNorm: 0.0, attackShiftX: 0.22, attackShiftY: 0.18, defenseShiftX: 0.16, defenseShiftY: 0.20 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 6, xNorm: -0.64, yNorm: 0.40, attackShiftX: 0.24, attackShiftY: 0.18, defenseShiftX: 0.18, defenseShiftY: 0.22 },
      { role: 'RWB', group: 'DEF', jerseyNumber: 2, xNorm: -0.46, yNorm: 0.82, attackShiftX: 0.44, attackShiftY: 0.14, defenseShiftX: 0.26, defenseShiftY: 0.22 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 8, xNorm: -0.22, yNorm: -0.34, attackShiftX: 0.36, attackShiftY: 0.26, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'DM', group: 'MID', jerseyNumber: 14, xNorm: -0.32, yNorm: 0.0, attackShiftX: 0.30, attackShiftY: 0.24, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 10, xNorm: -0.22, yNorm: 0.34, attackShiftX: 0.36, attackShiftY: 0.26, defenseShiftX: 0.26, defenseShiftY: 0.26 },
      { role: 'FW-L', group: 'FWD', jerseyNumber: 9, xNorm: 0.28, yNorm: -0.34, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.30, defenseShiftY: 0.22 },
      { role: 'FW-R', group: 'FWD', jerseyNumber: 11, xNorm: 0.28, yNorm: 0.34, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.30, defenseShiftY: 0.22 },
    ],
  },
  '4-1-4-1': {
    id: '4-1-4-1',
    name: '4-1-4-1',
    mode: '11v11',
    slots: [
      { role: 'GK', group: 'GK', jerseyNumber: 1, xNorm: -0.94, yNorm: 0.0, attackShiftX: 0.14, attackShiftY: 0.10, defenseShiftX: 0.04, defenseShiftY: 0.08 },
      { role: 'LB', group: 'DEF', jerseyNumber: 3, xNorm: -0.54, yNorm: -0.74, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'CB-L', group: 'DEF', jerseyNumber: 4, xNorm: -0.64, yNorm: -0.24, attackShiftX: 0.26, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'CB-R', group: 'DEF', jerseyNumber: 5, xNorm: -0.64, yNorm: 0.24, attackShiftX: 0.26, attackShiftY: 0.18, defenseShiftX: 0.20, defenseShiftY: 0.24 },
      { role: 'RB', group: 'DEF', jerseyNumber: 2, xNorm: -0.54, yNorm: 0.74, attackShiftX: 0.36, attackShiftY: 0.18, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'DM', group: 'MID', jerseyNumber: 6, xNorm: -0.34, yNorm: 0.0, attackShiftX: 0.30, attackShiftY: 0.26, defenseShiftX: 0.24, defenseShiftY: 0.24 },
      { role: 'LM', group: 'MID', jerseyNumber: 11, xNorm: -0.02, yNorm: -0.80, attackShiftX: 0.40, attackShiftY: 0.16, defenseShiftX: 0.30, defenseShiftY: 0.22 },
      { role: 'CM-L', group: 'MID', jerseyNumber: 8, xNorm: -0.04, yNorm: -0.26, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.26 },
      { role: 'CM-R', group: 'MID', jerseyNumber: 10, xNorm: -0.04, yNorm: 0.26, attackShiftX: 0.38, attackShiftY: 0.26, defenseShiftX: 0.28, defenseShiftY: 0.26 },
      { role: 'RM', group: 'MID', jerseyNumber: 7, xNorm: -0.02, yNorm: 0.80, attackShiftX: 0.40, attackShiftY: 0.16, defenseShiftX: 0.30, defenseShiftY: 0.22 },
      { role: 'ST', group: 'FWD', jerseyNumber: 9, xNorm: 0.38, yNorm: 0.0, attackShiftX: 0.34, attackShiftY: 0.28, defenseShiftX: 0.28, defenseShiftY: 0.22 },
    ],
  },
};

export function getFormationsForMode(mode: GameMode): FormationSpec[] {
  return Object.values(FORMATIONS).filter((f) => f.mode === mode);
}

export function getFormation(id: FormationId, mode: GameMode): FormationSpec {
  const f = FORMATIONS[id];
  if (f && f.mode === mode) return f;
  return getFormationsForMode(mode)[0];
}

export function isWideRole(role: FormationSlot['role']): boolean {
  return (
    role === 'LB' ||
    role === 'RB' ||
    role === 'LWB' ||
    role === 'RWB' ||
    role === 'LW' ||
    role === 'RW' ||
    role === 'LM' ||
    role === 'RM' ||
    role === 'DEF-L' ||
    role === 'DEF-R' ||
    role === 'MID-L' ||
    role === 'MID-R'
  );
}

export function isWingbackRole(role: FormationSlot['role']): boolean {
  return role === 'LB' || role === 'RB' || role === 'LWB' || role === 'RWB' || role === 'DEF-L' || role === 'DEF-R';
}

export function canonicalToWorld(
  xNorm: number,
  yNorm: number,
  attackDirection: 1 | -1,
  pitch: PitchConfig,
): { x: number; y: number } {
  const marginX = pitch.playerRadius + 0.9;
  const marginY = pitch.playerRadius + 1.0;
  const x = clamp(xNorm * attackDirection * pitch.halfWidth, -pitch.halfWidth + marginX, pitch.halfWidth - marginX);
  const y = clamp(yNorm * attackDirection * pitch.halfHeight, -pitch.halfHeight + marginY, pitch.halfHeight - marginY);
  return { x, y };
}

export function getKickoffPosition(
  slot: FormationSlot,
  attackDirection: 1 | -1,
  isKickingTeam: boolean,
  isKickoffTaker: boolean,
  pitch: PitchConfig,
): { x: number; y: number } {
  if (isKickoffTaker) {
    return {
      x: -attackDirection * (pitch.ballRadius + pitch.playerRadius * 1.15),
      y: 0,
    };
  }

  let xNorm = slot.xNorm;
  let yNorm = slot.yNorm;

  if (slot.group === 'FWD') {
    xNorm = isKickingTeam ? -0.10 : -0.16;
    if (Math.abs(yNorm) < 0.14) {
      yNorm = isKickingTeam ? 0.24 : -0.26;
    }
  } else if (slot.group === 'MID') {
    if (xNorm > -0.32) {
      xNorm = isKickingTeam ? -0.34 : -0.38;
    }
    if (Math.abs(yNorm) < 0.14) {
      yNorm = isKickingTeam ? -0.16 : 0.20;
    }
  } else if (xNorm > -0.18) {
    xNorm = -0.30;
  }

  const raw = canonicalToWorld(xNorm, yNorm, attackDirection, pitch);
  const minClear = pitch.centerCircleRadius + pitch.playerRadius + 0.9;
  const distFromCenter = Math.hypot(raw.x, raw.y);
  if (distFromCenter < minClear) {
    const safeY = clamp(raw.y, -pitch.halfHeight + pitch.playerRadius + 1.2, pitch.halfHeight - pitch.playerRadius - 1.2);
    const neededX = Math.sqrt(Math.max(1.0, minClear * minClear - safeY * safeY));
    const roleExtra = slot.group === 'MID' ? 2.4 : 0.6;
    return {
      x: -attackDirection * Math.min(neededX + roleExtra, pitch.halfWidth - 2.2),
      y: safeY,
    };
  }
  return raw;
}

/**
 * Computes fluid, ball-relative, phase-aware formation anchor.
 * Entire team shifts as a connected block (not rigid strikers stuck up top!):
 * - Attacking: wingbacks/defenders push high, wide players stretch the touchlines.
 * - Transition: instant vertical expansion on counter-attack, compact drop on defense.
 * - Defending: strikers drop into mid/low block (except high outlet on direct counter tactics).
 */
export function computeDynamicAnchor(
  slot: FormationSlot,
  attackDirection: 1 | -1,
  ballX: number,
  ballY: number,
  phase: MatchPhase,
  modifiers: TacticalModifiers,
  pitch: PitchConfig,
): { x: number; y: number } {
  const ballXNorm = clamp((ballX * attackDirection) / pitch.halfWidth, -1, 1);
  const ballYNorm = clamp((ballY * attackDirection) / pitch.halfHeight, -1, 1);

  if (slot.group === 'GK') {
    // Sweeper-keeper base depth rises smoothly when ball is in opponent's half
    const isAttacking = phase === 'ATTACKING' || phase === 'ATTACKING_TRANSITION';
    const sweepPush = isAttacking && ballXNorm > 0.05 ? clamp((ballXNorm - 0.05) * 0.30, 0, 0.24) : 0;
    const linePush = Math.max(0, modifiers.defensiveLine) * 0.08;
    const xNorm = clamp(-0.92 + sweepPush + linePush, -0.94, -0.56);
    const yNorm = clamp(ballYNorm * 0.22, -0.22, 0.22);
    return canonicalToWorld(xNorm, yNorm, attackDirection, pitch);
  }

  const isAttacking = phase === 'ATTACKING' || phase === 'ATTACKING_TRANSITION';
  const isCounter = phase === 'ATTACKING_TRANSITION';
  const isDefTrans = phase === 'DEFENDING_TRANSITION';
  const shiftXFactor = isAttacking ? slot.attackShiftX : slot.defenseShiftX;
  const shiftYFactor = isAttacking ? slot.attackShiftY : slot.defenseShiftY;

  let phaseShiftX = 0;
  let widthScale = 1.04 + modifiers.width * 0.24;
  if (phase === 'ATTACKING') {
    phaseShiftX = 0.20 + modifiers.defensiveLine * 0.14 + modifiers.progressionBias * 0.06;
    widthScale += 0.22;
  } else if (isCounter) {
    phaseShiftX = 0.26 + modifiers.progressionBias * 0.12;
    widthScale += 0.26;
  } else if (phase === 'DEFENDING') {
    phaseShiftX = -0.18 + modifiers.defensiveLine * 0.18;
    widthScale -= 0.06;
  } else if (isDefTrans) {
    phaseShiftX = -0.14 + modifiers.defensiveLine * 0.14;
    widthScale -= 0.02;
  }

  // Whole-team block shift: everybody attacks, everybody defends together
  let xNorm = slot.xNorm + ballXNorm * shiftXFactor + phaseShiftX;
  if (isWingbackRole(slot.role) && isAttacking && ballXNorm > -0.1) {
    // Wingbacks / fullbacks surge high down the touchline to overlap
    xNorm += 0.14 + Math.max(0, modifiers.progressionBias) * 0.08;
  }

  if (slot.group === 'DEF') {
    const maxDefX = isAttacking ? (isWingbackRole(slot.role) ? 0.44 : 0.28) : 0.16;
    xNorm = clamp(xNorm, -0.82, maxDefX);
  } else if (slot.group === 'MID') {
    const maxMidX = isAttacking ? 0.72 : 0.48;
    xNorm = clamp(xNorm, -0.68, maxMidX);
  } else {
    // Forwards drop deep into midfield/defensive block when defending (unless counter outlet)
    const minFwdX = isAttacking ? -0.05 : -0.46 + Math.max(0, modifiers.progressionBias) * 0.16;
    xNorm = clamp(xNorm, minFwdX, 0.88);
  }

  // Dynamic lateral stretching toward touchlines + ball-side compactness in defense
  let yNorm = slot.yNorm * widthScale + ballYNorm * shiftYFactor;
  if (isAttacking && isWideRole(slot.role) && Math.abs(slot.yNorm) > 0.30) {
    const sign = Math.sign(slot.yNorm);
    // Stretch wide to touchlines when attacking so play uses flanks, not just center
    const minFlank = 0.62 + modifiers.width * 0.14;
    yNorm = yNorm * 0.70 + sign * Math.max(Math.abs(yNorm), minFlank) * 0.30;
  } else if (!isAttacking && Math.abs(ballYNorm) > 0.25) {
    // Compact horizontal shift toward the ball side when defending
    yNorm = yNorm * 0.86 + ballYNorm * 0.14;
  }
  yNorm = clamp(yNorm, -0.92, 0.92);

  return canonicalToWorld(xNorm, yNorm, attackDirection, pitch);
}

export function computeTeamShapeMetrics(
  players: PlayerState[],
  team: TeamSide,
  attackDirection: 1 | -1,
): { widthSpread: number; depthSpread: number; avgSeparation: number; defensiveLineX: number; avgAnchorDeviation: number } {
  const outfield = players.filter((p) => p.team === team && p.group !== 'GK');
  if (outfield.length === 0) {
    return { widthSpread: 0, depthSpread: 0, avgSeparation: 0, defensiveLineX: 0, avgAnchorDeviation: 0 };
  }

  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let totalSep = 0;
  let pairCount = 0;
  let anchorDevSum = 0;
  let defLineSum = 0;
  let defCount = 0;

  for (let i = 0; i < outfield.length; i++) {
    const a = outfield[i];
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;
    const xAtt = a.x * attackDirection;
    if (xAtt < minX) minX = xAtt;
    if (xAtt > maxX) maxX = xAtt;
    anchorDevSum += Math.hypot(a.x - a.anchorX, a.y - a.anchorY);
    if (a.group === 'DEF') {
      defLineSum += a.x;
      defCount++;
    }
    for (let j = i + 1; j < outfield.length; j++) {
      const b = outfield[j];
      totalSep += Math.hypot(b.x - a.x, b.y - a.y);
      pairCount++;
    }
  }

  const defensiveLineX = defCount > 0 ? defLineSum / defCount : minX * attackDirection;

  return {
    widthSpread: maxY - minY,
    depthSpread: maxX - minX,
    avgSeparation: pairCount > 0 ? totalSep / pairCount : 0,
    defensiveLineX,
    avgAnchorDeviation: anchorDevSum / outfield.length,
  };
}
