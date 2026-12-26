import React from 'react';
import { ArrowRight, Play, Cpu, Database, Film, FlaskConical, BarChart3 } from 'lucide-react';
import type { NavTab } from '../components/Header';
import { formatClock, type LabSummary } from '../utils/api';
import { localizeMatchState, localizePhase, useI18n } from '../utils/i18n';

interface DashboardPageProps {
  summary: LabSummary | null;
  onNavigate: (tab: NavTab) => void;
  onOpenReplay: (id: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  summary,
  onNavigate,
  onOpenReplay,
}) => {
  const { t, lang } = useI18n();
  const match = summary?.match;
  const training = summary?.training;
  const models = summary?.models ?? [];
  const replays = summary?.replays ?? [];
  const runs = summary?.trainingRuns ?? [];
  const experiments = summary?.experiments ?? [];

  const trainedModels = models.filter((m) => !m.isBaseline && m.status !== 'archived');
  const champion = trainedModels.find((m) => m.status === 'champion');
  const bestModel =
    champion ??
    trainedModels
      .filter((m) => m.latestEval !== null)
      .sort((a, b) => (b.latestEval?.winRate ?? 0) - (a.latestEval?.winRate ?? 0))[0] ??
    models[0];

  const latestReplay = replays[0];

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-7 space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-[#1E2937] pb-5">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-[#F0F6FC]">
            Football AI Lab 2D
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#94A3B8]">
            {t('dash_subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('simulation')}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0EA5E9] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {t('btn_start_match')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('training')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Cpu className="h-3.5 w-3.5" />
            {t('nav_training')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('experiments')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            {t('exp_new')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analysis')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            {t('nav_analysis')}
          </button>
          {latestReplay && (
            <button
              type="button"
              onClick={() => onOpenReplay(latestReplay.id)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Film className="h-3.5 w-3.5" />
              {lang === 'vi' ? 'Replay mới nhất' : 'Latest replay'}
            </button>
          )}
        </div>
      </div>

      {/* Live Key Metrics Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
          <div className="text-xs font-medium text-[#94A3B8]">{t('dash_active_match')}</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F0F6FC]">
            {match ? `${match.score.blue} – ${match.score.red}` : '—'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] font-mono tabular-nums">
            {match ? `${match.mode} · ${formatClock(match.timeSeconds)} · ${localizeMatchState(match.state, lang)}` : t('loading')}
          </div>
        </div>

        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
          <div className="text-xs font-medium text-[#94A3B8]">{t('dash_ppo_trainer')}</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F0F6FC]">
            {training ? training.totalSteps.toLocaleString() : '0'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] font-mono tabular-nums">
            {training ? `${training.status} · ${training.config.numWorkers}W · ${training.envFps} fps` : 'Idle'}
          </div>
        </div>

        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
          <div className="text-xs font-medium text-[#94A3B8]">{t('dash_models_champ')}</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F0F6FC]">
            {trainedModels.length}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] truncate">
            {bestModel ? `${champion ? 'Champ: ' : 'Top: '}${bestModel.displayLabel ?? bestModel.name}` : 'Baseline active'}
          </div>
        </div>

        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4">
          <div className="text-xs font-medium text-[#94A3B8]">{t('dash_experiments')}</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F0F6FC]">
            {experiments.length}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B] font-mono tabular-nums">
            {runs.length} {lang === 'vi' ? 'lượt chạy' : `recorded run${runs.length === 1 ? '' : 's'}`}
          </div>
        </div>

        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 col-span-2 lg:col-span-1">
          <div className="text-xs font-medium text-[#94A3B8]">{t('dash_saved_replays')}</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F0F6FC]">
            {replays.length}
          </div>
          <div className="mt-1.5 text-[11px] text-[#64748B]">
            ./data/replays
          </div>
        </div>
      </div>

      {/* Main Split: Live Team Shape + Recent Replays */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-[#1E2937] bg-[#0F151E] p-5">
          <div className="flex items-center justify-between gap-4 border-b border-[#1E2937] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('dash_live_shape')}</h2>
              <p className="mt-0.5 text-xs text-[#64748B]">{t('dash_live_shape_sub')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('simulation')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer whitespace-nowrap"
            >
              {t('dash_inspect_pitch')}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {match ? (
            <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#60A5FA]">
                  Blue ({match.teams.blue.formation} · {match.teams.blue.tacticalPreset ?? 'balanced'})
                </div>
                <dl className="divide-y divide-[#1A2431] text-xs font-mono tabular-nums">
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('insp_phase')}</dt>
                    <dd className="text-[#E6EDF3]">{localizePhase(match.teams.blue.phase, lang)}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('possession')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.blue.possessionPct.toFixed(1)}%</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('passes')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.blue.passesCompleted} / {match.stats.blue.passesAttempted}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('shots')} / {t('saves')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.blue.shots} / {match.stats.blue.saves}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('avg_width')} / {t('avg_spacing')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.blue.avgFormationWidth.toFixed(1)}m / {match.stats.blue.avgPlayerSeparation.toFixed(1)}m</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('stuck_orbits')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.blue.stuckRecoveries} / {match.stats.blue.orbitDetections}</dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#F87171]">
                  Red ({match.teams.red.formation} · {match.teams.red.tacticalPreset ?? 'balanced'})
                </div>
                <dl className="divide-y divide-[#1A2431] text-xs font-mono tabular-nums">
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('insp_phase')}</dt>
                    <dd className="text-[#E6EDF3]">{localizePhase(match.teams.red.phase, lang)}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('possession')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.red.possessionPct.toFixed(1)}%</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('passes')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.red.passesCompleted} / {match.stats.red.passesAttempted}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('shots')} / {t('saves')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.red.shots} / {match.stats.red.saves}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('avg_width')} / {t('avg_spacing')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.red.avgFormationWidth.toFixed(1)}m / {match.stats.red.avgPlayerSeparation.toFixed(1)}m</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-[#7C8DA4] font-sans">{t('stuck_orbits')}</dt>
                    <dd className="text-[#E6EDF3]">{match.stats.red.stuckRecoveries} / {match.stats.red.orbitDetections}</dd>
                  </div>
                </dl>
              </div>
            </div>
          ) : (
            <p className="mt-6 text-sm text-[#64748B]">{t('connecting')}</p>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-[#1E2937] bg-[#0F151E] p-5">
          <div className="flex items-center justify-between gap-4 border-b border-[#1E2937] pb-3">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('dash_recent_matches')}</h2>
            <button
              type="button"
              onClick={() => onNavigate('replay')}
              className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
            >
              {t('dash_view_all')}
            </button>
          </div>

          {replays.length === 0 ? (
            <p className="mt-5 text-xs text-[#64748B]">{t('dash_no_replays')}</p>
          ) : (
            <ul className="mt-2 divide-y divide-[#1A2431]">
              {replays.slice(0, 5).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[#E6EDF3]">{r.id}</div>
                    <div className="font-mono text-[11px] tabular-nums text-[#64748B]">
                      {r.mode} · {r.finalScore.blue}–{r.finalScore.red} · {formatClock(r.durationSeconds)} · {r.eventCount} {t('events')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenReplay(r.id)}
                    className="shrink-0 rounded-md border border-[#243040] px-2.5 py-1 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] transition-colors cursor-pointer"
                  >
                    {t('nav_replay')}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 border-t border-[#1E2937] pt-3 flex items-center justify-between text-xs text-[#7C8DA4]">
            <span className="inline-flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5" />
              {lang === 'vi' ? 'Lưu trữ cục bộ offline đang bật' : 'Local offline storage active'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('models')}
              className="text-[#38BDF8] hover:underline cursor-pointer"
            >
              {t('nav_models')}
            </button>
          </div>
        </div>
      </div>

      {/* Recent Training Runs Table */}
      <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#1E2937] px-5 py-3">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('dash_recent_runs')}</h2>
          <button
            type="button"
            onClick={() => onNavigate('training')}
            className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
          >
            {t('dash_open_training')}
          </button>
        </div>
        {runs.length === 0 ? (
          <p className="px-5 py-4 text-xs text-[#64748B]">{t('dash_no_runs')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] font-sans text-[#7C8DA4]">
                  <th className="px-4 py-2.5 text-left font-medium">Run ID</th>
                  <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  <th className="px-4 py-2.5 text-left font-medium">Mode / Stage</th>
                  <th className="px-4 py-2.5 text-right font-medium">Workers</th>
                  <th className="px-4 py-2.5 text-right font-medium">Steps</th>
                  <th className="px-4 py-2.5 text-right font-medium">Env FPS</th>
                  <th className="px-4 py-2.5 text-right font-medium">Eval W%</th>
                  <th className="px-4 py-2.5 text-right font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2431]">
                {runs.slice(0, 5).map((run) => (
                  <tr key={run.id} className="hover:bg-[#131B26]">
                    <td className="px-4 py-2.5 text-[#E6EDF3]">{run.id}</td>
                    <td className={`px-4 py-2.5 ${run.status === 'COMPLETED' ? 'text-[#4ADE80]' : run.status === 'FAILED' ? 'text-[#F87171]' : 'text-[#94A3B8]'}`}>
                      {run.status}
                    </td>
                    <td className="px-4 py-2.5 text-[#94A3B8]">{run.mode} · S{run.stage}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.numWorkers}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.totalSteps.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.avgEnvFps.toFixed(0)}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.evalWinRate !== null ? `${run.evalWinRate.toFixed(1)}%` : '—'}</td>
                    <td className="px-4 py-2.5 text-right text-[#94A3B8]">{run.elapsedSeconds.toFixed(1)}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Three-Layer Architecture Summary */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 border-t border-[#1E2937] pt-5">
        <div>
          <h3 className="text-xs font-semibold text-[#F0F6FC]">{t('dash_layer_a')}</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{t('dash_layer_a_desc')}</p>
        </div>
        <div>
          <h3 className="text-xs font-semibold text-[#F0F6FC]">{t('dash_layer_b')}</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{t('dash_layer_b_desc')}</p>
        </div>
        <div>
          <h3 className="text-xs font-semibold text-[#F0F6FC]">{t('dash_layer_c')}</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{t('dash_layer_c_desc')}</p>
        </div>
      </div>
    </div>
  );
};
