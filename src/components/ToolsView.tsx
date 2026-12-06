import React from 'react';
import { CloudSyncAccountCard, CloudSyncAccountProps } from './CloudSyncAccountCard';
import { formatBackupAgeBadge } from '../utils/toolsInterconnect';

interface ToolsViewProps {
  onOpenLetterhead?: () => void;
  onOpenBusinessCard?: () => void;
  onOpenTaxReport: () => void;
  onSyncCalendar: () => void;
  onOpenSettings: () => void;
  onOpenCloudSync?: () => void;
  cloudSync?: CloudSyncAccountProps;
  lastBackupTs?: number | null;
}

export const ToolsView: React.FC<ToolsViewProps> = ({
  onOpenLetterhead,
  onOpenBusinessCard,
  onOpenTaxReport,
  onSyncCalendar,
  onOpenSettings,
  onOpenCloudSync,
  cloudSync,
  lastBackupTs = null,
}) => {
  const backupBadge = formatBackupAgeBadge(lastBackupTs);

  const tools = [
    {
      id: 'share-business-card',
      title: 'Share Business Card',
      icon: '💼',
      desc: 'Send card image or .vcf contact',
      action: onOpenBusinessCard || onOpenSettings,
    },
    {
      id: 'blank-letterhead-pdf',
      title: 'Blank Letterhead PDF',
      icon: '📝',
      desc: 'Official black & yellow stationery PDF',
      action: onOpenLetterhead || onOpenSettings,
    },
    {
      id: 'backup-restore',
      title: 'Backup & Restore',
      icon: '💾',
      desc: 'Download or upload .JSON data backup',
      action: onOpenCloudSync || onOpenSettings,
      isBackupTile: true,
    },
    {
      id: 'sync-calendar',
      title: 'Sync Calendar',
      icon: '📅',
      desc: 'Zero-auth .ICS weekly batch sync',
      action: onSyncCalendar,
    },
    {
      id: 'annual-tax-pdf',
      title: 'Annual Tax PDF',
      icon: '📊',
      desc: 'Year-end revenue, materials & mileage PDF',
      action: onOpenTaxReport,
    },
    {
      id: 'settings',
      title: 'Settings',
      icon: '⚙️',
      desc: 'Themes, paint rates & print terms',
      action: onOpenSettings,
    },
  ];

  return (
    <div data-tools-view="true" className="space-y-4 max-w-2xl mx-auto pb-20">
      <div>
        <h2 className="text-base font-extrabold uppercase tracking-wide text-[var(--accent)]">
          Contractor Suite &amp; Pro Tools
        </h2>
        <p className="text-[11px] text-[var(--text-muted)]">
          Client stationery, calendar sync, backups, year-end tax PDF &amp; settings
        </p>
      </div>

      {cloudSync && <CloudSyncAccountCard {...cloudSync} />}

      <div data-tools-grid="true" className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {tools.map((t) => (
          <button
            key={t.id}
            type="button"
            data-tool-tile={t.id}
            data-backup-tile={t.isBackupTile ? 'true' : undefined}
            onClick={t.action}
            className={`krueger-tool-tile bg-[var(--surface)] border p-3.5 sm:p-4 rounded-xl flex flex-col items-center justify-center text-center gap-1 sm:gap-1.5 shadow-sm active:scale-95 cursor-pointer ${
              t.isBackupTile && backupBadge.isOverdue
                ? '!border-amber-400/75 shadow-amber-500/10'
                : ''
            }`}
          >
            <span className="krueger-tool-icon w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center text-xl sm:text-2xl mb-0.5">
              {t.icon}
            </span>
            <span className="font-extrabold text-[11px] sm:text-xs uppercase tracking-wide text-[var(--text)] truncate max-w-full">
              {t.title}
            </span>
            <span className="text-[9.5px] sm:text-[10px] text-[var(--text-muted)] leading-tight line-clamp-2">
              {t.desc}
            </span>
            {t.isBackupTile && (
              <span
                data-backup-age-badge="true"
                data-backup-overdue={backupBadge.isOverdue ? 'true' : 'false'}
                className={`mt-0.5 text-[9px] font-black px-2 py-0.5 rounded-full border ${
                  backupBadge.isOverdue
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                }`}
              >
                {backupBadge.isOverdue ? '⚠️ ' : '✓ '}
                {backupBadge.label}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};
