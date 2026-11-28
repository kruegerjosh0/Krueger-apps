import React from 'react';
import { CloudSyncAccountCard, CloudSyncAccountProps } from './CloudSyncAccountCard';
import { formatBackupAgeBadge } from '../utils/toolsInterconnect';

interface ToolsViewProps {
  onOpenLetterhead?: () => void;
  onOpenBusinessCard?: () => void;
  onOpenTaxReport: () => void;
  onOpenCalc: () => void;
  onOpenPriceBook: () => void;
  onOpenColorDb: () => void;
  onOpenExpenses: () => void;
  onOpenShoppingList: () => void;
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
  onOpenCalc,
  onOpenPriceBook,
  onOpenColorDb,
  onOpenExpenses,
  onOpenShoppingList,
  onSyncCalendar,
  onOpenSettings,
  onOpenCloudSync,
  cloudSync,
  lastBackupTs = null,
}) => {
  const backupBadge = formatBackupAgeBadge(lastBackupTs);

  const tools = [
    {
      title: 'Share Business Card',
      icon: '💼',
      desc: 'Send card image or .vcf contact',
      action: onOpenBusinessCard || onOpenSettings,
    },
    {
      title: 'Blank Letterhead PDF',
      icon: '📝',
      desc: 'Official black & yellow stationery PDF',
      action: onOpenLetterhead || onOpenSettings,
    },
    {
      title: 'Backup & Restore',
      icon: '💾',
      desc: 'Download or upload .JSON data backup',
      action: onOpenCloudSync || onOpenSettings,
      isBackupTile: true,
    },
    {
      title: 'Sync Calendar',
      icon: '📅',
      desc: 'Zero-auth .ICS weekly batch sync',
      action: onSyncCalendar,
    },
    {
      title: 'Tax Report',
      icon: '📊',
      desc: 'Monthly gross & IRS deductions',
      action: onOpenTaxReport,
    },
    {
      title: 'Calculator',
      icon: '📐',
      desc: 'Net sqft & 2-coat paint gals',
      action: onOpenCalc,
    },
    {
      title: 'Price Book',
      icon: '🏷️',
      desc: 'Sherwin & Menards prices',
      action: onOpenPriceBook,
    },
    {
      title: 'Color DB',
      icon: '🎨',
      desc: 'Logged formulas & sheens',
      action: onOpenColorDb,
    },
    {
      title: 'Expenses & OCR',
      icon: '🧾',
      desc: 'Receipt scanner & ledger',
      action: onOpenExpenses,
    },
    {
      title: 'Shopping List',
      icon: '🛒',
      desc: 'Tape, plastic & paint checklist',
      action: onOpenShoppingList,
    },
    {
      title: 'Settings',
      icon: '⚙️',
      desc: 'Themes, rates & print terms',
      action: onOpenSettings,
    },
  ];

  return (
    <div className="space-y-4 max-w-2xl mx-auto pb-20">
      <div>
        <h2 className="text-base font-extrabold uppercase tracking-wide text-[var(--accent)]">
          Contractor Suite &amp; Pro Tools
        </h2>
        <p className="text-[11px] text-[var(--text-muted)]">
          Estimating, logistics, tax bookkeeping &amp; field management
        </p>
      </div>

      {cloudSync && <CloudSyncAccountCard {...cloudSync} />}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
        {tools.map((t) => (
          <button
            key={t.title}
            type="button"
            data-tool-tile="true"
            data-backup-tile={t.isBackupTile ? 'true' : undefined}
            onClick={t.action}
            className={`krueger-tool-tile bg-[var(--surface)] border p-3 sm:p-4 rounded-xl flex flex-col items-center justify-center text-center gap-1 sm:gap-1.5 shadow-sm active:scale-95 cursor-pointer ${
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
