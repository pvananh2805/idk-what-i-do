import React from 'react';
import type { MomentumPoint, TeamMatchStats } from '../sim/types';
import { useI18n } from '../utils/i18n';
import { MomentumChart } from './MomentumChart';

interface LiveStatsPanelProps {
  blueLabel: string;
  redLabel: string;
  blueStats: TeamMatchStats;
  redStats: TeamMatchStats;
  blueScore: number;
  redScore: number;
  momentumSeries?: MomentumPoint[];
}

interface CompareRowProps {
  label: string;
  blueVal: string;
  redVal: string;
  blueNum: number;
  redNum: number;
  blueSub?: string;
  redSub?: string;
  prominent?: boolean;
}

const CompareBarRow: React.FC<CompareRowProps> = ({
  label,
  blueVal,
  redVal,
  blueNum,
  redNum,
  blueSub,
  redSub,
  prominent = false,
}) => {
  const total = Math.max(0.0001, blueNum + redNum);
  const blueShare = blueNum === 0 && redNum === 0 ? 50 : Math.max(4, Math.min(96, (blueNum / total) * 100));
  const redShare = 100 - blueShare;

  return (
    <div className={prominent ? 'space-y-1.5' : 'space-y-1'} data-testid={`stat-row-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
          <span className={prominent ? 'text-sm font-semibold text-[#60A5FA]' : 'text-xs font-medium text-[#E2E8F0]'}>
            {blueVal}
          </span>
          {blueSub && <span className="text-[10px] text-[#64748B]">{blueSub}</span>}
        </div>
        <span className={prominent ? 'text-[11px] font-medium text-[#CBD5E1] text-center' : 'text-[11px] text-[#7C8DA4] text-center'}>
          {label}
        </span>
        <div className="flex items-baseline gap-1.5 font-mono tabular-nums justify-end">
          {redSub && <span className="text-[10px] text-[#64748B]">{redSub}</span>}
          <span className={prominent ? 'text-sm font-semibold text-[#F87171]' : 'text-xs font-medium text-[#E2E8F0]'}>
            {redVal}
          </span>
        </div>
      </div>
      <div className={`flex w-full overflow-hidden rounded-full bg-[#151E2A] ${prominent ? 'h-2' : 'h-1.5'}`}>
        <div
          className="h-full bg-[#3B82F6] transition-all duration-300"
          style={{ width: `${blueShare}%` }}
        />
        <div
          className="h-full bg-[#EF4444] transition-all duration-300"
          style={{ width: `${redShare}%` }}
        />
      </div>
    </div>
  );
};

export const LiveStatsPanel: React.FC<LiveStatsPanelProps> = ({
  blueLabel,
  redLabel,
  blueStats,
  redStats,
  blueScore,
  redScore,
  momentumSeries,
}) => {
  const { t } = useI18n();

  const bPoss = Math.max(0, Math.min(100, blueStats.possessionPct));
  const rPoss = Math.max(0, Math.min(100, redStats.possessionPct));
  const possSum = bPoss + rPoss;
  const bPossDisplay = possSum > 0.5 ? (bPoss / possSum) * 100 : 50;
  const rPossDisplay = 100 - bPossDisplay;

  const bPassAcc = blueStats.passesAttempted > 0
    ? (blueStats.passesCompleted / blueStats.passesAttempted) * 100
    : 0;
  const rPassAcc = redStats.passesAttempted > 0
    ? (redStats.passesCompleted / redStats.passesAttempted) * 100
    : 0;

  const bXg = blueStats.xGApprox ?? 0;
  const rXg = redStats.xGApprox ?? 0;

  const bShotAcc = blueStats.shots > 0 ? Math.round((blueStats.shotsOnTarget / blueStats.shots) * 100) : 0;
  const rShotAcc = redStats.shots > 0 ? Math.round((redStats.shotsOnTarget / redStats.shots) * 100) : 0;

  const bXgDiff = blueScore - bXg;
  const rXgDiff = redScore - rXg;
  const fmtDiff = (d: number) => `${d >= 0 ? '+' : ''}${d.toFixed(2)}`;

  return (
    <div
      data-testid="live-match-stats-panel"
      className="flex flex-col gap-3.5"
    >
      {/* Primary Team Header */}
      <div className="flex items-center justify-between border-b border-[#1A2431] pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="h-2 w-2 rounded-full bg-[#3B82F6] shrink-0" />
          <span className="truncate text-xs font-semibold text-[#60A5FA]">{blueLabel}</span>
        </div>
        <span className="text-[11px] font-medium text-[#64748B]">{t('match_stats')}</span>
        <div className="flex items-center gap-1.5 min-w-0 justify-end">
          <span className="truncate text-xs font-semibold text-[#F87171]">{redLabel}</span>
          <span className="h-2 w-2 rounded-full bg-[#EF4444] shrink-0" />
        </div>
      </div>

      {/* Hero Possession Bar */}
      <div className="space-y-1.5" data-testid="stat-possession">
        <div className="flex items-end justify-between font-mono tabular-nums">
          <span className="text-xl font-semibold leading-none text-[#60A5FA]">
            {bPossDisplay.toFixed(0)}%
          </span>
          <span className="text-[11px] font-sans font-medium text-[#94A3B8] pb-0.5">
            {t('possession')}
          </span>
          <span className="text-xl font-semibold leading-none text-[#F87171]">
            {rPossDisplay.toFixed(0)}%
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#151E2A]">
          <div
            className="h-full bg-gradient-to-r from-[#2563EB] to-[#60A5FA] transition-all duration-300"
            style={{ width: `${bPossDisplay}%` }}
          />
          <div className="w-[2px] shrink-0 bg-[#0B1017]" />
          <div
            className="h-full bg-gradient-to-r from-[#F87171] to-[#DC2626] transition-all duration-300"
            style={{ width: `${rPossDisplay}%` }}
          />
        </div>
      </div>

      {/* Core Broadcast Comparison Metrics */}
      <div className="space-y-3 border-t border-[#1A2431] pt-3">
        <CompareBarRow
          label={t('shots_on_target')}
          blueVal={`${blueStats.shotsOnTarget}`}
          redVal={`${redStats.shotsOnTarget}`}
          blueSub={`/ ${blueStats.shots} (${bShotAcc}%)`}
          redSub={`(${rShotAcc}%) / ${redStats.shots}`}
          blueNum={blueStats.shotsOnTarget}
          redNum={redStats.shotsOnTarget}
          prominent
        />
        <CompareBarRow
          label={t('expected_goals')}
          blueVal={bXg.toFixed(2)}
          redVal={rXg.toFixed(2)}
          blueSub={`(${fmtDiff(bXgDiff)})`}
          redSub={`(${fmtDiff(rXgDiff)})`}
          blueNum={bXg}
          redNum={rXg}
          prominent
        />
        <CompareBarRow
          label={t('pass_accuracy')}
          blueVal={`${bPassAcc.toFixed(0)}%`}
          redVal={`${rPassAcc.toFixed(0)}%`}
          blueSub={`${blueStats.passesCompleted}/${blueStats.passesAttempted}`}
          redSub={`${redStats.passesCompleted}/${redStats.passesAttempted}`}
          blueNum={bPassAcc}
          redNum={rPassAcc}
          prominent
        />
      </div>

      {/* Secondary Match Breakdown */}
      <div className="divide-y divide-[#151E2A] border-t border-[#1A2431] pt-1 text-xs font-mono tabular-nums">
        {[
          { label: t('long_shots'), b: String(blueStats.longShots ?? 0), r: String(redStats.longShots ?? 0) },
          { label: t('saves'), b: String(blueStats.saves), r: String(redStats.saves) },
          { label: t('gk_catch_parry'), b: `${blueStats.gkCatches ?? 0} / ${blueStats.gkParries ?? 0}`, r: `${redStats.gkCatches ?? 0} / ${redStats.gkParries ?? 0}` },
          { label: t('interceptions'), b: String(blueStats.passInterceptions), r: String(redStats.passInterceptions) },
          { label: t('cross_through'), b: `${blueStats.crossesAttempted ?? 0} / ${blueStats.throughBallsAttempted ?? 0}`, r: `${redStats.crossesAttempted ?? 0} / ${redStats.throughBallsAttempted ?? 0}` },
          { label: t('set_pieces'), b: `${blueStats.throwIns ?? 0} / ${blueStats.corners ?? 0} / ${blueStats.goalKicks ?? 0}`, r: `${redStats.throwIns ?? 0} / ${redStats.corners ?? 0} / ${redStats.goalKicks ?? 0}` },
          { label: t('fouls_offside'), b: `${blueStats.fouls ?? 0} / ${blueStats.offsides ?? 0}`, r: `${redStats.fouls ?? 0} / ${redStats.offsides ?? 0}` },
          { label: t('fk_pen_var'), b: `${blueStats.freeKicks ?? 0} / ${blueStats.penalties ?? 0} / ${blueStats.varChecks ?? 0}`, r: `${redStats.freeKicks ?? 0} / ${redStats.penalties ?? 0} / ${redStats.varChecks ?? 0}` },
          {
            label: t('cards_yc_rc'),
            b: `${blueStats.yellowCards ?? 0} / ${blueStats.redCards ?? 0}`,
            r: `${redStats.yellowCards ?? 0} / ${redStats.redCards ?? 0}`,
          },
          { label: t('subs_used'), b: String(blueStats.substitutions ?? 0), r: String(redStats.substitutions ?? 0) },
          { label: t('gk_sweeps'), b: String(blueStats.gkSweeps ?? 0), r: String(redStats.gkSweeps ?? 0) },
          { label: t('avg_width'), b: `${blueStats.avgFormationWidth.toFixed(1)}m`, r: `${redStats.avgFormationWidth.toFixed(1)}m` },
          { label: t('avg_spacing'), b: `${blueStats.avgPlayerSeparation.toFixed(1)}m`, r: `${redStats.avgPlayerSeparation.toFixed(1)}m` },
        ].map((row) => (
          <div key={row.label} className="grid grid-cols-3 items-center py-1.5">
            <span className="text-left text-[#E2E8F0]">{row.b}</span>
            <span className="text-center font-sans text-[11px] text-[#7C8DA4] whitespace-nowrap">{row.label}</span>
            <span className="text-right text-[#E2E8F0]">{row.r}</span>
          </div>
        ))}
      </div>

      {/* Embedded Momentum & xG Sparkline */}
      <div className="pt-1">
        <MomentumChart
          series={momentumSeries}
          blueXg={bXg}
          redXg={rXg}
          title={t('momentum_title')}
          compact
        />
      </div>
    </div>
  );
};
