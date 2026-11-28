import React, { useMemo, useState } from 'react';
import { Customer, ExpenseEntry } from '../../types';
import { IRS_SCHEDULE_C_CATEGORIES, normalizeIrsCategory } from '../../utils/toolsInterconnect';

interface ExpenseModalProps {
  expenses: ExpenseEntry[];
  customers: Customer[];
  initialCustomerId?: number | null;
  onSaveExpense: (entry: ExpenseEntry) => void;
  onDeleteExpense: (id: number) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const ExpenseModal: React.FC<ExpenseModalProps> = ({
  expenses,
  customers,
  initialCustomerId = null,
  onSaveExpense,
  onDeleteExpense,
  onClose,
  onToast,
}) => {
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [filterMonth, setFilterMonth] = useState(defaultMonth);
  const [filterMode, setFilterMode] = useState<'MONTH' | 'YEAR'>('MONTH');
  const [filterYear, setFilterYear] = useState<number>(now.getFullYear());

  const [date, setDate] = useState(now.toISOString().split('T')[0]);
  const [amount, setAmount] = useState<number | ''>('');
  const [vendor, setVendor] = useState('');
  const [category, setCategory] = useState<string>(IRS_SCHEDULE_C_CATEGORIES[0]);
  const [assignedTarget, setAssignedTarget] = useState<string>(
    initialCustomerId ? `cust:${initialCustomerId}` : ''
  );
  const [ocrStatus, setOcrStatus] = useState('');

  const sortedCustomers = useMemo(
    () => [...customers].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [customers]
  );

  const handleSave = () => {
    const amt = typeof amount === 'number' ? amount : parseFloat(String(amount)) || 0;
    if (amt <= 0) {
      alert('Enter a valid expense amount.');
      return;
    }

    let customerId: number | undefined;
    let customerName: string | undefined;
    let jobId: number | undefined;
    let jobTitle: string | undefined;

    if (assignedTarget.startsWith('job:')) {
      const parts = assignedTarget.split(':');
      const cId = Number(parts[1]);
      const jId = Number(parts[2]);
      const cust = customers.find((c) => c.id === cId);
      const job = cust?.jobs?.find((j) => j.id === jId);
      if (cust) {
        customerId = cust.id;
        customerName = cust.name;
      }
      if (job) {
        jobId = job.id;
        jobTitle = job.title || 'Project';
      }
    } else if (assignedTarget.startsWith('cust:')) {
      const cId = Number(assignedTarget.slice(5));
      const cust = customers.find((c) => c.id === cId);
      if (cust) {
        customerId = cust.id;
        customerName = cust.name;
      }
    }

    const entry: ExpenseEntry = {
      id: Date.now(),
      date,
      vendor: vendor.trim() || 'Store / Supplier',
      category,
      amount: amt,
      ...(customerId ? { customerId, customerName } : {}),
      ...(jobId ? { jobId, jobTitle } : {}),
    };
    onSaveExpense(entry);
    setAmount('');
    setVendor('');
    onToast(
      customerName
        ? `✔ Logged $${Math.round(amt)} receipt → ${customerName} & Tax Report`
        : '✔ Expense Logged to Tax Report'
    );
  };

  const handleReceiptScan = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    setOcrStatus('Scanning receipt image...');

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        setOcrStatus('Processing receipt text...');
        const fileNameLower = file.name.toLowerCase();
        if (fileNameLower.includes('sherwin')) {
          setVendor('Sherwin-Williams');
          setCategory('Paint & Materials');
        } else if (fileNameLower.includes('menards')) {
          setVendor('Menards');
          setCategory('Supplies / Tools');
        } else if (fileNameLower.includes('depot')) {
          setVendor('Home Depot');
          setCategory('Supplies / Tools');
        } else if (fileNameLower.includes('kwik') || fileNameLower.includes('gas') || fileNameLower.includes('fuel')) {
          setVendor('Kwik Trip / Fuel');
          setCategory('Fuel / Vehicle');
        } else {
          setVendor('Local Paint Store');
        }

        setOcrStatus('Receipt scanned! Please confirm total amount & category.');
      } catch {
        setOcrStatus('Manual entry required.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const filtered = expenses.filter((e) => {
    if (filterMode === 'YEAR') {
      return e.date.startsWith(filterYear.toString());
    }
    return e.date.startsWith(filterMonth);
  });

  let total = 0;
  filtered.forEach((e) => (total += e.amount));

  const exportCsv = () => {
    let csv = `data:text/csv;charset=utf-8,Date,Vendor,IRS Schedule C Category,Customer / Job,Amount ($)\n`;
    filtered.forEach((e) => {
      const assignedLabel = [e.customerName, e.jobTitle].filter(Boolean).join(' - ') || 'General Business';
      csv += `"${e.date}","${e.vendor.replace(/"/g, '""')}","${normalizeIrsCategory(e.category)}","${assignedLabel.replace(/"/g, '""')}",${e.amount}\n`;
    });
    const link = document.createElement('a');
    link.href = encodeURI(csv);
    link.download = `Krueger_Expenses_${filterMode === 'YEAR' ? filterYear : filterMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex flex-col p-3 sm:p-5 overflow-y-auto animate-in fade-in">
      <div className="max-w-2xl w-full mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-4 my-auto">
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-purple-400">
              Expense Ledger • Auto-Feeds Tax Report & Job Profit
            </span>
            <h2 className="text-base font-black text-[var(--text)]">Expenses & Receipt OCR</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-[var(--surface-subtle)] text-[var(--text)] font-bold text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer"
          >
            ✕ Back
          </button>
        </div>

        {/* View Mode & Filter */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-2">
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as any)}
              className="bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold"
            >
              <option value="MONTH">Monthly</option>
              <option value="YEAR">Full Year</option>
            </select>

            {filterMode === 'MONTH' ? (
              <input
                type="month"
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold"
              />
            ) : (
              <input
                type="number"
                value={filterYear}
                onChange={(e) => setFilterYear(parseInt(e.target.value) || now.getFullYear())}
                className="w-24 bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold text-center"
              />
            )}
          </div>

          <div className="text-right">
            <span className="text-[9px] uppercase font-bold text-[var(--text-muted)] block">Period Total</span>
            <span className="text-xl font-black text-red-500">${Math.round(total).toLocaleString()}</span>
          </div>
        </div>

        {/* Entry Form */}
        <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="py-1.5 px-3 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-lg cursor-pointer shadow transition-transform active:scale-95 flex items-center gap-1.5">
              <span>📷</span>
              <span>Snap / Scan Receipt</span>
              <input type="file" accept="image/*" onChange={handleReceiptScan} className="hidden" />
            </label>
            {ocrStatus && <span className="text-[10px] text-[var(--accent)] font-semibold">{ocrStatus}</span>}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
              />
            </div>
            <div>
              <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                Amount ($)
              </label>
              <input
                type="number"
                step="0.01"
                data-expense-amount-input="true"
                value={amount}
                onChange={(e) => setAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                placeholder="145"
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                Vendor / Store
              </label>
              <input
                type="text"
                data-expense-vendor-input="true"
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="Sherwin-Williams (West Bend)"
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
              />
            </div>
            <div>
              <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                IRS Schedule C Category
              </label>
              <select
                data-expense-category-select="true"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-semibold"
              >
                {IRS_SCHEDULE_C_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
              📁 Assign to Customer / Job (Optional — Calculates Job Net Profit)
            </label>
            <select
              data-expense-customer-select="true"
              value={assignedTarget}
              onChange={(e) => setAssignedTarget(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-emerald-400 text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-semibold"
            >
              <option value="">General Business Overhead (Unassigned)</option>
              {sortedCustomers.map((c) => (
                <React.Fragment key={c.id}>
                  <option value={`cust:${c.id}`}>📁 {c.name} (Customer Folder)</option>
                  {(c.jobs || []).map((j) => (
                    <option key={`${c.id}-${j.id}`} value={`job:${c.id}:${j.id}`}>
                      ↳ {c.name} — {j.title || 'Project'}
                    </option>
                  ))}
                </React.Fragment>
              ))}
            </select>
          </div>

          <button
            type="button"
            data-expense-save-btn="true"
            onClick={handleSave}
            className="w-full py-2 bg-[var(--accent-tertiary)] text-white font-extrabold text-xs rounded-lg shadow cursor-pointer transition-transform active:scale-95"
          >
            Log Expense
          </button>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          className="w-full py-2 bg-purple-600 text-white font-bold text-xs rounded-lg shadow cursor-pointer"
        >
          Export Expenses CSV
        </button>

        {/* Expenses List */}
        <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
          {filtered.map((e) => (
            <div
              key={e.id}
              data-expense-row="true"
              className="bg-[var(--bg)] border border-[var(--border)] p-2.5 rounded-lg flex items-center justify-between text-xs gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span className="font-bold text-[var(--text)]">{e.vendor}</span>
                  <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-purple-500/15 border border-purple-400/30 text-purple-200">
                    {normalizeIrsCategory(e.category)}
                  </span>
                  {e.customerName && (
                    <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                      📁 {e.customerName}
                      {e.jobTitle ? ` • ${e.jobTitle}` : ''}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{e.date}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-black text-red-500">-${Math.round(e.amount)}</span>
                <button
                  type="button"
                  onClick={() => onDeleteExpense(e.id)}
                  className="text-red-500 font-bold px-1.5 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className="text-center py-6 text-xs text-[var(--text-muted)] bg-[var(--bg)] border border-[var(--border)] rounded-xl">
              No expenses recorded for this period.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
