import React, { useState } from 'react';
import { Play, Pause, Square, RotateCcw, Save } from 'lucide-react';
import { MetricLineChart } from '../components/Charts';
import type { GameMode } from '../sim/types';
import type { CurriculumStage } from '../sim/env';
import type { ModelRecord, TrainingRunRecord } from '../../server/store';
import type { OpponentMode, TrainingConfig, TrainingSnapshot } from '../../server/trainer';
import { api } from '../utils/api';
import { useI18n } from '../utils/i18n';

interface TrainingLabPageProps {
  training: TrainingSnapshot | null;
  models: ModelRecord[];
  trainingRuns: TrainingRunRecord[];
  onUpdate: (snap: TrainingSnapshot) => void;
  onModelsRefresh: () => void;
}

export const TrainingLabPage: React.FC<TrainingLabPageProps> = ({
  training,
  models,
  trainingRuns,
  onUpdate,
  onModelsRefresh,
}) => {
  const { t, lang } = useI18n();
  const vi = lang === 'vi';
  const [cfg, setCfg] = useState<TrainingConfig>({
    mode: training?.config.mode ?? '5v5',
    numWorkers: training?.config.numWorkers ?? 2,
    totalTimesteps: training?.config.totalTimesteps ?? 1024,
    stepsPerRollout: training?.config.stepsPerRollout ?? 64,
    minibatchSize: training?.config.minibatchSize ?? 32,
    ppoEpochs: training?.config.ppoEpochs ?? 4,
    learningRate: training?.config.learningRate ?? 0.0005,
    gamma: training?.config.gamma ?? 0.99,
    gaeLambda: training?.config.gaeLambda ?? 0.95,
    clipRange: training?.config.clipRange ?? 0.2,
    entropyCoef: training?.config.entropyCoef ?? 0.012,
    valueCoef: training?.config.valueCoef ?? 0.5,
    evalFrequencyRollouts: training?.config.evalFrequencyRollouts ?? 2,
    evalMatches: training?.config.evalMatches ?? 4,
    checkpointFrequencyRollouts: training?.config.checkpointFrequencyRollouts ?? 2,
    baseSeed: training?.config.baseSeed ?? 4200,
    opponentMode: training?.config.opponentMode ?? 'scripted',
    stage: training?.config.stage ?? 4,
    resumeModelId: null,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const status = training?.status ?? 'IDLE';
  const isActive = status === 'RUNNING' || status === 'STARTING' || status === 'PAUSING' || status === 'STOPPING';
  const isPaused = status === 'PAUSED';

  const handleStart = async () => {
    setErrMsg(null);
    setNotice(null);
    try {
      const snap = await api.startTraining(cfg);
      onUpdate(snap);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePause = async () => onUpdate(await api.pauseTraining());
  const handleResume = async () => onUpdate(await api.resumeTraining());
  const handleStop = async () => onUpdate(await api.stopTraining());

  const handleSaveCheckpoint = async () => {
    setErrMsg(null);
    try {
      const res = await api.saveCheckpoint();
      setNotice(`Saved checkpoint ${res.id}`);
      onModelsRefresh();
      setTimeout(() => setNotice(null), 4000);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const history = training?.history ?? [];
  const rewardPts = history.map((h) => ({ x: h.totalSteps, y: h.episodeReward }));
  const epLenPts = history.map((h) => ({ x: h.totalSteps, y: h.avgEpisodeLength ?? 0 }));
  const actorPts = history.map((h) => ({ x: h.totalSteps, y: h.actorLoss }));
  const criticPts = history.map((h) => ({ x: h.totalSteps, y: h.criticLoss }));
  const entropyPts = history.map((h) => ({ x: h.totalSteps, y: h.entropy }));
  const fpsPts = history.map((h) => ({ x: h.totalSteps, y: h.envFps }));
  const winPts = history.filter((h) => h.evalWinRate !== null).map((h) => ({ x: h.totalSteps, y: h.evalWinRate! }));
  const gdPts = history.filter((h) => h.goalDifference !== null).map((h) => ({ x: h.totalSteps, y: h.goalDifference! }));

  const progressPct =
    training && training.targetSteps > 0
      ? Math.min(100, (training.totalSteps / training.targetSteps) * 100)
      : 0;

  const ppoCheckpoints = models.filter((m) => !m.isBaseline && m.status !== 'archived');

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 space-y-6">
      {/* Header & Lifecycle Controls */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-[#1E2937] pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#F0F6FC]">{t('train_title')}</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {t('train_desc')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isActive && !isPaused && (
            <button
              type="button"
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0EA5E9] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              {t('train_start')}
            </button>
          )}
          {status === 'RUNNING' && (
            <button
              type="button"
              onClick={() => void handlePause()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#151D28] px-3.5 py-2 text-xs font-semibold text-[#E6EDF3] hover:border-[#F59E0B] cursor-pointer"
            >
              <Pause className="h-3.5 w-3.5" />
              {t('pause')}
            </button>
          )}
          {isPaused && (
            <button
              type="button"
              onClick={() => void handleResume()}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#22C55E] cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              {t('resume')}
            </button>
          )}
          {(isActive || isPaused) && (
            <button
              type="button"
              onClick={() => void handleStop()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#7F1D1D] bg-[#1F1214] px-3.5 py-2 text-xs font-semibold text-[#FCA5A5] hover:bg-[#2C1619] cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              {t('stop')}
            </button>
          )}
          {status === 'COMPLETED' && (
            <button
              type="button"
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#151D28] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t('train_restart')}
            </button>
          )}
          <button
            type="button"
            disabled={!training || training.totalSteps === 0}
            onClick={() => void handleSaveCheckpoint()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#151D28] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Save className="h-3.5 w-3.5" />
            {t('train_save_ckpt')}
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="rounded-md border border-[#7F1D1D] bg-[#1F1214] px-4 py-2 text-xs text-[#FCA5A5]">
          {errMsg}
        </div>
      )}
      {training?.error && (
        <div className="rounded-md border border-[#7F1D1D] bg-[#1F1214] px-4 py-2 text-xs text-[#FCA5A5]">
          Trainer error: {training.error}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-[#166534] bg-[#0F2418] px-4 py-2 text-xs text-[#86EFAC]">
          {notice}
        </div>
      )}

      {/* Progress & Primary Live Telemetry Strip */}
      <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-mono tabular-nums text-[#E6EDF3]">
            {vi ? 'Trạng thái:' : 'Job status:'} <span className="font-semibold text-[#38BDF8]">{status}</span>
            <span className="mx-2 text-[#475569]">·</span>
            Rollout {training?.currentRollout ?? 0}
            <span className="mx-2 text-[#475569]">·</span>
            {vi ? 'Worker hoạt động:' : 'Active workers:'} {training?.activeWorkers ?? 0} / {training?.config.numWorkers ?? cfg.numWorkers}
          </div>
          <div className="font-mono tabular-nums text-[#94A3B8]">
            {(training?.totalSteps ?? 0).toLocaleString()} / {(training?.targetSteps ?? cfg.totalTimesteps).toLocaleString()} {vi ? 'bước' : 'steps'} ({progressPct.toFixed(0)}%)
          </div>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1E2937]">
          <div
            className="h-full bg-[#38BDF8] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-4 pt-1 sm:grid-cols-4 lg:grid-cols-6 font-mono tabular-nums">
          <div>
            <div className="text-[11px] font-sans text-[#7C8DA4]">Env FPS</div>
            <div className="text-lg font-semibold text-[#F0F6FC]">{training?.envFps ?? 0}</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#7C8DA4]">Train FPS</div>
            <div className="text-lg font-semibold text-[#F0F6FC]">{training?.trainingFps ?? 0}</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#7C8DA4]">{vi ? 'Số hiệp (Episodes)' : 'Episodes'}</div>
            <div className="text-lg font-semibold text-[#F0F6FC]">{training?.completedEpisodes ?? 0}</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#7C8DA4]">{vi ? 'Tỉ lệ thắng Eval' : 'Eval win rate'}</div>
            <div className="text-lg font-semibold text-[#F0F6FC]">
              {training?.evalWinRate !== null && training?.evalWinRate !== undefined ? `${training.evalWinRate}%` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#7C8DA4]">{vi ? 'Hiệu số bàn thắng' : 'Goal diff'}</div>
            <div className="text-lg font-semibold text-[#F0F6FC]">
              {training?.goalDifference !== null && training?.goalDifference !== undefined
                ? `${training.goalDifference >= 0 ? '+' : ''}${training.goalDifference}`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#7C8DA4]">{vi ? 'Thời gian chạy' : 'Elapsed'}</div>
            <div className="text-lg font-semibold text-[#F0F6FC]">{(training?.elapsedSeconds ?? 0).toFixed(1)}s</div>
          </div>
        </div>
      </div>

      {/* Config Sidebar + 8 Real SVG Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-4 space-y-4">
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-3.5">
            <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('train_config')}</h2>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#94A3B8]">{vi ? 'Chế độ sân' : 'Game mode'}</span>
                <select
                  disabled={isActive || isPaused}
                  value={cfg.mode}
                  onChange={(e) => setCfg((c) => ({ ...c, mode: e.target.value as GameMode }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
                >
                  <option value="5v5">5v5</option>
                  <option value="7v7">7v7</option>
                  <option value="11v11">11v11</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">{vi ? 'Luồng song song' : 'Parallel workers'}</span>
                <select
                  disabled={isActive || isPaused}
                  value={cfg.numWorkers}
                  onChange={(e) => setCfg((c) => ({ ...c, numWorkers: Number(e.target.value) as 1 | 2 | 4 | 6 }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                >
                  <option value={1}>1 worker</option>
                  <option value={2}>2 workers</option>
                  <option value={4}>4 workers</option>
                  <option value={6}>6 workers</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Total timesteps</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  min={128}
                  max={100000}
                  step={128}
                  value={cfg.totalTimesteps}
                  onChange={(e) => setCfg((c) => ({ ...c, totalTimesteps: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Steps / rollout</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  min={16}
                  max={512}
                  step={16}
                  value={cfg.stepsPerRollout}
                  onChange={(e) => setCfg((c) => ({ ...c, stepsPerRollout: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Minibatch size</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  min={8}
                  max={256}
                  step={8}
                  value={cfg.minibatchSize}
                  onChange={(e) => setCfg((c) => ({ ...c, minibatchSize: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">PPO epochs</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  min={1}
                  max={12}
                  value={cfg.ppoEpochs}
                  onChange={(e) => setCfg((c) => ({ ...c, ppoEpochs: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Learning rate</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  step={0.0001}
                  min={0.00005}
                  max={0.01}
                  value={cfg.learningRate}
                  onChange={(e) => setCfg((c) => ({ ...c, learningRate: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Gamma</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  step={0.01}
                  min={0.8}
                  max={0.999}
                  value={cfg.gamma}
                  onChange={(e) => setCfg((c) => ({ ...c, gamma: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">GAE lambda</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  step={0.01}
                  min={0.5}
                  max={0.999}
                  value={cfg.gaeLambda}
                  onChange={(e) => setCfg((c) => ({ ...c, gaeLambda: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Clip range</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  step={0.02}
                  min={0.05}
                  max={0.5}
                  value={cfg.clipRange}
                  onChange={(e) => setCfg((c) => ({ ...c, clipRange: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Entropy coef</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  step={0.002}
                  min={0}
                  max={0.2}
                  value={cfg.entropyCoef}
                  onChange={(e) => setCfg((c) => ({ ...c, entropyCoef: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">Base seed</span>
                <input
                  disabled={isActive || isPaused}
                  type="number"
                  value={cfg.baseSeed}
                  onChange={(e) => setCfg((c) => ({ ...c, baseSeed: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">{vi ? 'Đối thủ' : 'Opponent mode'}</span>
                <select
                  disabled={isActive || isPaused}
                  value={cfg.opponentMode}
                  onChange={(e) => setCfg((c) => ({ ...c, opponentMode: e.target.value as OpponentMode }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
                >
                  <option value="scripted">{vi ? 'Baseline kịch bản' : 'Scripted baseline'}</option>
                  <option value="self-play">{vi ? 'Tự đấu (Self-play)' : 'Self-play snapshot'}</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">{vi ? 'Cấp giáo trình' : 'Curriculum stage'}</span>
                <select
                  disabled={isActive || isPaused}
                  value={cfg.stage}
                  onChange={(e) => setCfg((c) => ({ ...c, stage: Number(e.target.value) as CurriculumStage }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
                >
                  <option value={1}>{vi ? '1 · Kiểm soát bóng & dứt điểm' : '1 · Ball control & shooting'}</option>
                  <option value={2}>{vi ? '2 · Đội hình & cự ly' : '2 · Formation & spacing'}</option>
                  <option value={3}>{vi ? '3 · Phối hợp công/thủ' : '3 · Attack/defense coord'}</option>
                  <option value={4}>{vi ? '4 · Đấu trọn trận với Baseline' : '4 · Full match vs baseline'}</option>
                  <option value={5}>{vi ? '5 · Thích nghi Self-play' : '5 · Self-play adaptation'}</option>
                  <option value={6}>{vi ? '6 · Bền vững giải đấu' : '6 · Tournament robustness'}</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[#94A3B8]">{vi ? 'Tiếp tục từ checkpoint' : 'Resume checkpoint'}</span>
              <select
                disabled={isActive || isPaused}
                value={cfg.resumeModelId ?? ''}
                onChange={(e) => setCfg((c) => ({ ...c, resumeModelId: e.target.value || null }))}
                className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
              >
                <option value="">{vi ? 'Huấn luyện từ đầu (policy mới)' : 'Start from scratch (fresh policy)'}</option>
                {ppoCheckpoints.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayLabel ?? m.name} ({m.totalSteps.toLocaleString()} {vi ? 'bước' : 'steps'})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Worker Monitor */}
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5">
            <h2 className="text-sm font-semibold text-[#F0F6FC] mb-3">{t('train_workers')}</h2>
            {(!training || training.workers.length === 0) ? (
              <p className="text-xs text-[#64748B]">
                {vi ? 'Bắt đầu huấn luyện để giám sát trực tiếp các worker song song.' : 'Start a training job to inspect live parallel worker threads.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[#1E2937] text-[11px] font-sans text-[#7C8DA4]">
                      <th className="py-1.5 text-left font-medium">ID</th>
                      <th className="py-1.5 text-left font-medium">Seed</th>
                      <th className="py-1.5 text-left font-medium">State</th>
                      <th className="py-1.5 text-right font-medium">Trans.</th>
                      <th className="py-1.5 text-right font-medium">Ep</th>
                      <th className="py-1.5 text-right font-medium">FPS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2431]">
                    {training.workers.map((w) => (
                      <tr key={w.workerId}>
                        <td className="py-2 text-[#E6EDF3]">W{w.workerId}</td>
                        <td className="py-2 text-[#64748B]">{w.seed}</td>
                        <td className={`py-2 ${w.state === 'ERROR' ? 'text-[#F87171]' : w.state === 'COLLECTING' ? 'text-[#38BDF8]' : 'text-[#94A3B8]'}`}>
                          {w.state}
                        </td>
                        <td className="py-2 text-right text-[#E6EDF3]">{w.transitions ?? w.globalContribution}</td>
                        <td className="py-2 text-right text-[#E6EDF3]">{w.episodeCount}</td>
                        <td className="py-2 text-right text-[#E6EDF3]">{w.fps.toFixed(0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* 8 Real SVG Time-Series Charts */}
        <div className="xl:col-span-8 grid grid-cols-1 gap-4 md:grid-cols-2">
          <MetricLineChart title={vi ? 'Phần thưởng (Reward)' : 'Episode / scaled reward'} color="#38BDF8" points={rewardPts} precision={2} />
          <MetricLineChart title={vi ? 'Tỉ lệ thắng Eval' : 'Evaluation win rate'} unit="%" color="#22C55E" points={winPts} precision={1} />
          <MetricLineChart title={vi ? 'Hiệu số bàn thắng (GD)' : 'Goal difference'} color="#F59E0B" points={gdPts} precision={0} />
          <MetricLineChart title={vi ? 'Thông lượng môi trường' : 'Environment throughput'} unit="fps" color="#A78BFA" points={fpsPts} precision={0} />
          <MetricLineChart title="Actor loss" color="#60A5FA" points={actorPts} precision={4} />
          <MetricLineChart title="Critic loss" color="#F87171" points={criticPts} precision={4} />
          <MetricLineChart title="Policy entropy" color="#2DD4BF" points={entropyPts} precision={4} />
          <MetricLineChart title={vi ? 'Độ dài hiệp TB' : 'Avg episode length'} unit="steps" color="#CBD5E1" points={epLenPts} precision={0} />
        </div>
      </div>

      {/* Historical Training Run Comparison */}
      <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden">
        <div className="border-b border-[#1E2937] px-5 py-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('train_history')} ({trainingRuns.length})</h2>
          <span className="text-[11px] text-[#64748B]">{vi ? 'Lưu cục bộ tại ./data/training_runs.json' : 'Persisted locally in ./data/training_runs.json'}</span>
        </div>
        {trainingRuns.length === 0 ? (
          <p className="px-5 py-4 text-xs text-[#64748B]">{t('train_no_runs')}</p>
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
                  <th className="px-4 py-2.5 text-right font-medium">Avg FPS</th>
                  <th className="px-4 py-2.5 text-right font-medium">Reward</th>
                  <th className="px-4 py-2.5 text-right font-medium">Entropy</th>
                  <th className="px-4 py-2.5 text-right font-medium">Eval W%</th>
                  <th className="px-4 py-2.5 text-right font-medium">GD</th>
                  <th className="px-4 py-2.5 text-right font-medium">Elapsed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2431]">
                {trainingRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-[#131B26]">
                    <td className="px-4 py-2.5 text-[#E6EDF3]">{run.id}</td>
                    <td className={`px-4 py-2.5 ${run.status === 'COMPLETED' ? 'text-[#4ADE80]' : run.status === 'FAILED' ? 'text-[#F87171]' : 'text-[#94A3B8]'}`}>
                      {run.status}
                    </td>
                    <td className="px-4 py-2.5 text-[#94A3B8]">{run.mode} · S{run.stage}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.numWorkers}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.totalSteps.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.avgEnvFps.toFixed(0)}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.finalReward.toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-right text-[#94A3B8]">{run.finalEntropy.toFixed(3)}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">{run.evalWinRate !== null ? `${run.evalWinRate.toFixed(1)}%` : '—'}</td>
                    <td className="px-4 py-2.5 text-right text-[#E6EDF3]">
                      {run.goalDifference !== null ? `${run.goalDifference >= 0 ? '+' : ''}${run.goalDifference}` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#94A3B8]">{run.elapsedSeconds.toFixed(1)}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
