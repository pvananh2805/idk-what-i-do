import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Save,
  BarChart3,
  SlidersHorizontal,
  Maximize2,
  Cpu,
  Shield,
  Volume2,
  VolumeX,
  Gauge,
  RefreshCw,
  BatteryCharging,
  Film,
  Tag,
  GitBranch,
  Bookmark,
  Trash2,
  Sparkles,
  Edit3,
} from 'lucide-react';
import {
  DEFAULT_OVERLAYS,
  type DebugOverlayConfig,
  PitchCanvas,
} from '../components/PitchCanvas';
import { FocusDock } from '../components/FocusDock';
import { HighlightReplayModal } from '../components/HighlightReplayModal';
import { LiveStatsPanel } from '../components/LiveStatsPanel';
import { PlayerInspector } from '../components/PlayerInspector';
import { getFormationsForMode } from '../sim/formations';
import {
  ALL_PLAYER_ROLES,
  ROLE_LABELS_EN,
  ROLE_LABELS_VN,
  loadRoleNotationConfig,
  saveRoleNotationConfig,
  type RoleNotationConfig,
  type RoleNotationMode,
} from '../sim/roleLabels';
import { describeTeamAlgorithm } from '../sim/rules';
import { getTacticalPreset, TACTICAL_PRESET_LIST, type TacticalPresetId } from '../sim/tactics';
import {
  DEFAULT_MATCH_RULES,
  GAMEPLAY_PRESETS,
  getDisplayLawClock,
  OFFICIAL_MATCH_MINUTES,
  type ControllerKind,
  type FormationId,
  type GameMode,
  type GameplayPresetId,
  type MatchRulesConfig,
  type PlayerRole,
  type SavedReplay,
  type TacticalModifiers,
  type TeamSide,
} from '../sim/types';
import { api, formatClock, type LiveMatchSnapshot, type OptionPresetRecord } from '../utils/api';
import {
  localizeEventDesc,
  localizeMatchState,
  localizePhase,
  useI18n,
  type TranslationKey,
} from '../utils/i18n';
import { soundEngine } from '../utils/sound';
import { selectPrioritySoundEvent } from '../utils/audioLogic';
import type { LabSettings, ModelRecord } from '../../server/store';

interface MatchSimulationPageProps {
  snapshot: LiveMatchSnapshot | null;
  models: ModelRecord[];
  settings?: LabSettings | null;
  teamNames?: { blue: string; red: string } | null;
  onSnapshotUpdate: (snap: LiveMatchSnapshot) => void;
  onReplaySaved: (id: string) => void;
  onOpenAnalysis: () => void;
}

const OVERLAY_KEYS: Array<{ key: Exclude<keyof DebugOverlayConfig, 'circleDisplayMode'>; labelKey: TranslationKey }> = [
  { key: 'jerseyNumbers', labelKey: 'ov_jerseyNumbers' },
  { key: 'playerRoles', labelKey: 'ov_playerRoles' },
  { key: 'lineLinks', labelKey: 'ov_lineLinks' },
  { key: 'targetPositions', labelKey: 'ov_targetPositions' },
  { key: 'formationAnchors', labelKey: 'ov_formationAnchors' },
  { key: 'passingLanes', labelKey: 'ov_passingLanes' },
  { key: 'pressingAssignments', labelKey: 'ov_pressingAssignments' },
  { key: 'velocityVectors', labelKey: 'ov_velocityVectors' },
  { key: 'ballTrajectory', labelKey: 'ov_ballTrajectory' },
  { key: 'tacticalPhase', labelKey: 'ov_tacticalPhase' },
  { key: 'movementIntentions', labelKey: 'ov_movementIntentions' },
  { key: 'ballPossession', labelKey: 'ov_ballPossession' },
  { key: 'stuckWarnings', labelKey: 'ov_stuckWarnings' },
  { key: 'staminaBars', labelKey: 'ov_staminaBars' },
];

type PlayStyleKey = keyof Pick<
  MatchRulesConfig,
  | 'enableOneTwo'
  | 'enableOffsideTrap'
  | 'enableHighPressTrap'
  | 'enableEarlyCrosses'
  | 'enableDirectLongBalls'
  | 'enableCutInside'
  | 'enableTikiTaka'
>;

const PLAY_STYLE_DEFS: Array<{ key: PlayStyleKey; labelKey: TranslationKey }> = [
  { key: 'enableOneTwo', labelKey: 'ps_one_two' },
  { key: 'enableTikiTaka', labelKey: 'ps_tiki_taka' },
  { key: 'enableCutInside', labelKey: 'ps_cut_inside' },
  { key: 'enableHighPressTrap', labelKey: 'ps_high_press_trap' },
  { key: 'enableEarlyCrosses', labelKey: 'ps_early_crosses' },
  { key: 'enableDirectLongBalls', labelKey: 'ps_direct_long_balls' },
  { key: 'enableOffsideTrap', labelKey: 'ps_offside_trap' },
];

const SLIDER_DEFS: Array<{ key: keyof TacticalModifiers; label: string }> = [
  { key: 'defensiveLine', label: 'Defensive line' },
  { key: 'width', label: 'Team width' },
  { key: 'pressingIntensity', label: 'Pressing' },
  { key: 'progressionBias', label: 'Directness' },
  { key: 'shootBias', label: 'Shot willingness' },
  { key: 'passBias', label: 'Pass tempo' },
];

const SPEEDS = [0.5, 1, 2, 4];

export const MatchSimulationPage: React.FC<MatchSimulationPageProps> = ({
  snapshot,
  models,
  settings,
  teamNames,
  onSnapshotUpdate,
  onReplaySaved,
  onOpenAnalysis,
}) => {
  const { t, lang, setLang } = useI18n();
  const [overlays, setOverlays] = useState<DebugOverlayConfig>(DEFAULT_OVERLAYS);
  const [roleNotation, setRoleNotation] = useState<RoleNotationConfig>(() => loadRoleNotationConfig());
  const [showSymbolEditor, setShowSymbolEditor] = useState(false);
  const [optionPresets, setOptionPresets] = useState<OptionPresetRecord[]>([]);
  const [presetName, setPresetName] = useState('');
  const [presetNotice, setPresetNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'stats' | 'events' | 'inspect'>('stats');
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSliders, setShowSliders] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1.2);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => soundEngine.isMuted());
  const lastSoundEventIdRef = React.useRef<number>(0);
  const [seedInput, setSeedInput] = useState<string>(String(snapshot?.seed ?? 4200));
  const [durationInput, setDurationInput] = useState<string>(String(snapshot?.durationSeconds ?? 180));
  const [highlightReplay, setHighlightReplay] = useState<SavedReplay | null>(null);
  const [highlightEventId, setHighlightEventId] = useState<number | null>(null);

  useEffect(() => {
    void api.listOptionPresets().then(setOptionPresets).catch(() => {});
  }, []);

  const updateRoleNotation = (next: RoleNotationConfig) => {
    setRoleNotation(next);
    saveRoleNotationConfig(next);
  };

  useEffect(() => {
    if (snapshot) {
      setSeedInput(String(snapshot.seed));
      setDurationInput(String(snapshot.durationSeconds));
    }
  }, [snapshot?.seed, snapshot?.durationSeconds]);

  useEffect(() => {
    soundEngine.installUnlockListeners();
  }, []);

  // Web Audio broadcast cues on authoritative live events (whistles, kicks, saves, goals, crowd cheers)
  useEffect(() => {
    if (!snapshot || !snapshot.events || snapshot.events.length === 0) return;
    const latestId = snapshot.events[snapshot.events.length - 1].id;
    if (lastSoundEventIdRef.current === 0 || latestId < lastSoundEventIdRef.current) {
      lastSoundEventIdRef.current = latestId;
      return;
    }
    const fresh = snapshot.events.filter((e) => e.id > lastSoundEventIdRef.current);
    lastSoundEventIdRef.current = latestId;
    if (soundMuted || fresh.length === 0) return;

    const chosen = selectPrioritySoundEvent(fresh);
    if (!chosen) return;
    soundEngine.triggerAction(chosen.action);
  }, [snapshot?.totalEventsCount, soundMuted]);

  const handleToggleMute = () => {
    const nextMuted = soundEngine.toggleMute();
    setSoundMuted(nextMuted);
    if (!nextMuted) {
      soundEngine.unlock();
      soundEngine.playKick(0.5);
    }
  };

  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocusMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusMode]);

  const formations = useMemo(
    () => getFormationsForMode(snapshot?.mode ?? '5v5'),
    [snapshot?.mode],
  );

  const activePlayer = useMemo(() => {
    if (!snapshot) return null;
    const id = selectedId ?? hoveredId;
    if (!id) return null;
    return snapshot.players.find((p) => p.id === id) ?? null;
  }, [snapshot, selectedId, hoveredId]);

  const activePassingLanes = useMemo(() => {
    if (!snapshot) return [];
    if (snapshot.ball.possessionTeam === 'blue') return snapshot.teams.blue.passingLanes;
    if (snapshot.ball.possessionTeam === 'red') return snapshot.teams.red.passingLanes;
    return [...snapshot.teams.blue.passingLanes, ...snapshot.teams.red.passingLanes];
  }, [snapshot]);

  const runAction = async (fn: () => Promise<LiveMatchSnapshot>) => {
    setBusy(true);
    try {
      const next = await fn();
      onSnapshotUpdate(next);
    } finally {
      setBusy(false);
    }
  };

  const handleModeChange = async (mode: GameMode) => {
    const modeForms = getFormationsForMode(mode);
    const defaultForm = modeForms[0].id;
    const nextSeed = Math.floor(Math.random() * 9000) + 1000;
    const watchMin =
      mode === '5v5'
        ? settings?.watchDurationMinutes5v5 ?? 3
        : mode === '7v7'
          ? settings?.watchDurationMinutes7v7 ?? 5
          : settings?.watchDurationMinutes11v11 ?? 10;
    const nextDur = Math.max(60, Math.min(5400, Math.round(watchMin * 60)));
    setSeedInput(String(nextSeed));
    setDurationInput(String(nextDur));
    await runAction(() =>
      api.configureMatch({
        mode,
        blueFormation: defaultForm,
        redFormation: defaultForm,
        seed: nextSeed,
        durationSeconds: nextDur,
        autoStart: false,
      }),
    );
    setSelectedId(null);
  };

  const handleApplySeedDuration = async () => {
    const s = Math.round(Number(seedInput));
    const d = Math.round(Number(durationInput));
    await runAction(() =>
      api.configureMatch({
        seed: Number.isFinite(s) ? s : snapshot?.seed ?? 4200,
        durationSeconds: Number.isFinite(d) ? Math.max(30, Math.min(5400, d)) : 180,
        autoStart: false,
      }),
    );
  };

  const handleRuleToggle = async (
    key:
      | keyof Pick<MatchRulesConfig, 'enableOffside' | 'enableFouls' | 'enableVar' | 'enableLongShots' | 'enableAutoSubs'>
      | PlayStyleKey,
  ) => {
    const cur = snapshot?.rules ?? DEFAULT_MATCH_RULES;
    await runAction(() => api.setRules({ [key]: !cur[key] }));
  };

  const flashPresetNotice = (msg: string) => {
    setPresetNotice(msg);
    setTimeout(() => setPresetNotice(null), 4000);
  };

  const buildBundlePayload = (name: string, id?: string) => {
    if (!snapshot) return null;
    return {
      id,
      name,
      mode: snapshot.mode,
      durationSeconds: snapshot.durationSeconds,
      seed: snapshot.seed,
      blueFormation: snapshot.teams.blue.formation,
      redFormation: snapshot.teams.red.formation,
      blueTacticalPreset: snapshot.teams.blue.tacticalPreset ?? 'balanced',
      redTacticalPreset: snapshot.teams.red.tacticalPreset ?? 'balanced',
      blueModifiers: snapshot.teams.blue.modifiers,
      redModifiers: snapshot.teams.red.modifiers,
      rules: { ...DEFAULT_MATCH_RULES, ...(snapshot.rules ?? {}) },
      overlays: { ...overlays },
      roleNotation: {
        mode: roleNotation.mode,
        customMap: { ...roleNotation.customMap },
        playerOverrides: { ...roleNotation.playerOverrides },
      },
      language: lang,
    };
  };

  const handleSaveBundle = async () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const payload = buildBundlePayload(trimmed);
    if (!payload) return;
    const saved = await api.saveOptionPreset(payload);
    setOptionPresets(await api.listOptionPresets());
    setPresetName('');
    flashPresetNotice(`${t('bundle_saved')}: ${saved.name}`);
  };

  const handleOverwriteBundle = async (preset: OptionPresetRecord) => {
    const payload = buildBundlePayload(preset.name, preset.id);
    if (!payload) return;
    const saved = await api.saveOptionPreset(payload);
    setOptionPresets(await api.listOptionPresets());
    flashPresetNotice(`${t('bundle_saved')}: ${saved.name}`);
  };

  const handleApplyBundle = async (preset: OptionPresetRecord) => {
    await runAction(() =>
      api.configureMatch({
        mode: preset.mode,
        durationSeconds: preset.durationSeconds,
        seed: preset.seed,
        blueFormation: preset.blueFormation,
        redFormation: preset.redFormation,
        blueTacticalPreset: preset.blueTacticalPreset,
        redTacticalPreset: preset.redTacticalPreset,
        blueTacticalModifiers: preset.blueModifiers,
        redTacticalModifiers: preset.redModifiers,
        rules: preset.rules,
        autoStart: false,
      }),
    );
    if (preset.overlays) {
      setOverlays({ ...DEFAULT_OVERLAYS, ...preset.overlays });
    }
    if (preset.roleNotation) {
      updateRoleNotation({
        mode: preset.roleNotation.mode,
        customMap: { ...ROLE_LABELS_VN, ...(preset.roleNotation.customMap ?? {}) },
        playerOverrides: { ...(preset.roleNotation.playerOverrides ?? {}) },
      });
    }
    if (preset.language === 'en' || preset.language === 'vi') {
      setLang(preset.language);
    }
    setSelectedId(null);
    flashPresetNotice(`${t('bundle_applied')}: ${preset.name}`);
  };

  const handleDeleteBundle = async (preset: OptionPresetRecord) => {
    await api.deleteOptionPreset(preset.id);
    setOptionPresets(await api.listOptionPresets());
    flashPresetNotice(`${t('bundle_deleted')}: ${preset.name}`);
  };

  const handleGameplayPreset = async (presetId: GameplayPresetId) => {
    const preset = GAMEPLAY_PRESETS[presetId];
    await runAction(() =>
      api.setRules({
        gkReflex: preset.gkReflex,
        shotPower: preset.shotPower,
        finishingAccuracy: preset.finishingAccuracy,
        matchTempo: preset.matchTempo,
        staminaDrain: preset.staminaDrain,
      }),
    );
  };

  const handleGameplaySlider = async (
    key: keyof Pick<MatchRulesConfig, 'gkReflex' | 'shotPower' | 'finishingAccuracy' | 'matchTempo' | 'staminaDrain'>,
    val: number,
  ) => {
    await runAction(() => api.setRules({ [key]: val }));
  };

  const handleTeamController = async (
    team: TeamSide,
    controller: ControllerKind,
    modelId: string | null,
  ) => {
    if (!snapshot) return;
    await runAction(() =>
      api.configureMatch(
        team === 'blue'
          ? { blueController: controller, blueModelId: modelId, autoStart: false }
          : { redController: controller, redModelId: modelId, autoStart: false },
      ),
    );
  };

  const handlePresetChange = async (team: TeamSide, presetId: TacticalPresetId) => {
    const preset = getTacticalPreset(presetId);
    await runAction(() => api.setTeamTactics(team, presetId, preset.modifiers));
  };

  const handleSliderChange = async (team: TeamSide, key: keyof TacticalModifiers, value: number) => {
    if (!snapshot) return;
    const current = snapshot.teams[team].modifiers;
    const nextMods: TacticalModifiers = { ...current, [key]: value };
    await runAction(() => api.setTeamTactics(team, snapshot.teams[team].tacticalPreset ?? 'balanced', nextMods));
  };

  const handleSaveReplay = async () => {
    setSaveNotice(null);
    const summary = await api.saveMatchReplay();
    setSaveNotice(
      lang === 'vi'
        ? `Đã lưu ${summary.id} (${summary.frameCount} khung hình)`
        : `Saved ${summary.id} (${summary.frameCount} frames)`,
    );
    onReplaySaved(summary.id);
    setTimeout(() => setSaveNotice(null), 4000);
  };

  const handleOpenHighlights = async (eventId: number | null = null) => {
    const liveRep = await api.getLiveReplay();
    setHighlightEventId(eventId);
    setHighlightReplay(liveRep);
  };

  if (!snapshot) {
    return (
      <div className="mx-auto max-w-[1920px] px-4 py-12 text-sm text-[#94A3B8]">
        {t('connecting')}
      </div>
    );
  }

  const isRunning =
    snapshot.state === 'PLAYING' ||
    snapshot.state === 'KICKOFF' ||
    snapshot.state === 'SET_PIECE' ||
    snapshot.state === 'VAR_REVIEW' ||
    snapshot.state === 'GOAL_RESTART';

  const modeModels = models.filter((m) => m.isBaseline || (m.mode === snapshot.mode && m.status !== 'archived'));
  const lawClock = getDisplayLawClock(snapshot.timeSeconds, snapshot.durationSeconds, snapshot.mode);
  const addedSec = snapshot.addedTimeSeconds ?? 0;
  const addedMins = addedSec > 0 ? Math.max(1, Math.round((addedSec * lawClock.scaleFactor) / 60)) : 0;
  const handleKickOffClick = () => {
    soundEngine.unlock();
    if (!soundMuted) {
      soundEngine.playWhistle('kickoff');
      soundEngine.playCrowdCheer(0.55);
    }
    void runAction(api.startMatch);
  };
  const rules: MatchRulesConfig = snapshot.rules ?? DEFAULT_MATCH_RULES;
  const blueLabel = teamNames?.blue ?? t('blue');
  const redLabel = teamNames?.red ?? t('red');
  const blueAlgo = describeTeamAlgorithm(
    snapshot.teams.blue.phase,
    snapshot.teams.blue.modifiers,
    snapshot.mode,
    rules.enableLongShots,
  );
  const redAlgo = describeTeamAlgorithm(
    snapshot.teams.red.phase,
    snapshot.teams.red.modifiers,
    snapshot.mode,
    rules.enableLongShots,
  );

  // Full-viewport Focus / Zoom broadcast mode with floating bottom taskbar dock
  if (focusMode) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-[#05080D]">
        {/* Top Broadcast Scoreboard Bar */}
        <div className="flex items-center justify-between border-b border-[#1B2635] bg-[#090E14] px-5 py-2">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3B82F6]" />
              <span className="text-sm font-semibold text-[#60A5FA]">{blueLabel}</span>
              <span className="hidden sm:inline font-mono text-[11px] text-[#64748B]">
                {snapshot.teams.blue.formation}
              </span>
            </div>
            <div
              data-testid="focus-scoreboard"
              className="flex items-baseline gap-2 rounded-md border border-[#243040] bg-[#0F151E] px-3 py-0.5 font-mono text-xl font-semibold tabular-nums text-[#F0F6FC]"
            >
              <span>{snapshot.score.blue}</span>
              <span className="text-[#475569]">:</span>
              <span>{snapshot.score.red}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline font-mono text-[11px] text-[#64748B]">
                {snapshot.teams.red.formation}
              </span>
              <span className="text-sm font-semibold text-[#F87171]">{redLabel}</span>
              <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
            </div>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span
              data-testid="focus-law-clock"
              className="inline-flex items-center gap-1.5 rounded border border-[#243040] bg-[#0F151E] px-2.5 py-1 text-sm font-semibold text-[#38BDF8]"
            >
              <span>{lawClock.formatted}</span>
              {addedMins > 0 && (
                <span
                  data-testid="stoppage-badge"
                  className={`rounded px-1 py-0.2 text-[11px] font-bold ${
                    snapshot.inStoppageTime
                      ? 'bg-[#713F12] text-[#FACC15] border border-[#CA8A04]'
                      : 'bg-[#132A1E] text-[#4ADE80]'
                  }`}
                >
                  +{addedMins}&apos;
                </span>
              )}
              <span className="text-[#64748B] font-normal">/ {lawClock.totalFormatted}</span>
            </span>
            <span className="hidden md:inline text-[11px] text-[#94A3B8]">
              {snapshot.mode} · {lawClock.scaleFactor.toFixed(1)}× · H{snapshot.half}
            </span>
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                snapshot.state === 'VAR_REVIEW'
                  ? 'bg-[#7C2D12] text-[#FDBA74] border border-[#EA580C]'
                  : snapshot.state === 'SET_PIECE'
                    ? 'bg-[#422006] text-[#FDE047]'
                    : 'bg-[#151D28] text-[#CBD5E1]'
              }`}
            >
              {localizeMatchState(snapshot.state, lang)}
            </span>
          </div>
        </div>

        {/* Expanded Pitch */}
        <div className="relative flex-1 flex items-center justify-center p-3 pb-20 overflow-hidden">
          <div className="relative w-full h-full max-w-[1680px]">
            <PitchCanvas
              pitch={snapshot.pitch}
              players={snapshot.players}
              ball={snapshot.ball}
              phases={{ blue: snapshot.teams.blue.phase, red: snapshot.teams.red.phase }}
              setPiece={snapshot.setPiece}
              varReview={snapshot.varReview}
              passingLanes={activePassingLanes}
              overlays={overlays}
              roleNotation={roleNotation}
              language={lang}
              selectedPlayerId={selectedId}
              hoveredPlayerId={hoveredId}
              onSelectPlayer={setSelectedId}
              onHoverPlayer={setHoveredId}
              zoom={zoomLevel}
              className="h-full w-full"
            />
            {snapshot.state === 'READY' && (
              <div
                data-testid="kickoff-overlay"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <div className="pointer-events-auto flex flex-col items-center gap-2.5 rounded-xl border border-[#2B3B4E] bg-[#0B1119]/[0.96] px-6 py-4 text-center shadow-2xl">
                  <div className="font-mono text-xs uppercase tracking-wider text-[#94A3B8]">
                    {blueLabel} vs {redLabel} · {snapshot.mode}
                  </div>
                  <p className="max-w-xs text-xs text-[#CBD5E1]">{t('kick_off_sub')}</p>
                  <button
                    type="button"
                    data-testid="kick-off-btn"
                    disabled={busy}
                    onClick={handleKickOffClick}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0284C7] px-5 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-[#0EA5E9] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>{t('kick_off')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <FocusDock
          snapshot={snapshot}
          busy={busy}
          zoom={zoomLevel}
          muted={soundMuted}
          showStamina={overlays.staminaBars}
          circleDisplayMode={overlays.circleDisplayMode}
          showLineLinks={overlays.lineLinks}
          onToggleStamina={() => setOverlays((prev) => ({ ...prev, staminaBars: !prev.staminaBars }))}
          onToggleCircleMode={() =>
            setOverlays((prev) => ({
              ...prev,
              circleDisplayMode: prev.circleDisplayMode === 'symbol' ? 'jersey' : 'symbol',
            }))
          }
          onToggleLineLinks={() => setOverlays((prev) => ({ ...prev, lineLinks: !prev.lineLinks }))}
          onToggleMute={handleToggleMute}
          onZoomChange={setZoomLevel}
          onSnapshotUpdate={onSnapshotUpdate}
          onExitFocus={() => setFocusMode(false)}
        />
      </div>
    );
  }

  const handleSelectPlayer = (id: string | null) => {
    setSelectedId(id);
    if (id) setRightTab('inspect');
  };

  return (
    <div className="mx-auto max-w-[1920px] px-2.5 pt-2 pb-8 space-y-2.5">
      {/* Compact Single-Row Broadcast Scoreboard & Control Bar */}
      <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 rounded-lg border border-[#1B2635] bg-[#0D131B] px-3 py-1.5">
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-start gap-2 sm:gap-3 w-full lg:w-auto min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="text-right leading-tight">
              <div className="text-[12px] font-semibold text-[#60A5FA]">{blueLabel}</div>
              <div className="text-[10px] font-mono text-[#64748B] whitespace-nowrap" data-testid="blue-formation-badge">
                {snapshot.teams.blue.formation} · {snapshot.teams.blue.tacticalPreset ?? 'balanced'}
              </div>
            </div>
            <div
              data-testid="scoreboard"
              className="flex items-baseline gap-1 rounded border border-[#1E2A3A] bg-[#070B10] px-2.5 py-0.5 font-mono text-xl font-semibold tabular-nums text-[#F0F6FC]"
            >
              <span>{snapshot.score.blue}</span>
              <span className="text-[#475569]">:</span>
              <span>{snapshot.score.red}</span>
            </div>
            <div className="leading-tight">
              <div className="text-[12px] font-semibold text-[#F87171]">{redLabel}</div>
              <div className="text-[10px] font-mono text-[#64748B] whitespace-nowrap" data-testid="red-formation-badge">
                {snapshot.teams.red.formation} · {snapshot.teams.red.tacticalPreset ?? 'balanced'}
              </div>
            </div>
          </div>

          <div className="h-7 w-px bg-[#1B2635] hidden sm:block shrink-0" />

          <div className="flex items-center font-mono tabular-nums whitespace-nowrap leading-tight">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-[#38BDF8]" data-testid="law-clock">
                  {lawClock.formatted}
                </span>
                {addedMins > 0 && (
                  <span
                    data-testid="stoppage-badge"
                    title={t('stoppage_time')}
                    className={`rounded px-1 py-0.2 text-[10px] font-bold ${
                      snapshot.inStoppageTime
                        ? 'bg-[#713F12] text-[#FACC15] border border-[#CA8A04]'
                        : 'bg-[#132A1E] text-[#4ADE80]'
                    }`}
                  >
                    +{addedMins}&apos;
                  </span>
                )}
                <span className="text-[10px] text-[#64748B]">
                  / {lawClock.totalFormatted} ({lawClock.scaleFactor.toFixed(1)}×)
                </span>
              </div>
              <div className="text-[10px] text-[#64748B]" data-testid="match-clock">
                {t('real_time')} {formatClock(snapshot.timeSeconds)} / {formatClock(snapshot.durationSeconds)} · H{snapshot.half} · {localizeMatchState(snapshot.state, lang)}
              </div>
            </div>
          </div>
        </div>

        {/* Compact Playback & Quick Overlay Controls */}
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-start sm:justify-end gap-1 w-full lg:w-auto">
          {isRunning ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(api.pauseMatch)}
              className="inline-flex items-center gap-1 rounded-md border border-[#243244] bg-[#131C27] px-2.5 py-1 text-[11px] font-semibold text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer"
            >
              <Pause className="h-3.5 w-3.5" />
              {t('pause')}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => (snapshot.state === 'READY' ? handleKickOffClick() : void runAction(api.startMatch))}
              className="inline-flex items-center gap-1 rounded-md bg-[#0284C7] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0EA5E9] transition-colors cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              {snapshot.state === 'PAUSED' ? t('resume') : snapshot.state === 'READY' ? t('kick_off') : t('btn_start_match')}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction(api.stopMatch)}
            title={t('stop')}
            aria-label={t('stop')}
            className="inline-flex items-center justify-center rounded-md border border-[#243244] bg-[#131C27] p-1.5 text-[#E6EDF3] hover:border-[#EF4444] transition-colors cursor-pointer"
          >
            <Square className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction(() => api.resetMatch())}
            title={t('reset')}
            aria-label={t('reset')}
            className="inline-flex items-center justify-center rounded-md border border-[#243244] bg-[#131C27] p-1.5 text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleSaveReplay()}
            title={t('save_replay')}
            aria-label={t('save_replay')}
            className="inline-flex items-center justify-center rounded-md border border-[#243244] bg-[#131C27] p-1.5 text-[#E6EDF3] hover:border-[#22C55E] transition-colors cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
          </button>

          <div className="h-5 w-px bg-[#1B2635] mx-0.5 hidden sm:block" />

          <button
            type="button"
            data-testid="open-highlights-btn"
            onClick={() => void handleOpenHighlights(null)}
            className="inline-flex items-center gap-1 rounded-md border border-[#CA8A04]/60 bg-[#231D0B] px-2 py-1 text-[11px] font-semibold text-[#FACC15] hover:border-[#FACC15] transition-colors cursor-pointer"
          >
            <Film className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{t('highlights_btn')}</span>
            {(snapshot.score.blue + snapshot.score.red) > 0 && (
              <span className="rounded bg-[#FACC15]/20 px-1 font-mono text-[10px] text-[#FACC15]">
                {snapshot.score.blue + snapshot.score.red}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenAnalysis}
            title={t('analyze')}
            aria-label={t('analyze')}
            className="inline-flex items-center gap-1 rounded-md border border-[#243244] bg-[#131C27] px-2 py-1 text-[11px] font-medium text-[#38BDF8] hover:border-[#38BDF8] transition-colors cursor-pointer"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">{t('analyze')}</span>
          </button>
          <button
            type="button"
            data-testid="sound-toggle-btn"
            onClick={handleToggleMute}
            className="inline-flex items-center justify-center rounded-md border border-[#243244] bg-[#131C27] p-1.5 text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer"
            title={soundMuted ? t('unmute_audio') : t('mute_audio')}
            aria-label={soundMuted ? t('unmute_audio') : t('mute_audio')}
          >
            {soundMuted ? <VolumeX className="h-3.5 w-3.5 text-[#64748B]" /> : <Volume2 className="h-3.5 w-3.5 text-[#38BDF8]" />}
          </button>
          <button
            type="button"
            data-testid="toggle-circle-mode-btn"
            aria-pressed={overlays.circleDisplayMode === 'symbol'}
            onClick={() =>
              setOverlays((prev) => ({
                ...prev,
                circleDisplayMode: prev.circleDisplayMode === 'symbol' ? 'jersey' : 'symbol',
              }))
            }
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              overlays.circleDisplayMode === 'symbol'
                ? 'border-[#38BDF8]/60 bg-[#0C2538] text-[#38BDF8]'
                : 'border-[#243244] bg-[#131C27] text-[#94A3B8] hover:text-[#E6EDF3]'
            }`}
            title={t('role_notation_title')}
          >
            <Tag className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{overlays.circleDisplayMode === 'symbol' ? t('circle_mode_symbol') : t('circle_mode_jersey')}</span>
          </button>
          <button
            type="button"
            data-testid="toggle-line-links-btn"
            aria-pressed={overlays.lineLinks}
            onClick={() => setOverlays((prev) => ({ ...prev, lineLinks: !prev.lineLinks }))}
            className={`inline-flex items-center justify-center rounded-md border p-1.5 transition-colors cursor-pointer ${
              overlays.lineLinks
                ? 'border-[#A78BFA]/60 bg-[#1B1530] text-[#C4B5FD]'
                : 'border-[#243244] bg-[#131C27] text-[#64748B] hover:text-[#E6EDF3]'
            }`}
            title={t('ov_lineLinks')}
            aria-label={t('line_links_toggle')}
          >
            <GitBranch className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="toggle-stamina-btn"
            aria-pressed={overlays.staminaBars}
            onClick={() => setOverlays((prev) => ({ ...prev, staminaBars: !prev.staminaBars }))}
            className={`inline-flex items-center justify-center rounded-md border p-1.5 transition-colors cursor-pointer ${
              overlays.staminaBars
                ? 'border-[#22C55E]/60 bg-[#0E2419] text-[#4ADE80]'
                : 'border-[#243244] bg-[#131C27] text-[#64748B] hover:text-[#E6EDF3]'
            }`}
            title={t('stamina_bars')}
            aria-label={t('toggle_stamina')}
          >
            <BatteryCharging className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="focus-mode-btn"
            onClick={() => setFocusMode(true)}
            title={t('focus_mode')}
            className="inline-flex items-center gap-1 rounded-md border border-[#0284C7]/60 bg-[#0C2538] px-2 py-1 text-[11px] font-semibold text-[#38BDF8] hover:bg-[#0284C7] hover:text-white transition-colors cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{t('focus_mode')}</span>
          </button>

          <div className="flex items-center rounded-md border border-[#243244] bg-[#070B10] p-0.5 shrink-0">
            {SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => void runAction(() => api.setMatchSpeed(spd))}
                className={`px-1.5 py-0.5 font-mono text-[10px] rounded transition-colors cursor-pointer ${
                  Math.abs(snapshot.speedMultiplier - spd) < 0.01
                    ? 'bg-[#1B2635] text-[#38BDF8] font-semibold'
                    : 'text-[#64748B] hover:text-[#E6EDF3]'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {saveNotice && (
        <div className="rounded-md border border-[#166534] bg-[#0F2418] px-3 py-1.5 text-xs text-[#86EFAC]">
          {saveNotice}
        </div>
      )}

      {/* Main Broadcast Arena — Pitch fills 65–75% of desktop viewport */}
      <div className="flex flex-col lg:flex-row gap-2.5 lg:h-[calc(100vh-118px)] lg:min-h-[560px] lg:max-h-[820px]">
        {/* Dominant Pitch Stage */}
        <div className="relative flex-1 min-w-0 h-[440px] sm:h-[520px] lg:h-full" data-testid="pitch-stage">
          <PitchCanvas
            pitch={snapshot.pitch}
            players={snapshot.players}
            ball={snapshot.ball}
            phases={{ blue: snapshot.teams.blue.phase, red: snapshot.teams.red.phase }}
            setPiece={snapshot.setPiece}
            varReview={snapshot.varReview}
            passingLanes={activePassingLanes}
            overlays={overlays}
            roleNotation={roleNotation}
            language={lang}
            selectedPlayerId={selectedId}
            hoveredPlayerId={hoveredId}
            onSelectPlayer={handleSelectPlayer}
            onHoverPlayer={setHoveredId}
            zoom={1}
          />
          {snapshot.state === 'READY' && (
            <div
              data-testid="kickoff-overlay"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              <div className="pointer-events-auto flex flex-col items-center gap-2.5 rounded-xl border border-[#2B3B4E] bg-[#090E14]/[0.96] px-6 py-4 text-center shadow-2xl">
                <div className="font-mono text-xs uppercase tracking-wider text-[#94A3B8]">
                  {blueLabel} vs {redLabel} · {snapshot.mode}
                </div>
                <p className="max-w-xs text-xs text-[#CBD5E1]">{t('kick_off_sub')}</p>
                <button
                  type="button"
                  data-testid="kick-off-btn"
                  disabled={busy}
                  onClick={handleKickOffClick}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0284C7] px-5 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-[#0EA5E9] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{t('kick_off')}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Tabbed Broadcast Right Sidebar */}
        <aside className="w-full lg:w-[320px] xl:w-[336px] shrink-0 flex flex-col rounded-lg border border-[#1B2635] bg-[#0D131B] overflow-hidden max-h-[540px] lg:max-h-none">
          <div className="grid grid-cols-3 border-b border-[#1B2635] bg-[#090E14] p-1 gap-1 shrink-0" role="tablist">
            {(
              [
                { id: 'stats', label: t('tab_stats') },
                { id: 'events', label: `${t('tab_events')} (${snapshot.totalEventsCount})` },
                { id: 'inspect', label: t('tab_inspect') },
              ] as const
            ).map((tab) => {
              const active = rightTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`sidebar-tab-${tab.id}`}
                  onClick={() => setRightTab(tab.id)}
                  className={`rounded px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#162130] text-[#38BDF8] font-semibold'
                      : 'text-[#7C8DA4] hover:text-[#E2E8F0]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {rightTab === 'stats' && (
              <LiveStatsPanel
                blueLabel={blueLabel}
                redLabel={redLabel}
                blueStats={snapshot.stats.blue}
                redStats={snapshot.stats.red}
                blueScore={snapshot.score.blue}
                redScore={snapshot.score.red}
                momentumSeries={snapshot.momentumSeries}
              />
            )}

            {rightTab === 'events' && (
              <ul className="space-y-1.5 text-xs">
                {[...snapshot.events].reverse().map((ev) => {
                  const isReplayable =
                    ev.type === 'GOAL' ||
                    ev.type === 'LONG_SHOT' ||
                    ev.type === 'SHOT_ATTEMPTED' ||
                    ev.type === 'GK_PARRY' ||
                    ev.type === 'GK_CATCH' ||
                    ev.type === 'VAR_DECISION';
                  return (
                    <li
                      key={ev.id}
                      className="flex items-baseline justify-between gap-2 border-b border-[#151E2A] pb-1.5 last:border-b-0"
                    >
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[#64748B]">
                          {getDisplayLawClock(ev.timeSeconds, snapshot.durationSeconds, snapshot.mode).formatted}
                        </span>
                        <span
                          className={`truncate ${
                            ev.type === 'GOAL'
                              ? 'font-semibold text-[#4ADE80]'
                              : ev.type === 'RED_CARD'
                                ? 'font-bold text-[#F87171]'
                                : ev.type === 'SUBSTITUTION'
                                  ? 'font-semibold text-[#2DD4BF]'
                                  : ev.type === 'VAR_CHECK' || ev.type === 'VAR_DECISION'
                                    ? 'font-semibold text-[#FB923C]'
                                    : ev.type === 'YELLOW_CARD'
                                      ? 'font-semibold text-[#FACC15]'
                                      : ev.type === 'OFFSIDE' || ev.type === 'FOUL' || ev.type === 'FREE_KICK' || ev.type === 'PENALTY_KICK'
                                        ? 'text-[#FDE047]'
                                        : ev.type === 'GK_CATCH' || ev.type === 'GK_PARRY'
                                          ? 'text-[#22D3EE]'
                                          : ev.type === 'LONG_SHOT'
                                            ? 'text-[#A78BFA]'
                                            : ev.type === 'SAVE' || ev.type === 'CORNER_KICK' || ev.type === 'THROW_IN' || ev.type === 'GOAL_KICK'
                                              ? 'text-[#FBBF24]'
                                              : ev.type === 'CROSS_ATTEMPTED' || ev.type === 'THROUGH_BALL'
                                                ? 'text-[#38BDF8]'
                                                : ev.type === 'PLAYER_RECOVERY'
                                                  ? 'text-[#FB923C]'
                                                  : ev.team === 'blue'
                                                    ? 'text-[#93C5FD]'
                                                    : ev.team === 'red'
                                                      ? 'text-[#FCA5A5]'
                                                      : 'text-[#CBD5E1]'
                          }`}
                        >
                          {localizeEventDesc(ev.description, lang)}
                        </span>
                      </div>
                      {isReplayable && (
                        <button
                          type="button"
                          onClick={() => void handleOpenHighlights(ev.id)}
                          className="shrink-0 rounded border border-[#243244] bg-[#131C27] px-1.5 py-0.5 font-mono text-[10px] text-[#FACC15] hover:border-[#FACC15] cursor-pointer"
                        >
                          {t('replay_event_btn')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {rightTab === 'inspect' && (
              <PlayerInspector
                embedded
                player={activePlayer}
                phase={activePlayer ? snapshot.teams[activePlayer.team].phase : undefined}
                roleNotation={roleNotation}
                onClear={() => {
                  setSelectedId(null);
                  setRightTab('stats');
                }}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Below-the-Fold Configuration, Tactics & Overlays Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 pt-1">
        <div className="lg:col-span-7 flex flex-col gap-3">
          {/* Match Configuration & Team Tactics */}
          <div className="rounded-lg border border-[#1B2635] bg-[#0D131B] p-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#94A3B8]">{t('game_mode_seed')}</label>
                <div className="flex items-center gap-1 rounded-md border border-[#243040] bg-[#0B1017] p-1">
                  {(['5v5', '7v7', '11v11'] as GameMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => void handleModeChange(m)}
                      className={`flex-1 rounded py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                        snapshot.mode === m
                          ? 'bg-[#1E2937] text-[#38BDF8] font-semibold'
                          : 'text-[#64748B] hover:text-[#E6EDF3]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  <input
                    aria-label="Match duration seconds"
                    type="number"
                    min={30}
                    max={5400}
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value)}
                    placeholder="Sec"
                    title={`${OFFICIAL_MATCH_MINUTES[snapshot.mode]}m law clock compressed`}
                    className="w-16 min-w-0 rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1 text-xs font-mono text-[#E6EDF3]"
                  />
                  <input
                    aria-label="Match seed"
                    type="number"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    placeholder="Seed"
                    title="RNG Seed"
                    className="min-w-0 flex-1 rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1 text-xs font-mono text-[#E6EDF3]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApplySeedDuration()}
                    className="shrink-0 rounded-md border border-[#243040] bg-[#151D28] px-2.5 py-1 text-xs text-[#E6EDF3] hover:border-[#38BDF8] cursor-pointer"
                  >
                    {t('apply')}
                  </button>
                </div>
                <div className="text-[10px] font-mono text-[#64748B]">
                  {OFFICIAL_MATCH_MINUTES[snapshot.mode]}m law ÷ {(Number(durationInput || 180) / 60).toFixed(1)}m = {(OFFICIAL_MATCH_MINUTES[snapshot.mode] / Math.max(0.5, Number(durationInput || 180) / 60)).toFixed(1)}×
                </div>
              </div>

              <div className="space-y-2 min-w-0">
                <label htmlFor="blue-ctrl" className="block text-xs font-medium text-[#60A5FA]">
                  {t('blue_ctrl_tactics')}
                </label>
                <select
                  id="blue-ctrl"
                  value={snapshot.teams.blue.controller === 'ppo' && snapshot.teams.blue.modelId ? snapshot.teams.blue.modelId : 'scripted-baseline-v2'}
                  onChange={(e) => {
                    const v = e.target.value;
                    void handleTeamController('blue', v === 'scripted-baseline-v2' ? 'scripted' : 'ppo', v === 'scripted-baseline-v2' ? null : v);
                  }}
                  className="w-full min-w-0 rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-xs text-[#E6EDF3]"
                >
                  {modeModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayLabel ?? m.name} {m.isBaseline ? '(Baseline)' : `(${m.totalSteps} steps)`}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-1.5 min-w-0">
                  <select
                    aria-label="Blue formation"
                    data-testid="blue-formation-select"
                    value={snapshot.teams.blue.formation}
                    onChange={(e) => void runAction(() => api.setTeamFormation('blue', e.target.value as FormationId))}
                    className="w-full min-w-0 rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1.5 text-xs font-mono text-[#E6EDF3]"
                  >
                    {formations.map((f) => (
                      <option key={f.id} value={f.id}>{f.id}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Blue tactical preset"
                    value={snapshot.teams.blue.tacticalPreset ?? 'balanced'}
                    onChange={(e) => void handlePresetChange('blue', e.target.value as TacticalPresetId)}
                    className="w-full min-w-0 rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1.5 text-xs text-[#E6EDF3]"
                  >
                    {TACTICAL_PRESET_LIST.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2 min-w-0">
                <label htmlFor="red-ctrl" className="block text-xs font-medium text-[#F87171]">
                  {t('red_ctrl_tactics')}
                </label>
                <select
                  id="red-ctrl"
                  value={snapshot.teams.red.controller === 'ppo' && snapshot.teams.red.modelId ? snapshot.teams.red.modelId : 'scripted-baseline-v2'}
                  onChange={(e) => {
                    const v = e.target.value;
                    void handleTeamController('red', v === 'scripted-baseline-v2' ? 'scripted' : 'ppo', v === 'scripted-baseline-v2' ? null : v);
                  }}
                  className="w-full min-w-0 rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-xs text-[#E6EDF3]"
                >
                  {modeModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayLabel ?? m.name} {m.isBaseline ? '(Baseline)' : `(${m.totalSteps} steps)`}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-1.5 min-w-0">
                  <select
                    aria-label="Red formation"
                    data-testid="red-formation-select"
                    value={snapshot.teams.red.formation}
                    onChange={(e) => void runAction(() => api.setTeamFormation('red', e.target.value as FormationId))}
                    className="w-full min-w-0 rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1.5 text-xs font-mono text-[#E6EDF3]"
                  >
                    {formations.map((f) => (
                      <option key={f.id} value={f.id}>{f.id}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Red tactical preset"
                    value={snapshot.teams.red.tacticalPreset ?? 'balanced'}
                    onChange={(e) => void handlePresetChange('red', e.target.value as TacticalPresetId)}
                    className="w-full min-w-0 rounded-md border border-[#243040] bg-[#0B1017] px-2 py-1.5 text-xs text-[#E6EDF3]"
                  >
                    {TACTICAL_PRESET_LIST.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#64748B]">
              {t('live_formation_note')}
            </div>

            <div className="border-t border-[#1E2937] pt-3">
              <button
                type="button"
                onClick={() => setShowSliders((s) => !s)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {showSliders ? t('hide_sliders') : t('show_sliders')}
              </button>

              {showSliders && (
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {(['blue', 'red'] as TeamSide[]).map((side) => {
                    const mods = snapshot.teams[side].modifiers;
                    const isPPO = snapshot.teams[side].controller === 'ppo';
                    return (
                      <div key={side} className="rounded-md border border-[#1E2937] bg-[#0B1017] p-3 space-y-2">
                        <div className={`text-xs font-semibold ${side === 'blue' ? 'text-[#60A5FA]' : 'text-[#F87171]'}`}>
                          {side === 'blue' ? blueLabel : redLabel} ({isPPO ? t('modifiers_ppo') : t('modifiers_live')})
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                          {SLIDER_DEFS.map((sd) => (
                            <label key={sd.key} className="space-y-0.5 text-[11px]">
                              <div className="flex justify-between text-[#94A3B8]">
                                <span>{t(sd.key)}</span>
                                <span className="font-mono tabular-nums text-[#E6EDF3]">{mods[sd.key].toFixed(2)}</span>
                              </div>
                              <input
                                type="range"
                                disabled={isPPO}
                                min={-1}
                                max={1}
                                step={0.05}
                                value={mods[sd.key]}
                                onChange={(e) => void handleSliderChange(side, sd.key, Number(e.target.value))}
                                className="w-full accent-[#38BDF8] disabled:opacity-40 cursor-pointer"
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Gameplay Balance Sliders (Realism ↔ Arcade) & Tactical Bench */}
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3" data-testid="gameplay-balance-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F0F6FC]">
                <Gauge className="h-3.5 w-3.5 text-[#38BDF8]" />
                {t('gameplay_balance_title')}
              </div>
              <div className="flex items-center gap-1 rounded-md border border-[#243040] bg-[#0B1017] p-0.5">
                {(['realistic', 'balanced', 'arcade'] as GameplayPresetId[]).map((pid) => {
                  const p = GAMEPLAY_PRESETS[pid];
                  const active =
                    Math.abs((rules.gkReflex ?? 0.7) - p.gkReflex) < 0.04 &&
                    Math.abs((rules.shotPower ?? 1.12) - p.shotPower) < 0.05;
                  return (
                    <button
                      key={pid}
                      type="button"
                      data-testid={`preset-${pid}-btn`}
                      onClick={() => void handleGameplayPreset(pid)}
                      className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1E2937] text-[#38BDF8] font-semibold'
                          : 'text-[#64748B] hover:text-[#E6EDF3]'
                      }`}
                    >
                      {pid === 'realistic' ? t('preset_realistic') : pid === 'balanced' ? t('preset_balanced') : t('preset_arcade')}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-5 text-[11px]">
              {(
                [
                  { key: 'gkReflex', label: t('gk_reflex'), min: 0.3, max: 1.0, step: 0.05, fmt: (v: number) => `${Math.round(v * 100)}%` },
                  { key: 'shotPower', label: t('shot_power'), min: 0.75, max: 1.4, step: 0.05, fmt: (v: number) => `${v.toFixed(2)}×` },
                  { key: 'finishingAccuracy', label: t('finishing_acc'), min: 0.7, max: 1.5, step: 0.05, fmt: (v: number) => `${v.toFixed(2)}×` },
                  { key: 'matchTempo', label: t('match_tempo'), min: 0.8, max: 1.3, step: 0.05, fmt: (v: number) => `${v.toFixed(2)}×` },
                  { key: 'staminaDrain', label: t('stamina_drain'), min: 0.0, max: 2.0, step: 0.1, fmt: (v: number) => `${v.toFixed(1)}×` },
                ] as const
              ).map((s) => {
                const val = rules[s.key] ?? DEFAULT_MATCH_RULES[s.key];
                return (
                  <label key={s.key} className="space-y-1">
                    <div className="flex justify-between text-[#94A3B8]">
                      <span>{s.label}</span>
                      <span className="font-mono tabular-nums text-[#E6EDF3]">{s.fmt(val)}</span>
                    </div>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={val}
                      onChange={(e) => void handleGameplaySlider(s.key, Number(e.target.value))}
                      className="w-full accent-[#38BDF8] cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1E2937] pt-2.5 text-xs">
              <label className="flex items-center gap-2 text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.enableAutoSubs ?? true}
                  onChange={() => void handleRuleToggle('enableAutoSubs')}
                  className="h-3.5 w-3.5 accent-[#38BDF8]"
                />
                <span>{t('auto_subs')}</span>
              </label>

              <div className="flex items-center gap-2">
                {(['blue', 'red'] as TeamSide[]).map((side) => {
                  const maxSubs = snapshot.mode === '11v11' ? 5 : 3;
                  const used = snapshot.stats[side].substitutions ?? 0;
                  const queued = snapshot.pendingSubs?.[side] ?? 0;
                  const tired = [...snapshot.players]
                    .filter((p) => p.team === side && p.group !== 'GK' && !p.sentOff && !p.subWalkPhase)
                    .sort((a, b) => a.stamina - b.stamina)[0];
                  const lowPct = tired ? Math.round(tired.stamina * 100) : 100;
                  return (
                    <button
                      key={side}
                      type="button"
                      data-testid={`sub-${side}-btn`}
                      disabled={busy || used + queued >= maxSubs || !tired}
                      onClick={() => void runAction(() => api.substitutePlayer(side, tired?.id))}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium disabled:opacity-40 transition-colors cursor-pointer ${
                        side === 'blue'
                          ? 'border-[#1D4ED8]/60 bg-[#0B172A] text-[#60A5FA] hover:border-[#60A5FA]'
                          : 'border-[#B91C1C]/60 bg-[#230E12] text-[#F87171] hover:border-[#F87171]'
                      }`}
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>
                        {side === 'blue' ? t('sub_blue') : t('sub_red')} ({used}/{maxSubs}) · {lowPct}%
                      </span>
                      {queued > 0 && (
                        <span className="rounded bg-[#0284C7]/25 px-1 py-0.2 font-mono text-[10px] text-[#38BDF8]">
                          +{queued} {t('sub_queued')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Match Rules & VAR + AI Football Algorithm */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-[#1B2635] bg-[#0D131B] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F0F6FC]">
                <Shield className="h-3.5 w-3.5 text-[#FBBF24]" />
                {t('rules_var_title')}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex items-center gap-2 text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rules.enableOffside}
                    onChange={() => void handleRuleToggle('enableOffside')}
                    className="h-3.5 w-3.5 accent-[#38BDF8]"
                  />
                  <span>{t('offside_rule')}</span>
                </label>
                <label className="flex items-center gap-2 text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rules.enableFouls}
                    onChange={() => void handleRuleToggle('enableFouls')}
                    className="h-3.5 w-3.5 accent-[#38BDF8]"
                  />
                  <span>{t('fouls_rule')}</span>
                </label>
                <label className="flex items-center gap-2 text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rules.enableVar}
                    onChange={() => void handleRuleToggle('enableVar')}
                    className="h-3.5 w-3.5 accent-[#38BDF8]"
                  />
                  <span>{t('var_rule')}</span>
                </label>
                <label className="flex items-center gap-2 text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rules.enableLongShots}
                    onChange={() => void handleRuleToggle('enableLongShots')}
                    className="h-3.5 w-3.5 accent-[#38BDF8]"
                  />
                  <span>{t('long_shots_rule')}</span>
                </label>
              </div>
              <div className="text-[11px] text-[#64748B]">
                {t('rules_mode_note')}
              </div>
            </div>

            <div className="rounded-lg border border-[#1B2635] bg-[#0D131B] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F0F6FC]">
                <Cpu className="h-3.5 w-3.5 text-[#38BDF8]" />
                {t('ai_algo_title')}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                <div className="rounded border border-[#1B2635] bg-[#070B10] p-2 space-y-0.5">
                  <div className="font-sans font-semibold text-[#60A5FA]">{blueLabel}</div>
                  <div className="text-[#CBD5E1] truncate">{localizePhase(blueAlgo.phase, lang)}</div>
                  <div className="text-[#64748B] truncate">{blueAlgo.pressingMode}</div>
                  <div className="text-[#64748B] truncate">{blueAlgo.lineHeight} · {blueAlgo.tempo}</div>
                  <div className="text-[#38BDF8] truncate">{blueAlgo.passingStrategy}</div>
                </div>
                <div className="rounded border border-[#1B2635] bg-[#070B10] p-2 space-y-0.5">
                  <div className="font-sans font-semibold text-[#F87171]">{redLabel}</div>
                  <div className="text-[#CBD5E1] truncate">{localizePhase(redAlgo.phase, lang)}</div>
                  <div className="text-[#64748B] truncate">{redAlgo.pressingMode}</div>
                  <div className="text-[#64748B] truncate">{redAlgo.lineHeight} · {redAlgo.tempo}</div>
                  <div className="text-[#F87171] truncate">{redAlgo.passingStrategy}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Play-Style Mechanisms */}
          <div className="rounded-lg border border-[#1B2635] bg-[#0D131B] p-4 space-y-3" data-testid="playstyle-panel">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F0F6FC]">
                <Sparkles className="h-3.5 w-3.5 text-[#A78BFA]" />
                {t('playstyle_title')}
              </div>
              <p className="mt-0.5 text-[11px] text-[#64748B]">{t('playstyle_desc')}</p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {PLAY_STYLE_DEFS.map(({ key, labelKey }) => {
                const checked = Boolean(rules[key] ?? DEFAULT_MATCH_RULES[key]);
                return (
                  <label
                    key={key}
                    className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 cursor-pointer select-none transition-colors ${
                      checked
                        ? 'border-[#38BDF8]/40 bg-[#0C1F2E] text-[#E6EDF3]'
                        : 'border-[#1B2635] bg-[#070B10] text-[#94A3B8] hover:text-[#E6EDF3]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => void handleRuleToggle(key)}
                      className="h-3.5 w-3.5 accent-[#38BDF8]"
                    />
                    <span>{t(labelKey)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Below-the-Fold Column: Saved Option Bundles & Overlays */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          {/* Saved Option Bundles ("Bộ tùy chọn") */}
          <div className="rounded-lg border border-[#1B2635] bg-[#0D131B] p-4 space-y-3" data-testid="option-presets-panel">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F0F6FC]">
                  <Bookmark className="h-3.5 w-3.5 text-[#38BDF8]" />
                  {t('presets_title')}
                </div>
                <p className="mt-0.5 text-[11px] text-[#64748B]">{t('presets_desc')}</p>
              </div>
              {presetNotice && (
                <span className="rounded border border-[#166534] bg-[#0F2418] px-2.5 py-0.5 text-[11px] text-[#86EFAC]">
                  {presetNotice}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                data-testid="preset-name-input"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveBundle();
                }}
                placeholder={t('preset_name_placeholder')}
                className="min-w-[200px] flex-1 rounded-md border border-[#243040] bg-[#0B1017] px-3 py-1.5 text-xs text-[#E6EDF3] placeholder-[#475569]"
              />
              <button
                type="button"
                data-testid="save-preset-btn"
                disabled={!presetName.trim() || busy}
                onClick={() => void handleSaveBundle()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0EA5E9] disabled:opacity-40 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {t('save_bundle')}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {optionPresets.map((preset) => (
                <div
                  key={preset.id}
                  data-testid={`preset-card-${preset.id}`}
                  className="flex flex-col justify-between gap-2 rounded-md border border-[#1E2937] bg-[#0B1017] p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-[#E6EDF3]">{preset.name}</span>
                        {preset.isBuiltin && (
                          <span className="shrink-0 rounded bg-[#1E2937] px-1.5 py-0.5 text-[10px] font-medium text-[#94A3B8]">
                            {t('builtin_badge')}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#64748B]">
                        {preset.mode} · {preset.blueFormation} vs {preset.redFormation} · {(preset.language ?? 'en').toUpperCase()} · {(preset.roleNotation?.mode ?? 'en').toUpperCase()}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleApplyBundle(preset)}
                      className="rounded border border-[#0284C7]/60 bg-[#0C2538] px-2.5 py-1 text-[11px] font-semibold text-[#38BDF8] hover:bg-[#0284C7] hover:text-white cursor-pointer"
                    >
                      {t('apply_bundle')}
                    </button>
                    {!preset.isBuiltin && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleOverwriteBundle(preset)}
                          className="rounded border border-[#243040] bg-[#151D28] px-2 py-1 text-[11px] text-[#CBD5E1] hover:border-[#38BDF8] cursor-pointer"
                        >
                          {t('update_bundle')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteBundle(preset)}
                          title={t('delete')}
                          className="rounded border border-[#243040] bg-[#151D28] p-1 text-[#94A3B8] hover:border-[#7F1D1D] hover:text-[#F87171] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Toggleable Debug Overlays & Role Notation */}
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#94A3B8]">{t('ai_overlays_title')}</h3>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setOverlays((prev) => ({
                      ...prev,
                      jerseyNumbers: true, velocityVectors: true, ballTrajectory: true, targetPositions: true,
                      formationAnchors: true, playerRoles: true, tacticalPhase: true, passingLanes: true,
                      pressingAssignments: true, movementIntentions: true, ballPossession: true, stuckWarnings: true,
                      staminaBars: true, lineLinks: true,
                    }))
                  }
                  className="text-[#38BDF8] hover:underline cursor-pointer"
                >
                  {t('enable_all')}
                </button>
                <button
                  type="button"
                  onClick={() => setOverlays(DEFAULT_OVERLAYS)}
                  className="text-[#64748B] hover:text-[#E6EDF3] cursor-pointer"
                >
                  {t('defaults')}
                </button>
              </div>
            </div>

            {/* Role Notation & Circle Display Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#1E2937] bg-[#0B1017] px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[#94A3B8]">{t('role_notation_title')}:</span>
                <div className="flex items-center rounded border border-[#243040] bg-[#0F151E] p-0.5">
                  {(['en', 'vn', 'custom'] as RoleNotationMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-testid={`notation-mode-${m}`}
                      onClick={() => updateRoleNotation({ ...roleNotation, mode: m })}
                      className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer ${
                        roleNotation.mode === m
                          ? 'bg-[#1E2937] text-[#38BDF8] font-semibold'
                          : 'text-[#64748B] hover:text-[#E6EDF3]'
                      }`}
                    >
                      {m === 'en' ? t('role_notation_en') : m === 'vn' ? t('role_notation_vn') : t('role_notation_custom')}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowSymbolEditor((s) => !s)}
                  className="inline-flex items-center gap-1 rounded border border-[#243040] bg-[#151D28] px-2 py-0.5 text-[11px] text-[#CBD5E1] hover:border-[#38BDF8] cursor-pointer"
                >
                  <Edit3 className="h-3 w-3" />
                  {t('customize_symbols')}
                </button>
              </div>
              <span className="text-[10px] font-mono text-[#64748B]">
                CB → EN:{ROLE_LABELS_EN.CB} · VN:{ROLE_LABELS_VN.CB}
              </span>
            </div>

            {showSymbolEditor && (
              <div className="rounded-md border border-[#1E2937] bg-[#0B1017] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#94A3B8]">{t('notation_hint')}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateRoleNotation({
                        ...roleNotation,
                        mode: 'custom',
                        customMap: { ...ROLE_LABELS_VN },
                      })
                    }
                    className="shrink-0 text-[#38BDF8] hover:underline cursor-pointer"
                  >
                    {t('reset_vn_defaults')}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6 text-[11px]">
                  {ALL_PLAYER_ROLES.map((role: PlayerRole) => (
                    <label key={role} className="space-y-0.5">
                      <span className="block font-mono text-[10px] text-[#64748B]">{role}</span>
                      <input
                        type="text"
                        maxLength={5}
                        value={roleNotation.customMap[role] ?? ROLE_LABELS_VN[role]}
                        onChange={(e) =>
                          updateRoleNotation({
                            ...roleNotation,
                            mode: 'custom',
                            customMap: { ...roleNotation.customMap, [role]: e.target.value },
                          })
                        }
                        className="w-full rounded border border-[#243040] bg-[#0F151E] px-1.5 py-0.5 font-mono text-[11px] text-[#E6EDF3]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {OVERLAY_KEYS.map(({ key, labelKey }) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={overlays[key]}
                    onChange={(e) => setOverlays((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="h-3.5 w-3.5 rounded border-[#334358] bg-[#0B1017] accent-[#38BDF8]"
                  />
                  <span>{t(labelKey)}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {highlightReplay && (
        <HighlightReplayModal
          replay={highlightReplay}
          initialEventId={highlightEventId}
          roleNotation={roleNotation}
          circleDisplayMode={overlays.circleDisplayMode}
          lineLinks={overlays.lineLinks}
          onClose={() => setHighlightReplay(null)}
        />
      )}
    </div>
  );
};
