import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Pause,
  Play,
  Repeat,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import type { ReplaySummary } from '../../server/store';
import { DEFAULT_OVERLAYS, PitchCanvas } from '../components/PitchCanvas';
import { PlayerInspector } from '../components/PlayerInspector';
import { extractMatchHighlights, type HighlightCategory, type HighlightClip } from '../sim/analysis';
import { loadRoleNotationConfig } from '../sim/roleLabels';
import type { BallEntity, PlayerState, SavedReplay } from '../sim/types';
import { api, formatBytes, formatClock } from '../utils/api';
import { localizeEventDesc, useI18n } from '../utils/i18n';

interface MatchReplayPageProps {
  replays: ReplaySummary[];
  initialReplayId: string | null;
  onRefresh: () => void;
  onOpenAnalysis: (replayId: string) => void;
}

export const MatchReplayPage: React.FC<MatchReplayPageProps> = ({
  replays,
  initialReplayId,
  onRefresh,
  onOpenAnalysis,
}) => {
  const { t, lang } = useI18n();
  const [selectedReplayId, setSelectedReplayId] = useState<string | null>(
    initialReplayId ?? replays[0]?.id ?? null,
  );
  const [replay, setReplay] = useState<SavedReplay | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [highlightFilter, setHighlightFilter] = useState<'all' | HighlightCategory>('all');
  const [activeClip, setActiveClip] = useState<HighlightClip | null>(null);
  const [loopClip, setLoopClip] = useState(false);
  const [showAnchors, setShowAnchors] = useState(false);
  const [showTargets, setShowTargets] = useState(false);
  const [showStamina, setShowStamina] = useState(true);
  const [showLineLinks, setShowLineLinks] = useState(true);
  const [circleDisplayMode, setCircleDisplayMode] = useState<'jersey' | 'symbol'>('jersey');
  const roleNotation = useMemo(() => loadRoleNotationConfig(), [lang]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialReplayId) setSelectedReplayId(initialReplayId);
    else if (!selectedReplayId && replays.length > 0) setSelectedReplayId(replays[0].id);
  }, [initialReplayId, replays, selectedReplayId]);

  useEffect(() => {
    if (!selectedReplayId) {
      setReplay(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setPlaying(false);
    setFrameIdx(0);
    setActiveClip(null);
    api
      .getReplay(selectedReplayId)
      .then((data) => {
        if (!cancelled) setReplay(data);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedReplayId]);

  useEffect(() => {
    if (!playing || !replay || replay.frames.length === 0) return;
    const intervalMs = Math.max(22, Math.round(1000 / ((replay.sampleRateHz || 10) * speed)));
    const timer = setInterval(() => {
      setFrameIdx((idx) => {
        if (activeClip && loopClip && idx >= activeClip.endFrameIdx) {
          return activeClip.startFrameIdx;
        }
        if (idx + 1 >= replay.frames.length) {
          if (activeClip && loopClip) return activeClip.startFrameIdx;
          setPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [playing, replay, speed, activeClip, loopClip]);

  const highlights = useMemo(() => {
    if (!replay) return [];
    return extractMatchHighlights(replay.events, replay.frames, replay.sampleRateHz || 10, replay.shotRecords ?? []);
  }, [replay]);

  const filteredHighlights = useMemo(() => {
    if (highlightFilter === 'all') return highlights;
    return highlights.filter((h) => h.category === highlightFilter);
  }, [highlights, highlightFilter]);

  const currentFrame = replay?.frames[Math.min(frameIdx, Math.max(0, (replay?.frames.length ?? 1) - 1))] ?? null;

  const renderedPlayers: PlayerState[] = useMemo(() => {
    if (!currentFrame || !replay) return [];
    return currentFrame.players.map((p, idx) => ({
      ...p,
      slotIndex: idx % Math.max(1, replay.pitch.playersPerTeam),
      facingX: p.team === 'blue' ? 1 : -1,
      facingY: 0,
      radius: replay.pitch.playerRadius,
      stamina: p.stamina ?? 1,
      yellowCards: p.yellowCards,
      redCard: p.redCard,
      sentOff: p.sentOff,
      gkHoldingBall: p.gkHoldingBall,
      rawTargetX: p.targetX,
      rawTargetY: p.targetY,
      intentStartedTick: currentFrame.tick,
      actionCooldownTicks: 0,
      lastSuccessfulTick: currentFrame.tick,
      stuckTicks: 0,
      lastProgressDist: 0,
      lastProgressTick: currentFrame.tick,
      recoveryCount: 0,
      angleAccum: 0,
      lastAngleToTarget: 0,
      orbitTicks: 0,
      orbitCount: 0,
      markingPlayerId: null,
      distanceTraveled: 0,
      stationaryTicks: 0,
      touches: 0,
      passesAttempted: 0,
      passesCompleted: 0,
      shotsAttempted: 0,
      interceptions: 0,
      tackles: 0,
    }));
  }, [currentFrame, replay]);

  const renderedBall: BallEntity | null = useMemo(() => {
    if (!currentFrame || !replay) return null;
    const startTrail = Math.max(0, frameIdx - 14);
    const trail = replay.frames.slice(startTrail, frameIdx + 1).map((f) => ({ x: f.ball.x, y: f.ball.y }));
    return {
      ...currentFrame.ball,
      z: currentFrame.ball.z ?? 0,
      vz: 0,
      radius: replay.pitch.ballRadius,
      lastToucherId: null,
      lastTouchTeam: currentFrame.ball.possessionTeam,
      passTargetId: null,
      passOriginTeam: null,
      passStartTick: 0,
      passOriginX: 0,
      passOriginY: 0,
      actionCooldownTicks: 0,
      trail,
      prevX: currentFrame.ball.x,
      prevY: currentFrame.ball.y,
    };
  }, [currentFrame, replay, frameIdx]);

  const selectedPlayer = renderedPlayers.find((p) => p.id === selectedPlayerId) ?? null;

  const visibleEvents = useMemo(() => {
    if (!replay || !currentFrame) return [];
    return replay.events.filter((e) => e.tick <= currentFrame.tick).slice(-24).reverse();
  }, [replay, currentFrame]);

  const handleDelete = async (id: string) => {
    await api.deleteReplay(id);
    if (selectedReplayId === id) setSelectedReplayId(null);
    onRefresh();
  };

  const playHighlightClip = (clip: HighlightClip) => {
    setActiveClip(clip);
    setFrameIdx(clip.startFrameIdx);
    if (clip.category === 'goal' && speed > 0.5) {
      setSpeed(0.5);
    }
    setPlaying(true);
  };

  const jumpToEventTick = (tick: number) => {
    if (!replay) return;
    const matched = highlights.find((h) => h.tick === tick);
    if (matched) {
      playHighlightClip(matched);
      return;
    }
    const idx = replay.frames.findIndex((f) => f.tick >= tick);
    if (idx >= 0) setFrameIdx(Math.max(0, idx - 25));
  };

  const handleImportReplay = async (file: File) => {
    setNotice(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SavedReplay;
      const saved = await api.importReplay(parsed);
      setNotice(`Imported replay ${saved.id} (${saved.frameCount} frames)`);
      onRefresh();
      setSelectedReplayId(saved.id);
    } catch (err) {
      setNotice(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const nearClipMoment =
    activeClip &&
    frameIdx >= activeClip.eventFrameIdx - 2 &&
    frameIdx <= activeClip.eventFrameIdx + 18;

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between border-b border-[#1E2937] pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F0F6FC]">{t('replay_title')}</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">{t('replay_desc')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportReplay(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>
          {selectedReplayId && (
            <>
              <a
                href={`/api/replays/${encodeURIComponent(selectedReplayId)}/export`}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8]"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </a>
              <button
                type="button"
                onClick={() => onOpenAnalysis(selectedReplayId)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0EA5E9] cursor-pointer"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                {t('open_in_analysis')}
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-md border border-[#243040] bg-[#0F151E] px-4 py-2 text-xs text-[#E6EDF3]">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Saved Replays + Highlight Reels */}
        <div className="xl:col-span-3 space-y-4">
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
            <h2 className="text-xs font-semibold text-[#94A3B8] mb-3">{t('replay_saved_list')} ({replays.length})</h2>
            {replays.length === 0 ? (
              <p className="text-xs text-[#64748B]">{t('replay_no_saved')}</p>
            ) : (
              <ul className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {replays.map((r) => (
                  <li
                    key={r.id}
                    className={`rounded-md border p-2.5 transition-colors ${
                      r.id === selectedReplayId
                        ? 'border-[#38BDF8] bg-[#132030]'
                        : 'border-[#1E2937] bg-[#0B1017] hover:border-[#334358]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedReplayId(r.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="truncate text-xs font-semibold text-[#E6EDF3]">{r.id}</div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#94A3B8]">
                          {r.mode} · {r.finalScore.blue}–{r.finalScore.red} · {formatClock(r.durationSeconds)}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-[#64748B]">
                          {r.frameCount} frames · {formatBytes(r.sizeBytes)}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete replay ${r.id}`}
                        onClick={() => void handleDelete(r.id)}
                        className="text-[#64748B] hover:text-[#F87171] p-1 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {replay && (
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-2.5" data-testid="replay-highlights-panel">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F0F6FC]">
                  <Film className="h-3.5 w-3.5 text-[#FACC15]" />
                  <span>{t('highlight_clips')} ({filteredHighlights.length})</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {(['all', 'goal', 'save', 'shot', 'var_card'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setHighlightFilter(cat)}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium border cursor-pointer ${
                      highlightFilter === cat
                        ? 'border-[#38BDF8] bg-[#132030] text-[#38BDF8]'
                        : 'border-[#243040] bg-[#0B1017] text-[#94A3B8]'
                    }`}
                  >
                    {cat === 'all'
                      ? lang === 'vi' ? 'Tất cả' : 'All'
                      : cat === 'goal'
                        ? lang === 'vi' ? 'Bàn thắng' : 'Goals'
                        : cat === 'save'
                          ? lang === 'vi' ? 'Cản phá' : 'Saves'
                          : cat === 'shot'
                            ? lang === 'vi' ? 'Sút' : 'Shots'
                            : 'VAR/Card'}
                  </button>
                ))}
              </div>

              <ul className="space-y-1.5 max-h-[290px] overflow-y-auto pr-1">
                {filteredHighlights.length === 0 ? (
                  <li className="text-[11px] text-[#64748B]">
                    {lang === 'vi' ? 'Không có tình huống thuộc mục này.' : 'No moments match this filter.'}
                  </li>
                ) : (
                  filteredHighlights.map((clip) => (
                    <li key={clip.id}>
                      <button
                        type="button"
                        onClick={() => playHighlightClip(clip)}
                        className={`w-full rounded border p-2 text-left transition-colors cursor-pointer ${
                          activeClip?.id === clip.id
                            ? 'border-[#FACC15] bg-[#1D190C]'
                            : 'border-[#1E2937] bg-[#0B1017] hover:border-[#334358]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span
                            className={`font-semibold ${
                              clip.category === 'goal'
                                ? 'text-[#4ADE80]'
                                : clip.category === 'save'
                                  ? 'text-[#38BDF8]'
                                  : clip.category === 'var_card'
                                    ? 'text-[#FACC15]'
                                    : 'text-[#E6EDF3]'
                            }`}
                          >
                            {clip.label}
                          </span>
                          <span className="text-[#64748B]">{formatClock(clip.timeSeconds)}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#94A3B8] line-clamp-2">{clip.description}</div>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}
        </div>

        {/* Center Pitch & Timeline Scrubber */}
        <div className="xl:col-span-6 space-y-4">
          {loading ? (
            <div className="flex aspect-[16/10] items-center justify-center rounded-lg border border-[#1E2937] bg-[#0F151E] text-xs text-[#94A3B8]">
              Loading replay frames…
            </div>
          ) : replay && currentFrame && renderedBall ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1E2937] bg-[#0F151E] px-4 py-3 font-mono tabular-nums">
                <div className="text-sm font-semibold">
                  <span className="text-[#60A5FA]">Blue {currentFrame.score.blue}</span>
                  <span className="mx-2 text-[#475569]">:</span>
                  <span className="text-[#F87171]">{currentFrame.score.red} Red</span>
                </div>
                <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
                  <span>
                    {formatClock(currentFrame.timeSeconds)} / {formatClock(replay.durationSeconds)}
                  </span>
                  <span>
                    Frame {frameIdx + 1}/{replay.frames.length}
                  </span>
                </div>
              </div>

              <div className="relative aspect-[16/10] w-full min-h-[380px]">
                <PitchCanvas
                  pitch={replay.pitch}
                  players={renderedPlayers}
                  ball={renderedBall}
                  phases={currentFrame.phases}
                  overlays={{
                    ...DEFAULT_OVERLAYS,
                    circleDisplayMode,
                    lineLinks: showLineLinks,
                    passingLanes: false,
                    formationAnchors: showAnchors,
                    targetPositions: showTargets,
                    staminaBars: showStamina,
                  }}
                  roleNotation={roleNotation}
                  language={lang}
                  selectedPlayerId={selectedPlayerId}
                  hoveredPlayerId={null}
                  onSelectPlayer={setSelectedPlayerId}
                />

                {activeClip && nearClipMoment && (
                  <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg border border-[#FACC15]/50 bg-[#0B1017]/92 px-4 py-1.5 text-center shadow-lg">
                    <div className="flex items-center justify-center gap-2 font-mono text-xs font-bold text-[#FACC15]">
                      {activeClip.category === 'goal' && <Trophy className="h-3.5 w-3.5" />}
                      <span>{activeClip.label}</span>
                      {activeClip.xG !== undefined && (
                        <span className="text-[#38BDF8]">xG {activeClip.xG.toFixed(2)}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#E6EDF3]">{localizeEventDesc(activeClip.description, lang)}</div>
                  </div>
                )}
              </div>

              {/* Timeline Scrubber with Goal & Highlight Pins */}
              <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3">
                <div className="space-y-1">
                  <div className="relative h-2.5 w-full">
                    {highlights
                      .filter((h) => h.category === 'goal' || h.category === 'var_card')
                      .map((h) => {
                        const pct = (h.eventFrameIdx / Math.max(1, replay.frames.length - 1)) * 100;
                        return (
                          <button
                            key={h.id}
                            type="button"
                            title={`${h.label} (${formatClock(h.timeSeconds)})`}
                            onClick={() => playHighlightClip(h)}
                            style={{ left: `${pct}%` }}
                            className={`absolute top-0 -translate-x-1/2 h-2.5 w-2 rounded-full cursor-pointer ${
                              h.category === 'goal' ? 'bg-[#22C55E]' : 'bg-[#FACC15]'
                            }`}
                          />
                        );
                      })}
                  </div>
                  <input
                    type="range"
                    aria-label="Replay timeline scrubber"
                    min={0}
                    max={Math.max(0, replay.frames.length - 1)}
                    value={frameIdx}
                    onChange={(e) => {
                      setActiveClip(null);
                      setFrameIdx(Number(e.target.value));
                    }}
                    className="w-full cursor-pointer accent-[#38BDF8]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setFrameIdx((i) => Math.max(0, i - 1));
                      }}
                      aria-label="Step backward"
                      className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#CBD5E1] hover:border-[#38BDF8] cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlaying((p) => !p)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0EA5E9] cursor-pointer"
                    >
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? t('pause') : 'Play'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setFrameIdx((i) => Math.min(replay.frames.length - 1, i + 1));
                      }}
                      aria-label="Step forward"
                      className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#CBD5E1] hover:border-[#38BDF8] cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                    {[0.25, 0.5, 1, 2, 4].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`rounded px-2 py-1 font-mono text-[11px] border cursor-pointer ${
                          speed === s
                            ? 'border-[#38BDF8] bg-[#132030] text-[#38BDF8]'
                            : 'border-[#243040] bg-[#0B1017] text-[#64748B]'
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                    {activeClip && (
                      <button
                        type="button"
                        onClick={() => setLoopClip((l) => !l)}
                        className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] border cursor-pointer ${
                          loopClip
                            ? 'border-[#22C55E]/60 bg-[#0E2419] text-[#4ADE80]'
                            : 'border-[#243040] bg-[#0B1017] text-[#94A3B8]'
                        }`}
                      >
                        <Repeat className="h-3 w-3" />
                        <span>{t('loop_clip')}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setCircleDisplayMode((m) => (m === 'jersey' ? 'symbol' : 'jersey'))}
                      className={`rounded border px-2 py-0.5 cursor-pointer ${
                        circleDisplayMode === 'symbol' ? 'border-[#38BDF8]/60 bg-[#0C2538] text-[#38BDF8]' : 'border-[#243040] text-[#94A3B8]'
                      }`}
                    >
                      {circleDisplayMode === 'symbol' ? t('circle_mode_symbol') : t('circle_mode_jersey')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLineLinks((s) => !s)}
                      className={`rounded border px-2 py-0.5 cursor-pointer ${
                        showLineLinks ? 'border-[#38BDF8]/50 bg-[#132030] text-[#38BDF8]' : 'border-[#243040] text-[#64748B]'
                      }`}
                    >
                      {t('line_links_toggle')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowStamina((s) => !s)}
                      className={`rounded border px-2 py-0.5 cursor-pointer ${
                        showStamina ? 'border-[#22C55E]/50 bg-[#0E2419] text-[#4ADE80]' : 'border-[#243040] text-[#64748B]'
                      }`}
                    >
                      {t('toggle_stamina')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTargets((s) => !s)}
                      className={`rounded border px-2 py-0.5 cursor-pointer ${
                        showTargets ? 'border-[#38BDF8]/50 bg-[#132030] text-[#38BDF8]' : 'border-[#243040] text-[#64748B]'
                      }`}
                    >
                      {lang === 'vi' ? 'Đích' : 'Targets'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAnchors((s) => !s)}
                      className={`rounded border px-2 py-0.5 cursor-pointer ${
                        showAnchors ? 'border-[#38BDF8]/50 bg-[#132030] text-[#38BDF8]' : 'border-[#243040] text-[#64748B]'
                      }`}
                    >
                      {lang === 'vi' ? 'Neo' : 'Anchors'}
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex aspect-[16/10] items-center justify-center rounded-lg border border-[#1E2937] bg-[#0F151E] text-xs text-[#64748B]">
              {t('replay_select_prompt')}
            </div>
          )}
        </div>

        {/* Right: Inspector & Clickable Event Feed */}
        <div className="xl:col-span-3 space-y-4">
          <PlayerInspector
            player={selectedPlayer}
            phase={selectedPlayer && currentFrame ? currentFrame.phases[selectedPlayer.team] : undefined}
            roleNotation={roleNotation}
            onClear={() => setSelectedPlayerId(null)}
          />
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
            <h3 className="text-xs font-semibold text-[#94A3B8] mb-2">{t('replay_events_now')}</h3>
            <ul className="space-y-1.5 max-h-[300px] overflow-y-auto text-xs">
              {visibleEvents.length === 0 ? (
                <li className="text-[#64748B]">{t('replay_no_events_now')}</li>
              ) : (
                visibleEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-baseline justify-between gap-2 border-b border-[#1A2431] pb-1.5 last:border-b-0"
                  >
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#64748B]">
                        {formatClock(ev.timeSeconds)}
                      </span>
                      <span className={ev.type === 'GOAL' ? 'text-[#4ADE80] font-semibold' : 'text-[#CBD5E1]'}>
                        {localizeEventDesc(ev.description, lang)}
                      </span>
                    </div>
                    {(ev.type === 'GOAL' || ev.type === 'LONG_SHOT' || ev.type === 'SHOT_ATTEMPTED' || ev.type === 'GK_PARRY' || ev.type === 'GK_CATCH') && (
                      <button
                        type="button"
                        onClick={() => jumpToEventTick(ev.tick)}
                        className="shrink-0 rounded border border-[#243040] bg-[#151D28] px-1.5 py-0.5 font-mono text-[10px] text-[#38BDF8] hover:border-[#38BDF8] cursor-pointer"
                      >
                        {t('replay_event_btn')}
                      </button>
                    )}
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
