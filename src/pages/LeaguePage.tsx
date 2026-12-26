import React, { useEffect, useMemo, useState } from 'react';
import {
  Trophy,
  Play,
  FastForward,
  RotateCcw,
  Eye,
  Plus,
  Trash2,
  CheckCircle2,
  X,
  Cpu,
  BarChart3,
  Shield,
  History,
  Settings,
  Users,
  Award,
  Calendar,
} from 'lucide-react';
import type { LeagueClub, SeasonRecord } from '../../server/leagueManager';
import type { ModelRecord } from '../../server/store';
import { getFormationsForMode } from '../sim/formations';
import { TACTICAL_PRESET_LIST, type TacticalPresetId } from '../sim/tactics';
import type { ControllerKind, FormationId, GameMode } from '../sim/types';
import { api, type LeagueState } from '../utils/api';
import { useI18n } from '../utils/i18n';

interface LeaguePageProps {
  models?: ModelRecord[];
  onWatchMatch: (opts: {
    homeName: string;
    awayName: string;
    mode: GameMode;
    seed: number;
    homeFormation: FormationId;
    awayFormation: FormationId;
    homePreset: TacticalPresetId;
    awayPreset: TacticalPresetId;
    homeController?: ControllerKind;
    awayController?: ControllerKind;
    homeModelId?: string | null;
    awayModelId?: string | null;
  }) => void;
}

type LeagueTab = 'overview' | 'standings' | 'fixtures' | 'clubs' | 'power' | 'stats' | 'history' | 'settings';

const MODES: GameMode[] = ['5v5', '7v7', '11v11'];
const COLOR_PALETTE = ['#2563EB', '#DC2626', '#0891B2', '#16A34A', '#7C3AED', '#EA580C', '#D97706', '#EC4899'];

export const LeaguePage: React.FC<LeaguePageProps> = ({ models = [], onWatchMatch }) => {
  const { t, lang } = useI18n();
  const [league, setLeague] = useState<LeagueState | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<LeagueTab>('overview');
  const [selectedRound, setSelectedRound] = useState<number | 'all'>('all');
  const [error, setError] = useState<string | null>(null);
  const [showAddClub, setShowAddClub] = useState(false);

  // Add club form state
  const [clubName, setClubName] = useState('');
  const [clubShort, setClubShort] = useState('');
  const [clubColor, setClubColor] = useState('#0891B2');
  const [clubFormation, setClubFormation] = useState<FormationId>('4-3-3');
  const [clubPreset, setClubPreset] = useState<TacticalPresetId>('high_press');
  const [clubController, setClubController] = useState<ControllerKind>('scripted');
  const [clubModelId, setClubModelId] = useState<string>('');

  // Settings form state
  const [compNameInput, setCompNameInput] = useState('');
  const [formatInput, setFormatInput] = useState<'single' | 'double'>('single');

  useEffect(() => {
    api
      .getLeagueState()
      .then((data) => {
        setLeague(data);
        setCompNameInput(data.competitionName ?? 'AI Premier Football League');
        setFormatInput(data.format ?? 'single');
        const fms = getFormationsForMode(data.mode);
        if (fms.length > 0) setClubFormation(fms[0].id);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  const availableFormations = useMemo(
    () => getFormationsForMode(league?.mode ?? '11v11'),
    [league?.mode],
  );

  const ppoModels = useMemo(
    () => models.filter((m) => !m.isBaseline && m.status !== 'archived' && (!league || m.mode === league.mode)),
    [models, league],
  );

  useEffect(() => {
    if (league && !availableFormations.some((f) => f.id === clubFormation)) {
      setClubFormation(availableFormations[0].id);
    }
  }, [league, availableFormations, clubFormation]);

  const clubMap = useMemo(() => {
    const m = new Map<string, LeagueClub>();
    for (const c of league?.clubs ?? []) m.set(c.id, c);
    return m;
  }, [league]);

  const fixturesByRound = useMemo(() => {
    const groups = new Map<number, LeagueState['fixtures']>();
    for (const f of league?.fixtures ?? []) {
      if (selectedRound !== 'all' && f.round !== selectedRound) continue;
      const arr = groups.get(f.round) ?? [];
      arr.push(f);
      groups.set(f.round, arr);
    }
    return [...groups.entries()].sort((a, b) => a[0] - b[0]);
  }, [league, selectedRound]);

  const powerRankings = useMemo(() => {
    if (!league) return [];
    return [...league.clubs].sort((a, b) => b.elo - a.elo);
  }, [league]);

  const runAction = async (fn: () => Promise<LeagueState>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      setLeague(next);
      setCompNameInput(next.competitionName ?? 'AI Premier Football League');
      setFormatInput(next.format ?? 'single');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'League request failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAddClub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clubName.trim()) return;
    await runAction(() =>
      api.addLeagueClub({
        name: clubName.trim(),
        shortName: clubShort.trim() || undefined,
        color: clubColor,
        formation: clubFormation,
        tacticalPreset: clubPreset,
        controller: clubController === 'ppo' && clubModelId ? 'ppo' : 'scripted',
        modelId: clubController === 'ppo' && clubModelId ? clubModelId : null,
      }),
    );
    setClubName('');
    setClubShort('');
    setShowAddClub(false);
    setSelectedRound('all');
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(() => api.updateLeagueConfig({ competitionName: compNameInput, format: formatInput }));
  };

  const allPlayed = league ? league.fixtures.every((f) => f.played) : false;
  const completedFixturesCount = league ? league.fixtures.filter((f) => f.played).length : 0;
  const leader = league?.clubs[0];

  if (!league) {
    return (
      <div className="mx-auto max-w-[1440px] px-5 py-12 text-sm text-[#94A3B8]">
        {error ? `Error: ${error}` : lang === 'vi' ? 'Đang tải AI Football League…' : 'Loading AI Football League…'}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col gap-4 rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Trophy className="h-5 w-5 text-[#FBBF24]" />
            <h1 className="text-xl font-semibold text-[#F0F6FC]">{league.competitionName}</h1>
            <span className="rounded border border-[#243040] bg-[#0B1017] px-2 py-0.5 font-mono text-[11px] text-[#38BDF8]">
              S{league.season} · {league.mode} · {league.format === 'double' ? (lang === 'vi' ? 'Lượt đi & về (2x)' : 'Double Round') : (lang === 'vi' ? 'Vòng tròn (1x)' : 'Single Round')}
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-[#166534]/60 bg-[#0F2418] px-2 py-0.5 text-[10px] font-medium text-[#86EFAC]">
              <CheckCircle2 className="h-3 w-3" />
              {t('league_saved')}
            </span>
          </div>
          <p className="text-xs text-[#94A3B8] max-w-2xl">{t('league_desc')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-[#243040] bg-[#0B1017] p-0.5">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelectedRound('all');
                  void runAction(() => api.resetLeague({ mode: m, format: league.format }));
                }}
                className={`rounded px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                  league.mode === m
                    ? 'bg-[#1E2937] text-[#38BDF8] font-semibold'
                    : 'text-[#64748B] hover:text-[#E6EDF3]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={busy || allPlayed}
            onClick={() => void runAction(api.simulateLeagueRound)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0EA5E9] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            {busy ? (lang === 'vi' ? 'Đang chạy…' : 'Simulating…') : t('sim_round')}
          </button>

          <button
            type="button"
            disabled={busy || allPlayed}
            onClick={() => void runAction(api.simulateLeagueSeason)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#151D28] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <FastForward className="h-3.5 w-3.5" />
            {t('sim_season')}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSelectedRound('all');
              void runAction(() => api.resetLeague({ mode: league.mode, format: league.format }));
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#151D28] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:border-[#FBBF24] transition-colors cursor-pointer"
            title={lang === 'vi' ? 'Lưu mùa giải vào lịch sử và bắt đầu mùa mới' : 'Archive season & start new season'}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('new_season')}
          </button>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#1E2937] pb-2">
        {[
          { id: 'overview' as LeagueTab, label: lang === 'vi' ? 'Tổng quan' : 'Overview', icon: Trophy },
          { id: 'standings' as LeagueTab, label: t('standings'), icon: Award },
          { id: 'fixtures' as LeagueTab, label: t('fixtures'), icon: Calendar },
          { id: 'clubs' as LeagueTab, label: lang === 'vi' ? 'Quản lý CLB' : 'Clubs', icon: Users },
          { id: 'power' as LeagueTab, label: lang === 'vi' ? 'Xếp hạng Elo AI' : 'AI Power Ranking', icon: Shield },
          { id: 'stats' as LeagueTab, label: lang === 'vi' ? 'Thống kê giải' : 'Statistics Center', icon: BarChart3 },
          { id: 'history' as LeagueTab, label: lang === 'vi' ? 'Lịch sử mùa giải' : 'Season History', icon: History },
          { id: 'settings' as LeagueTab, label: lang === 'vi' ? 'Cài đặt giải' : 'Competition Settings', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0284C7]/20 text-[#38BDF8] border border-[#0284C7]/50'
                  : 'text-[#94A3B8] hover:bg-[#151D28] hover:text-[#E6EDF3]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-md border border-[#7F1D1D] bg-[#240F12] px-4 py-2 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Quick Metrics Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-1">
              <div className="text-xs text-[#94A3B8]">{lang === 'vi' ? 'Đội đầu bảng' : 'League Leader'}</div>
              <div className="flex items-center gap-2 text-base font-semibold text-[#F0F6FC]">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: leader?.color ?? '#38BDF8' }} />
                <span className="truncate">{leader?.name ?? '—'}</span>
              </div>
              <div className="font-mono text-xs text-[#38BDF8]">{leader ? `${leader.points} pts · +${leader.goalDiff} GD` : ''}</div>
            </div>

            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-1">
              <div className="text-xs text-[#94A3B8]">{lang === 'vi' ? 'Tiến độ mùa giải' : 'Season Progress'}</div>
              <div className="text-base font-semibold font-mono text-[#F0F6FC]">
                {completedFixturesCount} / {league.fixtures.length} {lang === 'vi' ? 'trận' : 'matches'}
              </div>
              <div className="w-full bg-[#1E2937] h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-[#38BDF8] h-full transition-all"
                  style={{ width: `${Math.round((completedFixturesCount / Math.max(1, league.fixtures.length)) * 100)}%` }}
                />
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-1">
              <div className="text-xs text-[#94A3B8]">{lang === 'vi' ? 'Đội tham gia' : 'Participating Clubs'}</div>
              <div className="text-base font-semibold font-mono text-[#F0F6FC]">{league.clubs.length} Clubs</div>
              <div className="text-[11px] text-[#64748B]">{league.mode} · {league.format}</div>
            </div>

            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-1">
              <div className="text-xs text-[#94A3B8]">{lang === 'vi' ? 'Số bàn thắng ghi được' : 'Total Goals Scored'}</div>
              <div className="text-base font-semibold font-mono text-[#F0F6FC]">
                {league.clubs.reduce((sum, c) => sum + c.goalsFor, 0)} {lang === 'vi' ? 'bàn' : 'goals'}
              </div>
              <div className="text-[11px] text-[#64748B]">
                {(league.clubs.reduce((sum, c) => sum + c.goalsFor, 0) / Math.max(1, completedFixturesCount)).toFixed(2)} goals/match
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Standings Preview */}
            <div className="lg:col-span-7 rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#1E2937] px-4 py-3">
                <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('standings')}</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('standings')}
                  className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
                >
                  {lang === 'vi' ? 'Xem đầy đủ →' : 'View full table →'}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] text-[#64748B]">
                      <th className="py-2 pl-3 pr-2 text-left font-medium">#</th>
                      <th className="py-2 px-2 text-left font-medium">{t('club')}</th>
                      <th className="py-2 px-2 text-center font-medium">{t('played')}</th>
                      <th className="py-2 px-2 text-center font-medium">{t('gd')}</th>
                      <th className="py-2 pl-2 pr-3 text-center font-semibold text-[#E6EDF3]">{t('pts')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2431]">
                    {league.clubs.slice(0, 6).map((club, idx) => (
                      <tr key={club.id} className="hover:bg-[#141D29]">
                        <td className="py-2 pl-3 pr-2 font-mono text-[#94A3B8]">{idx + 1}</td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: club.color }} />
                            <span className="font-semibold text-[#F0F6FC]">{club.name}</span>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-[#CBD5E1]">{club.played}</td>
                        <td className="py-2 px-2 text-center font-mono text-[#CBD5E1]">
                          {club.goalDiff > 0 ? `+${club.goalDiff}` : club.goalDiff}
                        </td>
                        <td className="py-2 pl-2 pr-3 text-center font-mono font-semibold text-[#38BDF8]">{club.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent / Upcoming Matches */}
            <div className="lg:col-span-5 rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#F0F6FC]">{lang === 'vi' ? 'Trận đấu gần đây & Sắp tới' : 'Fixtures & Recent Results'}</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('fixtures')}
                  className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
                >
                  {lang === 'vi' ? 'Xem lịch →' : 'View fixtures →'}
                </button>
              </div>

              <div className="space-y-2">
                {league.fixtures.slice(0, 5).map((f) => {
                  const home = clubMap.get(f.homeId);
                  const away = clubMap.get(f.awayId);
                  if (!home || !away) return null;
                  return (
                    <div
                      key={f.id}
                      className="rounded-md border border-[#1E2937] bg-[#0B1017] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
                        <span className="truncate text-[#E6EDF3]">{home.name}</span>
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: home.color }} />
                      </div>

                      <div className="rounded bg-[#151D28] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#F0F6FC] min-w-[44px] text-center">
                        {f.played ? `${f.homeGoals} - ${f.awayGoals}` : `R${f.round}`}
                      </div>

                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: away.color }} />
                        <span className="truncate text-[#E6EDF3]">{away.name}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onWatchMatch({
                            homeName: home.name,
                            awayName: away.name,
                            mode: league.mode,
                            seed: f.seed,
                            homeFormation: home.formation,
                            awayFormation: away.formation,
                            homePreset: home.tacticalPreset,
                            awayPreset: away.tacticalPreset,
                            homeController: home.controller,
                            awayController: away.controller,
                            homeModelId: home.modelId,
                            awayModelId: away.modelId,
                          })
                        }
                        className="shrink-0 p-1 text-[#38BDF8] hover:bg-[#151D28] rounded cursor-pointer"
                        title={t('watch_live')}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: STANDINGS */}
      {activeTab === 'standings' && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden">
          <div className="border-b border-[#1E2937] px-4 py-3">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('standings')} — {league.competitionName} (S{league.season})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] text-[#64748B]">
                  <th className="py-2.5 pl-4 pr-2 text-left font-medium">#</th>
                  <th className="py-2.5 px-2 text-left font-medium">{t('club')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('formation')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('played')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('won')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('drawn')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('lost')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('gf')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('ga')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('gd')}</th>
                  <th className="py-2.5 px-2 text-center font-semibold text-[#E6EDF3]">{t('pts')}</th>
                  <th className="py-2.5 pl-2 pr-4 text-right font-medium">{t('form')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2431]">
                {league.clubs.map((club, idx) => (
                  <tr key={club.id} className={`hover:bg-[#141D29] ${idx === 0 ? 'bg-[#0E1E2B]/40' : ''}`}>
                    <td className="py-2.5 pl-4 pr-2 font-mono text-[#94A3B8]">
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-semibold ${
                          idx === 0
                            ? 'bg-[#FBBF24]/20 text-[#FBBF24]'
                            : idx < 4
                              ? 'bg-[#0284C7]/15 text-[#38BDF8]'
                              : 'text-[#64748B]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: club.color }} />
                        <div>
                          <div className="font-semibold text-[#F0F6FC]">{club.name}</div>
                          <div className="text-[10px] font-mono text-[#64748B]">Elo: {club.elo}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-[11px] text-[#CBD5E1]">{club.formation}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#CBD5E1]">{club.played}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#86EFAC]">{club.won}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#94A3B8]">{club.drawn}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#FCA5A5]">{club.lost}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#CBD5E1]">{club.goalsFor}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#CBD5E1]">{club.goalsAgainst}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#E6EDF3]">
                      {club.goalDiff > 0 ? `+${club.goalDiff}` : club.goalDiff}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-sm font-semibold text-[#38BDF8]">{club.points}</td>
                    <td className="py-2.5 pl-2 pr-4 text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        {club.form.length === 0 ? (
                          <span className="text-[10px] font-mono text-[#475569]">—</span>
                        ) : (
                          club.form.map((res, fi) => (
                            <span
                              key={fi}
                              className={`inline-flex h-4 w-4 items-center justify-center rounded-[3px] font-mono text-[9px] font-bold ${
                                res === 'W'
                                  ? 'bg-[#166534] text-[#86EFAC]'
                                  : res === 'D'
                                    ? 'bg-[#334155] text-[#CBD5E1]'
                                    : 'bg-[#7F1D1D] text-[#FCA5A5]'
                              }`}
                            >
                              {res}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: FIXTURES */}
      {activeTab === 'fixtures' && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-[#1E2937] pb-3">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('fixtures')} & Results</h2>
            <select
              aria-label="Filter round"
              value={selectedRound}
              onChange={(e) => setSelectedRound(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              className="rounded border border-[#243040] bg-[#0B1017] px-2.5 py-1 text-xs font-mono text-[#E6EDF3]"
            >
              <option value="all">{lang === 'vi' ? 'Tất cả vòng đấu' : 'All rounds'}</option>
              {Array.from({ length: league.totalRounds }, (_, i) => i + 1).map((r) => (
                <option key={r} value={r}>
                  {t('round')} {r}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-4">
            {fixturesByRound.map(([roundNum, matches]) => (
              <div key={roundNum} className="space-y-2 rounded-md border border-[#1E2937] bg-[#0B1017] p-3">
                <div className="font-mono text-xs font-semibold uppercase text-[#38BDF8]">
                  {t('round')} {roundNum}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                  {matches.map((f) => {
                    const home = clubMap.get(f.homeId);
                    const away = clubMap.get(f.awayId);
                    if (!home || !away) return null;
                    return (
                      <div
                        key={f.id}
                        className="rounded border border-[#243040] bg-[#151D28] p-3 flex flex-col gap-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: home.color }} />
                            <span className="truncate font-medium text-[#E6EDF3]">{home.name}</span>
                          </div>
                          <span className="font-mono text-[11px] text-[#64748B]">H</span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: away.color }} />
                            <span className="truncate font-medium text-[#E6EDF3]">{away.name}</span>
                          </div>
                          <span className="font-mono text-[11px] text-[#64748B]">A</span>
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-[#243040]">
                          <span className="rounded bg-[#0B1017] px-2 py-0.5 font-mono text-xs font-bold text-[#F0F6FC]">
                            {f.played ? `${f.homeGoals} - ${f.awayGoals}` : 'Upcoming'}
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              onWatchMatch({
                                homeName: home.name,
                                awayName: away.name,
                                mode: league.mode,
                                seed: f.seed,
                                homeFormation: home.formation,
                                awayFormation: away.formation,
                                homePreset: home.tacticalPreset,
                                awayPreset: away.tacticalPreset,
                                homeController: home.controller,
                                awayController: away.controller,
                                homeModelId: home.modelId,
                                awayModelId: away.modelId,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded bg-[#0C2538] border border-[#0284C7]/60 px-2.5 py-1 text-[11px] font-medium text-[#38BDF8] hover:bg-[#0284C7] hover:text-white transition-colors cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            <span>{t('watch_live')}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: CLUBS */}
      {activeTab === 'clubs' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{lang === 'vi' ? 'Quản lý đội bóng & AI Controller' : 'Club Registry & AI Controllers'}</h2>
            <button
              type="button"
              onClick={() => setShowAddClub((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#0284C7]/60 bg-[#0C2538] px-3 py-1.5 text-xs font-semibold text-[#38BDF8] hover:bg-[#0284C7] hover:text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('add_club')}
            </button>
          </div>

          {showAddClub && (
            <form onSubmit={(e) => void handleAddClub(e)} className="rounded-lg border border-[#0284C7]/50 bg-[#0F151E] p-4 space-y-3">
              <div className="text-sm font-semibold text-[#F0F6FC]">{lang === 'vi' ? 'Thêm câu lạc bộ mới' : 'Register New Club'}</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 text-xs">
                <label className="space-y-1">
                  <span className="text-[#94A3B8]">{lang === 'vi' ? 'Tên CLB' : 'Club Name'}</span>
                  <input
                    type="text"
                    required
                    value={clubName}
                    onChange={(e) => setClubName(e.target.value)}
                    placeholder="e.g. Saigon AI FC"
                    className="w-full rounded border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">{lang === 'vi' ? 'Mã ngắn' : 'Short Code'}</span>
                  <input
                    type="text"
                    maxLength={4}
                    value={clubShort}
                    onChange={(e) => setClubShort(e.target.value.toUpperCase())}
                    placeholder="SAI"
                    className="w-full rounded border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">{t('formation')}</span>
                  <select
                    value={clubFormation}
                    onChange={(e) => setClubFormation(e.target.value as FormationId)}
                    className="w-full rounded border border-[#243040] bg-[#0B1017] px-2 py-1.5 font-mono text-[#E6EDF3]"
                  >
                    {availableFormations.map((f) => (
                      <option key={f.id} value={f.id}>{f.id}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">{t('style')}</span>
                  <select
                    value={clubPreset}
                    onChange={(e) => setClubPreset(e.target.value as TacticalPresetId)}
                    className="w-full rounded border border-[#243040] bg-[#0B1017] px-2 py-1.5 text-[#E6EDF3]"
                  >
                    {TACTICAL_PRESET_LIST.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">AI Controller</span>
                  <select
                    value={clubController === 'ppo' ? clubModelId : 'scripted'}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === 'scripted') {
                        setClubController('scripted');
                        setClubModelId('');
                      } else {
                        setClubController('ppo');
                        setClubModelId(v);
                      }
                    }}
                    className="w-full rounded border border-[#243040] bg-[#0B1017] px-2 py-1.5 text-[#E6EDF3]"
                  >
                    <option value="scripted">Scripted Tactical AI</option>
                    {ppoModels.map((m) => (
                      <option key={m.id} value={m.id}>PPO: {m.displayLabel ?? m.name}</option>
                    ))}
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="text-[#94A3B8] block">Color</span>
                  <div className="flex items-center gap-1.5 pt-1">
                    {COLOR_PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setClubColor(c)}
                        className={`h-5 w-5 rounded-full cursor-pointer ${clubColor === c ? 'ring-2 ring-white scale-110' : 'opacity-70'}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddClub(false)}
                  className="rounded-md border border-[#243040] bg-[#151D28] px-3 py-1.5 text-xs text-[#CBD5E1] cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy || !clubName.trim()}
                  className="rounded-md bg-[#0284C7] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {t('save_club')}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            {league.clubs.map((club) => (
              <div key={club.id} className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: club.color }} />
                    <span className="font-semibold text-[#F0F6FC] text-sm">{club.name}</span>
                  </div>
                  {club.isCustom && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction(() => api.deleteLeagueClub(club.id))}
                      className="text-[#64748B] hover:text-[#F87171] cursor-pointer"
                      title={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs font-mono text-[#94A3B8] border-y border-[#1E2937] py-2">
                  <div>Formation: <span className="text-[#E6EDF3]">{club.formation}</span></div>
                  <div>Preset: <span className="text-[#E6EDF3]">{club.tacticalPreset}</span></div>
                  <div>Controller: <span className="text-[#38BDF8]">{club.controller === 'ppo' ? 'PPO Neural' : 'Scripted'}</span></div>
                  <div>Elo Rating: <span className="text-[#FBBF24]">{club.elo}</span></div>
                </div>

                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <span>P: {club.played} · W: {club.won} · D: {club.drawn} · L: {club.lost}</span>
                  <span className="font-semibold text-[#38BDF8]">{club.points} PTS</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: AI POWER RANKINGS (ELO) */}
      {activeTab === 'power' && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{lang === 'vi' ? 'Bảng xếp hạng sức mạnh AI (Elo Rating)' : 'AI Power Rankings (Elo Rating System)'}</h2>
            <p className="text-xs text-[#94A3B8]">
              {lang === 'vi'
                ? 'Được tính toán động dựa trên kết quả trận đấu thực tế và chênh lệch sức mạnh giữa các đối thủ.'
                : 'Dynamically calculated based on actual match results, opponent strength, and goal margin multipliers.'}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] text-[#64748B]">
                  <th className="py-2.5 pl-4 pr-2 text-left font-medium">#</th>
                  <th className="py-2.5 px-2 text-left font-medium">{t('club')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">Controller</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('played')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{lang === 'vi' ? 'Tỷ lệ thắng' : 'Win %'}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('gd')}</th>
                  <th className="py-2.5 pl-2 pr-4 text-right font-semibold text-[#FBBF24]">Elo Rating</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2431]">
                {powerRankings.map((club, idx) => {
                  const winPct = club.played > 0 ? Math.round((club.won / club.played) * 100) : 0;
                  return (
                    <tr key={club.id} className="hover:bg-[#141D29]">
                      <td className="py-2.5 pl-4 pr-2 font-mono text-[#94A3B8]">{idx + 1}</td>
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: club.color }} />
                          <span className="font-semibold text-[#F0F6FC]">{club.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#38BDF8]">
                        {club.controller === 'ppo' ? 'PPO Agent' : 'Scripted AI'}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#CBD5E1]">{club.played}</td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#86EFAC]">{winPct}%</td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#CBD5E1]">
                        {club.goalDiff > 0 ? `+${club.goalDiff}` : club.goalDiff}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right font-mono text-sm font-bold text-[#FBBF24]">
                        {club.elo}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: STATISTICS CENTER */}
      {activeTab === 'stats' && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{lang === 'vi' ? 'Trung tâm thống kê giải đấu' : 'League Statistics Center'}</h2>
            <p className="text-xs text-[#94A3B8]">{lang === 'vi' ? 'Tổng hợp từ dữ liệu telemetric của động cơ vật lý 30 Hz.' : 'Aggregated strictly from simulation telemetry records.'}</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] text-[#64748B]">
                  <th className="py-2.5 pl-4 pr-2 text-left font-medium">{t('club')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('played')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('gf')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{t('ga')}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{lang === 'vi' ? 'Giữ sạch lưới' : 'Clean Sheets'}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{lang === 'vi' ? 'Sút bóng' : 'Shots For'}</th>
                  <th className="py-2.5 px-2 text-center font-medium">{lang === 'vi' ? 'Kiểm soát TB' : 'Avg Poss%'}</th>
                  <th className="py-2.5 pl-2 pr-4 text-right font-medium">{lang === 'vi' ? 'Chuyền chính xác' : 'Pass Acc%'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2431]">
                {league.clubs.map((club) => (
                  <tr key={club.id} className="hover:bg-[#141D29]">
                    <td className="py-2.5 pl-4 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: club.color }} />
                        <span className="font-semibold text-[#F0F6FC]">{club.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#CBD5E1]">{club.played}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#86EFAC]">{club.goalsFor}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#FCA5A5]">{club.goalsAgainst}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#FBBF24]">{club.cleanSheets}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#CBD5E1]">{club.shotsFor}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#38BDF8]">{club.avgPossession}%</td>
                    <td className="py-2.5 pl-2 pr-4 text-right font-mono text-[#38BDF8]">{club.passCompletionPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 7: SEASON HISTORY */}
      {activeTab === 'history' && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{lang === 'vi' ? 'Lịch sử các mùa giải đã qua' : 'Archived Season Records'}</h2>
            <p className="text-xs text-[#94A3B8]">
              {lang === 'vi'
                ? 'Mỗi khi bắt đầu mùa giải mới, kết quả vô địch được lưu trữ vĩnh viễn.'
                : 'Immutable records of previous seasons, champions, and standings.'}
            </p>
          </div>

          {!league.seasonsHistory || league.seasonsHistory.length === 0 ? (
            <div className="rounded-md border border-[#1E2937] bg-[#0B1017] p-8 text-center text-xs text-[#64748B]">
              {lang === 'vi'
                ? 'Chưa có mùa giải nào được lưu vào lịch sử. Hãy hoàn thành mùa hiện tại và bấm "Mùa mới".'
                : 'No archived seasons yet. Complete the current season and click "New Season" to archive records.'}
            </div>
          ) : (
            <div className="space-y-4">
              {league.seasonsHistory.map((s: SeasonRecord, idx: number) => (
                <div key={idx} className="rounded-md border border-[#1E2937] bg-[#0B1017] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2937] pb-2">
                    <div className="flex items-center gap-2">
                      <Trophy className="h-4 w-4 text-[#FBBF24]" />
                      <span className="font-semibold text-[#F0F6FC] text-sm">Season {s.season} ({s.mode} · {s.format})</span>
                    </div>
                    <span className="text-[11px] font-mono text-[#64748B]">{new Date(s.completedAt).toLocaleDateString()}</span>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                    <div>🏆 Champion: <span className="font-semibold text-[#86EFAC]">{s.champion}</span></div>
                    <div>🥈 Runner-up: <span className="font-semibold text-[#CBD5E1]">{s.runnerUp}</span></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 8: COMPETITION SETTINGS */}
      {activeTab === 'settings' && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 max-w-xl space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{lang === 'vi' ? 'Cài đặt giải đấu & Thể thức' : 'Competition Settings & Format'}</h2>
            <p className="text-xs text-[#94A3B8]">
              {lang === 'vi' ? 'Cấu hình tên giải đấu và thể thức thi đấu vòng tròn.' : 'Configure competition title and round-robin schedule rules.'}
            </p>
          </div>

          <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-4 text-xs">
            <label className="space-y-1.5 block">
              <span className="text-[#94A3B8] font-medium">{lang === 'vi' ? 'Tên giải đấu' : 'Competition Name'}</span>
              <input
                type="text"
                required
                value={compNameInput}
                onChange={(e) => setCompNameInput(e.target.value)}
                className="w-full rounded border border-[#243040] bg-[#0B1017] px-3 py-2 text-[#E6EDF3]"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-[#94A3B8] font-medium">{lang === 'vi' ? 'Thể thức thi đấu' : 'Tournament Format'}</span>
              <select
                value={formatInput}
                onChange={(e) => setFormatInput(e.target.value as 'single' | 'double')}
                className="w-full rounded border border-[#243040] bg-[#0B1017] px-3 py-2 text-[#E6EDF3]"
              >
                <option value="single">{lang === 'vi' ? 'Vòng tròn một lượt (Single Round Robin)' : 'Single Round Robin (1x)'}</option>
                <option value="double">{lang === 'vi' ? 'Vòng tròn hai lượt đi & về (Double Round Robin)' : 'Double Round Robin (2x)'}</option>
              </select>
            </label>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-[#0284C7] px-4 py-2 font-semibold text-white hover:bg-[#0EA5E9] cursor-pointer"
              >
                {t('save')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
