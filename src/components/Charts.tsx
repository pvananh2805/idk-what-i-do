import React from 'react';
import { useI18n } from '../utils/i18n';

interface SeriesPoint {
  x: number;
  y: number;
}

interface MetricLineChartProps {
  title: string;
  unit?: string;
  color: string;
  points: SeriesPoint[];
  emptyText?: string;
  height?: number;
  precision?: number;
}

export const MetricLineChart: React.FC<MetricLineChartProps> = ({
  title,
  unit = '',
  color,
  points,
  emptyText,
  height = 148,
  precision = 2,
}) => {
  const { lang } = useI18n();
  const resolvedEmpty = emptyText ?? (lang === 'vi' ? 'Chưa có dữ liệu ghi nhận' : 'No recorded points yet');
  const width = 420;
  const padL = 44;
  const padR = 14;
  const padT = 12;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  if (points.length === 0) {
    return (
      <div className="flex flex-col justify-between rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-[#94A3B8]">{title}</span>
          <span className="font-mono text-xs tabular-nums text-[#64748B]">—</span>
        </div>
        <div
          style={{ height }}
          className="flex items-center justify-center text-xs text-[#64748B]"
        >
          {resolvedEmpty}
        </div>
      </div>
    );
  }

  let minX = points[0].x;
  let maxX = points[points.length - 1].x;
  if (maxX === minX) maxX = minX + 1;

  let minY = Math.min(...points.map((p) => p.y));
  let maxY = Math.max(...points.map((p) => p.y));
  if (Math.abs(maxY - minY) < 1e-6) {
    minY -= 0.5;
    maxY += 0.5;
  } else {
    const pad = (maxY - minY) * 0.12;
    minY -= pad;
    maxY += pad;
  }

  const sx = (x: number) => padL + ((x - minX) / (maxX - minX)) * plotW;
  const sy = (y: number) => padT + plotH - ((y - minY) / (maxY - minY)) * plotH;

  const polyline = points.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  const area = `${sx(points[0].x).toFixed(1)},${(padT + plotH).toFixed(1)} ${polyline} ${sx(last.x).toFixed(1)},${(padT + plotH).toFixed(1)}`;
  const midY = (minY + maxY) / 2;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-[#94A3B8]">{title}</span>
        <span className="font-mono text-sm font-semibold tabular-nums text-[#E6EDF3]">
          {last.y.toFixed(precision)}
          {unit ? <span className="ml-1 text-[11px] font-normal text-[#64748B]">{unit}</span> : null}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible"
        style={{ height }}
        role="img"
        aria-label={title}
      >
        {[minY, midY, maxY].map((yv, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              y1={sy(yv)}
              x2={width - padR}
              y2={sy(yv)}
              stroke="#1E2937"
              strokeWidth="1"
            />
            <text
              x={padL - 6}
              y={sy(yv) + 3}
              textAnchor="end"
              fill="#64748B"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
            >
              {yv.toFixed(Math.abs(yv) >= 100 ? 0 : precision === 0 ? 0 : 1)}
            </text>
          </g>
        ))}

        <polygon points={area} fill={color} fillOpacity="0.10" />
        <polyline
          points={polyline}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx={sx(last.x)} cy={sy(last.y)} r="3.2" fill={color} />

        <text
          x={padL}
          y={height - 4}
          fill="#64748B"
          fontSize="10"
          fontFamily="ui-monospace, monospace"
        >
          {minX}
        </text>
        <text
          x={width - padR}
          y={height - 4}
          textAnchor="end"
          fill="#64748B"
          fontSize="10"
          fontFamily="ui-monospace, monospace"
        >
          {maxX}
        </text>
      </svg>
    </div>
  );
};
