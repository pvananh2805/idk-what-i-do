import React from 'react';
import { formatPlayerRoleLabel, ROLE_LABELS_EN, ROLE_LABELS_VN, type RoleNotationConfig } from '../sim/roleLabels';
import type { MatchPhase, PlayerState } from '../sim/types';
import { localizeIntent, localizePhase, useI18n } from '../utils/i18n';

interface PlayerInspectorProps {
  player: PlayerState | null;
  phase?: MatchPhase;
  roleNotation?: RoleNotationConfig;
  onClear?: () => void;
  embedded?: boolean;
}

export const PlayerInspector: React.FC<PlayerInspectorProps> = ({
  player,
  phase,
  roleNotation,
  onClear,
  embedded = false,
}) => {
  const { t, lang } = useI18n();

  if (!player) {
    return (
      <div className={embedded ? 'p-1' : 'rounded-lg border border-[#1B2635] bg-[#0D131B] p-4'}>
        <h3 className="text-xs font-semibold text-[#94A3B8]">{t('insp_title')}</h3>
        <p className="mt-2 text-xs text-[#64748B]">{t('insp_empty')}</p>
      </div>
    );
  }

  const speed = Math.hypot(player.vx, player.vy);
  const distTarget = Math.hypot(player.targetX - player.x, player.targetY - player.y);
  const staminaPct = Math.round(Math.max(0, Math.min(1, player.stamina ?? 1)) * 100);
  const symbolLabel = formatPlayerRoleLabel(player, roleNotation);
  const rolePair = `VN:${ROLE_LABELS_VN[player.role] ?? player.role} · EN:${ROLE_LABELS_EN[player.role] ?? player.role}`;

  const cardLabel = player.sentOff
    ? t('insp_rc')
    : (player.yellowCards ?? 0) >= 1
      ? t('insp_yc')
      : t('insp_clean');

  const possessionLabel = player.hasBall
    ? t('insp_carrier')
    : player.isPressing
      ? t('insp_presser')
      : player.isCover
        ? t('insp_cover')
        : t('insp_offball');

  const rows: Array<[string, string]> = [
    [t('insp_id'), player.id],
    [t('insp_team_jersey'), `${player.team === 'blue' ? 'Blue' : 'Red'} #${player.jerseyNumber}`],
    [t('insp_role'), `${symbolLabel} (${rolePair})`],
    [t('insp_phase'), localizePhase(phase, lang)],
    [t('insp_discipline'), cardLabel],
    [t('insp_position'), `${player.x.toFixed(1)}, ${player.y.toFixed(1)}`],
    [t('insp_velocity'), `${player.vx.toFixed(1)}, ${player.vy.toFixed(1)} (${speed.toFixed(1)})`],
    [t('insp_target'), `${player.targetX.toFixed(1)}, ${player.targetY.toFixed(1)}`],
    [t('insp_dist_target'), `${distTarget.toFixed(2)} m`],
    [t('insp_intent'), localizeIntent(player.intent, lang)],
    [t('insp_action'), player.currentAction],
    [t('insp_possession'), possessionLabel],
    [t('insp_last_action'), player.lastSuccessfulAction],
    [
      t('insp_stuck'),
      player.isStuck
        ? `${lang === 'vi' ? 'Bị kẹt' : 'Stuck'} (${lang === 'vi' ? 'phục hồi' : 'recoveries'}: ${player.recoveryCount})`
        : `${lang === 'vi' ? 'Ổn định' : 'Clear'} (${lang === 'vi' ? 'phục hồi' : 'recoveries'}: ${player.recoveryCount})`,
    ],
  ];

  return (
    <div className={embedded ? 'p-0' : 'rounded-lg border border-[#1B2635] bg-[#0D131B] p-4'}>
      <div className="flex items-center justify-between gap-2 border-b border-[#1B2635] pb-2.5">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex h-7 w-7 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
              player.sentOff
                ? 'bg-[#7F1D1D] text-[#FCA5A5] ring-1 ring-[#EF4444]'
                : player.group === 'GK'
                  ? 'bg-[#F59E0B] text-[#111827]'
                  : player.team === 'blue'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#DC2626] text-white'
            }`}
          >
            {symbolLabel}
          </span>
          <div>
            <div className="text-xs font-semibold text-[#E6EDF3]">
              {player.team === 'blue' ? 'Blue' : 'Red'} #{player.jerseyNumber} · {symbolLabel}
            </div>
            <div className="font-mono text-[11px] text-[#64748B]">{rolePair}</div>
          </div>
        </div>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs text-[#64748B] hover:text-[#E6EDF3] cursor-pointer"
          >
            {t('clear')}
          </button>
        )}
      </div>

      {/* Stamina bar */}
      <div className="mt-2.5 space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[#7C8DA4]">{t('insp_stamina')}</span>
          <span
            className={`font-mono font-semibold tabular-nums ${
              staminaPct > 65 ? 'text-[#4ADE80]' : staminaPct > 40 ? 'text-[#FBBF24]' : 'text-[#F87171]'
            }`}
          >
            {staminaPct}%{(player.substitutionsCount ?? 0) > 0 ? ` · Sub ×${player.substitutionsCount}` : ''}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1E2937]">
          <div
            className={`h-full transition-all ${
              staminaPct > 65 ? 'bg-[#22C55E]' : staminaPct > 40 ? 'bg-[#FBBF24]' : 'bg-[#EF4444]'
            }`}
            style={{ width: `${staminaPct}%` }}
          />
        </div>
      </div>

      <dl className="mt-2.5 divide-y divide-[#1A2431] text-xs">
        {rows.map(([label, val]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="shrink-0 text-[#7C8DA4]">{label}</dt>
            <dd className="truncate text-right font-mono tabular-nums text-[#E6EDF3]">{val}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
};
