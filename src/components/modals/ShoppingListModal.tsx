import React, { useMemo, useState } from 'react';
import { Customer, JobProject, ShoppingItem, ShoppingStoreGroup } from '../../types';
import { inferShoppingSection, inferShoppingStore } from '../../utils/toolsInterconnect';

interface ShoppingListModalProps {
  items: ShoppingItem[];
  customers?: Customer[];
  onGenerateFromProject?: (customer: Customer, job: JobProject) => void;
  onAddItem: (item: { name: string; qty: string; store: ShoppingStoreGroup }) => void;
  onToggleItem: (id: number) => void;
  onDeleteItem: (id: number) => void;
  onClearChecked?: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const STORE_SECTIONS: Array<{
  key: ShoppingStoreGroup;
  label: string;
  subtitle: string;
  icon: string;
  accentClass: string;
}> = [
  {
    key: 'Sherwin-Williams',
    label: 'Sherwin-Williams',
    subtitle: 'Coatings & Applicators',
    icon: '🎨',
    accentClass: 'text-sky-300 border-sky-500/35',
  },
  {
    key: 'Menards',
    label: 'Menards',
    subtitle: 'Masking & Prep Sundries',
    icon: '🛠️',
    accentClass: 'text-emerald-300 border-emerald-500/35',
  },
  {
    key: 'Other',
    label: 'Other / General Supplies',
    subtitle: 'Custom Items',
    icon: '📦',
    accentClass: 'text-amber-300 border-amber-500/35',
  },
];

export const ShoppingListModal: React.FC<ShoppingListModalProps> = ({
  items,
  customers = [],
  onGenerateFromProject,
  onAddItem,
  onToggleItem,
  onDeleteItem,
  onClearChecked,
  onClose,
  onToast,
}) => {
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [store, setStore] = useState<ShoppingStoreGroup>('Sherwin-Williams');
  const [selectedProjectKey, setSelectedProjectKey] = useState('');

  const projectOptions = useMemo(() => {
    const list: Array<{ key: string; label: string; customer: Customer; job: JobProject }> = [];
    [...customers]
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      .forEach((c) => {
        (c.jobs || []).forEach((j) => {
          list.push({
            key: `${c.id}::${j.id}`,
            label: `${c.name} — ${j.title || 'Project'} (${j.status})`,
            customer: c,
            job: j,
          });
        });
      });
    return list;
  }, [customers]);

  const handleGenerate = () => {
    if (!selectedProjectKey || !onGenerateFromProject) return;
    const chosen = projectOptions.find((o) => o.key === selectedProjectKey);
    if (!chosen) return;
    onGenerateFromProject(chosen.customer, chosen.job);
    setSelectedProjectKey('');
  };

  const handleAdd = () => {
    if (!name.trim()) return;
    onAddItem({ name: name.trim(), qty: qty.trim() || '1 item', store });
    setName('');
    setQty('');
    onToast(`✔ Added to ${store} Shopping List`);
  };

  const grouped = useMemo(() => {
    const map: Record<
      ShoppingStoreGroup,
      { coatings: ShoppingItem[]; supplies: ShoppingItem[] }
    > = {
      'Sherwin-Williams': { coatings: [], supplies: [] },
      Menards: { coatings: [], supplies: [] },
      Other: { coatings: [], supplies: [] },
    };

    items.forEach((item) => {
      const grp = inferShoppingStore(item);
      const sec = inferShoppingSection(item);
      if (sec === 'COATINGS') {
        map[grp].coatings.push(item);
      } else {
        map[grp].supplies.push(item);
      }
    });
    return map;
  }, [items]);

  const checkedCount = items.filter((i) => i.checked).length;

  const renderItemRow = (item: ShoppingItem) => (
    <div
      key={item.id}
      data-shopping-item-row="true"
      data-shopping-section={inferShoppingSection(item)}
      data-customer-supplied={item.customerSupplied ? 'true' : 'false'}
      className={`p-2.5 rounded-lg border flex items-start justify-between gap-2 transition-all ${
        item.customerSupplied
          ? 'bg-amber-950/25 border-amber-400/45 opacity-80'
          : item.checked
            ? 'bg-[var(--surface-subtle)]/50 border-[var(--border)] opacity-60'
            : 'bg-[var(--surface-subtle)] border-[var(--border)]'
      }`}
    >
      <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
        <input
          type="checkbox"
          checked={item.checked}
          onChange={() => onToggleItem(item.id)}
          className="w-4 h-4 mt-0.5 rounded accent-[var(--accent)] shrink-0 cursor-pointer"
        />
        <div className="min-w-0">
          <div className="flex items-center flex-wrap gap-1.5">
            <span
              className={`text-xs ${
                item.checked
                  ? 'line-through text-[var(--text-muted)]'
                  : 'font-bold text-[var(--text)]'
              }`}
            >
              {item.name}
            </span>
            {item.qty && (
              <span className="text-[10px] text-[var(--accent)] font-black">({item.qty})</span>
            )}
            {item.customerSupplied && (
              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200">
                🏷️ Customer Supplied
              </span>
            )}
          </div>
          {(item.customerName || item.details) && (
            <span className="text-[10px] text-[var(--text-muted)] block mt-0.5 leading-snug">
              {[
                item.customerName
                  ? `📁 ${item.customerName}${item.jobTitle ? ` — ${item.jobTitle}` : ''}`
                  : '',
                item.details || '',
              ]
                .filter(Boolean)
                .join(' • ')}
            </span>
          )}
        </div>
      </label>

      <button
        type="button"
        onClick={() => onDeleteItem(item.id)}
        aria-label={`Delete ${item.name}`}
        className="text-red-500 font-bold text-xs px-1.5 hover:text-red-400 cursor-pointer shrink-0"
      >
        ✕
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
      <div
        data-shopping-list-modal="true"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-lg p-4 sm:p-5 shadow-2xl space-y-3.5 max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--accent)]">
              Materials &amp; Supplies Checklist • Color-Scaled by Store
            </span>
            <h2 className="text-base font-black text-[var(--text)]">Rolling Shopping List</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-[var(--surface-subtle)] text-[var(--text)] font-bold text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer"
          >
            ✕ Back
          </button>
        </div>

        {/* Direct Generate From Project Picker */}
        {onGenerateFromProject && projectOptions.length > 0 && (
          <div
            data-shopping-project-generator="true"
            className="bg-emerald-950/25 border border-emerald-500/35 p-3 rounded-xl space-y-2"
          >
            <span className="text-[9.5px] uppercase font-black tracking-wider text-emerald-300 block">
              ⚡ Generate Materials &amp; Supplies List From Project
            </span>
            <div className="flex gap-2">
              <select
                data-shopping-project-select="true"
                value={selectedProjectKey}
                onChange={(e) => setSelectedProjectKey(e.target.value)}
                className="flex-1 min-w-0 bg-[var(--bg)] border border-[var(--border)] focus:border-emerald-400 text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none cursor-pointer"
              >
                <option value="">Choose Customer Project…</option>
                {projectOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    📁 {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-shopping-generate-btn="true"
                disabled={!selectedProjectKey}
                onClick={handleGenerate}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-black text-xs px-3 py-1.5 rounded-lg cursor-pointer shrink-0 transition-transform active:scale-95"
              >
                Generate
              </button>
            </div>
          </div>
        )}

        {/* + Add Custom Item Input */}
        <div className="bg-[var(--surface-subtle)] p-3 rounded-xl border border-[var(--border)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[9px] uppercase font-bold text-[var(--text-muted)]">
              + Add Custom Item
            </label>
            <select
              value={store}
              onChange={(e) => setStore(e.target.value as ShoppingStoreGroup)}
              className="bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2 py-1 text-[10.5px] font-bold outline-none cursor-pointer"
            >
              <option value="Sherwin-Williams">🎨 Sherwin-Williams</option>
              <option value="Menards">🛠️ Menards</option>
              <option value="Other">📦 Other</option>
            </select>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              data-shopping-custom-name="true"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder="e.g. Extension Pole / Extra Drop Cloths"
              className="flex-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
            />
            <input
              type="text"
              data-shopping-custom-qty="true"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder="2"
              className="w-20 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2 py-1.5 text-xs outline-none text-center"
            />
            <button
              type="button"
              data-shopping-custom-add-btn="true"
              onClick={handleAdd}
              className="bg-[var(--accent-tertiary)] hover:opacity-95 text-white font-extrabold text-xs px-3 py-1.5 rounded-lg cursor-pointer"
            >
              + Add
            </button>
          </div>
        </div>

        {/* Status Bar + Clear Checked */}
        {items.length > 0 && (
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-[var(--text-muted)] font-semibold">
              Tap items already in your van to check them off ({items.length - checkedCount} left to buy)
            </span>
            {checkedCount > 0 && onClearChecked && (
              <button
                type="button"
                data-shopping-clear-checked-btn="true"
                onClick={onClearChecked}
                className="font-black text-rose-300 hover:text-rose-200 underline cursor-pointer shrink-0"
              >
                Clear Checked ({checkedCount})
              </button>
            )}
          </div>
        )}

        {/* Store-Grouped Two-Section Items List */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-1">
          {STORE_SECTIONS.map((sec) => {
            const { coatings, supplies } = grouped[sec.key];
            const totalInStore = coatings.length + supplies.length;
            if (totalInStore === 0) return null;
            const remainingInStore = [...coatings, ...supplies].filter((i) => !i.checked).length;

            return (
              <div
                key={sec.key}
                data-shopping-store-group={sec.key}
                className="space-y-2"
              >
                <div className={`flex items-center justify-between border-b pb-1 ${sec.accentClass}`}>
                  <div className="flex items-center gap-1.5">
                    <span>{sec.icon}</span>
                    <span className="text-[11.5px] font-black uppercase tracking-wider">
                      {sec.label}
                    </span>
                    <span className="text-[9.5px] opacity-75 font-semibold">({sec.subtitle})</span>
                  </div>
                  <span className="text-[10px] font-extrabold opacity-85">
                    {remainingInStore}/{totalInStore} left
                  </span>
                </div>

                {coatings.length > 0 && (
                  <div className="space-y-1.5" data-store-subsection="COATINGS">
                    <div className="text-[9.5px] font-black uppercase tracking-wider text-amber-300 px-1">
                      🎨 Paint &amp; Coatings ({coatings.length})
                    </div>
                    {coatings.map(renderItemRow)}
                  </div>
                )}

                {supplies.length > 0 && (
                  <div className="space-y-1.5" data-store-subsection="SUPPLIES">
                    <div className="text-[9.5px] font-black uppercase tracking-wider text-sky-300 px-1">
                      🧰 Auto-Calculated Brushes, Rollers &amp; Prep Supplies ({supplies.length})
                    </div>
                    {supplies.map(renderItemRow)}
                  </div>
                )}
              </div>
            );
          })}

          {items.length === 0 && (
            <div className="text-center py-8 px-3 text-xs text-[var(--text-muted)] bg-[var(--bg)] rounded-xl border border-[var(--border)]">
              Shopping list is currently empty. Pick a project above to auto-calculate paint, brushes,
              roller covers, buckets/grids &amp; prep sundries—or add a custom item!
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
