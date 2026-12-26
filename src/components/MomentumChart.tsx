import React, { useMemo } from 'react';
import type { MomentumPoint } from '../sim/types';
import { useI18n } from '../utils/i18n';

interface MomentumChartProps {
  series?: MomentumPoint[];
  blueXg: number;
  redXg: number;
  title?: string;
  compact?: boolean;
}

export const MomentumChart: React.FC<MomentumChartProps> = ({
  series = [],
  blueXg,
  redXg,
  title = 'Momentum & xG Timeline',
  compact = false,
}) => {
  const { t } = useI18n();
  const emptyLabel = t('insp_gathering');
  const width = 560;
  const height = compact ? 86 : 112;
  const padX = 28;
  const padY = compact ? 11 : 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const midY = padY + innerH / 2;

  const { maxXg, bluePath, redPath, goalMarkers } = useMemo(() => {
    const maxVal = Math.max(
      0.8,
      blueXg,
      redXg,
      ...series.map((pt) => Math.max(pt.blueXg, pt.redXg)),
    );
    const n = series.length;
    if (n === 0) {
      return {
        maxXg: maxVal,
        bluePath: '',
        redPath: '',
        goalMarkers: [] as Array<{ x: number; team: 'blue' | 'red'; key: string }>,
      };
    }
    const toX = (i: number) => (n === 1 ? padX + innerW : padX + (i / (n - 1)) * innerW);
    const toXgY = (val: number) => padY + innerH - (val / maxVal) * (innerH * 0.88);

    const bPts = series.map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toXgY(pt.blueXg).toFixed(1)}`).join(' ');
    const rPts = series.map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toXgY(pt.redXg).toFixed(1)}`).join(' ');

    const goals: Array<{ x: number; team: 'blue' | 'red'; key: string }> = [];
    for (let i = 0; i < n; i++) {
      const prevB = i > 0 ? series[i - 1].blueScore : 0;
      const prevR = i > 0 ? series[i - 1].redScore : 0;
      if (series[i].blueScore > prevB) {
        goals.push({ x: toX(i), team: 'blue', key: `b-${i}` });
      }
      if (series[i].redScore > prevR) {
        goals.push({ x: toX(i), team: 'red', key: `r-${i}` });
      }
    }
    return { maxXg: maxVal, bluePath: bPts, redPath: rPts, goalMarkers: goals };
  }, [series, blueXg, redXg, innerW, innerH]);

  const barStep = series.length > 0 ? innerW / Math.max(1, series.length) : innerW;
  const barW = Math.max(2.5, Math.min(9, barStep * 0.72));

  return (
    <div
      data-testid="momentum-xg-chart"
      className={compact ? 'space-y-1.5 border-t border-[#1A2431] pt-2.5' : 'rounded-lg border border-[#1B2635] bg-[#0D131B] p-3.5'}
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
        <span className={compact ? 'text-[11px] font-medium text-[#CBD5E1]' : 'font-semibold text-[#F0F6FC]'}>{title}</span>
        <div className="flex items-center gap-2.5 font-mono text-[10px] tabular-nums">
          <span className="inline-flex items-center gap-1 text-[#60A5FA]">
            <span className="h-2 w-2 rounded-xs bg-[#3B82F6]" />
            {blueXg.toFixed(2)}
          </span>
          <span className="inline-flex items-center gap-1 text-[#F87171]">
            <span className="h-2 w-2 rounded-xs bg-[#EF4444]" />
            {redXg.toFixed(2)}
          </span>
        </div>
      </div>
      <div className="overflow-hidden rounded-md border border-[#1B2635] bg-[#080C11]">
        <svg viewBox={`0 0 ${width} ${height}`} className={`block w-full ${compact ? 'h-[82px]' : 'h-[112px]'}`} preserveAspectRatio="none">
          {/* Baseline grid */}
          <line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke="#243040" strokeWidth="1" strokeDasharray="3 3" />
          <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#16202C" strokeWidth="1" />
          <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#16202C" strokeWidth="1" />

          {/* Axis labels */}
          <text x={4} y={padY + 6} fill="#60A5FA" fontSize="8" fontFamily="monospace">BLU</text>
          <text x={4} y={height - padY} fill="#F87171" fontSize="8" fontFamily="monospace">RED</text>
          <text x={width - padX + 4} y={padY + 6} fill="#94A3B8" fontSize="8" fontFamily="monospace">{maxXg.toFixed(1)}</text>
          <text x={width - padX + 4} y={height - padY} fill="#64748B" fontSize="8" fontFamily="monospace">0.0</text>

          {/* Momentum bars */}
          {series.map((pt, i) => {
            const x = series.length === 1 ? padX + innerW - barW : padX + (i / (series.length - 1)) * innerW - barW / 2;
            const norm = Math.max(-1, Math.min(1, pt.momentum / 100));
            const h = Math.abs(norm) * (innerH * 0.44);
            const y = norm >= 0 ? midY - h : midY;
            const fill = norm >= 0 ? 'rgba(59,130,246,0.45)' : 'rgba(239,68,68,0.45)';
            return <rect key={i} x={x} y={y} width={barW} height={Math.max(1.5, h)} fill={fill} rx={1} />;
          })}

          {/* Cumulative xG curves */}
          {bluePath && <path d={bluePath} fill="none" stroke="#60A5FA" strokeWidth="1.9" />}
          {redPath && <path d={redPath} fill="none" stroke="#F87171" strokeWidth="1.9" />}

          {/* Goal markers */}
          {goalMarkers.map((g) => (
            <g key={g.key}>
              <line x1={g.x} y1={padY} x2={g.x} y2={height - padY} stroke={g.team === 'blue' ? '#93C5FD' : '#FCA5A5'} strokeWidth="1" strokeDasharray="2 2" />
              <circle cx={g.x} cy={g.team === 'blue' ? padY + 4 : height - padY - 4} r={3.8} fill={g.team === 'blue' ? '#3B82F6' : '#EF4444'} stroke="#F8FAFC" strokeWidth="1.3" />
            </g>
          ))}

          {series.length === 0 && (
            <text x={width / 2} y={midY + 3} textAnchor="middle" fill="#64748B" fontSize="10" fontFamily="sans-serif">
              {emptyLabel}
            </text>
          )}
        </svg>
      </div>
    </div>
  );
};
