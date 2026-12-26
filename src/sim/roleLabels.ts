import type { PlayerRole, PlayerState } from './types';

export type RoleNotationMode = 'en' | 'vn' | 'custom';

export interface RoleNotationConfig {
  mode: RoleNotationMode;
  customMap: Partial<Record<PlayerRole, string>>;
  playerOverrides: Record<string, string>; // key: `${team}-${slotIndex}` -> custom symbol e.g. 'HV', 'CB', 'TĐ9'
}

export const ALL_PLAYER_ROLES: PlayerRole[] = [
  'GK',
  'CB',
  'CB-L',
  'CB-R',
  'LB',
  'RB',
  'LWB',
  'RWB',
  'DEF-L',
  'DEF-R',
  'DM',
  'CM',
  'CM-L',
  'CM-R',
  'MID',
  'MID-L',
  'MID-R',
  'CAM',
  'LM',
  'RM',
  'LW',
  'RW',
  'FW-L',
  'FW-R',
  'ST',
];

export const ROLE_LABELS_EN: Record<PlayerRole, string> = {
  GK: 'GK',
  CB: 'CB',
  'CB-L': 'CB-L',
  'CB-R': 'CB-R',
  LB: 'LB',
  RB: 'RB',
  LWB: 'LWB',
  RWB: 'RWB',
  'DEF-L': 'DEF-L',
  'DEF-R': 'DEF-R',
  DM: 'DM',
  CM: 'CM',
  'CM-L': 'CM-L',
  'CM-R': 'CM-R',
  MID: 'MID',
  'MID-L': 'MID-L',
  'MID-R': 'MID-R',
  CAM: 'CAM',
  LM: 'LM',
  RM: 'RM',
  LW: 'LW',
  RW: 'RW',
  'FW-L': 'FW-L',
  'FW-R': 'FW-R',
  ST: 'ST',
};

export const ROLE_LABELS_VN: Record<PlayerRole, string> = {
  GK: 'TM',
  CB: 'HV',
  'CB-L': 'HV-T',
  'CB-R': 'HV-P',
  LB: 'HVT',
  RB: 'HVP',
  LWB: 'HVT+',
  RWB: 'HVP+',
  'DEF-L': 'HVT',
  'DEF-R': 'HVP',
  DM: 'TVPN',
  CM: 'TV',
  'CM-L': 'TV-T',
  'CM-R': 'TV-P',
  MID: 'TV',
  'MID-L': 'TV-T',
  'MID-R': 'TV-P',
  CAM: 'TVTC',
  LM: 'TVT',
  RM: 'TVP',
  LW: 'TĐT',
  RW: 'TĐP',
  'FW-L': 'TĐ-T',
  'FW-R': 'TĐ-P',
  ST: 'TĐ',
};

export const ROLE_LABELS_VN_COMPACT: Record<PlayerRole, string> = {
  GK: 'TM',
  CB: 'HV',
  'CB-L': 'HV-T',
  'CB-R': 'HV-P',
  LB: 'HVT',
  RB: 'HVP',
  LWB: 'HVT+',
  RWB: 'HVP+',
  'DEF-L': 'HVT',
  'DEF-R': 'HVP',
  DM: 'TVPN',
  CM: 'TV',
  'CM-L': 'TV-T',
  'CM-R': 'TV-P',
  MID: 'TV',
  'MID-L': 'TV-T',
  'MID-R': 'TV-P',
  CAM: 'TVTC',
  LM: 'TVT',
  RM: 'TVP',
  LW: 'TĐT',
  RW: 'TĐP',
  'FW-L': 'TĐ-T',
  'FW-R': 'TĐ-P',
  ST: 'TĐ',
};

export const DEFAULT_ROLE_NOTATION_CONFIG: RoleNotationConfig = {
  mode: 'en',
  customMap: { ...ROLE_LABELS_VN },
  playerOverrides: {},
};

const STORAGE_KEY = 'fai-role-notation-v1';

export function loadRoleNotationConfig(): RoleNotationConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_ROLE_NOTATION_CONFIG };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ROLE_NOTATION_CONFIG };
    const parsed = JSON.parse(raw) as Partial<RoleNotationConfig>;
    return {
      mode: parsed.mode === 'vn' || parsed.mode === 'custom' ? parsed.mode : 'en',
      customMap: { ...ROLE_LABELS_VN, ...(parsed.customMap ?? {}) },
      playerOverrides: { ...(parsed.playerOverrides ?? {}) },
    };
  } catch {
    return { ...DEFAULT_ROLE_NOTATION_CONFIG };
  }
}

export function saveRoleNotationConfig(config: RoleNotationConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatRoleCode(role: PlayerRole, config?: RoleNotationConfig | null): string {
  if (!config || config.mode === 'en') return ROLE_LABELS_EN[role] ?? role;
  if (config.mode === 'vn') return ROLE_LABELS_VN[role] ?? role;
  const custom = config.customMap?.[role]?.trim();
  return custom && custom.length > 0 ? custom : ROLE_LABELS_VN[role] ?? role;
}

export function formatPlayerRoleLabel(
  player: Pick<PlayerState, 'team' | 'slotIndex' | 'role' | 'customLabel'>,
  config?: RoleNotationConfig | null,
): string {
  const slotKey = `${player.team}-${player.slotIndex}`;
  const slotCustom = config?.playerOverrides?.[slotKey]?.trim();
  if (slotCustom) return slotCustom;
  if (player.customLabel && player.customLabel.trim().length > 0) return player.customLabel.trim();
  return formatRoleCode(player.role, config);
}
