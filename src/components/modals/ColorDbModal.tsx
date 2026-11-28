import React, { useMemo, useState } from 'react';
import { ColorArchiveEntry, Customer } from '../../types';

interface ColorDbModalProps {
  customers: Customer[];
  colorArchive: ColorArchiveEntry[];
  onDeleteArchiveEntry?: (id: string) => void;
  onClose: () => void;
}

export const ColorDbModal: React.FC<ColorDbModalProps> = ({
  customers,
  colorArchive,
  onDeleteArchiveEntry,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'ARCHIVE' | 'FREQUENCY'>('ARCHIVE');

  const query = search.trim().toLowerCase();

  const filteredArchive = useMemo(() => {
    const list = colorArchive || [];
    if (!query) return list;
    return list.filter((item) =>
      [item.customerName, item.color, item.prod, item.sheen, item.roomName, item.jobTitle]
        .join(' ')
        .toLowerCase()
        .includes(query)
    );
  }, [colorArchive, query]);

  const frequencyRows = useMemo(() => {
    const colorMap: Record<string, { count: number; prod: string; sheen: string }> = {};
    customers.forEach((c) => {
      (c.jobs || []).forEach((j) => {
        (j.rooms || []).forEach((r) => {
          const col = (r.color || '').trim();
          if (col) {
            if (!colorMap[col]) {
              colorMap[col] = { count: 0, prod: r.prod || '', sheen: r.sheen || '' };
            }
            colorMap[col].count += 1;
          }
        });
      });
    });

    return Object.keys(colorMap)
      .map((k) => ({ name: k, ...colorMap[k] }))
      .filter((item) =>
        !query || `${item.name} ${item.prod} ${item.sheen}`.toLowerCase().includes(query)
      )
      .sort((a, b) => b.count - a.count);
  }, [customers, query]);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
      <div
        data-color-db-modal="true"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-lg p-5 shadow-2xl space-y-3.5 max-h-[88vh] flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-purple-400">
              Paint Archives • Auto-Saved on Complete / Paid
            </span>
            <h2 className="text-base font-black text-[var(--text)]">Color & Sheen Database</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-[var(--surface-subtle)] text-[var(--text)] font-bold text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer"
          >
            ✕ Back
          </button>
        </div>

        {/* Search & Mode Tabs */}
        <div className="space-y-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer, color code, product, or room..."
            className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-purple-400 text-[var(--text)] rounded-xl px-3 py-2 text-xs outline-none"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setViewMode('ARCHIVE')}
              className={`py-1.5 px-2.5 rounded-lg text-[11px] font-extrabold border cursor-pointer transition-all ${
                viewMode === 'ARCHIVE'
                  ? 'bg-purple-600 border-purple-400 text-white shadow'
                  : 'bg-[var(--surface-subtle)] border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              ✅ Completed Archive ({colorArchive.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('FREQUENCY')}
              className={`py-1.5 px-2.5 rounded-lg text-[11px] font-extrabold border cursor-pointer transition-all ${
                viewMode === 'FREQUENCY'
                  ? 'bg-purple-600 border-purple-400 text-white shadow'
                  : 'bg-[var(--surface-subtle)] border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              📊 Most Used Colors ({frequencyRows.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {viewMode === 'ARCHIVE' ? (
            <div data-color-db-archive="true" className="space-y-2">
              {filteredArchive.map((item) => (
                <div
                  key={item.id}
                  data-color-archive-row="true"
                  className="bg-[var(--surface-subtle)] border border-[var(--border)] p-3 rounded-xl space-y-1 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="font-black text-[var(--accent)]">{item.color}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                          📁 {item.customerName}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text)] font-semibold mt-0.5">
                        Room: {item.roomName}
                        {item.jobTitle ? ` • ${item.jobTitle}` : ''}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                        {[item.prod, item.sheen].filter(Boolean).join(' • ') || 'Standard finish'}
                      </div>
                    </div>

                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--text-muted)]">
                        ✅ {item.completedDate}
                      </span>
                      {onDeleteArchiveEntry && (
                        <button
                          type="button"
                          onClick={() => onDeleteArchiveEntry(item.id)}
                          className="text-[10px] text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}

              {filteredArchive.length === 0 && (
                <div className="text-center py-8 px-3 text-xs text-[var(--text-muted)] bg-[var(--bg)] rounded-xl border border-[var(--border)]">
                  {colorArchive.length === 0
                    ? 'When you mark any customer or project Complete / Paid, its paint colors, sheens, formulas, and room names are automatically archived here.'
                    : 'No archived formulas match your search.'}
                </div>
              )}
            </div>
          ) : (
            <>
              {frequencyRows.map((item, idx) => (
                <div
                  key={idx}
                  className="bg-[var(--surface-subtle)] border border-[var(--border)] p-3 rounded-xl flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black text-[var(--accent)]">#{idx + 1}</span>
                      <span className="font-extrabold text-[var(--text)]">{item.name}</span>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      {[item.prod, item.sheen].filter(Boolean).join(' • ') || 'Standard finish'}
                    </div>
                  </div>

                  <span className="bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] font-bold text-[10px] px-2 py-1 rounded-lg">
                    Used {item.count}x
                  </span>
                </div>
              ))}

              {frequencyRows.length === 0 && (
                <div className="text-center py-8 text-xs text-[var(--text-muted)] bg-[var(--bg)] rounded-xl border border-[var(--border)]">
                  No paint color codes entered in projects yet.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
