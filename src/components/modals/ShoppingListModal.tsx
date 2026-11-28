import React, { useMemo, useState } from 'react';
import { ShoppingItem, ShoppingStoreGroup } from '../../types';
import { inferShoppingStore } from '../../utils/toolsInterconnect';

interface ShoppingListModalProps {
  items: ShoppingItem[];
  onAddItem: (item: { name: string; qty: string; store: ShoppingStoreGroup }) => void;
  onToggleItem: (id: number) => void;
  onDeleteItem: (id: number) => void;
  onClearChecked?: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const STORE_SECTIONS: Array<{ key: ShoppingStoreGroup; label: string; icon: string; accentClass: string }> = [
  {
    key: 'Sherwin-Williams',
    label: 'Sherwin-Williams',
    icon: '🎨',
    accentClass: 'text-sky-300 border-sky-500/35',
  },
  {
    key: 'Menards',
    label: 'Menards',
    icon: '🛠️',
    accentClass: 'text-emerald-300 border-emerald-500/35',
  },
  {
    key: 'Other',
    label: 'Other / General Supplies',
    icon: '📦',
    accentClass: 'text-amber-300 border-amber-500/35',
  },
];

export const ShoppingListModal: React.FC<ShoppingListModalProps> = ({
  items,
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

  const handleAdd = () => {
    if (!name.trim()) return;
    onAddItem({ name: name.trim(), qty: qty.trim() || '1 item', store });
    setName('');
    setQty('');
    onToast(`✔ Added to ${store} Shopping List`);
  };

  const grouped = useMemo(() => {
    const map: Record<ShoppingStoreGroup, ShoppingItem[]> = {
      'Sherwin-Williams': [],
      Menards: [],
      Other: [],
    };
    items.forEach((item) => {
      const grp = inferShoppingStore(item);
      map[grp].push(item);
    });
    return map;
  }, [items]);

  const checkedCount = items.filter((i) => i.checked).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
      <div
        data-shopping-list-modal="true"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4 max-h-[88vh] flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--accent)]">
              Supplies Checklist • Grouped by Store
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

        {/* Input */}
        <div className="bg-[var(--surface-subtle)] p-3 rounded-xl border border-[var(--border)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[9px] uppercase font-bold text-[var(--text-muted)]">
              Add Material / Tape / Paint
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
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder="e.g. Emerald Satin SW 7008 Alabaster"
              className="flex-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
            />
            <input
              type="text"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder="2 gal"
              className="w-20 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2 py-1.5 text-xs outline-none text-center"
            />
            <button
              type="button"
              onClick={handleAdd}
              className="bg-[var(--accent-tertiary)] hover:opacity-95 text-white font-extrabold text-xs px-3 py-1.5 rounded-lg cursor-pointer"
            >
              + Add
            </button>
          </div>
        </div>

        {checkedCount > 0 && onClearChecked && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClearChecked}
              className="text-[10.5px] font-bold text-rose-300 hover:text-rose-200 underline cursor-pointer"
            >
              Clear {checkedCount} Checked Item{checkedCount === 1 ? '' : 's'}
            </button>
          </div>
        )}

        {/* Store-Grouped Items List */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {STORE_SECTIONS.map((sec) => {
            const groupItems = grouped[sec.key];
            if (groupItems.length === 0) return null;
            return (
              <div
                key={sec.key}
                data-shopping-store-group={sec.key}
                className="space-y-1.5"
              >
                <div className={`flex items-center justify-between border-b pb-1 ${sec.accentClass}`}>
                  <span className="text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
                    <span>{sec.icon}</span>
                    <span>{sec.label}</span>
                  </span>
                  <span className="text-[10px] font-extrabold opacity-80">
                    {groupItems.filter((i) => !i.checked).length}/{groupItems.length} left
                  </span>
                </div>

                {groupItems.map((item) => (
                  <div
                    key={item.id}
                    className={`p-2.5 rounded-lg border flex items-start justify-between gap-2 transition-all ${
                      item.checked
                        ? 'bg-[var(--surface-subtle)]/50 border-[var(--border)] opacity-60'
                        : 'bg-[var(--surface-subtle)] border-[var(--border)]'
                    }`}
                  >
                    <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => onToggleItem(item.id)}
                        className="w-4 h-4 mt-0.5 rounded accent-[var(--accent)] shrink-0"
                      />
                      <div className="min-w-0">
                        <span
                          className={`text-xs block ${
                            item.checked
                              ? 'line-through text-[var(--text-muted)]'
                              : 'font-bold text-[var(--text)]'
                          }`}
                        >
                          {item.name}
                          {item.qty && (
                            <span className="text-[10px] text-[var(--accent)] font-black ml-1.5">
                              ({item.qty})
                            </span>
                          )}
                        </span>
                        {(item.customerName || item.details) && (
                          <span className="text-[10px] text-[var(--text-muted)] block mt-0.5">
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
                      className="text-red-500 font-bold text-xs px-1.5 hover:text-red-400 cursor-pointer shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            );
          })}

          {items.length === 0 && (
            <div className="text-center py-8 text-xs text-[var(--text-muted)] bg-[var(--bg)] rounded-xl border border-[var(--border)]">
              Shopping list is currently empty. Add items above or tap{' '}
              <strong className="text-[var(--text)]">Send Paint &amp; Supplies to Shopping List</strong>{' '}
              inside any project.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
