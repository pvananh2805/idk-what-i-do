import React from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Minimize2,
  ZoomIn,
  Languages,
  Shield,
  Volume2,
  VolumeX,
  RefreshCw,
  BatteryCharging,
} from 'lucide-react';
import { getFormationsForMode } from '../sim/formations';
import { getTacticalPreset, TACTICAL_PRESET_LIST, type TacticalPresetId } from '../sim/tactics';
import {
  DEFAULT_MATCH_RULES,
  GAMEPLAY_PRESETS,
  type FormationId,
  type GameplayPresetId,
  type MatchRulesConfig,
  type TeamSide,
} from '../sim/types';
import { api, type LiveMatchSnapshot } from '../utils/api';
import { useI18n } from '../utils/i18n';
import { soundEngine } from '../utils/sound';

interface FocusDockProps {
  snapshot: LiveMatchSnapshot;
  busy: boolean;
  zoom: number;
  muted: boolean;
  showStamina?: boolean;
  circleDisplayMode?: 'jersey' | 'symbol';
  showLineLinks?: boolean;
  onToggleStamina?: () => void;
  onToggleCircleMode?: () => void;
  onToggleLineLinks?: () => void;
  onToggleMute: () => void;
  onZoomChange: (zoom: number) => void;
  onSnapshotUpdate: (snap: LiveMatchSnapshot) => void;
  onExitFocus: () => void;
}

const SPEEDS = [0.5, 1, 2, 4];

export const FocusDock: React.FC<FocusDockProps> = ({
  snapshot,
  busy,
  zoom,
  muted,
  showStamina = true,
  circleDisplayMode = 'jersey',
  showLineLinks = true,
  onToggleStamina,
  onToggleCircleMode,
  onToggleLineLinks,
  onToggleMute,
  onZoomChange,
  onSnapshotUpdate,
  onExitFocus,
}) => {
  const { lang, toggleLang, t } = useI18n();
  const formations = getFormationsForMode(snapshot.mode);
  const rules: MatchRulesConfig = snapshot.rules ?? DEFAULT_MATCH_RULES;

  const isRunning =
    snapshot.state === 'PLAYING' ||
    snapshot.state === 'KICKOFF' ||
    snapshot.state === 'SET_PIECE' ||
    snapshot.state === 'VAR_REVIEW' ||
    snapshot.state === 'GOAL_RESTART';

  const run = async (fn: () => Promise<LiveMatchSnapshot>) => {
    const next = await fn();
    onSnapshotUpdate(next);
  };

  const handleFormation = (team: TeamSide, formation: FormationId) => {
    void run(() => api.setTeamFormation(team, formation));
  };

  const handlePreset = (team: TeamSide, presetId: TacticalPresetId) => {
    const preset = getTacticalPreset(presetId);
    void run(() => api.setTeamTactics(team, presetId, preset.modifiers));
  };

  const toggleRule = (key: keyof Pick<MatchRulesConfig, 'enableOffside' | 'enableFouls' | 'enableVar' | 'enableLongShots'>) => {
    void run(() => api.setRules({ [key]: !rules[key] }));
  };

  return (
    <div
      data-testid="focus-dock"
      className="fixed bottom-3 left-1/2 z-[60] -translate-x-1/2 max-w-[98vw] rounded-xl border border-[#2B3B4E] bg-[#0B1119]/[0.96] px-3 py-2 shadow-2xl"
    >
      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar whitespace-nowrap">
        {/* Playback */}
        <div className="flex items-center gap-1.5 pr-2 border-r border-[#1E2937]">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (!isRunning) {
                soundEngine.unlock();
                if (!muted && snapshot.state === 'READY') soundEngine.playWhistle('kickoff');
              }
              void run(isRunning ? api.pauseMatch : api.startMatch);
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              isRunning
                ? 'border border-[#243040] bg-[#151D28] text-[#E6EDF3] hover:border-[#38BDF8]'
                : 'bg-[#0284C7] text-white hover:bg-[#0EA5E9]'
            }`}
            title={isRunning ? t('pause') : t('resume')}
          >
            {isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isRunning ? t('pause') : snapshot.state === 'PAUSED' ? t('resume') : snapshot.state === 'READY' ? t('kick_off') : t('btn_start_match')}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => api.resetMatch())}
            className="inline-flex items-center justify-center rounded-md border border-[#243040] bg-[#151D28] p-1.5 text-[#CBD5E1] hover:border-[#38BDF8] hover:text-white transition-colors cursor-pointer"
            title={t('reset')}
            aria-label={t('reset')}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center rounded-md border border-[#243040] bg-[#080C12] p-0.5">
            {SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => void run(() => api.setMatchSpeed(spd))}
                className={`px-1.5 py-0.5 font-mono text-[11px] rounded transition-colors cursor-pointer ${
                  Math.abs(snapshot.speedMultiplier - spd) < 0.01
                    ? 'bg-[#1E2937] text-[#38BDF8] font-semibold'
                    : 'text-[#64748B] hover:text-[#E6EDF3]'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>

        {/* Zoom control */}
        <div className="flex items-center gap-1.5 pr-2 border-r border-[#1E2937]">
          <ZoomIn className="h-3.5 w-3.5 text-[#38BDF8]" />
          <input
            type="range"
            aria-label={t('zoom')}
            min={1}
            max={2.2}
            step={0.1}
            value={zoom}
            onChange={(e) => onZoomChange(Number(e.target.value))}
            className="w-20 accent-[#38BDF8] cursor-pointer"
          />
          <span className="font-mono text-[11px] tabular-nums text-[#E6EDF3] w-8 text-right">
            {zoom.toFixed(1)}x
          </span>
        </div>

        {/* Blue live formation & tactics */}
        <div className="flex items-center gap-1 pr-2 border-r border-[#1E2937]">
          <span className="text-[11px] font-semibold text-[#60A5FA] mr-0.5">Blue</span>
          <select
            aria-label="Focus Blue formation"
            value={snapshot.teams.blue.formation}
            onChange={(e) => handleFormation('blue', e.target.value as FormationId)}
            className="rounded border border-[#243040] bg-[#080C12] px-1.5 py-1 text-[11px] font-mono text-[#E6EDF3]"
          >
            {formations.map((f) => (
              <option key={f.id} value={f.id}>{f.id}</option>
            ))}
          </select>
          <select
            aria-label="Focus Blue preset"
            value={snapshot.teams.blue.tacticalPreset ?? 'balanced'}
            onChange={(e) => handlePreset('blue', e.target.value as TacticalPresetId)}
            className="rounded border border-[#243040] bg-[#080C12] px-1.5 py-1 text-[11px] text-[#E6EDF3] max-w-[112px]"
          >
            {TACTICAL_PRESET_LIST.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        {/* Red live formation & tactics */}
        <div className="flex items-center gap-1 pr-2 border-r border-[#1E2937]">
          <span className="text-[11px] font-semibold text-[#F87171] mr-0.5">Red</span>
          <select
            aria-label="Focus Red formation"
            value={snapshot.teams.red.formation}
            onChange={(e) => handleFormation('red', e.target.value as FormationId)}
            className="rounded border border-[#243040] bg-[#080C12] px-1.5 py-1 text-[11px] font-mono text-[#E6EDF3]"
          >
            {formations.map((f) => (
              <option key={f.id} value={f.id}>{f.id}</option>
            ))}
          </select>
          <select
            aria-label="Focus Red preset"
            value={snapshot.teams.red.tacticalPreset ?? 'balanced'}
            onChange={(e) => handlePreset('red', e.target.value as TacticalPresetId)}
            className="rounded border border-[#243040] bg-[#080C12] px-1.5 py-1 text-[11px] text-[#E6EDF3] max-w-[112px]"
          >
            {TACTICAL_PRESET_LIST.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        {/* Quick VAR / Rules toggle */}
        <div className="flex items-center gap-1 pr-2 border-r border-[#1E2937]">
          <Shield className="h-3.5 w-3.5 text-[#94A3B8] mr-0.5" />
          <button
            type="button"
            onClick={() => toggleRule('enableVar')}
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
              rules.enableVar
                ? 'border-[#0EA5E9]/60 bg-[#0C2538] text-[#38BDF8]'
                : 'border-[#243040] bg-[#080C12] text-[#64748B]'
            }`}
          >
            VAR
          </button>
          <button
            type="button"
            onClick={() => toggleRule('enableOffside')}
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
              rules.enableOffside && snapshot.mode !== '5v5'
                ? 'border-[#0EA5E9]/60 bg-[#0C2538] text-[#38BDF8]'
                : 'border-[#243040] bg-[#080C12] text-[#64748B]'
            }`}
            title={t('offside_rule')}
          >
            OFF
          </button>
          <button
            type="button"
            onClick={() => toggleRule('enableFouls')}
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
              rules.enableFouls
                ? 'border-[#0EA5E9]/60 bg-[#0C2538] text-[#38BDF8]'
                : 'border-[#243040] bg-[#080C12] text-[#64748B]'
            }`}
            title={t('fouls_rule')}
          >
            FK
          </button>
          <button
            type="button"
            onClick={() => toggleRule('enableLongShots')}
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
              rules.enableLongShots && snapshot.mode !== '5v5'
                ? 'border-[#0EA5E9]/60 bg-[#0C2538] text-[#38BDF8]'
                : 'border-[#243040] bg-[#080C12] text-[#64748B]'
            }`}
            title={t('long_shots_rule')}
          >
            LS
          </button>
        </div>

        {/* Quick Sub & Gameplay Preset */}
        <div className="flex items-center gap-1 pr-2 border-r border-[#1E2937]">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => api.substitutePlayer('blue'))}
            className="inline-flex items-center gap-1 rounded border border-[#1D4ED8]/60 bg-[#0B172A] px-1.5 py-0.5 text-[10px] font-mono text-[#60A5FA] hover:border-[#60A5FA] cursor-pointer"
            title="Queue sub for tired Blue player at next stoppage"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            B{(snapshot.pendingSubs?.blue ?? 0) > 0 ? `+${snapshot.pendingSubs?.blue}` : ''}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => api.substitutePlayer('red'))}
            className="inline-flex items-center gap-1 rounded border border-[#B91C1C]/60 bg-[#230E12] px-1.5 py-0.5 text-[10px] font-mono text-[#F87171] hover:border-[#F87171] cursor-pointer"
            title="Queue sub for tired Red player at next stoppage"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            R{(snapshot.pendingSubs?.red ?? 0) > 0 ? `+${snapshot.pendingSubs?.red}` : ''}
          </button>
          {(['realistic', 'balanced', 'arcade'] as GameplayPresetId[]).map((pid) => {
            const p = GAMEPLAY_PRESETS[pid];
            const active = Math.abs((rules.gkReflex ?? 0.7) - p.gkReflex) < 0.04 && Math.abs((rules.shotPower ?? 1.12) - p.shotPower) < 0.05;
            return (
              <button
                key={pid}
                type="button"
                onClick={() =>
                  void run(() =>
                    api.setRules({
                      gkReflex: p.gkReflex,
                      shotPower: p.shotPower,
                      finishingAccuracy: p.finishingAccuracy,
                      matchTempo: p.matchTempo,
                      staminaDrain: p.staminaDrain,
                    }),
                  )
                }
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                  active
                    ? 'border-[#38BDF8]/70 bg-[#0C2538] text-[#38BDF8] font-semibold'
                    : 'border-[#243040] bg-[#080C12] text-[#64748B] hover:text-[#E6EDF3]'
                }`}
              >
                {pid === 'realistic' ? 'RL' : pid === 'balanced' ? 'BL' : 'AR'}
              </button>
            );
          })}
        </div>

        {/* Sound, Overlays, Language & Exit Focus */}
        <div className="flex items-center gap-1.5">
          {onToggleCircleMode && (
            <button
              type="button"
              onClick={onToggleCircleMode}
              className={`rounded-md border px-2 py-1 text-[10px] font-mono transition-colors cursor-pointer ${
                circleDisplayMode === 'symbol'
                  ? 'border-[#38BDF8]/70 bg-[#0C2538] text-[#38BDF8]'
                  : 'border-[#243040] bg-[#151D28] text-[#94A3B8]'
              }`}
              title={circleDisplayMode === 'symbol' ? t('circle_mode_symbol') : t('circle_mode_jersey')}
            >
              {circleDisplayMode === 'symbol' ? t('circle_mode_symbol') : t('circle_mode_jersey')}
            </button>
          )}
          {onToggleLineLinks && (
            <button
              type="button"
              onClick={onToggleLineLinks}
              aria-pressed={showLineLinks}
              className={`rounded-md border px-2 py-1 text-[10px] font-mono transition-colors cursor-pointer ${
                showLineLinks
                  ? 'border-[#38BDF8]/70 bg-[#0C2538] text-[#38BDF8]'
                  : 'border-[#243040] bg-[#151D28] text-[#64748B]'
              }`}
              title={t('ov_lineLinks')}
            >
              {t('line_links_toggle')}
            </button>
          )}
          {onToggleStamina && (
            <button
              type="button"
              onClick={onToggleStamina}
              aria-pressed={showStamina}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-mono transition-colors cursor-pointer ${
                showStamina
                  ? 'border-[#22C55E]/60 bg-[#0E2419] text-[#4ADE80]'
                  : 'border-[#243040] bg-[#151D28] text-[#64748B]'
              }`}
              title={t('stamina_bars')}
            >
              <BatteryCharging className="h-3 w-3" />
              <span>{t('toggle_stamina')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            className="inline-flex items-center justify-center rounded-md border border-[#243040] bg-[#151D28] p-1.5 text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer"
            title={muted ? t('unmute_audio') : t('mute_audio')}
            aria-label={muted ? t('unmute_audio') : t('mute_audio')}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5 text-[#64748B]" /> : <Volume2 className="h-3.5 w-3.5 text-[#38BDF8]" />}
          </button>

          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center gap-1 rounded-md border border-[#243040] bg-[#151D28] px-2 py-1 text-[11px] font-mono text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer"
          >
            <Languages className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>{lang === 'en' ? 'VI' : 'EN'}</span>
          </button>

          <button
            type="button"
            onClick={onExitFocus}
            className="inline-flex items-center gap-1 rounded-md border border-[#334358] bg-[#1A2433] px-2.5 py-1.5 text-xs font-semibold text-[#E6EDF3] hover:border-[#F87171] hover:text-white transition-colors cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>{t('exit_focus')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
