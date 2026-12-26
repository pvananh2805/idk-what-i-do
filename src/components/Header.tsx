import React from 'react';
import { Languages } from 'lucide-react';
import { useI18n } from '../utils/i18n';

export type NavTab =
  | 'dashboard'
  | 'simulation'
  | 'league'
  | 'training'
  | 'models'
  | 'analysis'
  | 'experiments'
  | 'replay'
  | 'settings';

interface HeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onPrimaryAction: () => void;
  primaryLabel: string;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  onPrimaryAction,
  primaryLabel,
}) => {
  const { lang, toggleLang, t } = useI18n();

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'dashboard', label: t('nav_dashboard') },
    { id: 'simulation', label: t('nav_simulation') },
    { id: 'league', label: t('nav_league') },
    { id: 'training', label: t('nav_training') },
    { id: 'models', label: t('nav_models') },
    { id: 'analysis', label: t('nav_analysis') },
    { id: 'experiments', label: t('nav_experiments') },
    { id: 'replay', label: t('nav_replay') },
    { id: 'settings', label: t('nav_settings') },
  ];

  return (
    <header className="sticky top-0 z-30 h-12 w-full border-b border-[#1B2635] bg-[#090E14]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-[1920px] items-center justify-between gap-4 px-4">
        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className="whitespace-nowrap shrink-0 text-left text-[14px] font-semibold tracking-wide text-[#F0F6FC] hover:text-[#38BDF8] transition-colors cursor-pointer"
        >
          Football AI Lab
        </button>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-3 lg:gap-4 overflow-x-auto no-scrollbar"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative whitespace-nowrap shrink-0 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#38BDF8]'
                    : 'text-[#94A3B8] hover:text-[#E6EDF3]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute inset-x-0 -bottom-[13px] h-[2px] bg-[#38BDF8]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0 flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLang}
            aria-label="Switch language"
            title={lang === 'en' ? 'Chuyển sang Tiếng Việt' : 'Switch to English'}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#243244] bg-[#111924] px-2 py-1 font-mono text-[11px] font-semibold text-[#CBD5E1] hover:border-[#38BDF8] transition-colors cursor-pointer"
          >
            <Languages className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>{lang === 'en' ? 'EN → VI' : 'VI → EN'}</span>
          </button>

          <button
            type="button"
            onClick={onPrimaryAction}
            className="hidden md:inline-flex whitespace-nowrap shrink-0 rounded-md bg-[#0284C7] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0EA5E9] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </header>
  );
};
