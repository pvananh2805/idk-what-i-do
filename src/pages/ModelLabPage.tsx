import React, { useRef, useState } from 'react';
import { Download, Play, Trash2, CheckCircle2, Trophy, Upload, Info, Archive, Pencil, X } from 'lucide-react';
import type { ModelRecord } from '../../server/store';
import { api, formatBytes } from '../utils/api';
import { useI18n } from '../utils/i18n';

interface ModelLabPageProps {
  models: ModelRecord[];
  onRefresh: () => void;
  onLoadIntoMatch: (model: ModelRecord, team: 'blue' | 'red') => void;
}

export const ModelLabPage: React.FC<ModelLabPageProps> = ({
  models,
  onRefresh,
  onLoadIntoMatch,
}) => {
  const { t, lang } = useI18n();
  const vi = lang === 'vi';
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [evalMatches, setEvalMatches] = useState<number>(4);
  const [evalOpponent, setEvalOpponent] = useState<'baseline' | 'champion'>('baseline');
  const [showArchived, setShowArchived] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [inspectModel, setInspectModel] = useState<ModelRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleModels = models.filter((m) => showArchived || m.status !== 'archived');

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 2
          ? [prev[1], id]
          : [...prev, id],
    );
  };

  const handleEvaluate = async (m: ModelRecord) => {
    setEvaluatingId(m.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.evaluateModel(m.id, {
        matches: evalMatches,
        seed: 3100 + Math.floor(Math.random() * 500),
        mode: m.mode,
        opponent: evalOpponent,
      });
      setNotice(
        `Evaluated ${m.displayLabel ?? m.name} vs ${res.evaluation.opponent}: ${res.evaluation.wins}W ${res.evaluation.draws}D ${res.evaluation.losses}L (${res.evaluation.winRate.toFixed(0)}% W, GD ${res.evaluation.goalDifference >= 0 ? '+' : ''}${res.evaluation.goalDifference})`,
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEvaluatingId(null);
    }
  };

  const handlePromote = async (m: ModelRecord) => {
    setError(null);
    try {
      await api.promoteChampion(m.id);
      setNotice(`Promoted ${m.displayLabel ?? m.name} to Champion (${m.mode}).`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleArchiveToggle = async (m: ModelRecord) => {
    setError(null);
    try {
      const nextStatus = m.status === 'archived' ? (m.latestEval ? 'evaluated' : 'trained') : 'archived';
      await api.updateModelMeta(m.id, { status: nextStatus });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveRename = async (id: string) => {
    if (!editLabel.trim()) {
      setEditingId(null);
      return;
    }
    try {
      await api.updateModelMeta(id, { displayLabel: editLabel.trim() });
      setEditingId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportModel = async (file: File) => {
    setError(null);
    setNotice(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { metadata?: Partial<ModelRecord>; weights?: unknown };
      if (!parsed.weights) {
        throw new Error('JSON file missing "weights" payload.');
      }
      const imported = await api.importModel({ metadata: parsed.metadata, weights: parsed.weights });
      setNotice(`Imported checkpoint ${imported.id} (${imported.mode}).`);
      onRefresh();
    } catch (err) {
      setError(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDelete = async (m: ModelRecord) => {
    setError(null);
    try {
      await api.deleteModel(m.id);
      setCompareIds((prev) => prev.filter((x) => x !== m.id));
      if (inspectModel?.id === m.id) setInspectModel(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const champion = models.find((m) => m.status === 'champion');
  const bestEvaluated =
    champion ??
    models
      .filter((m) => m.latestEval !== null && m.status !== 'archived')
      .sort((a, b) => {
        const wr = (b.latestEval?.winRate ?? 0) - (a.latestEval?.winRate ?? 0);
        if (Math.abs(wr) > 0.1) return wr;
        return (b.latestEval?.goalDifference ?? 0) - (a.latestEval?.goalDifference ?? 0);
      })[0];

  const comparedModels = compareIds
    .map((id) => models.find((m) => m.id === id))
    .filter((x): x is ModelRecord => Boolean(x));

  const statusColor = (status?: string) => {
    switch (status) {
      case 'champion': return 'text-[#FBBF24] font-semibold';
      case 'candidate': return 'text-[#38BDF8]';
      case 'evaluated': return 'text-[#4ADE80]';
      case 'archived': return 'text-[#64748B]';
      default: return 'text-[#94A3B8]';
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-[#1E2937] pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#F0F6FC]">{t('models_title')}</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {t('models_desc')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs">
          <label className="flex items-center gap-1.5 text-[#94A3B8]">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#38BDF8]"
            />
            {t('models_show_archived')}
          </label>
          <select
            aria-label="Evaluation opponent"
            value={evalOpponent}
            onChange={(e) => setEvalOpponent(e.target.value as 'baseline' | 'champion')}
            className="rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 text-[#E6EDF3]"
          >
            <option value="baseline">{vi ? 'vs Baseline' : 'vs Baseline'}</option>
            <option value="champion">{vi ? 'vs Champion' : 'vs Champion'}</option>
          </select>
          <select
            aria-label="Evaluation match count"
            value={evalMatches}
            onChange={(e) => setEvalMatches(Number(e.target.value))}
            className="rounded-md border border-[#243040] bg-[#0B1017] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
          >
            <option value={2}>{vi ? '2 trận' : '2 matches'}</option>
            <option value={4}>{vi ? '4 trận' : '4 matches'}</option>
            <option value={6}>{vi ? '6 trận' : '6 matches'}</option>
            <option value={10}>{vi ? '10 trận' : '10 matches'}</option>
          </select>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportModel(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#0F151E] px-3 py-1.5 font-medium text-[#E6EDF3] hover:border-[#38BDF8] cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            {t('models_import')}
          </button>
        </div>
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

      {bestEvaluated && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {bestEvaluated.status === 'champion' ? (
              <Trophy className="h-5 w-5 text-[#FBBF24] shrink-0" />
            ) : (
              <CheckCircle2 className="h-5 w-5 text-[#22C55E] shrink-0" />
            )}
            <div>
              <div className="text-sm font-semibold text-[#F0F6FC]">
                {bestEvaluated.status === 'champion'
                  ? (vi ? 'Champion đang dùng: ' : 'Active Champion: ')
                  : (vi ? 'Model tốt nhất: ' : 'Best evaluated model: ')}
                {bestEvaluated.displayLabel ?? bestEvaluated.name}
              </div>
              <div className="font-mono text-xs tabular-nums text-[#94A3B8]">
                {bestEvaluated.latestEval
                  ? `${vi ? 'Thắng' : 'Win rate'} ${bestEvaluated.latestEval.winRate.toFixed(1)}% · GD ${bestEvaluated.latestEval.goalDifference >= 0 ? '+' : ''}${bestEvaluated.latestEval.goalDifference} · vs ${bestEvaluated.latestEval.opponent}`
                  : `${bestEvaluated.totalSteps.toLocaleString()} ${vi ? 'bước · Chưa đánh giá' : 'steps · Not yet evaluated'}`}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onLoadIntoMatch(bestEvaluated, 'blue')}
              className="rounded-md bg-[#0284C7] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0EA5E9] cursor-pointer"
            >
              {t('models_load_blue')}
            </button>
            <button
              type="button"
              onClick={() => onLoadIntoMatch(bestEvaluated, 'red')}
              className="rounded-md border border-[#243040] bg-[#151D28] px-3.5 py-1.5 text-xs font-medium text-[#FCA5A5] hover:border-[#DC2626] cursor-pointer"
            >
              {t('models_load_red')}
            </button>
          </div>
        </div>
      )}

      {/* Registry Table */}
      <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#1E2937] bg-[#0B1017] text-[11px] text-[#7C8DA4]">
                <th className="px-3 py-3 text-left font-medium">{vi ? 'So sánh' : 'Cmp'}</th>
                <th className="px-3 py-3 text-left font-medium">Model</th>
                <th className="px-3 py-3 text-left font-medium">{vi ? 'Trạng thái' : 'Status'}</th>
                <th className="px-3 py-3 text-left font-medium">{vi ? 'Sân' : 'Mode'}</th>
                <th className="px-3 py-3 text-right font-medium">{vi ? 'Bước' : 'Steps'}</th>
                <th className="px-3 py-3 text-right font-medium">{vi ? 'Dung lượng' : 'Size'}</th>
                <th className="px-3 py-3 text-right font-medium">Eval W%</th>
                <th className="px-3 py-3 text-right font-medium">GD</th>
                <th className="px-3 py-3 text-right font-medium">{vi ? 'Thao tác' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A2431]">
              {visibleModels.map((m) => (
                <tr key={m.id} className="hover:bg-[#131B26] transition-colors">
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Compare ${m.displayLabel ?? m.name}`}
                      checked={compareIds.includes(m.id)}
                      onChange={() => toggleCompare(m.id)}
                      className="h-3.5 w-3.5 rounded accent-[#38BDF8] cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-3">
                    {editingId === m.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') void handleSaveRename(m.id); }}
                          className="rounded border border-[#38BDF8] bg-[#0B1017] px-2 py-0.5 text-xs text-[#E6EDF3]"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename(m.id)}
                          className="text-[11px] text-[#38BDF8] cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-[#E6EDF3]">{m.displayLabel ?? m.name}</span>
                        {!m.isBaseline && (
                          <button
                            type="button"
                            title="Rename model"
                            onClick={() => { setEditingId(m.id); setEditLabel(m.displayLabel ?? m.name); }}
                            className="text-[#64748B] hover:text-[#E6EDF3] cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    )}
                    <div className="font-mono text-[11px] text-[#64748B]">{m.id}</div>
                  </td>
                  <td className={`px-3 py-3 font-mono text-[11px] uppercase ${statusColor(m.status)}`}>
                    {m.isBaseline ? 'baseline' : (m.status ?? 'trained')}
                  </td>
                  <td className="px-3 py-3 font-mono text-[#94A3B8]">{m.mode}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-[#E6EDF3]">
                    {m.totalSteps.toLocaleString()}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                    {m.isBaseline ? 'Built-in' : formatBytes(m.sizeBytes)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-[#E6EDF3]">
                    {m.latestEval ? `${m.latestEval.winRate.toFixed(1)}%` : '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-[#E6EDF3]">
                    {m.latestEval ? `${m.latestEval.goalDifference >= 0 ? '+' : ''}${m.latestEval.goalDifference}` : '—'}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={evaluatingId === m.id}
                        onClick={() => void handleEvaluate(m)}
                        className="rounded border border-[#243040] bg-[#151D28] px-2 py-1 text-[11px] font-medium text-[#E6EDF3] hover:border-[#38BDF8] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                      >
                        {evaluatingId === m.id ? 'Eval…' : 'Eval'}
                      </button>
                      {!m.isBaseline && m.status !== 'champion' && (
                        <button
                          type="button"
                          title="Promote to Champion"
                          onClick={() => void handlePromote(m)}
                          className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#FBBF24] hover:border-[#FBBF24] cursor-pointer"
                        >
                          <Trophy className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onLoadIntoMatch(m, 'blue')}
                        title="Load as Blue team"
                        className="inline-flex items-center gap-1 rounded border border-[#243040] bg-[#151D28] px-2 py-1 text-[11px] font-medium text-[#93C5FD] hover:border-[#2563EB] cursor-pointer whitespace-nowrap"
                      >
                        <Play className="h-3 w-3" />
                        Blue
                      </button>
                      <button
                        type="button"
                        title="Inspect metadata"
                        onClick={() => setInspectModel(m)}
                        className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#E6EDF3] cursor-pointer"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                      <a
                        href={`/api/models/${encodeURIComponent(m.id)}/export`}
                        className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#E6EDF3]"
                        title={`Export ${m.id}.json`}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      {!m.isBaseline && (
                        <>
                          <button
                            type="button"
                            title={m.status === 'archived' ? 'Restore model' : 'Archive model'}
                            onClick={() => void handleArchiveToggle(m)}
                            className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#E6EDF3] cursor-pointer"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(m)}
                            aria-label={`Delete ${m.displayLabel ?? m.name}`}
                            className="rounded border border-[#243040] bg-[#151D28] p-1.5 text-[#94A3B8] hover:text-[#F87171] hover:border-[#7F1D1D] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Side-by-side comparison */}
      {comparedModels.length === 2 && (
        <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5">
          <h2 className="text-sm font-semibold text-[#F0F6FC] mb-4">{t('models_compare')}</h2>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {comparedModels.map((m) => (
              <div key={m.id} className="space-y-2 border-t border-[#1E2937] pt-3">
                <div className="text-sm font-semibold text-[#E6EDF3]">{m.displayLabel ?? m.name}</div>
                <dl className="divide-y divide-[#1A2431] text-xs font-mono tabular-nums">
                  <div className="flex justify-between py-1.5">
                    <dt className="font-sans text-[#7C8DA4]">{vi ? 'Trạng thái' : 'Status'}</dt>
                    <dd className={statusColor(m.status)}>{m.isBaseline ? 'baseline' : (m.status ?? 'trained')}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="font-sans text-[#7C8DA4]">{vi ? 'Số bước huấn luyện' : 'Training steps'}</dt>
                    <dd className="text-[#E6EDF3]">{m.totalSteps.toLocaleString()}</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="font-sans text-[#7C8DA4]">{vi ? 'Thắng / Hòa / Thua' : 'Win / Draw / Loss'}</dt>
                    <dd className="text-[#E6EDF3]">
                      {m.latestEval
                        ? `${m.latestEval.winRate.toFixed(0)}% / ${m.latestEval.drawRate.toFixed(0)}% / ${m.latestEval.lossRate.toFixed(0)}%`
                        : (vi ? 'Chưa đánh giá' : 'Not evaluated')}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="font-sans text-[#7C8DA4]">{vi ? 'Bàn thắng / Bàn thua' : 'Goals scored / conceded'}</dt>
                    <dd className="text-[#E6EDF3]">
                      {m.latestEval ? `${m.latestEval.goalsScored} / ${m.latestEval.goalsConceded}` : '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="font-sans text-[#7C8DA4]">{vi ? 'Tỉ lệ chuyền chính xác' : 'Pass completion'}</dt>
                    <dd className="text-[#E6EDF3]">
                      {m.latestEval ? `${m.latestEval.avgPassCompletionPct.toFixed(1)}%` : '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="font-sans text-[#7C8DA4]">{vi ? 'Dung lượng checkpoint' : 'Checkpoint size'}</dt>
                    <dd className="text-[#E6EDF3]">{m.isBaseline ? (vi ? 'Có sẵn' : 'Built-in') : formatBytes(m.sizeBytes)}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Metadata Inspection Modal */}
      {inspectModel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-lg border border-[#243040] bg-[#0F151E] p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-[#1E2937] pb-3">
              <div>
                <h2 className="text-base font-semibold text-[#F0F6FC]">{inspectModel.displayLabel ?? inspectModel.name}</h2>
                <div className="font-mono text-xs text-[#64748B]">{inspectModel.id}</div>
              </div>
              <button
                type="button"
                onClick={() => setInspectModel(null)}
                className="text-[#94A3B8] hover:text-[#E6EDF3] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
              <div><dt className="font-sans text-[#7C8DA4]">Mode / Stage</dt><dd className="text-[#E6EDF3]">{inspectModel.mode} · Stage {inspectModel.stage}</dd></div>
              <div><dt className="font-sans text-[#7C8DA4]">Status</dt><dd className={statusColor(inspectModel.status)}>{inspectModel.isBaseline ? 'baseline' : (inspectModel.status ?? 'trained')}</dd></div>
              <div><dt className="font-sans text-[#7C8DA4]">Architecture</dt><dd className="text-[#E6EDF3]">{inspectModel.architecture}</dd></div>
              <div><dt className="font-sans text-[#7C8DA4]">Created</dt><dd className="text-[#E6EDF3]">{inspectModel.createdAt.slice(0, 19).replace('T', ' ')}</dd></div>
              <div><dt className="font-sans text-[#7C8DA4]">Run ID</dt><dd className="text-[#E6EDF3]">{inspectModel.runId ?? '—'}</dd></div>
              <div><dt className="font-sans text-[#7C8DA4]">Workers</dt><dd className="text-[#E6EDF3]">{inspectModel.numWorkers ?? '—'}</dd></div>
            </dl>

            {inspectModel.evalHistory.length > 0 && (
              <div className="border-t border-[#1E2937] pt-3">
                <h3 className="text-xs font-semibold text-[#94A3B8] mb-2">Evaluation history ({inspectModel.evalHistory.length})</h3>
                <ul className="space-y-1.5 text-xs font-mono tabular-nums">
                  {inspectModel.evalHistory.slice().reverse().map((ev, i) => (
                    <li key={i} className="flex flex-wrap justify-between gap-2 border-b border-[#1A2431] pb-1">
                      <span className="text-[#CBD5E1]">vs {ev.opponent} ({ev.matches}m)</span>
                      <span className="text-[#E6EDF3]">{ev.wins}W-{ev.draws}D-{ev.losses}L ({ev.winRate.toFixed(0)}%) · GD {ev.goalDifference >= 0 ? '+' : ''}{ev.goalDifference}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {inspectModel.trainingConfig && (
              <div className="border-t border-[#1E2937] pt-3">
                <h3 className="text-xs font-semibold text-[#94A3B8] mb-2">Training config snapshot</h3>
                <pre className="rounded bg-[#0B1017] p-3 text-[11px] font-mono text-[#CBD5E1] overflow-x-auto">
                  {JSON.stringify(inspectModel.trainingConfig, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
