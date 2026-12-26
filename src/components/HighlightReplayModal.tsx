import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Trophy,
  X,
} from 'lucide-react';
import { DEFAULT_OVERLAYS, PitchCanvas } from './PitchCanvas';
import { extractMatchHighlights, type HighlightCategory, type HighlightClip } from '../sim/analysis';
import type { BallEntity, PlayerState, SavedReplay } from '../sim/types';
import { formatClock } from '../utils/api';
import { loadRoleNotationConfig, type RoleNotationConfig } from '../sim/roleLabels';
import { localizeEventDesc, useI18n } from '../utils/i18n';

interface HighlightReplayModalProps {
  replay: SavedReplay;
  initialEventId?: number | null;
  roleNotation?: RoleNotationConfig;
  circleDisplayMode?: 'jersey' | 'symbol';
  lineLinks?: boolean;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.25, 0.5, 1, 2] as const;

export const HighlightReplayModal: React.FC<HighlightReplayModalProps> = ({
  replay,
  initialEventId = null,
  roleNotation,
  circleDisplayMode = 'jersey',
  lineLinks = true,
  onClose,
}) => {
  const { t, lang } = useI18n();
  const effectiveNotation = roleNotation ?? loadRoleNotationConfig();
  const [filter, setFilter] = useState<'all' | HighlightCategory>('all');
  const allClips = useMemo(
    () => extractMatchHighlights(replay.events, replay.frames, replay.sampleRateHz || 10, replay.shotRecords ?? []),
    [replay],
  );

  const clips = useMemo(() => {
    const goalClips = allClips.filter((c) => c.category === 'goal');
    if (filter === 'all') {
      return allClips;
    }
    if (filter === 'goal') return goalClips;
    return allClips.filter((c) => c.category === filter);
  }, [allClips, filter]);

  const defaultClip = useMemo(() => {
    if (initialEventId) {
      const exact = allClips.find((c) => c.eventId === initialEventId);
      if (exact) return exact;
    }
    return allClips.find((c) => c.category === 'goal') ?? allClips[0] ?? null;
  }, [allClips, initialEventId]);

  const [activeClipId, setActiveClipId] = useState<string | null>(defaultClip?.id ?? null);
  const activeClip: HighlightClip | null =
    clips.find((c) => c.id === activeClipId) ?? clips[0] ?? defaultClip;

  const [frameIdx, setFrameIdx] = useState<number>(() =>
    activeClip ? activeClip.startFrameIdx : Math.max(0, replay.frames.length - 60),
  );
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(0.5);
  const [loopClip, setLoopClip] = useState(true);

  const selectClip = (clip: HighlightClip) => {
    setActiveClipId(clip.id);
    setFrameIdx(clip.startFrameIdx);
    setPlaying(true);
  };

  useEffect(() => {
    if (!playing || replay.frames.length === 0) return;
    const hz = Math.max(1, replay.sampleRateHz || 10);
    const intervalMs = Math.max(22, Math.round(1000 / (hz * speed)));
    const timer = setInterval(() => {
      setFrameIdx((idx) => {
        if (activeClip && loopClip) {
          if (idx >= activeClip.endFrameIdx) {
            return activeClip.startFrameIdx;
          }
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
  }, [playing, replay.frames.length, replay.sampleRateHz, speed, activeClip, loopClip]);

  const currentFrame = replay.frames[Math.min(frameIdx, Math.max(0, replay.frames.length - 1))] ?? null;

  const renderedPlayers: PlayerState[] = useMemo(() => {
    if (!currentFrame) return [];
    return currentFrame.players.map((p, idx) => {
      const spd = Math.hypot(p.vx, p.vy);
      const facingX = spd > 0.2 ? p.vx / spd : p.team === 'blue' ? 1 : -1;
      const facingY = spd > 0.2 ? p.vy / spd : 0;
      return {
        ...p,
        slotIndex: idx % Math.max(1, replay.pitch.playersPerTeam),
        facingX,
        facingY,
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
      };
    });
  }, [currentFrame, replay.pitch.playerRadius, replay.pitch.playersPerTeam]);

  const renderedBall: BallEntity | null = useMemo(() => {
    if (!currentFrame) return null;
    const startTrail = Math.max(0, frameIdx - 16);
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

  const clipIdx = activeClip ? clips.findIndex((c) => c.id === activeClip.id) : -1;
  const nearEventBanner =
    Boolean(activeClip) &&
    Boolean(currentFrame) &&
    frameIdx >= (activeClip?.eventFrameIdx ?? 0) - 2 &&
    frameIdx <= (activeClip?.eventFrameIdx ?? 0) + 16;

  return (
    <div
      data-testid="highlight-replay-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-[1200px] flex-col overflow-hidden rounded-xl border border-[#243040] bg-[#0B1017] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2937] bg-[#0F151E] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4 text-[#FACC15]" />
            <div>
              <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('instant_replay_title')}</h2>
              <p className="text-[11px] text-[#94A3B8]">
                {replay.mode} · Blue {replay.finalScore.blue} – {replay.finalScore.red} Red · {allClips.filter((c) => c.category === 'goal').length}{' '}
                {lang === 'vi' ? 'bàn thắng' : 'goals'} / {allClips.length} {lang === 'vi' ? 'highlight' : 'highlights'}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="close-highlight-modal-btn"
            onClick={onClose}
            aria-label="Close highlight replay"
            className="rounded-md border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:border-[#38BDF8] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
          {/* Left: Pitch Replay */}
          <div className="lg:col-span-8 flex flex-col gap-3">
            {currentFrame && renderedBall ? (
              <>
                <div className="relative aspect-[16/10] w-full min-h-[340px]">
                  <PitchCanvas
                    pitch={replay.pitch}
                    players={renderedPlayers}
                    ball={renderedBall}
                    phases={currentFrame.phases}
                    overlays={{
                      ...DEFAULT_OVERLAYS,
                      circleDisplayMode,
                      lineLinks,
                      passingLanes: false,
                      targetPositions: false,
                      pressingAssignments: false,
                      ballTrajectory: true,
                      staminaBars: true,
                    }}
                    roleNotation={effectiveNotation}
                    language={lang}
                    selectedPlayerId={null}
                    hoveredPlayerId={null}
                  />
                  {/* Live Broadcast Replay Tag */}
                  <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 flex items-center gap-2 rounded-md border border-[#334358] bg-[#0B1017]/90 px-2.5 py-1 font-mono text-[11px]">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#EF4444]" />
                    <span className="font-semibold text-[#FACC15]">REPLAY · {speed}×</span>
                    <span className="text-[#CBD5E1]">{formatClock(currentFrame.timeSeconds)}</span>
                    <span className="text-[#64748B]">
                      ({currentFrame.score.blue}:{currentFrame.score.red})
                    </span>
                  </div>

                  {activeClip && nearEventBanner && (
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

                {/* Scrubber & Controls */}
                <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-3 space-y-2.5">
                  <div className="relative">
                    <input
                      type="range"
                      aria-label="Highlight replay scrubber"
                      min={activeClip && loopClip ? activeClip.startFrameIdx : 0}
                      max={activeClip && loopClip ? activeClip.endFrameIdx : Math.max(0, replay.frames.length - 1)}
                      value={frameIdx}
                      onChange={(e) => {
                        setPlaying(false);
                        setFrameIdx(Number(e.target.value));
                      }}
                      className="w-full accent-[#FACC15] cursor-pointer"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={clipIdx <= 0}
                        onClick={() => clipIdx > 0 && selectClip(clips[clipIdx - 1])}
                        aria-label="Previous highlight"
                        className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#CBD5E1] disabled:opacity-40 hover:border-[#38BDF8] cursor-pointer"
                      >
                        <SkipBack className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlaying(false);
                          setFrameIdx((i) => Math.max(0, i - 1));
                        }}
                        aria-label="Step back one frame"
                        className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#CBD5E1] hover:border-[#38BDF8] cursor-pointer"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlaying((p) => !p)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0EA5E9] cursor-pointer"
                      >
                        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        {playing ? t('pause') : t('resume')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlaying(false);
                          setFrameIdx((i) => Math.min(replay.frames.length - 1, i + 1));
                        }}
                        aria-label="Step forward one frame"
                        className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#CBD5E1] hover:border-[#38BDF8] cursor-pointer"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={clipIdx < 0 || clipIdx >= clips.length - 1}
                        onClick={() => clipIdx >= 0 && clipIdx < clips.length - 1 && selectClip(clips[clipIdx + 1])}
                        aria-label="Next highlight"
                        className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#CBD5E1] disabled:opacity-40 hover:border-[#38BDF8] cursor-pointer"
                      >
                        <SkipForward className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {SPEED_OPTIONS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setSpeed(s)}
                          className={`rounded px-2 py-1 font-mono text-[11px] border cursor-pointer ${
                            speed === s
                              ? 'border-[#FACC15] bg-[#241E0A] text-[#FACC15] font-semibold'
                              : 'border-[#243040] bg-[#0B1017] text-[#94A3B8]'
                          }`}
                        >
                          {s}×
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setLoopClip((l) => !l)}
                        className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] border cursor-pointer ${
                          loopClip
                            ? 'border-[#22C55E]/60 bg-[#0E2419] text-[#4ADE80]'
                            : 'border-[#243040] bg-[#0B1017] text-[#94A3B8]'
                        }`}
                      >
                        <Repeat className="h-3 w-3" />
                        <span>{t('loop_clip')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex aspect-[16/10] items-center justify-center rounded-lg border border-[#1E2937] bg-[#0F151E] text-xs text-[#94A3B8]">
                {lang === 'vi' ? 'Chưa có frame nào được ghi lại — hãy Kick Off trận đấu trước.' : 'No recorded frames yet — Kick Off the match first.'}
              </div>
            )}
          </div>

          {/* Right: Highlight Reel Playlist */}
          <div className="lg:col-span-4 flex flex-col rounded-lg border border-[#1E2937] bg-[#0F151E] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-[#F0F6FC]">{t('highlight_clips')}</span>
              <div className="flex flex-wrap gap-1">
                {(['all', 'goal', 'save', 'shot', 'var_card'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilter(cat)}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium border cursor-pointer ${
                      filter === cat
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
                            : 'VAR / Card'}
                  </button>
                ))}
              </div>
            </div>

            {clips.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4">
                {lang === 'vi' ? 'Chưa có pha bóng nổi bật thuộc mục này.' : 'No highlight moments recorded for this filter yet.'}
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-[430px] overflow-y-auto pr-1">
                {clips.map((c) => {
                  const selected = activeClip?.id === c.id;
                  const accent =
                    c.category === 'goal'
                      ? 'text-[#4ADE80]'
                      : c.category === 'save'
                        ? 'text-[#38BDF8]'
                        : c.category === 'var_card'
                          ? 'text-[#FACC15]'
                          : 'text-[#CBD5E1]';
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => selectClip(c)}
                        className={`w-full rounded-md border p-2.5 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#FACC15] bg-[#1C1A10]'
                            : 'border-[#1E2937] bg-[#0B1017] hover:border-[#334358]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className={`font-bold ${accent}`}>{c.label}</span>
                          <span className="text-[#64748B]">{formatClock(c.timeSeconds)}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#CBD5E1] line-clamp-2">{localizeEventDesc(c.description, lang)}</div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
