import { useCallback, useEffect, useState } from 'react';
import { Header, type NavTab } from './components/Header';
import { DashboardPage } from './pages/DashboardPage';
import { MatchSimulationPage } from './pages/MatchSimulationPage';
import { LeaguePage } from './pages/LeaguePage';
import { TrainingLabPage } from './pages/TrainingLabPage';
import { ModelLabPage } from './pages/ModelLabPage';
import { TacticalAnalysisPage } from './pages/TacticalAnalysisPage';
import { ExperimentCenterPage } from './pages/ExperimentCenterPage';
import { MatchReplayPage } from './pages/MatchReplayPage';
import { SettingsPage } from './pages/SettingsPage';
import { api, type LabSummary, type LiveMatchSnapshot } from './utils/api';
import { I18nProvider, useI18n } from './utils/i18n';
import { getTacticalPreset, type TacticalPresetId } from './sim/tactics';
import type { ControllerKind, FormationId, GameMode } from './sim/types';
import type {
  ExperimentRecord,
  LabSettings,
  ModelRecord,
  ReplaySummary,
  StorageSummary,
  TrainingRunRecord,
} from '../server/store';
import type { TrainingSnapshot } from '../server/trainer';

export default function App() {
  return (
    <I18nProvider>
      <AppShell />
    </I18nProvider>
  );
}

function AppShell() {
  const { t } = useI18n();
  const initialTab: NavTab = (() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return 'simulation';
    const tabParam = params.get('tab');
    if (
      tabParam === 'dashboard' ||
      tabParam === 'simulation' ||
      tabParam === 'league' ||
      tabParam === 'training' ||
      tabParam === 'models' ||
      tabParam === 'analysis' ||
      tabParam === 'experiments' ||
      tabParam === 'replay' ||
      tabParam === 'settings'
    ) {
      return tabParam;
    }
    return 'simulation';
  })();

  const [activeTab, setActiveTab] = useState<NavTab>(initialTab);
  const [matchSnap, setMatchSnap] = useState<LiveMatchSnapshot | null>(null);
  const [trainingSnap, setTrainingSnap] = useState<TrainingSnapshot | null>(null);
  const [models, setModels] = useState<ModelRecord[]>([]);
  const [replays, setReplays] = useState<ReplaySummary[]>([]);
  const [trainingRuns, setTrainingRuns] = useState<TrainingRunRecord[]>([]);
  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [settings, setSettings] = useState<LabSettings | null>(null);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [replayToOpen, setReplayToOpen] = useState<string | null>(null);
  const [analysisSourceId, setAnalysisSourceId] = useState<string | null>(null);
  const [leagueTeamNames, setLeagueTeamNames] = useState<{ blue: string; red: string } | null>(null);

  const refreshLists = useCallback(async () => {
    try {
      const [m, r, runs, exps, st] = await Promise.all([
        api.listModels(),
        api.listReplays(),
        api.listTrainingRuns(),
        api.listExperiments(),
        api.getStorageSummary(),
      ]);
      setModels(m);
      setReplays(r);
      setTrainingRuns(runs);
      setExperiments(exps);
      setStorage(st);
    } catch {
      // ignore transient network errors on initial boot
    }
  }, []);

  // Initial load from local backend
  useEffect(() => {
    let active = true;
    api
      .getSummary()
      .then((sum) => {
        if (!active) return;
        setMatchSnap(sum.match);
        setTrainingSnap(sum.training);
        setModels(sum.models);
        setReplays(sum.replays);
        setTrainingRuns(sum.trainingRuns);
        setExperiments(sum.experiments);
        setSettings(sum.settings);
        setStorage(sum.storage);
      })
      .catch(() => {
        // retry quickly via SSE
      });
    return () => {
      active = false;
    };
  }, []);

  // Live SSE streams for authoritative match & training telemetry
  useEffect(() => {
    const matchSource = new EventSource('/api/match/stream');
    matchSource.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as LiveMatchSnapshot;
        setMatchSnap((prev) => {
          if (data.state === 'FULL_TIME' && prev?.state !== 'FULL_TIME') {
            void refreshLists();
          }
          return data;
        });
      } catch {
        // ignore malformed frame
      }
    };

    const trainingSource = new EventSource('/api/training/stream');
    trainingSource.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as TrainingSnapshot;
        setTrainingSnap((prev) => {
          const wasActive = prev?.status === 'RUNNING' || prev?.status === 'STARTING' || prev?.status === 'PAUSED';
          const isTerminal =
            data.status === 'COMPLETED' ||
            data.status === 'FAILED' ||
            (data.status === 'IDLE' && wasActive);
          // Refresh model store, training runs, and experiments when checkpoints or job state complete
          if (
            data.latestCheckpointId !== prev?.latestCheckpointId ||
            (isTerminal && data.status !== prev?.status)
          ) {
            void refreshLists();
          }
          return data;
        });
      } catch {
        // ignore malformed frame
      }
    };

    return () => {
      matchSource.close();
      trainingSource.close();
    };
  }, [refreshLists]);

  const summary: LabSummary | null =
    matchSnap && trainingSnap && settings && storage
      ? {
          offline: true,
          externalAiRequired: false,
          match: matchSnap,
          training: trainingSnap,
          models,
          replays,
          trainingRuns,
          experiments,
          settings,
          storage,
        }
      : null;

  const handleLoadModelIntoMatch = async (model: ModelRecord, team: 'blue' | 'red') => {
    const isBase = model.isBaseline;
    const next = await api.configureMatch({
      mode: model.mode,
      blueController: team === 'blue' ? (isBase ? 'scripted' : 'ppo') : matchSnap?.teams.blue.controller,
      blueModelId: team === 'blue' ? (isBase ? null : model.id) : matchSnap?.teams.blue.modelId,
      redController: team === 'red' ? (isBase ? 'scripted' : 'ppo') : matchSnap?.teams.red.controller,
      redModelId: team === 'red' ? (isBase ? null : model.id) : matchSnap?.teams.red.modelId,
      autoStart: false,
    });
    setMatchSnap(next);
    setActiveTab('simulation');
  };

  const handleOpenReplay = (id: string) => {
    setReplayToOpen(id);
    setActiveTab('replay');
  };

  const handleOpenAnalysis = (sourceId: string) => {
    setAnalysisSourceId(sourceId);
    setActiveTab('analysis');
  };

  const handleWatchLeagueMatch = async (opts: {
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
  }) => {
    const watchMin =
      opts.mode === '5v5'
        ? settings?.watchDurationMinutes5v5 ?? 3
        : opts.mode === '7v7'
          ? settings?.watchDurationMinutes7v7 ?? 5
          : settings?.watchDurationMinutes11v11 ?? 10;
    const durationSeconds = Math.max(60, Math.min(5400, Math.round(watchMin * 60)));
    const next = await api.configureMatch({
      mode: opts.mode,
      seed: opts.seed,
      durationSeconds,
      blueController: opts.homeController === 'ppo' && opts.homeModelId ? 'ppo' : 'scripted',
      redController: opts.awayController === 'ppo' && opts.awayModelId ? 'ppo' : 'scripted',
      blueModelId: opts.homeController === 'ppo' ? (opts.homeModelId ?? null) : null,
      redModelId: opts.awayController === 'ppo' ? (opts.awayModelId ?? null) : null,
      blueFormation: opts.homeFormation,
      redFormation: opts.awayFormation,
      blueTacticalPreset: opts.homePreset,
      redTacticalPreset: opts.awayPreset,
      blueTacticalModifiers: getTacticalPreset(opts.homePreset).modifiers,
      redTacticalModifiers: getTacticalPreset(opts.awayPreset).modifiers,
      autoStart: false,
    });
    setLeagueTeamNames({ blue: opts.homeName, red: opts.awayName });
    setMatchSnap(next);
    setActiveTab('simulation');
  };

  const isMatchActive =
    !!matchSnap &&
    (matchSnap.state === 'PLAYING' ||
      matchSnap.state === 'KICKOFF' ||
      matchSnap.state === 'SET_PIECE' ||
      matchSnap.state === 'VAR_REVIEW' ||
      matchSnap.state === 'GOAL_RESTART');

  const handlePrimaryAction = async () => {
    if (activeTab !== 'simulation') {
      setActiveTab('simulation');
      return;
    }
    if (isMatchActive) {
      setLeagueTeamNames(null);
      setMatchSnap(await api.resetMatch());
    } else {
      setMatchSnap(await api.startMatch());
    }
  };

  const primaryLabel =
    activeTab !== 'simulation'
      ? t('btn_live_match')
      : isMatchActive
        ? t('btn_new_match')
        : matchSnap?.state === 'READY'
          ? t('kick_off')
          : t('btn_start_match');

  return (
    <div className="min-h-screen bg-[#090D12] text-[#E6EDF3]">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPrimaryAction={() => void handlePrimaryAction()}
        primaryLabel={primaryLabel}
      />
      <main>
        {activeTab === 'dashboard' && (
          <DashboardPage
            summary={summary}
            onNavigate={setActiveTab}
            onOpenReplay={handleOpenReplay}
          />
        )}
        {activeTab === 'simulation' && (
          <MatchSimulationPage
            snapshot={matchSnap}
            models={models}
            settings={settings}
            teamNames={leagueTeamNames}
            onSnapshotUpdate={setMatchSnap}
            onReplaySaved={() => void refreshLists()}
            onOpenAnalysis={() => handleOpenAnalysis('live')}
          />
        )}
        {activeTab === 'league' && (
          <LeaguePage models={models} onWatchMatch={(opts) => void handleWatchLeagueMatch(opts)} />
        )}
        {activeTab === 'training' && (
          <TrainingLabPage
            training={trainingSnap}
            models={models}
            trainingRuns={trainingRuns}
            onUpdate={setTrainingSnap}
            onModelsRefresh={() => void refreshLists()}
          />
        )}
        {activeTab === 'models' && (
          <ModelLabPage
            models={models}
            onRefresh={() => void refreshLists()}
            onLoadIntoMatch={(m, t) => void handleLoadModelIntoMatch(m, t)}
          />
        )}
        {activeTab === 'analysis' && (
          <TacticalAnalysisPage
            replays={replays}
            initialSourceId={analysisSourceId}
            liveSnapshot={matchSnap}
          />
        )}
        {activeTab === 'experiments' && (
          <ExperimentCenterPage
            experiments={experiments}
            training={trainingSnap}
            onRefresh={() => void refreshLists()}
            onTrainingUpdate={setTrainingSnap}
          />
        )}
        {activeTab === 'replay' && (
          <MatchReplayPage
            replays={replays}
            initialReplayId={replayToOpen}
            onRefresh={() => void refreshLists()}
            onOpenAnalysis={handleOpenAnalysis}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsPage
            initialSettings={settings}
            initialStorage={storage}
            onSettingsSaved={(s) => setSettings(s)}
          />
        )}
      </main>
    </div>
  );
}
