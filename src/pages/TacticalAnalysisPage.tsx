import React, { useEffect, useMemo, useState } from 'react';
import { Crosshair, RefreshCw, Shield, Target } from 'lucide-react';
import type { ReplaySummary } from '../../server/store';
import { MomentumChart } from '../components/MomentumChart';
import { computeMatchAnalytics } from '../sim/analysis';
import type { TeamSide } from '../sim/types';
import { api, formatClock, type AnalysisData, type LiveMatchSnapshot } from '../utils/api';
import { useI18n } from '../utils/i18n';

interface TacticalAnalysisPageProps {
  replays: ReplaySummary[];
  initialSourceId?: string | null;
  liveSnapshot?: LiveMatchSnapshot | null;
}

type HeatmapMode =
  | 'team_blue'
  | 'team_red'
  | 'ball'
  | 'player'
  | 'attacking'
  | 'defending'
  | 'goalkeeper';

const GRID_X = 22;
const GRID_Y = 14;

export const TacticalAnalysisPage: React.FC<TacticalAnalysisPageProps> = ({
  replays,
  initialSourceId,
  liveSnapshot,
}) => {
  const { t, lang } = useI18n();
  const [source, setSource] = useState<string>(initialSourceId ?? 'live');
  const [data, setData] = useState<AnalysisData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>('team_blue');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>('');
  const [passTeamFilter, setPassTeamFilter] = useState<'all' | TeamSide>('all');
  const [shotTeamFilter, setShotTeamFilter] = useState<'all' | TeamSide>('all');
  const [shotKindFilter, setShotKindFilter] = useState<'all' | 'goal' | 'long'>('all');
  const [playerTeamFilter, setPlayerTeamFilter] = useState<'all' | TeamSide>('all');
  const [logTeamFilter, setLogTeamFilter] = useState<'all' | TeamSide>('all');
  const [logActionFilter, setLogActionFilter] = useState<string>('all');

  useEffect(() => {
    if (initialSourceId) setSource(initialSourceId);
  }, [initialSourceId]);

  const loadData = async (src: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = src === 'live' ? await api.getLiveAnalysis() : await api.getReplayAnalysis(src);
      setData(res);
      if (res.frames.length > 0) {
        const firstPlayer = res.frames[0].players[0]?.id ?? '';
        setSelectedPlayerId((prev) =>
          prev && res.frames[0].players.some((p) => p.id === prev) ? prev : firstPlayer,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(source);
  }, [source]);

  const allPlayersInFrames = useMemo(() => {
    if (!data || data.frames.length === 0) return [];
    return data.frames[0].players.map((p) => ({
      id: p.id,
      team: p.team,
      jerseyNumber: p.jerseyNumber,
      role: p.role,
      group: p.group,
    }));
  }, [data]);

  // Real position density grid computed from sampled frames
  const heatmapGrid = useMemo(() => {
    const grid = Array.from({ length: GRID_Y }, () => new Float32Array(GRID_X));
    if (!data || data.frames.length === 0) return { grid, max: 1, samples: 0 };

    const hw = data.pitch.halfWidth;
    const hh = data.pitch.halfHeight;
    let samples = 0;

    const addPoint = (x: number, y: number) => {
      const gx = Math.min(GRID_X - 1, Math.max(0, Math.floor(((x + hw) / (2 * hw)) * GRID_X)));
      const gy = Math.min(GRID_Y - 1, Math.max(0, Math.floor(((y + hh) / (2 * hh)) * GRID_Y)));
      grid[gy][gx] += 1;
      samples++;
    };

    for (const f of data.frames) {
      if (heatmapMode === 'ball') {
        addPoint(f.ball.x, f.ball.y);
      } else if (heatmapMode === 'player') {
        const pl = f.players.find((p) => p.id === selectedPlayerId);
        if (pl) addPoint(pl.x, pl.y);
      } else {
        for (const p of f.players) {
          if (heatmapMode === 'team_blue' && p.team === 'blue') addPoint(p.x, p.y);
          else if (heatmapMode === 'team_red' && p.team === 'red') addPoint(p.x, p.y);
          else if (heatmapMode === 'goalkeeper' && p.group === 'GK') addPoint(p.x, p.y);
          else if (heatmapMode === 'attacking' && (f.phases[p.team] === 'ATTACKING' || f.phases[p.team] === 'ATTACKING_TRANSITION')) {
            addPoint(p.x, p.y);
          } else if (heatmapMode === 'defending' && (f.phases[p.team] === 'DEFENDING' || f.phases[p.team] === 'DEFENDING_TRANSITION')) {
            addPoint(p.x, p.y);
          }
        }
      }
    }

    let max = 1;
    for (let y = 0; y < GRID_Y; y++) {
      for (let x = 0; x < GRID_X; x++) {
        if (grid[y][x] > max) max = grid[y][x];
      }
    }
    return { grid, max, samples };
  }, [data, heatmapMode, selectedPlayerId]);

  // Average player positions for formation & passing network nodes
  const avgPositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; n: number; team: TeamSide; jersey: number; role: string }>();
    if (!data) return map;
    for (const f of data.frames) {
      for (const p of f.players) {
        const prev = map.get(p.id);
        if (prev) {
          prev.x += p.x;
          prev.y += p.y;
          prev.n += 1;
        } else {
          map.set(p.id, { x: p.x, y: p.y, n: 1, team: p.team, jersey: p.jerseyNumber, role: p.role });
        }
      }
    }
    for (const v of map.values()) {
      v.x /= Math.max(1, v.n);
      v.y /= Math.max(1, v.n);
    }
    return map;
  }, [data]);

  // Passing network links aggregated from real passRecords
  const passEdges = useMemo(() => {
    if (!data) return [];
    const records = data.passRecords.filter((p) => passTeamFilter === 'all' || p.team === passTeamFilter);
    const agg = new Map<string, { fromId: string; toId: string; team: TeamSide; count: number; completed: number; intercepted: number; progressive: number }>();
    for (const r of records) {
      const key = `${r.fromId}->${r.toId}`;
      const prev = agg.get(key);
      if (prev) {
        prev.count++;
        if (r.outcome === 'completed') prev.completed++;
        if (r.outcome === 'intercepted') prev.intercepted++;
        if (r.progressive) prev.progressive++;
      } else {
        agg.set(key, {
          fromId: r.fromId,
          toId: r.toId,
          team: r.team,
          count: 1,
          completed: r.outcome === 'completed' ? 1 : 0,
          intercepted: r.outcome === 'intercepted' ? 1 : 0,
          progressive: r.progressive ? 1 : 0,
        });
      }
    }
    return Array.from(agg.values());
  }, [data, passTeamFilter]);

  const filteredLogs = useMemo(() => {
    if (!data) return [];
    return data.decisionLogs
      .filter((l) => (logTeamFilter === 'all' || l.team === logTeamFilter))
      .filter((l) => (logActionFilter === 'all' || l.action === logActionFilter))
      .slice()
      .reverse();
  }, [data, logTeamFilter, logActionFilter]);

  const pitchSvgW = 660;
  const pitchSvgH = 400;
  const pad = 18;
  const mapX = (x: number) => {
    if (!data) return pitchSvgW / 2;
    return pad + ((x + data.pitch.halfWidth) / (2 * data.pitch.halfWidth)) * (pitchSvgW - pad * 2);
  };
  const mapY = (y: number) => {
    if (!data) return pitchSvgH / 2;
    return pad + ((y + data.pitch.halfHeight) / (2 * data.pitch.halfHeight)) * (pitchSvgH - pad * 2);
  };

  const renderPitchLines = () => (
    <g stroke="#334155" strokeWidth={1.2} fill="none">
      <rect x={pad} y={pad} width={pitchSvgW - pad * 2} height={pitchSvgH - pad * 2} />
      <line x1={pitchSvgW / 2} y1={pad} x2={pitchSvgW / 2} y2={pitchSvgH - pad} />
      <circle cx={pitchSvgW / 2} cy={pitchSvgH / 2} r={42} />
      <rect x={pad} y={pitchSvgH / 2 - 78} width={88} height={156} />
      <rect x={pitchSvgW - pad - 88} y={pitchSvgH / 2 - 78} width={88} height={156} />
    </g>
  );

  const analytics = useMemo(() => {
    if (!data) return null;
    return computeMatchAnalytics({
      pitch: data.pitch,
      frames: data.frames,
      passRecords: data.passRecords,
      shotRecords: data.shotRecords,
      decisionLogs: data.decisionLogs,
      events: data.events,
      stats: data.stats,
      players: data.players,
    });
  }, [data]);

  const filteredShots = useMemo(() => {
    if (!analytics) return [];
    return analytics.shots
      .filter((s) => shotTeamFilter === 'all' || s.team === shotTeamFilter)
      .filter((s) => (shotKindFilter === 'all' ? true : shotKindFilter === 'goal' ? s.outcome === 'goal' : s.isLongShot));
  }, [analytics, shotTeamFilter, shotKindFilter]);

  const playerStatsRows = useMemo(() => {
    if (!analytics) return [];
    return analytics.playerRows.filter((p) => playerTeamFilter === 'all' || p.team === playerTeamFilter);
  }, [analytics, playerTeamFilter]);

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between border-b border-[#1E2937] pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F0F6FC]">{t('analysis_title')}</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">{t('analysis_desc')}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Analysis data source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-md border border-[#243040] bg-[#0B1017] px-3 py-1.5 text-xs text-[#E6EDF3]"
          >
            <option value="live">{t('analysis_live_source')}</option>
            {replays.map((r) => (
              <option key={r.id} value={r.id}>
                Replay: {r.id} ({r.mode} {r.finalScore.blue}–{r.finalScore.red})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadData(source)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3 py-1.5 text-xs text-[#E6EDF3] hover:border-[#38BDF8] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('refresh')}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[#7F1D1D] bg-[#1F1214] px-4 py-2 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Summary Bar */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-6 font-mono tabular-nums">
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-3.5">
              <div className="text-[11px] font-sans text-[#7C8DA4]">{lang === 'vi' ? 'Tỉ số' : 'Score'}</div>
              <div className="text-lg font-semibold text-[#F0F6FC]">{data.finalScore.blue} – {data.finalScore.red}</div>
            </div>
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-3.5">
              <div className="text-[11px] font-sans text-[#7C8DA4]">{lang === 'vi' ? 'Số khung mẫu' : 'Sampled frames'}</div>
              <div className="text-lg font-semibold text-[#F0F6FC]">{data.frames.length}</div>
            </div>
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-3.5">
              <div className="text-[11px] font-sans text-[#7C8DA4]">{lang === 'vi' ? 'Đường chuyền ghi nhận' : 'Recorded passes'}</div>
              <div className="text-lg font-semibold text-[#F0F6FC]">{data.passRecords.length}</div>
            </div>
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-3.5">
              <div className="text-[11px] font-sans text-[#7C8DA4]">{lang === 'vi' ? 'Độ rộng / Cự ly Blue' : 'Blue width / sep'}</div>
              <div className="text-sm font-semibold text-[#60A5FA] mt-1">
                {data.stats.blue.avgFormationWidth.toFixed(1)}m / {data.stats.blue.avgPlayerSeparation.toFixed(1)}m
              </div>
            </div>
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-3.5">
              <div className="text-[11px] font-sans text-[#7C8DA4]">{lang === 'vi' ? 'Độ rộng / Cự ly Red' : 'Red width / sep'}</div>
              <div className="text-sm font-semibold text-[#F87171] mt-1">
                {data.stats.red.avgFormationWidth.toFixed(1)}m / {data.stats.red.avgPlayerSeparation.toFixed(1)}m
              </div>
            </div>
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-3.5">
              <div className="text-[11px] font-sans text-[#7C8DA4]">{lang === 'vi' ? 'Nhật ký AI' : 'Decision logs'}</div>
              <div className="text-lg font-semibold text-[#F0F6FC]">{data.decisionLogs.length}</div>
            </div>
          </div>

          <MomentumChart
            series={
              source === 'live' && liveSnapshot?.momentumSeries?.length
                ? liveSnapshot.momentumSeries
                : (data.momentumSeries ?? [])
            }
            blueXg={
              source === 'live' && liveSnapshot
                ? (liveSnapshot.stats.blue.xGApprox ?? data.stats.blue.xGApprox ?? 0)
                : (data.stats.blue.xGApprox ?? 0)
            }
            redXg={
              source === 'live' && liveSnapshot
                ? (liveSnapshot.stats.red.xGApprox ?? data.stats.red.xGApprox ?? 0)
                : (data.stats.red.xGApprox ?? 0)
            }
            title={t('momentum_title')}
          />

          {/* Shot Map & Territory / Tactical Phase Breakdown */}
          {analytics && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              {/* Shot Map & xG Quality */}
              <div className="xl:col-span-7 rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3" data-testid="shot-map-panel">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Crosshair className="h-4 w-4 text-[#FACC15]" />
                      <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('shot_map_title')}</h2>
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      {lang === 'vi'
                        ? 'Vàng: Bàn thắng · Xanh ngọc: GK cản phá · Xám: Ra ngoài · Nét đứt: Sút xa / xoáy'
                        : 'Gold: Goal · Cyan: GK Saved · Slate: Off Target · Dashed: Long / Curved shot'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Shot map team filter"
                      value={shotTeamFilter}
                      onChange={(e) => setShotTeamFilter(e.target.value as 'all' | TeamSide)}
                      className="rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1 text-xs text-[#E6EDF3]"
                    >
                      <option value="all">{lang === 'vi' ? 'Cả hai đội' : 'Both teams'}</option>
                      <option value="blue">Blue</option>
                      <option value="red">Red</option>
                    </select>
                    <select
                      aria-label="Shot map kind filter"
                      value={shotKindFilter}
                      onChange={(e) => setShotKindFilter(e.target.value as 'all' | 'goal' | 'long')}
                      className="rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1 text-xs text-[#E6EDF3]"
                    >
                      <option value="all">{lang === 'vi' ? 'Mọi cú sút' : 'All shots'}</option>
                      <option value="goal">{lang === 'vi' ? 'Bàn thắng' : 'Goals only'}</option>
                      <option value="long">{lang === 'vi' ? 'Sút xa' : 'Long shots'}</option>
                    </select>
                  </div>
                </div>

                <svg viewBox={`0 0 ${pitchSvgW} ${pitchSvgH}`} className="w-full rounded border border-[#1E2937] bg-[#0D1A14]">
                  {renderPitchLines()}
                  {filteredShots.map((s) => {
                    const sx = mapX(s.x);
                    const sy = mapY(s.y);
                    const tx = mapX(s.targetX);
                    const ty = mapY(s.targetY);
                    const color =
                      s.outcome === 'goal'
                        ? '#FACC15'
                        : s.outcome === 'saved'
                          ? '#38BDF8'
                          : s.outcome === 'disallowed'
                            ? '#FB923C'
                            : s.team === 'blue'
                              ? '#60A5FA'
                              : '#F87171';
                    const r = Math.max(4, Math.min(13, 3.5 + s.xG * 13));
                    return (
                      <g key={s.id}>
                        <line
                          x1={sx}
                          y1={sy}
                          x2={tx}
                          y2={ty}
                          stroke={color}
                          strokeOpacity={s.outcome === 'goal' ? 0.85 : 0.36}
                          strokeWidth={s.outcome === 'goal' ? 2.1 : 1.1}
                          strokeDasharray={s.isLongShot || s.curved ? '4 3' : undefined}
                        />
                        <circle
                          cx={sx}
                          cy={sy}
                          r={r}
                          fill={color}
                          fillOpacity={s.outcome === 'goal' ? 0.92 : 0.42}
                          stroke={s.team === 'blue' ? '#93C5FD' : '#FCA5A5'}
                          strokeWidth={s.outcome === 'goal' ? 2 : 1.1}
                        >
                          <title>{`${s.team.toUpperCase()} #${s.shooterJersey} (${s.shooterRole}) · xG ${s.xG.toFixed(2)} · ${s.outcome.toUpperCase()}${s.isLongShot ? ' · LONG' : ''}`}</title>
                        </circle>
                      </g>
                    );
                  })}
                </svg>

                <div className="grid grid-cols-2 gap-3 text-[11px] font-mono tabular-nums">
                  {(['blue', 'red'] as TeamSide[]).map((side) => {
                    const sm = analytics.shotSummary[side];
                    return (
                      <div key={side} className="rounded border border-[#1E2937] bg-[#0B1017] p-2.5 space-y-1">
                        <div className={`font-sans text-xs font-semibold ${side === 'blue' ? 'text-[#60A5FA]' : 'text-[#F87171]'}`}>
                          {side === 'blue' ? 'Blue' : 'Red'} · {sm.total} {lang === 'vi' ? 'sút' : 'shots'} ({sm.totalXg.toFixed(2)} xG)
                        </div>
                        <div className="text-[#94A3B8]">
                          {lang === 'vi' ? 'Bàn' : 'Goals'}: <span className="text-[#FACC15]">{sm.goals}</span> ·{' '}
                          {lang === 'vi' ? 'Cản' : 'Saved'}: <span className="text-[#38BDF8]">{sm.saved}</span> ·{' '}
                          {lang === 'vi' ? 'Sút xa' : 'Long'}: <span className="text-[#E6EDF3]">{sm.longShots}</span>
                        </div>
                        <div className="text-[#64748B]">
                          Avg xG: {sm.avgXg.toFixed(2)} · Big chances: {sm.bigChances} · Curved: {sm.curvedShots}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Territory Control & Tactical Phase Breakdown */}
              <div className="xl:col-span-5 rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-4" data-testid="territory-phase-panel">
                <div className="flex items-center gap-1.5">
                  <Target className="h-4 w-4 text-[#38BDF8]" />
                  <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('territory_title')}</h2>
                </div>

                {/* Pitch Thirds Control */}
                <div className="space-y-2 rounded-md border border-[#1E2937] bg-[#0B1017] p-3">
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                    <span>{lang === 'vi' ? '1/3 Sân Blue' : 'Blue Def Third'}</span>
                    <span>{lang === 'vi' ? 'Giữa sân' : 'Midfield'}</span>
                    <span>{lang === 'vi' ? '1/3 Sân Red' : 'Red Def Third'}</span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded font-mono text-[9px]">
                    <div
                      style={{ width: `${Math.max(4, analytics.territory.redFinalThirdPct)}%` }}
                      className="bg-[#DC2626]/85 transition-all"
                      title={`Red Final Third ${analytics.territory.redFinalThirdPct.toFixed(1)}%`}
                    />
                    <div
                      style={{ width: `${Math.max(4, analytics.territory.midfieldPct)}%` }}
                      className="bg-[#334155]"
                      title={`Midfield ${analytics.territory.midfieldPct.toFixed(1)}%`}
                    />
                    <div
                      style={{ width: `${Math.max(4, analytics.territory.blueFinalThirdPct)}%` }}
                      className="bg-[#2563EB]/85 transition-all"
                      title={`Blue Final Third ${analytics.territory.blueFinalThirdPct.toFixed(1)}%`}
                    />
                  </div>
                  <div className="flex justify-between font-mono text-[11px] tabular-nums text-[#CBD5E1]">
                    <span className="text-[#F87171]">{analytics.territory.redFinalThirdPct.toFixed(0)}%</span>
                    <span className="text-[#94A3B8]">{analytics.territory.midfieldPct.toFixed(0)}%</span>
                    <span className="text-[#60A5FA]">{analytics.territory.blueFinalThirdPct.toFixed(0)}%</span>
                  </div>
                  <div className="text-[11px] font-mono text-[#64748B]">
                    Field Tilt (Final 3rd): <span className="text-[#60A5FA]">Blue {analytics.territory.blueFieldTiltPct.toFixed(0)}%</span> vs{' '}
                    <span className="text-[#F87171]">Red {(100 - analytics.territory.blueFieldTiltPct).toFixed(0)}%</span>
                  </div>
                </div>

                {/* Tactical Phase Distribution */}
                <div className="space-y-3">
                  {(['blue', 'red'] as TeamSide[]).map((side) => {
                    const ph = analytics.phases[side];
                    const items = [
                      { label: lang === 'vi' ? 'Tấn công / Triển khai' : 'Attack / Build-up', pct: ph.attackingPct, cls: 'bg-[#22C55E]' },
                      { label: lang === 'vi' ? 'Chuyển trạng thái công' : 'Atk Transition', pct: ph.attackTransitionPct, cls: 'bg-[#38BDF8]' },
                      { label: lang === 'vi' ? 'Chuyển trạng thái thủ' : 'Def Transition', pct: ph.defendTransitionPct, cls: 'bg-[#F59E0B]' },
                      { label: lang === 'vi' ? 'Phòng ngự khối' : 'Defensive Block', pct: ph.defendingPct, cls: 'bg-[#EF4444]' },
                    ];
                    return (
                      <div key={side} className="rounded-md border border-[#1E2937] bg-[#0B1017] p-3 space-y-1.5">
                        <div className={`text-xs font-semibold ${side === 'blue' ? 'text-[#60A5FA]' : 'text-[#F87171]'}`}>
                          {side === 'blue' ? 'Blue' : 'Red'} · {lang === 'vi' ? 'Phân bổ pha chiến thuật' : 'Phase time split'}
                        </div>
                        {items.map((it) => (
                          <div key={it.label} className="space-y-0.5 text-[11px]">
                            <div className="flex justify-between text-[#94A3B8]">
                              <span>{it.label}</span>
                              <span className="font-mono tabular-nums text-[#E6EDF3]">{it.pct.toFixed(0)}%</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded bg-[#16202C]">
                              <div style={{ width: `${Math.min(100, it.pct)}%` }} className={`h-full ${it.cls}`} />
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Heatmaps & Passing Network Split */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* Heatmap Panel */}
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('analysis_heatmap')}</h2>
                  <p className="text-[11px] text-[#64748B] font-mono tabular-nums">{heatmapGrid.samples.toLocaleString()} {lang === 'vi' ? 'mẫu' : 'samples'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Heatmap layer"
                    value={heatmapMode}
                    onChange={(e) => setHeatmapMode(e.target.value as HeatmapMode)}
                    className="rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1 text-xs text-[#E6EDF3]"
                  >
                    <option value="team_blue">{lang === 'vi' ? 'Đội Blue' : 'Team Blue'}</option>
                    <option value="team_red">{lang === 'vi' ? 'Đội Red' : 'Team Red'}</option>
                    <option value="ball">{lang === 'vi' ? 'Quả bóng' : 'Ball'}</option>
                    <option value="player">{lang === 'vi' ? 'Từng cầu thủ' : 'Individual Player'}</option>
                    <option value="attacking">{lang === 'vi' ? 'Pha tấn công' : 'Attacking Phase'}</option>
                    <option value="defending">{lang === 'vi' ? 'Pha phòng ngự' : 'Defensive Phase'}</option>
                    <option value="goalkeeper">{lang === 'vi' ? 'Thủ môn (GK)' : 'Goalkeepers'}</option>
                  </select>
                  {heatmapMode === 'player' && (
                    <select
                      aria-label="Select player for heatmap"
                      value={selectedPlayerId}
                      onChange={(e) => setSelectedPlayerId(e.target.value)}
                      className="rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1 text-xs font-mono text-[#E6EDF3]"
                    >
                      {allPlayersInFrames.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.team.toUpperCase()} #{p.jerseyNumber} {p.role}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <svg viewBox={`0 0 ${pitchSvgW} ${pitchSvgH}`} className="w-full rounded border border-[#1E2937] bg-[#0D1A14]">
                {heatmapGrid.grid.map((row, gy) =>
                  Array.from(row).map((val, gx) => {
                    if (val <= 0) return null;
                    const intensity = Math.min(1, val / heatmapGrid.max);
                    const cellW = (pitchSvgW - pad * 2) / GRID_X;
                    const cellH = (pitchSvgH - pad * 2) / GRID_Y;
                    const color =
                      heatmapMode === 'team_red'
                        ? `rgba(239, 68, 68, ${0.12 + intensity * 0.78})`
                        : heatmapMode === 'ball'
                          ? `rgba(250, 204, 21, ${0.14 + intensity * 0.80})`
                          : `rgba(56, 189, 248, ${0.12 + intensity * 0.78})`;
                    return (
                      <rect
                        key={`${gx}-${gy}`}
                        x={pad + gx * cellW}
                        y={pad + gy * cellH}
                        width={cellW + 0.4}
                        height={cellH + 0.4}
                        fill={color}
                      />
                    );
                  }),
                )}
                {renderPitchLines()}
              </svg>
            </div>

            {/* Passing Network & Average Shape */}
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('analysis_pass_net')}</h2>
                  <p className="text-[11px] text-[#64748B]">{t('analysis_pass_legend')}</p>
                </div>
                <select
                  aria-label="Passing network team filter"
                  value={passTeamFilter}
                  onChange={(e) => setPassTeamFilter(e.target.value as 'all' | TeamSide)}
                  className="rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1 text-xs text-[#E6EDF3]"
                >
                  <option value="all">{t('both_teams')}</option>
                  <option value="blue">{t('blue_only')}</option>
                  <option value="red">{t('red_only')}</option>
                </select>
              </div>

              <svg viewBox={`0 0 ${pitchSvgW} ${pitchSvgH}`} className="w-full rounded border border-[#1E2937] bg-[#0D1A14]">
                <defs>
                  <marker id="arrow-green" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                    <path d="M0,0 L6,3 L0,6 Z" fill="#22C55E" />
                  </marker>
                  <marker id="arrow-amber" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                    <path d="M0,0 L6,3 L0,6 Z" fill="#F59E0B" />
                  </marker>
                  <marker id="arrow-cyan" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                    <path d="M0,0 L6,3 L0,6 Z" fill="#38BDF8" />
                  </marker>
                </defs>
                {renderPitchLines()}
                {passEdges.map((edge, i) => {
                  const from = avgPositions.get(edge.fromId);
                  const to = avgPositions.get(edge.toId);
                  if (!from || !to) return null;
                  const stroke =
                    edge.intercepted > edge.completed
                      ? '#F59E0B'
                      : edge.progressive > 0
                        ? '#38BDF8'
                        : '#22C55E';
                  const marker =
                    edge.intercepted > edge.completed
                      ? 'url(#arrow-amber)'
                      : edge.progressive > 0
                        ? 'url(#arrow-cyan)'
                        : 'url(#arrow-green)';
                  return (
                    <line
                      key={i}
                      x1={mapX(from.x)}
                      y1={mapY(from.y)}
                      x2={mapX(to.x)}
                      y2={mapY(to.y)}
                      stroke={stroke}
                      strokeOpacity={0.72}
                      strokeWidth={Math.min(5, 1 + edge.count * 0.7)}
                      markerEnd={marker}
                    />
                  );
                })}
                {Array.from(avgPositions.entries()).map(([id, pos]) => {
                  if (passTeamFilter !== 'all' && pos.team !== passTeamFilter) return null;
                  const fill = pos.role === 'GK' ? '#F59E0B' : pos.team === 'blue' ? '#2563EB' : '#DC2626';
                  const rim = pos.team === 'blue' ? '#93C5FD' : '#FCA5A5';
                  return (
                    <g key={id}>
                      <circle cx={mapX(pos.x)} cy={mapY(pos.y)} r={11} fill={fill} stroke={rim} strokeWidth={1.6} />
                      <text
                        x={mapX(pos.x)}
                        y={mapY(pos.y) + 3.5}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize={9}
                        fontWeight="bold"
                        fontFamily="monospace"
                      >
                        {pos.jersey}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Individual Player Metrics & Match Ratings Table */}
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden" data-testid="player-ratings-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2937] px-5 py-3">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[#4ADE80]" />
                <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('player_ratings_title')}</h2>
              </div>
              <select
                aria-label="Player metrics team filter"
                value={playerTeamFilter}
                onChange={(e) => setPlayerTeamFilter(e.target.value as 'all' | TeamSide)}
                className="rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1 text-xs text-[#E6EDF3]"
              >
                <option value="all">{lang === 'vi' ? 'Cả hai đội' : 'All players'}</option>
                <option value="blue">Blue</option>
                <option value="red">Red</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] font-sans text-[#7C8DA4]">
                    <th className="px-4 py-2.5 text-left font-medium">{lang === 'vi' ? 'Cầu thủ' : 'Player'}</th>
                    <th className="px-4 py-2.5 text-left font-medium">{lang === 'vi' ? 'Vị trí' : 'Role'}</th>
                    <th className="px-4 py-2.5 text-right font-medium">{lang === 'vi' ? 'Điểm' : 'Rating'}</th>
                    <th className="px-4 py-2.5 text-right font-medium">{lang === 'vi' ? 'Quãng đường (m)' : 'Dist (m)'}</th>
                    <th className="px-4 py-2.5 text-right font-medium">{lang === 'vi' ? 'Chuyền (%)' : 'Passes (%)'}</th>
                    <th className="px-4 py-2.5 text-right font-medium">Prog</th>
                    <th className="px-4 py-2.5 text-right font-medium">G / Sh / xG</th>
                    <th className="px-4 py-2.5 text-right font-medium">Int / Tkl / Sv</th>
                    <th className="px-4 py-2.5 text-right font-medium">{lang === 'vi' ? 'Thoát kẹt' : 'Recoveries'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2431]">
                  {playerStatsRows.map((p) => {
                    const ratingCls =
                      p.rating >= 7.8
                        ? 'border-[#22C55E]/60 bg-[#0E2419] text-[#4ADE80]'
                        : p.rating >= 6.8
                          ? 'border-[#0284C7]/60 bg-[#0D2133] text-[#38BDF8]'
                          : 'border-[#243040] bg-[#0B1017] text-[#CBD5E1]';
                    return (
                      <tr key={p.id} className="hover:bg-[#131B26]">
                        <td className={`px-4 py-2 font-medium ${p.team === 'blue' ? 'text-[#60A5FA]' : 'text-[#F87171]'}`}>
                          {p.team.toUpperCase()} #{p.jerseyNumber}
                        </td>
                        <td className="px-4 py-2 text-[#94A3B8]">{p.role}</td>
                        <td className="px-4 py-2 text-right">
                          <span className={`inline-block rounded border px-1.5 py-0.5 font-bold ${ratingCls}`}>
                            {p.rating.toFixed(1)}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right text-[#E6EDF3]">{p.distanceTraveled.toFixed(1)}</td>
                        <td className="px-4 py-2 text-right text-[#E6EDF3]">
                          {p.passesCompleted}/{p.passesAttempted} ({p.passAccPct.toFixed(0)}%)
                        </td>
                        <td className="px-4 py-2 text-right text-[#38BDF8]">{p.progressivePasses}</td>
                        <td className="px-4 py-2 text-right text-[#E6EDF3]">
                          <span className="text-[#FACC15]">{p.goals}</span> / {p.shotsAttempted} / {p.xG.toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right text-[#E6EDF3]">
                          {p.interceptions} / {p.tackles} / {p.saves}
                        </td>
                        <td className="px-4 py-2 text-right text-[#94A3B8]">{p.recoveryCount}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Filterable AI Decision Log */}
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2937] px-5 py-3">
              <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('analysis_decision_log')} ({filteredLogs.length})</h2>
              <div className="flex items-center gap-2 text-xs">
                <select
                  aria-label="Decision log team filter"
                  value={logTeamFilter}
                  onChange={(e) => setLogTeamFilter(e.target.value as 'all' | TeamSide)}
                  className="rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1 text-[#E6EDF3]"
                >
                  <option value="all">{t('both_teams')}</option>
                  <option value="blue">Blue</option>
                  <option value="red">Red</option>
                </select>
                <select
                  aria-label="Decision log action filter"
                  value={logActionFilter}
                  onChange={(e) => setLogActionFilter(e.target.value)}
                  className="rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1 text-[#E6EDF3]"
                >
                  <option value="all">{lang === 'vi' ? 'Mọi hành động' : 'All actions'}</option>
                  <option value="PASS">{lang === 'vi' ? 'Chuyền' : 'Pass'}</option>
                  <option value="SHOT">{lang === 'vi' ? 'Sút' : 'Shot'}</option>
                  <option value="SAVE">{lang === 'vi' ? 'Cản phá' : 'Save'}</option>
                  <option value="RECOVERY">{lang === 'vi' ? 'Thoát kẹt' : 'Recovery'}</option>
                </select>
              </div>
            </div>
            {filteredLogs.length === 0 ? (
              <p className="px-5 py-4 text-xs text-[#64748B]">
                {lang === 'vi'
                  ? 'Không có nhật ký quyết định AI nào khớp bộ lọc hiện tại.'
                  : 'No tactical decision records match the current filter.'}
              </p>
            ) : (
              <div className="max-h-[340px] overflow-y-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] font-sans text-[#7C8DA4] sticky top-0">
                      <th className="px-4 py-2 text-left font-medium">{lang === 'vi' ? 'Thời gian' : 'Time'}</th>
                      <th className="px-4 py-2 text-left font-medium">{lang === 'vi' ? 'Đội' : 'Team'}</th>
                      <th className="px-4 py-2 text-left font-medium">{lang === 'vi' ? 'Cầu thủ' : 'Player'}</th>
                      <th className="px-4 py-2 text-left font-medium">{lang === 'vi' ? 'Hành động' : 'Action'}</th>
                      <th className="px-4 py-2 text-left font-medium">{lang === 'vi' ? 'Mục tiêu' : 'Target'}</th>
                      <th className="px-4 py-2 text-left font-medium">{lang === 'vi' ? 'Kết quả' : 'Outcome'}</th>
                      <th className="px-4 py-2 text-left font-medium">{lang === 'vi' ? 'Lý do' : 'Reason'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2431]">
                    {filteredLogs.slice(0, 120).map((d) => (
                      <tr key={d.id} className="hover:bg-[#131B26]">
                        <td className="px-4 py-1.5 text-[#64748B]">{formatClock(d.timeSeconds)}</td>
                        <td className={`px-4 py-1.5 uppercase ${d.team === 'blue' ? 'text-[#60A5FA]' : 'text-[#F87171]'}`}>{d.team}</td>
                        <td className="px-4 py-1.5 text-[#E6EDF3]">{d.playerId}</td>
                        <td className="px-4 py-1.5 text-[#38BDF8]">{d.action}</td>
                        <td className="px-4 py-1.5 text-[#CBD5E1]">{d.target}</td>
                        <td className="px-4 py-1.5 text-[#CBD5E1]">{d.outcome}</td>
                        <td className="px-4 py-1.5 font-sans text-[#94A3B8]">{d.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
