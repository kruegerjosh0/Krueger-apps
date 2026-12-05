import React, { useState } from 'react';
import { Customer, ExpenseEntry, MileageEntry, SystemConstants } from '../../types';
import {
  computeSnapshotTotals,
  getEstimateSnapshot,
  getFinalBillSnapshot,
  resolveJobScheduledDate,
} from '../../utils/projectHelpers';
import { IRS_SCHEDULE_C_CATEGORIES, normalizeIrsCategory } from '../../utils/toolsInterconnect';

interface TaxReportModalProps {
  customers: Customer[];
  expenses: ExpenseEntry[];
  mileage: MileageEntry[];
  constants: SystemConstants;
  onClose: () => void;
}

export const TaxReportModal: React.FC<TaxReportModalProps> = ({
  customers,
  expenses,
  mileage,
  constants,
  onClose,
}) => {
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);

  // Compute month's revenue from scheduled/completed jobs using canonical snapshot totals
  let grossRev = 0;
  const jobRows: { date: string; client: string; title: string; total: number; status: string }[] = [];

  customers.forEach((c) => {
    (c.jobs || []).forEach((j) => {
      const jDate = resolveJobScheduledDate(j, c) || j.date || '';
      if (jDate && jDate.startsWith(selectedMonth)) {
        const snap = getFinalBillSnapshot(j) || getEstimateSnapshot(j);
        const totals = computeSnapshotTotals(snap, constants);
        const total = Math.round(totals.grossTotal || 0);
        grossRev += total;
        jobRows.push({
          date: jDate,
          client: c.name,
          title: j.title || 'Project',
          total,
          status: j.status,
        });
      }
    });
  });

  // Automatically pull ALL categorized expenses for the month & aggregate by IRS Schedule C category
  let totalExpenses = 0;
  const expRows: ExpenseEntry[] = [];
  const categoryTotals: Record<string, number> = {};
  IRS_SCHEDULE_C_CATEGORIES.forEach((cat) => {
    categoryTotals[cat] = 0;
  });

  expenses.forEach((e) => {
    if (e.date && e.date.startsWith(selectedMonth)) {
      const amt = Math.round(e.amount || 0);
      const normCat = normalizeIrsCategory(e.category);
      totalExpenses += amt;
      categoryTotals[normCat] = (categoryTotals[normCat] || 0) + amt;
      expRows.push(e);
    }
  });

  const selectedYear = selectedMonth.slice(0, 4);
  const irsRate = constants.irsRate || 0.67;

  // Automatically pull ALL logged mileage for the month & full tax year
  let totalMiles = 0;
  let yearTotalMiles = 0;
  const monthMileageRows: MileageEntry[] = [];
  const yearMileageRows: MileageEntry[] = [];
  mileage.forEach((m) => {
    if (m.date && m.date.startsWith(selectedMonth)) {
      totalMiles += Number(m.miles) || 0;
      monthMileageRows.push(m);
    }
    if (m.date && m.date.startsWith(selectedYear)) {
      yearTotalMiles += Number(m.miles) || 0;
      yearMileageRows.push(m);
    }
  });

  const milesDeduction = Math.round(totalMiles * irsRate);
  const totalDeductions = totalExpenses + milesDeduction;
  const netOperatingProfit = grossRev - totalDeductions;

  const exportCsv = () => {
    let csv = `data:text/csv;charset=utf-8,Monthly Tax & Bookkeeping Report - ${selectedMonth}\n\nType,Date,Entity/Vendor,IRS Category / Customer,Amount ($)\n`;

    jobRows.forEach((j) => {
      csv += `"REVENUE","${j.date}","${j.client.replace(/"/g, '""')}","${j.title.replace(/"/g, '""')} (${j.status})",${j.total}\n`;
    });

    expRows.forEach((e) => {
      const cat = normalizeIrsCategory(e.category);
      const custTag = e.customerName ? ` • ${e.customerName}` : '';
      csv += `"EXPENSE","${e.date}","${e.vendor.replace(/"/g, '""')}","${cat}${custTag.replace(/"/g, '""')}",-${Math.round(e.amount)}\n`;
    });

    if (totalMiles > 0) {
      csv += `"MILEAGE_DEDUCTION","${selectedMonth}-01","IRS Standard Mileage","${totalMiles.toFixed(1)} miles @ ${irsRate}/mi",-${milesDeduction}\n`;
    }

    const encodedUri = encodeURI(csv);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Krueger_Bookkeeping_${selectedMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportYearEndMileageCsv = () => {
    const sorted = [...yearMileageRows].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const lines = [
      `Krueger Painting Year-End Tax Mileage Log (${selectedYear})`,
      `Origin Home Base,"2119 Barton Ave, West Bend, WI 53090"`,
      '',
      'Date,Vehicle,Purpose / Destination,Round-Trip Miles,IRS Rate ($/mi),Est. Deduction ($)',
    ];
    sorted.forEach((m) => {
      const mi = Number(m.miles) || 0;
      const ded = (mi * irsRate).toFixed(2);
      const veh = (m.vehicle || 'Work Van / Truck').replace(/"/g, '""');
      const purp = (m.purpose || 'Jobsite / Supply Run').replace(/"/g, '""');
      lines.push(`"${m.date}","${veh}","${purp}",${mi.toFixed(1)},${irsRate.toFixed(2)},${ded}`);
    });
    lines.push(
      `"TOTAL (${selectedYear})","","${sorted.length} logged trips",${yearTotalMiles.toFixed(1)},${irsRate.toFixed(2)},${(yearTotalMiles * irsRate).toFixed(2)}`
    );

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Krueger_Tax_Mileage_${selectedYear}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col p-3 sm:p-5 overflow-y-auto animate-in fade-in">
      <div
        data-tax-report-modal="true"
        className="max-w-2xl w-full mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-4 my-auto"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--accent)]">
              Tax & Bookkeeping • Auto-Synced Ledger
            </span>
            <h2 className="text-base font-black text-[var(--text)]">Monthly Gross & IRS Deductions</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-[var(--surface-subtle)] text-[var(--text)] font-bold text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer"
          >
            ✕ Back
          </button>
        </div>

        {/* Month Selector */}
        <div className="flex items-center justify-between gap-3 bg-[var(--surface-subtle)] p-3 rounded-xl border border-[var(--border)]">
          <label className="text-xs font-bold text-[var(--text)]">Select Report Month:</label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-3 py-1.5 text-xs outline-none font-bold"
          />
        </div>

        {/* 4 Summary Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="bg-[var(--surface-subtle)] border-l-4 border-l-[var(--accent-tertiary)] p-3 rounded-xl border border-[var(--border)] shadow-sm">
            <span className="text-[9px] uppercase font-bold text-[var(--text-muted)]">Gross Revenue</span>
            <div className="text-xl font-black text-[var(--accent-tertiary)] mt-0.5">
              ${grossRev.toLocaleString()}
            </div>
          </div>
          <div className="bg-[var(--surface-subtle)] border-l-4 border-l-red-500 p-3 rounded-xl border border-[var(--border)] shadow-sm">
            <span className="text-[9px] uppercase font-bold text-[var(--text-muted)]">
              Categorized Expenses
            </span>
            <div data-tax-expenses-total="true" className="text-xl font-black text-red-500 mt-0.5">
              ${totalExpenses.toLocaleString()}
            </div>
          </div>
          <div className="bg-[var(--surface-subtle)] border-l-4 border-l-[var(--accent-secondary)] p-3 rounded-xl border border-[var(--border)] shadow-sm">
            <span className="text-[9px] uppercase font-bold text-[var(--text-muted)]">
              IRS Mileage ({totalMiles.toFixed(1)} mi @ ${irsRate.toFixed(2)})
            </span>
            <div data-tax-mileage-deduction="true" className="text-xl font-black text-[var(--accent-secondary)] mt-0.5">
              ${milesDeduction.toLocaleString()}
            </div>
          </div>
          <div className="bg-[var(--surface-subtle)] border-l-4 border-l-[var(--accent)] p-3 rounded-xl border border-[var(--border)] shadow-sm">
            <span className="text-[9px] uppercase font-bold text-[var(--text-muted)]">Net Operating Profit</span>
            <div className="text-xl font-black text-[var(--accent)] mt-0.5">
              ${netOperatingProfit.toLocaleString()}
            </div>
          </div>
        </div>

        {/* IRS Schedule C Category Breakdown */}
        <div
          data-tax-schedule-c="true"
          className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-purple-300">
              📑 IRS Schedule C Deduction Breakdown
            </span>
            <span className="text-[10px] font-black text-[var(--text)]">
              Total Deductions: ${totalDeductions.toLocaleString()}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {IRS_SCHEDULE_C_CATEGORIES.map((cat) => (
              <div
                key={cat}
                className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px]"
              >
                <span className="text-[var(--text-muted)] font-semibold truncate">{cat}</span>
                <span className="font-black text-[var(--text)] shrink-0">
                  ${(categoryTotals[cat] || 0).toLocaleString()}
                </span>
              </div>
            ))}
            <div className="bg-[var(--surface)] border border-sky-500/35 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px]">
              <span className="text-sky-300 font-semibold truncate">IRS Mileage</span>
              <span className="font-black text-sky-200 shrink-0">${milesDeduction.toLocaleString()}</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={exportCsv}
              className="py-2.5 bg-[var(--accent-secondary)] text-white font-extrabold text-xs rounded-xl shadow cursor-pointer transition-transform active:scale-95"
            >
              💾 Export CSV
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="py-2.5 bg-[var(--accent)] text-white font-extrabold text-xs rounded-xl shadow cursor-pointer transition-transform active:scale-95"
            >
              🖨️ Printable Summary
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5 text-[11px] text-[var(--text-muted)]">
            <span>
              Logged {selectedYear}:{' '}
              <strong className="text-[var(--text)]">{yearTotalMiles.toFixed(1)} mi</strong> (
              {yearMileageRows.length} trip{yearMileageRows.length === 1 ? '' : 's'})
            </span>
            <button
              type="button"
              onClick={exportYearEndMileageCsv}
              className="text-[11px] font-bold text-sky-400 hover:text-sky-300 underline underline-offset-2 cursor-pointer"
            >
              Export Year-End Tax Mileage (CSV)
            </button>
          </div>
        </div>

        {/* Detailed Tables */}
        <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
          <div>
            <h4 className="text-xs font-bold text-[var(--accent)] uppercase mb-1.5">
              Invoiced Projects ({jobRows.length})
            </h4>
            <div className="space-y-1 text-xs">
              {jobRows.map((j, idx) => (
                <div
                  key={idx}
                  className="bg-[var(--bg)] p-2 rounded-lg border border-[var(--border)] flex justify-between items-center"
                >
                  <div>
                    <span className="font-bold text-[var(--text)]">{j.client}</span>
                    <span className="text-[10px] text-[var(--text-muted)] ml-2">({j.title})</span>
                  </div>
                  <div className="font-black text-[var(--accent)]">${j.total.toLocaleString()}</div>
                </div>
              ))}
              {jobRows.length === 0 && (
                <div className="text-center py-3 text-xs text-[var(--text-muted)] bg-[var(--bg)] rounded-lg border border-[var(--border)]">
                  No projects scheduled for this month.
                </div>
              )}
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold text-red-400 uppercase mb-1.5">
              Logged Expenses ({expRows.length})
            </h4>
            <div className="space-y-1 text-xs">
              {expRows.map((e, idx) => (
                <div
                  key={idx}
                  className="bg-[var(--bg)] p-2 rounded-lg border border-[var(--border)] flex justify-between items-center gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-[var(--text)]">{e.vendor}</span>
                    <span className="text-[10px] text-purple-300 ml-2">
                      ({normalizeIrsCategory(e.category)})
                    </span>
                    {e.customerName && (
                      <span className="text-[9.5px] text-emerald-300 ml-2 font-bold">
                        📁 {e.customerName}
                      </span>
                    )}
                  </div>
                  <div className="font-black text-red-500 shrink-0">-${Math.round(e.amount)}</div>
                </div>
              ))}
              {expRows.length === 0 && (
                <div className="text-center py-3 text-xs text-[var(--text-muted)] bg-[var(--bg)] rounded-lg border border-[var(--border)]">
                  No expenses logged for this month.
                </div>
              )}
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold text-sky-400 uppercase mb-1.5">
              Logged IRS Mileage Trips ({monthMileageRows.length})
            </h4>
            <div className="space-y-1 text-xs" data-tax-mileage-list="true">
              {monthMileageRows.map((m) => (
                <div
                  key={m.id}
                  className="bg-[var(--bg)] p-2 rounded-lg border border-[var(--border)] flex justify-between items-center gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-[var(--text)] truncate block">{m.purpose}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {m.date} • {m.vehicle}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-black text-sky-300">{Number(m.miles).toFixed(1)} mi</div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      -${Math.round((Number(m.miles) || 0) * irsRate)}
                    </div>
                  </div>
                </div>
              ))}
              {monthMileageRows.length === 0 && (
                <div className="text-center py-3 text-xs text-[var(--text-muted)] bg-[var(--bg)] rounded-lg border border-[var(--border)]">
                  No mileage trips logged for this month.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
