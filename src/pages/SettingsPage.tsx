import React, { useEffect, useState } from 'react';
import { Save, Download, HardDrive, ShieldCheck, Clock } from 'lucide-react';
import type { LabSettings, StorageSummary } from '../../server/store';
import type { GameMode } from '../sim/types';
import { api, formatBytes } from '../utils/api';
import { useI18n, type AppLanguage } from '../utils/i18n';

interface SettingsPageProps {
  initialSettings: LabSettings | null;
  initialStorage: StorageSummary | null;
  onSettingsSaved: (next: LabSettings) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  initialSettings,
  initialStorage,
  onSettingsSaved,
}) => {
  const { t, lang, setLang } = useI18n();
  const [settings, setSettings] = useState<LabSettings>(
    initialSettings ?? {
      defaultMode: '5v5',
      defaultDurationSeconds: 180,
      defaultWorkers: 2,
      defaultBaseSeed: 4200,
      physicsHz: 30,
      tacticalHz: 6,
      autoSaveReplays: false,
      watchDurationMinutes5v5: 3,
      watchDurationMinutes7v7: 5,
      watchDurationMinutes11v11: 10,
      language: lang,
    },
  );
  const [storage, setStorage] = useState<StorageSummary | null>(initialStorage);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
    api.getStorageSummary().then(setStorage).catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const saved = await api.saveSettings(settings);
      setSettings(saved);
      if (saved.language === 'en' || saved.language === 'vi') {
        setLang(saved.language);
      }
      onSettingsSaved(saved);
      setNotice(lang === 'vi' ? 'Đã lưu cài đặt vào ./data/settings.json.' : 'Settings saved locally to ./data/settings.json.');
      setTimeout(() => setNotice(null), 4000);
    } finally {
      setSaving(false);
    }
  };

  const w5 = Math.max(0.5, settings.watchDurationMinutes5v5 ?? 3);
  const w7 = Math.max(0.5, settings.watchDurationMinutes7v7 ?? 5);
  const w11 = Math.max(0.5, settings.watchDurationMinutes11v11 ?? 10);

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-6 space-y-6">
      <div className="border-b border-[#1E2937] pb-4">
        <h1 className="text-2xl font-semibold text-[#F0F6FC]">{t('settings_title')}</h1>
        <p className="mt-1 text-xs text-[#94A3B8]">{t('settings_desc')}</p>
      </div>

      {notice && (
        <div className="rounded-md border border-[#166534] bg-[#0F2418] px-4 py-2 text-xs text-[#86EFAC]">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form onSubmit={(e) => void handleSave(e)} className="lg:col-span-7 rounded-lg border border-[#1E2937] bg-[#0F151E] p-6 space-y-5">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">{t('lab_defaults')}</h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
            <label className="space-y-1">
              <span className="text-[#94A3B8]">{t('default_mode_label')}</span>
              <select
                value={settings.defaultMode}
                onChange={(e) => setSettings((s) => ({ ...s, defaultMode: e.target.value as GameMode }))}
                className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-3 py-2 text-[#E6EDF3]"
              >
                <option value="5v5">5v5 (44 × 26m · {lang === 'vi' ? '40p luật' : '40m law'})</option>
                <option value="7v7">7v7 (64 × 40m · {lang === 'vi' ? '60p luật' : '60m law'})</option>
                <option value="11v11">11v11 (105 × 68m · {lang === 'vi' ? '90p luật' : '90m law'})</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[#94A3B8]">{t('language_label')}</span>
              <select
                aria-label="Interface language"
                value={lang}
                onChange={(e) => {
                  const nextLang = e.target.value as AppLanguage;
                  setSettings((s) => ({ ...s, language: nextLang }));
                  setLang(nextLang);
                }}
                className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-3 py-2 text-[#E6EDF3]"
              >
                <option value="en">English (EN)</option>
                <option value="vi">Tiếng Việt (VI)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[#94A3B8]">{t('default_duration_label')}</span>
              <input
                type="number"
                min={60}
                max={5400}
                value={settings.defaultDurationSeconds}
                onChange={(e) => setSettings((s) => ({ ...s, defaultDurationSeconds: Number(e.target.value) }))}
                className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-3 py-2 font-mono text-[#E6EDF3]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[#94A3B8]">{t('default_workers_label')}</span>
              <select
                value={settings.defaultWorkers}
                onChange={(e) => setSettings((s) => ({ ...s, defaultWorkers: Number(e.target.value) as 1 | 2 | 4 | 6 }))}
                className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-3 py-2 font-mono text-[#E6EDF3]"
              >
                <option value={1}>1 worker</option>
                <option value={2}>2 workers</option>
                <option value={4}>4 workers</option>
                <option value={6}>6 workers</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[#94A3B8]">{t('default_seed_label')}</span>
              <input
                type="number"
                value={settings.defaultBaseSeed}
                onChange={(e) => setSettings((s) => ({ ...s, defaultBaseSeed: Number(e.target.value) }))}
                className="w-full rounded-md border border-[#243040] bg-[#0B1017] px-3 py-2 font-mono text-[#E6EDF3]"
              />
            </label>
          </div>

          {/* Official Law Match Duration & Time Divisor */}
          <div className="rounded-md border border-[#1E2937] bg-[#0B1017] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F0F6FC]">
              <Clock className="h-4 w-4 text-[#38BDF8]" />
              {t('time_scale_title')}
            </div>
            <p className="text-[11px] text-[#94A3B8]">{t('time_scale_desc')}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#94A3B8]">{t('watch_min_5v5')}</span>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={40}
                  data-testid="watch-min-5v5"
                  value={settings.watchDurationMinutes5v5 ?? 3}
                  onChange={(e) => setSettings((s) => ({ ...s, watchDurationMinutes5v5: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0F151E] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
                <div className="font-mono text-[10px] text-[#38BDF8]">
                  40m ÷ {w5}m = {(40 / w5).toFixed(1)}×
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">{t('watch_min_7v7')}</span>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={60}
                  data-testid="watch-min-7v7"
                  value={settings.watchDurationMinutes7v7 ?? 5}
                  onChange={(e) => setSettings((s) => ({ ...s, watchDurationMinutes7v7: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0F151E] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
                <div className="font-mono text-[10px] text-[#38BDF8]">
                  60m ÷ {w7}m = {(60 / w7).toFixed(1)}×
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[#94A3B8]">{t('watch_min_11v11')}</span>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={90}
                  data-testid="watch-min-11v11"
                  value={settings.watchDurationMinutes11v11 ?? 10}
                  onChange={(e) => setSettings((s) => ({ ...s, watchDurationMinutes11v11: Number(e.target.value) }))}
                  className="w-full rounded-md border border-[#243040] bg-[#0F151E] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
                />
                <div className="font-mono text-[10px] text-[#38BDF8]">
                  90m ÷ {w11}m = {(90 / w11).toFixed(1)}×
                </div>
              </label>
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-1 text-xs text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoSaveReplays}
              onChange={(e) => setSettings((s) => ({ ...s, autoSaveReplays: e.target.checked }))}
              className="h-4 w-4 accent-[#38BDF8]"
            />
            <span>{t('auto_save_replays_label')}</span>
          </label>

          <div className="border-t border-[#1E2937] pt-4 flex items-center justify-between">
            <span className="font-mono text-[11px] text-[#64748B]">
              {lang === 'vi'
                ? `Tần số engine: ${settings.physicsHz} Hz vật lý / ${settings.tacticalHz} Hz chiến thuật`
                : `Engine tick rate: ${settings.physicsHz} Hz physics / ${settings.tacticalHz} Hz tactical`}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0EA5E9] cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? (lang === 'vi' ? 'Đang lưu…' : 'Saving…') : t('save_settings')}
            </button>
          </div>
        </form>

        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F0F6FC]">
              <HardDrive className="h-4 w-4 text-[#38BDF8]" />
              {t('storage_title')}
            </div>
            {storage ? (
              <dl className="divide-y divide-[#1A2431] text-xs font-mono tabular-nums">
                <div className="flex justify-between py-2">
                  <dt className="font-sans text-[#94A3B8]">
                    {lang === 'vi' ? `Model checkpoints (${storage.modelsCount})` : `Model checkpoints (${storage.modelsCount})`}
                  </dt>
                  <dd className="text-[#E6EDF3]">{formatBytes(storage.modelsBytes)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="font-sans text-[#94A3B8]">
                    {lang === 'vi' ? `Replay đã lưu (${storage.replaysCount})` : `Saved replays (${storage.replaysCount})`}
                  </dt>
                  <dd className="text-[#E6EDF3]">{formatBytes(storage.replaysBytes)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="font-sans text-[#94A3B8]">
                    {lang === 'vi' ? `Lượt huấn luyện (${storage.trainingRunsCount})` : `Training runs (${storage.trainingRunsCount})`}
                  </dt>
                  <dd className="text-[#E6EDF3]">{formatBytes(storage.trainingRunsBytes)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="font-sans text-[#94A3B8]">
                    {lang === 'vi' ? `Thí nghiệm (${storage.experimentsCount})` : `Experiments (${storage.experimentsCount})`}
                  </dt>
                  <dd className="text-[#E6EDF3]">{formatBytes(storage.experimentsBytes)}</dd>
                </div>
                <div className="flex justify-between py-2 font-semibold">
                  <dt className="font-sans text-[#F0F6FC]">
                    {lang === 'vi' ? 'Tổng dung lượng' : 'Total disk usage'}
                  </dt>
                  <dd className="text-[#38BDF8]">{formatBytes(storage.totalBytes)}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-[#64748B]">{t('loading')}</p>
            )}
            <div className="pt-2">
              <a
                href="/api/settings/backup"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#243040] bg-[#151D28] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#38BDF8]"
              >
                <Download className="h-3.5 w-3.5" />
                {t('export_backup')}
              </a>
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2937] bg-[#0F151E] p-5 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F0F6FC]">
              <ShieldCheck className="h-4 w-4 text-[#22C55E]" />
              {t('offline_title')}
            </div>
            <p className="text-xs leading-relaxed text-[#94A3B8]">{t('offline_desc')}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
