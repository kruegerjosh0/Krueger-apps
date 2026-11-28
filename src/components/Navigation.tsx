import React from 'react';
import { Folder, MapPin, CloudSun, StickyNote, Wrench } from 'lucide-react';

export type TabType = 'dash' | 'map' | 'weather' | 'notes' | 'tools';

interface NavigationProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  notesDueBadgeCount?: number;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  onTabChange,
  notesDueBadgeCount = 0,
}) => {
  const tabs: {
    id: TabType;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dash', label: 'Folders', Icon: Folder },
    { id: 'map', label: 'Map', Icon: MapPin },
    { id: 'weather', label: 'Weather', Icon: CloudSun },
    { id: 'notes', label: 'Notes', Icon: StickyNote },
    { id: 'tools', label: 'Tools', Icon: Wrench },
  ];

  return (
    <nav
      data-bottom-nav="true"
      className="fixed bottom-0 left-0 w-full bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] z-40 h-15 sm:h-16 grid grid-cols-5 safe-bottom shadow-lg select-none"
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        const showBadge = tab.id === 'notes' && notesDueBadgeCount > 0;
        const IconComp = tab.Icon;

        return (
          <button
            key={tab.id}
            type="button"
            data-nav-tab={tab.id}
            data-nav-active={isActive ? 'true' : 'false'}
            onClick={() => onTabChange(tab.id)}
            className="relative flex flex-col items-center justify-center transition-all active:scale-95 cursor-pointer px-1 overflow-hidden"
          >
            {/* Top Accent Indicator Bar on Active Tab */}
            {isActive && (
              <span
                data-nav-indicator="true"
                aria-hidden="true"
                className="krueger-nav-indicator absolute top-0 left-1/2 -translate-x-1/2 w-10 sm:w-12 h-[3px] rounded-b-full"
              />
            )}

            {/* Soft Accent-Tinted Pill Background + Accent Icon & Label */}
            <div
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 sm:px-3.5 py-1 transition-all max-w-full ${
                isActive
                  ? 'krueger-nav-active-pill font-extrabold'
                  : 'text-[var(--text-muted)] font-medium hover:text-[var(--text)] border border-transparent'
              }`}
            >
              <span className="relative flex items-center justify-center">
                <IconComp className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                {showBadge && (
                  <span
                    data-notes-due-badge="true"
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-black leading-none flex items-center justify-center shadow ring-2 ring-[var(--surface)]"
                  >
                    {notesDueBadgeCount > 9 ? '9+' : notesDueBadgeCount}
                  </span>
                )}
              </span>
              <span className="text-[9px] sm:text-[10px] uppercase tracking-tight sm:tracking-wider truncate max-w-full leading-none">
                {tab.label}
              </span>
            </div>
          </button>
        );
      })}
    </nav>
  );
};
