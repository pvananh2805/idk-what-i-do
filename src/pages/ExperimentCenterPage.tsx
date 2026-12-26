import React, { useState } from 'react';
import { Plus, Play, Square, Copy, Download, Trash2 } from 'lucide-react';
import type { ExperimentRecord } from '../../server/store';
import type { TrainingSnapshot } from '../../server/trainer';
import type { GameMode } from '../sim/types';
import { api } from '../utils/api';
import { useI18n } from '../utils/i18n';

interface ExperimentCenterPageProps {
  experiments: ExperimentRecord[];
  training: TrainingSnapshot | null;
  onRefresh: () => void;
  onTrainingUpdate: (snap: TrainingSnapshot) => void;
}

export const ExperimentCenterPage: React.FC<ExperimentCenterPageProps> = ({
  experiments,
  training,
  onRefresh,
  onTrainingUpdate,
}) => {
  const { t, lang } = useI18n();
  const vi = lang === 'vi';
  const [name, setName] = useState('Baseline PPO 5v5');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<GameMode>('5v5');
  const [numWorkers, setNumWorkers] = useState<1 | 2 | 4 | 6>(2);
  const [totalTimesteps, setTotalTimesteps] = useState(512);
  const [learningRate, setLearningRate] = useState(0.0005);
  const [gamma, setGamma] = useState(0.99);
  const [gaeLambda, setGaeLambda] = useState(0.95);
  const [clipRange, setClipRange] = useState(0.2);
  const [entropyCoef, setEntropyCoef] = useState(0.012);
  const [stage, setStage] = useState<1 | 2 | 3 | 4 | 5 | 6>(4);
  const [opponentMode, setOpponentMode] = useState<'scripted' | 'self-play'>('scripted');
  const [baseSeed, setBaseSeed] = useState(4200);
  const [evalMatches, setEvalMatches] = useState(4);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isTrainerBusy = training && (training.status === 'RUNNING' || training.status === 'STARTING');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const exp = await api.createExperiment({
        name: name.trim() || 'Untitled Experiment',
        description,
        config: {
          mode,
          numWorkers,
          totalTimesteps,
          stepsPerRollout: 64,
          minibatchSize: 32,
          ppoEpochs: 4,
          learningRate,
          gamma,
          gaeLambda,
          clipRange,
          entropyCoef,
          evalFrequencyRollouts: 2,
          evalMatches,
          checkpointFrequencyRollouts: 2,
          baseSeed,
          opponentMode,
          stage,
        },
      });
      setNotice(`Created experiment "${exp.name}"`);
      setName(`Experiment ${experiments.length + 2}`);
      setDescription('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStart = async (id: string) => {
    setError(null);
    try {
      const res = await api.startExperiment(id);
      onTrainingUpdate(res.training);
      onRefresh();
      setNotice(`Running experiment via shared Parallel PPO Trainer.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStop = async (id: string) => {
    const res = await api.stopExperiment(id);
    onTrainingUpdate(res.training);
    onRefresh();
  };

  const handleDuplicate = async (id: string) => {
    await api.duplicateExperiment(id);
    onRefresh();
  };

  const handleDelete = async (id: string) => {
    await api.deleteExperiment(id);
    setCompareIds((prev) => prev.filter((x) => x !== id));
    onRefresh();
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 2
          ? [prev[1], id]
          : [...prev, id],
    );
  };

  const compared = compareIds
    .map((id) => experiments.find((e) => e.id === id))
    .filter((x): x is ExperimentRecord => Boolean(x));

  const diffKeys = (a: ExperimentRecord, b: ExperimentRecord): string[] => {
    const keys = Object.keys(a.config) as Array<keyof ExperimentRecord['config']>;
    return keys.filter((k) => a.config[k] !== b.config[k]);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 space-y-6">
      <div className="border-b border-[#1E2937] pb-4">
        <h1 className="text-2xl font-semibold text-[#F0F6FC]">{t('exp_title')}</h1>
        <p className="mt-1 text-xs text-[#94A3B8]">
          {t('exp_desc')}
        </p>
      </div>

      {notice && (
        <div className="rounded-md border border-[#166534] bg-[#0F2418] px-4 py-2 text-xs text-[#86EFAC]">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-[#7F1D1D] bg-[#1F1214] px-4 py-2 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Create Experiment Form */}
        <form onSubmit={(e) => void handleCreate(e)} className="xl:col-span-4 rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-3.5 h-fit">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('exp_new')}</h2>

          <label className="block space-y-1 text-xs">
            <span className="text-[#94A3B8]">{vi ? 'Tên thí nghiệm' : 'Name'}</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
              required
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[#94A3B8]">{vi ? 'Ghi chú / giả thuyết' : 'Notes / hypothesis'}</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={vi ? 'Mô tả tùy chọn' : 'Optional description'}
              className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Mode</span>
              <select value={mode} onChange={(e) => setMode(e.target.value as GameMode)} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]">
                <option value="5v5">5v5</option>
                <option value="7v7">7v7</option>
                <option value="11v11">11v11</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Workers</span>
              <select value={numWorkers} onChange={(e) => setNumWorkers(Number(e.target.value) as 1 | 2 | 4 | 6)} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]">
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={4}>4</option>
                <option value={6}>6</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Timesteps</span>
              <input type="number" min={128} step={128} value={totalTimesteps} onChange={(e) => setTotalTimesteps(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Seed</span>
              <input type="number" value={baseSeed} onChange={(e) => setBaseSeed(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Learning rate</span>
              <input type="number" step={0.0001} value={learningRate} onChange={(e) => setLearningRate(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Gamma</span>
              <input type="number" step={0.01} value={gamma} onChange={(e) => setGamma(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">GAE lambda</span>
              <input type="number" step={0.01} value={gaeLambda} onChange={(e) => setGaeLambda(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Clip range</span>
              <input type="number" step={0.02} value={clipRange} onChange={(e) => setClipRange(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Entropy coef</span>
              <input type="number" step={0.002} value={entropyCoef} onChange={(e) => setEntropyCoef(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Eval matches</span>
              <input type="number" min={2} max={12} value={evalMatches} onChange={(e) => setEvalMatches(Number(e.target.value))} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Opponent</span>
              <select value={opponentMode} onChange={(e) => setOpponentMode(e.target.value as 'scripted' | 'self-play')} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]">
                <option value="scripted">Baseline</option>
                <option value="self-play">Self-play</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Stage</span>
              <select value={stage} onChange={(e) => setStage(Number(e.target.value) as 1 | 2 | 3 | 4 | 5 | 6)} className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]">
                <option value={1}>S1</option>
                <option value={2}>S2</option>
                <option value={3}>S3</option>
                <option value={4}>S4</option>
                <option value={5}>S5</option>
                <option value={6}>S6</option>
              </select>
            </label>
          </div>

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0EA5E9] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('exp_save')}
          </button>
        </form>

        {/* Experiments Table & Comparison */}
        <div className="xl:col-span-8 space-y-5">
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden">
            <div className="border-b border-[#1E2937] px-5 py-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('exp_saved_list')} ({experiments.length})</h2>
              <span className="text-[11px] text-[#64748B]">{t('exp_compare_hint')}</span>
            </div>

            {experiments.length === 0 ? (
              <p className="px-5 py-6 text-xs text-[#64748B]">
                {vi ? 'Chưa có thí nghiệm nào. Hãy tạo thí nghiệm ở bảng bên trái.' : 'No experiments created yet. Use the form on the left to define one.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] text-[#7C8DA4]">
                      <th className="px-3 py-2.5 text-left font-medium">{vi ? 'So sánh' : 'Cmp'}</th>
                      <th className="px-3 py-2.5 text-left font-medium">{vi ? 'Thí nghiệm' : 'Experiment'}</th>
                      <th className="px-3 py-2.5 text-left font-medium">{vi ? 'Trạng thái' : 'Status'}</th>
                      <th className="px-3 py-2.5 text-left font-medium">{vi ? 'Cấu hình' : 'Config'}</th>
                      <th className="px-3 py-2.5 text-right font-medium">Eval W%</th>
                      <th className="px-3 py-2.5 text-right font-medium">{vi ? 'Thao tác' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2431]">
                    {experiments.map((exp) => (
                      <tr key={exp.id} className="hover:bg-[#131B26]">
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={compareIds.includes(exp.id)}
                            onChange={() => toggleCompare(exp.id)}
                            className="h-3.5 w-3.5 accent-[#38BDF8] cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-medium text-[#E6EDF3]">{exp.name}</div>
                          {exp.description && <div className="text-[11px] text-[#64748B]">{exp.description}</div>}
                        </td>
                        <td className={`px-3 py-3 font-mono text-[11px] uppercase ${
                          exp.status === 'completed' ? 'text-[#4ADE80]' : exp.status === 'running' ? 'text-[#38BDF8]' : exp.status === 'failed' ? 'text-[#F87171]' : 'text-[#94A3B8]'
                        }`}>
                          {exp.status}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-[#94A3B8]">
                          {exp.config.mode} · {exp.config.numWorkers}W · {exp.config.totalTimesteps}s · lr {exp.config.learningRate} · seed {exp.config.baseSeed}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-[#E6EDF3]">
                          {exp.evalMetrics ? `${exp.evalMetrics.winRate.toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {exp.status === 'running' ? (
                              <button
                                type="button"
                                onClick={() => void handleStop(exp.id)}
                                className="rounded border border-[#7F1D1D] bg-[#1F1214] p-1.5 text-[#FCA5A5] cursor-pointer"
                                title="Stop experiment"
                              >
                                <Square className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(isTrainerBusy)}
                                onClick={() => void handleStart(exp.id)}
                                className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#38BDF8] hover:border-[#38BDF8] disabled:opacity-40 cursor-pointer"
                                title="Start experiment"
                              >
                                <Play className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDuplicate(exp.id)}
                              className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#E6EDF3] cursor-pointer"
                              title="Duplicate"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <a
                              href={`/api/experiments/${encodeURIComponent(exp.id)}/export`}
                              className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#E6EDF3]"
                              title="Export JSON"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleDelete(exp.id)}
                              className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#F87171] cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {compared.length === 2 && (
            <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#F0F6FC]">{t('exp_compare_title')}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[#1E2937] text-[11px] font-sans text-[#7C8DA4]">
                      <th className="py-1.5 text-left font-medium">Parameter</th>
                      <th className="py-1.5 text-right font-medium text-[#60A5FA]">{compared[0].name}</th>
                      <th className="py-1.5 text-right font-medium text-[#FBBF24]">{compared[1].name}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2431]">
                    {(Object.keys(compared[0].config) as Array<keyof ExperimentRecord['config']>).map((key) => {
                      const differs = compared[0].config[key] !== compared[1].config[key];
                      return (
                        <tr key={key} className={differs ? 'bg-[#172130]' : ''}>
                          <td className="py-1.5 font-sans text-[#94A3B8]">
                            {key} {differs ? '(diff)' : ''}
                          </td>
                          <td className="py-1.5 text-right text-[#E6EDF3]">{String(compared[0].config[key])}</td>
                          <td className="py-1.5 text-right text-[#E6EDF3]">{String(compared[1].config[key])}</td>
                        </tr>
                      );
                    })}
                    <tr>
                      <td className="py-1.5 font-sans text-[#94A3B8]">Eval win rate</td>
                      <td className="py-1.5 text-right text-[#4ADE80]">
                        {compared[0].evalMetrics ? `${compared[0].evalMetrics.winRate.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-1.5 text-right text-[#4ADE80]">
                        {compared[1].evalMetrics ? `${compared[1].evalMetrics.winRate.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 font-sans text-[#94A3B8]">Avg Env FPS</td>
                      <td className="py-1.5 text-right text-[#E6EDF3]">
                        {compared[0].runSummary ? compared[0].runSummary.avgEnvFps.toFixed(0) : '—'}
                      </td>
                      <td className="py-1.5 text-right text-[#E6EDF3]">
                        {compared[1].runSummary ? compared[1].runSummary.avgEnvFps.toFixed(0) : '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="text-[11px] text-[#64748B]">
                {diffKeys(compared[0], compared[1]).length} differing config field(s) highlighted.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
