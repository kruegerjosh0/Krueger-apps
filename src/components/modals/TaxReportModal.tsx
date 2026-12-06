import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, FileDown, RotateCcw, X } from 'lucide-react';
import { Customer, MileageEntry, PrintSettings, SystemConstants } from '../../types';
import {
  buildAnnualTaxReport,
  DEFAULT_IRS_MILEAGE_RATE,
  formatIrsRate,
  getAvailableTaxYears,
  TAX_MILEAGE_ORIGIN,
} from '../../utils/annualTaxReport';
import { downloadPdfFile, generateAnnualTaxPdf } from '../../utils/pdfGenerator';

const SUPPLIER_OVERRIDE_STORAGE_KEY = 'KMaster_TaxSupplierOverrides_v1';

function readSupplierOverrides(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SUPPLIER_OVERRIDE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSupplierOverride(year: number, value: string) {
  try {
    const map = readSupplierOverrides();
    if (value.trim() === '') {
      delete map[String(year)];
    } else {
      map[String(year)] = value.trim();
    }
    localStorage.setItem(SUPPLIER_OVERRIDE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export interface JobTaxEditPatch {
  taxIncluded?: boolean;
  actualMaterialsPaid?: number | null;
  totalMiles?: number;
}

interface TaxReportModalProps {
  customers: Customer[];
  mileage: MileageEntry[];
  constants: SystemConstants;
  settings: PrintSettings;
  customLogo?: string | null;
  onUpdateIrsRate?: (nextRate: number) => void;
  onUpdateJobTaxFields?: (customerId: number, jobId: number, patch: JobTaxEditPatch) => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export const TaxReportModal: React.FC<TaxReportModalProps> = ({
  customers,
  mileage,
  constants,
  settings,
  customLogo,
  onUpdateIrsRate,
  onUpdateJobTaxFields,
  onClose,
  onToast,
}) => {
  const currentYear = new Date().getFullYear();
  const availableYears = useMemo(
    () => getAvailableTaxYears(customers, mileage, currentYear),
    [customers, mileage, currentYear]
  );

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [generating, setGenerating] = useState(false);

  // Editable IRS mileage rate ($/mi), defaulting to 2026 standard rate ($0.725/mi)
  const initialIrsRate =
    Number(constants.irsRate) > 0 ? Number(constants.irsRate) : DEFAULT_IRS_MILEAGE_RATE;
  const [irsRateInput, setIrsRateInput] = useState<string>(() => formatIrsRate(initialIrsRate));

  // Optional Year-End Supplier Statement Total ($) override persisted per tax year
  const [supplierOverrideInput, setSupplierOverrideInput] = useState<string>(
    () => readSupplierOverrides()[String(currentYear)] || ''
  );

  // "Included Customers & Mileage Checklist" (open by default so every job/customer can be checked/edited immediately)
  const [checklistOpen, setChecklistOpen] = useState<boolean>(true);

  // Local draft strings for smooth inline editing without cursor jumps
  const [jobMaterialDrafts, setJobMaterialDrafts] = useState<Record<string, string>>({});
  const [jobMilesDrafts, setJobMilesDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setSupplierOverrideInput(readSupplierOverrides()[String(selectedYear)] || '');
    setJobMaterialDrafts({});
    setJobMilesDrafts({});
  }, [selectedYear]);

  const parsedIrsRate = useMemo(() => {
    const n = parseFloat(irsRateInput);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : DEFAULT_IRS_MILEAGE_RATE;
  }, [irsRateInput]);

  const parsedSupplierOverride = useMemo(() => {
    if (supplierOverrideInput.trim() === '') return null;
    const n = parseFloat(supplierOverrideInput);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }, [supplierOverrideInput]);

  const report = useMemo(
    () =>
      buildAnnualTaxReport(selectedYear, customers, mileage, constants, {
        irsMileageRateOverride: parsedIrsRate,
        supplierStatementOverride: parsedSupplierOverride,
      }),
    [selectedYear, customers, mileage, constants, parsedIrsRate, parsedSupplierOverride]
  );

  const fmtMoney = (n: number) => {
    const rounded = Math.round(n || 0);
    return rounded < 0 ? `-$${Math.abs(rounded).toLocaleString()}` : `$${rounded.toLocaleString()}`;
  };

  const fmtShortDate = (iso: string) => {
    if (!iso || iso.length < 10) return iso || '—';
    const [yr, mo, dy] = iso.slice(0, 10).split('-');
    return `${parseInt(mo, 10)}/${parseInt(dy, 10)}/${yr}`;
  };

  const handleIrsRateChange = (raw: string) => {
    setIrsRateInput(raw);
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateIrsRate?.(Math.round(parsed * 1000) / 1000);
    }
  };

  const handleResetIrsRate = () => {
    const formatted = formatIrsRate(DEFAULT_IRS_MILEAGE_RATE);
    setIrsRateInput(formatted);
    onUpdateIrsRate?.(DEFAULT_IRS_MILEAGE_RATE);
    onToast?.(`✔ IRS rate reset to $${formatted}/mi`);
  };

  const handleSupplierOverrideChange = (raw: string) => {
    setSupplierOverrideInput(raw);
    writeSupplierOverride(selectedYear, raw);
  };

  const handleToggleJobIncluded = (customerId: number, jobId: number, checked: boolean) => {
    onUpdateJobTaxFields?.(customerId, jobId, { taxIncluded: checked });
  };

  const handleInlineActualMaterialsChange = (customerId: number, jobId: number, raw: string) => {
    const key = `${customerId}:${jobId}`;
    setJobMaterialDrafts((prev) => ({ ...prev, [key]: raw }));
    if (raw.trim() === '') {
      onUpdateJobTaxFields?.(customerId, jobId, { actualMaterialsPaid: null });
      return;
    }
    const val = parseFloat(raw);
    if (Number.isFinite(val) && val >= 0) {
      onUpdateJobTaxFields?.(customerId, jobId, {
        actualMaterialsPaid: Math.round(val * 100) / 100,
      });
    }
  };

  const handleInlineTotalMilesChange = (customerId: number, jobId: number, raw: string) => {
    const key = `${customerId}:${jobId}`;
    setJobMilesDrafts((prev) => ({ ...prev, [key]: raw }));
    if (raw.trim() === '') {
      onUpdateJobTaxFields?.(customerId, jobId, { totalMiles: 0 });
      return;
    }
    const val = parseFloat(raw);
    if (Number.isFinite(val) && val >= 0) {
      onUpdateJobTaxFields?.(customerId, jobId, {
        totalMiles: Math.round(val * 10) / 10,
      });
    }
  };

  const handleDownloadAnnualTaxPdf = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      const pdfResult = await generateAnnualTaxPdf(
        report,
        settings,
        customLogo || undefined
      );
      downloadPdfFile(pdfResult);
      onToast?.(`✔ Downloaded ${pdfResult.fileName}`);
    } catch (err) {
      console.error('Annual Tax PDF generation failed:', err);
      onToast?.('Unable to generate Annual Tax PDF');
    } finally {
      setGenerating(false);
    }
  };

  const isCustomIrsRate = Math.abs(parsedIrsRate - DEFAULT_IRS_MILEAGE_RATE) > 0.0005;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col p-3 sm:p-5 overflow-y-auto animate-in fade-in">
      <div
        data-tax-report-modal="true"
        data-annual-tax-modal="true"
        className="max-w-xl w-full mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5 my-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-[#FACC15]">
              Year-End Accountant Summary
            </span>
            <h2 className="text-base font-black text-[var(--text)]">Annual Tax PDF</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Annual Tax PDF modal"
            className="w-9 h-9 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--border)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tax Year Selector + Editable 2026 IRS Mileage Rate */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
            <label
              htmlFor="annual-tax-year-select"
              className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text)]"
            >
              Tax Year
            </label>
            <select
              id="annual-tax-year-select"
              data-annual-tax-year="true"
              value={selectedYear}
              onChange={(e) => setSelectedYear(parseInt(e.target.value, 10) || currentYear)}
              className="min-h-[36px] bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] rounded-lg px-2.5 py-1 text-sm font-black tabular-nums outline-none cursor-pointer"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <label
                htmlFor="annual-tax-irs-rate"
                className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text)] block leading-tight"
              >
                IRS Rate ($/mi)
              </label>
              <span className="text-[9.5px] text-[var(--text-muted)]">
                2026 Std: ${formatIrsRate(DEFAULT_IRS_MILEAGE_RATE)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="relative w-24">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--text-muted)]">
                  $
                </span>
                <input
                  id="annual-tax-irs-rate"
                  data-tax-irs-rate-input="true"
                  type="number"
                  step="0.005"
                  min="0.01"
                  inputMode="decimal"
                  value={irsRateInput}
                  onChange={(e) => handleIrsRateChange(e.target.value)}
                  className="w-full min-h-[36px] bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#38BDF8] text-[var(--text)] rounded-lg pl-5 pr-2 py-1 text-sm font-black tabular-nums outline-none"
                />
              </div>
              {isCustomIrsRate && (
                <button
                  type="button"
                  onClick={handleResetIrsRate}
                  title="Reset to 2026 IRS rate ($0.725/mi)"
                  className="w-8 h-8 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[#FACC15] flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Optional Year-End Supplier Statement Total ($) Override */}
        <div className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-xl px-3.5 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="annual-tax-supplier-override"
              className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--text)]"
            >
              Year-End Supplier Statement Total ($)
            </label>
            <span
              data-tax-materials-source-badge="true"
              className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                report.usingSupplierOverride
                  ? 'bg-[#FACC15]/15 text-[#FACC15] border-[#FACC15]/40'
                  : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--border)]'
              }`}
            >
              {report.usingSupplierOverride ? 'Override Active' : 'Using Checked Jobs'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--text-muted)]">
                $
              </span>
              <input
                id="annual-tax-supplier-override"
                data-tax-supplier-override="true"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                autoComplete="off"
                value={supplierOverrideInput}
                onChange={(e) => handleSupplierOverrideChange(e.target.value)}
                placeholder={`Optional — enter exact ${selectedYear} Sherwin-Williams / supplier total`}
                className="w-full min-h-[38px] bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] rounded-lg pl-6 pr-2.5 py-1.5 text-sm sm:text-xs font-bold tabular-nums outline-none"
              />
            </div>
            {supplierOverrideInput.trim() !== '' && (
              <button
                type="button"
                data-tax-clear-supplier-override="true"
                onClick={() => handleSupplierOverrideChange('')}
                className="min-h-[38px] px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          <p className="text-[10px] text-[var(--text-muted)] leading-snug">
            Leave blank to sum checked jobs&apos; <strong className="text-[var(--text)]">Actual Materials Paid</strong> ({fmtMoney(report.jobLoggedMaterialsTotal)} logged), or enter your annual Sherwin-Williams statement total directly.
          </p>
        </div>

        {/* Live Annual Totals Preview (6 Key Metrics — Checked Customers Only) */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="bg-[var(--editor-room-card-bg)] border border-[var(--editor-room-card-border)] rounded-xl p-3">
            <span className="text-[9.5px] uppercase font-extrabold tracking-wider text-[var(--text-muted)] block">
              Included Jobs
            </span>
            <div
              data-tax-completed-jobs="true"
              className="text-xl font-black text-[var(--text)] tabular-nums mt-0.5"
            >
              {report.totalCompletedJobs}
            </div>
          </div>

          <div className="bg-[var(--editor-room-card-bg)] border border-[var(--editor-room-card-border)] border-l-4 border-l-[#34D399] rounded-xl p-3">
            <span className="text-[9.5px] uppercase font-extrabold tracking-wider text-[var(--text-muted)] block">
              Gross Revenue
            </span>
            <div
              data-tax-gross-revenue="true"
              className="text-xl font-black text-[#34D399] tabular-nums mt-0.5"
            >
              {fmtMoney(report.grossRevenue)}
            </div>
          </div>

          <div className="bg-[var(--editor-room-card-bg)] border border-[var(--editor-room-card-border)] rounded-xl p-3">
            <span className="text-[9.5px] uppercase font-extrabold tracking-wider text-[var(--text-muted)] block">
              Paint &amp; Materials Cost
            </span>
            <div
              data-tax-paint-materials="true"
              className="text-lg font-black text-[var(--text)] tabular-nums mt-0.5"
            >
              {fmtMoney(report.paintAndMaterialsCost)}
            </div>
            <span className="text-[9.5px] text-[var(--text-muted)] block">
              {report.usingSupplierOverride ? 'Supplier statement override' : 'Actual store spend'}
            </span>
          </div>

          <div className="bg-[var(--editor-room-card-bg)] border border-[var(--editor-room-card-border)] rounded-xl p-3">
            <span className="text-[9.5px] uppercase font-extrabold tracking-wider text-[var(--text-muted)] block">
              Sundries Cost
            </span>
            <div
              data-tax-sundries-cost="true"
              className="text-lg font-black text-[var(--text)] tabular-nums mt-0.5"
            >
              {fmtMoney(report.sundriesCost)}
            </div>
          </div>

          <div className="bg-[var(--editor-room-card-bg)] border border-[var(--editor-room-card-border)] border-l-4 border-l-[#38BDF8] rounded-xl p-3">
            <span className="text-[9.5px] uppercase font-extrabold tracking-wider text-[var(--text-muted)] block">
              Total Business Miles
            </span>
            <div
              data-tax-business-miles="true"
              className="text-lg font-black text-[#38BDF8] tabular-nums mt-0.5"
            >
              {report.totalBusinessMiles.toFixed(1)} mi
            </div>
            <span
              data-tax-irs-deduction-line="true"
              className="text-[10px] text-[var(--text-muted)] tabular-nums block"
            >
              Est. IRS: {fmtMoney(report.estMileageDeduction)} (@ ${formatIrsRate(report.irsMileageRate)}/mi)
            </span>
          </div>

          <div className="bg-[var(--editor-room-card-bg)] border border-[var(--editor-room-card-border)] border-l-4 border-l-[#FACC15] rounded-xl p-3">
            <span className="text-[9.5px] uppercase font-extrabold tracking-wider text-[var(--text-muted)] block">
              Net Income (Pre-Mileage)
            </span>
            <div
              data-tax-net-income="true"
              className="text-lg font-black text-[#FACC15] tabular-nums mt-0.5"
            >
              {fmtMoney(report.netIncomeBeforeMileage)}
            </div>
            <span className="text-[9.5px] text-[var(--text-muted)] tabular-nums block">
              After IRS Mi: {fmtMoney(report.netProfitAfterMileage)}
            </span>
          </div>
        </div>

        {/* Included Customers & Mileage Checklist (Checkboxes + Inline Mileage & Actual Materials Editor) */}
        <div
          data-tax-jobs-accordion="true"
          data-tax-checklist="true"
          className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-xl overflow-hidden"
        >
          <button
            type="button"
            data-tax-jobs-accordion-toggle="true"
            onClick={() => setChecklistOpen((prev) => !prev)}
            className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--surface-subtle)]/60 transition-colors"
          >
            <div className="min-w-0">
              <span className="text-xs font-black text-[var(--text)] block leading-snug">
                Included Customers &amp; Mileage Checklist ({selectedYear})
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">
                Check/uncheck jobs for taxes and edit Business Miles or Actual Materials inline
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                data-tax-checklist-count="true"
                className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[#FACC15] tabular-nums"
              >
                {report.jobs.length} / {report.allYearJobs.length}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--text-muted)] transition-transform ${
                  checklistOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          {checklistOpen && (
            <div
              data-tax-jobs-list="true"
              className="border-t border-[var(--editor-muted-card-border)] p-2.5 space-y-2 max-h-[340px] overflow-y-auto bg-[var(--bg)]/40"
            >
              {report.allYearJobs.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-4">
                  No jobs recorded for {selectedYear} yet.
                </p>
              ) : (
                report.allYearJobs.map((row) => {
                  const rowKey = `${row.customerId}:${row.jobId}`;
                  const matValue =
                    rowKey in jobMaterialDrafts
                      ? jobMaterialDrafts[rowKey]
                      : row.actualMaterialsPaid !== null
                        ? String(row.actualMaterialsPaid)
                        : '';
                  const milesValue =
                    rowKey in jobMilesDrafts
                      ? jobMilesDrafts[rowKey]
                      : String(row.roundTripMiles);

                  return (
                    <div
                      key={rowKey}
                      data-tax-job-row={row.jobId}
                      data-tax-job-included={row.taxIncluded ? 'true' : 'false'}
                      className={`border rounded-xl p-2.5 space-y-2 transition-opacity ${
                        row.taxIncluded
                          ? 'bg-[var(--surface)] border-[var(--border)]'
                          : 'bg-[var(--surface)]/50 border-[var(--border)]/60 opacity-65'
                      }`}
                    >
                      {/* Top Row: Include Checkbox + Customer Name / Status + Gross Paid */}
                      <div className="flex items-start gap-2.5">
                        <label
                          className="pt-0.5 shrink-0 cursor-pointer flex items-center"
                          title={row.taxIncluded ? 'Included in Annual Tax Report' : 'Excluded from Annual Tax Report'}
                        >
                          <input
                            type="checkbox"
                            data-tax-job-checkbox={row.jobId}
                            checked={row.taxIncluded}
                            onChange={(e) =>
                              handleToggleJobIncluded(row.customerId, row.jobId, e.target.checked)
                            }
                            className="w-4 h-4 accent-[#FACC15] rounded cursor-pointer"
                          />
                        </label>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-black text-[var(--text)] truncate">
                              {row.customerName}
                            </span>
                            <span
                              className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${
                                row.isArchived
                                  ? 'bg-slate-600/30 text-slate-300 border border-slate-500/40'
                                  : row.isCompletedOrPaid
                                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                                    : 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
                              }`}
                            >
                              {row.statusLabel}
                            </span>
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                            {fmtShortDate(row.dateIso)} • {row.jobTitle}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-[9px] uppercase font-bold text-[var(--text-muted)] block">
                            {row.taxIncluded ? 'Gross Paid' : 'Excluded'}
                          </span>
                          <span
                            className={`text-xs font-black tabular-nums ${
                              row.taxIncluded
                                ? 'text-[#34D399]'
                                : 'text-[var(--text-muted)] line-through'
                            }`}
                          >
                            {fmtMoney(row.grossPaid)}
                          </span>
                        </div>
                      </div>

                      {/* Inline Editable Business Miles & Actual Materials Paid ($) */}
                      <div className="grid grid-cols-2 gap-2 pl-6">
                        <div>
                          <label
                            htmlFor={`tax-miles-${row.jobId}`}
                            className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-0.5"
                          >
                            Business Miles
                          </label>
                          <input
                            id={`tax-miles-${row.jobId}`}
                            data-tax-job-miles={row.jobId}
                            type="number"
                            step="0.5"
                            min="0"
                            inputMode="decimal"
                            value={milesValue}
                            onChange={(e) =>
                              handleInlineTotalMilesChange(
                                row.customerId,
                                row.jobId,
                                e.target.value
                              )
                            }
                            placeholder="0"
                            className="w-full min-h-[34px] bg-[var(--bg)] border border-[var(--border)] focus:border-[#38BDF8] text-[var(--text)] rounded-lg px-2 py-1 text-xs font-bold tabular-nums outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`tax-mat-${row.jobId}`}
                            className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-0.5"
                          >
                            Actual Materials Paid ($)
                          </label>
                          <div className="relative">
                            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[var(--text-muted)]">
                              $
                            </span>
                            <input
                              id={`tax-mat-${row.jobId}`}
                              data-tax-job-materials={row.jobId}
                              type="number"
                              step="0.01"
                              min="0"
                              inputMode="decimal"
                              value={matValue}
                              onChange={(e) =>
                                handleInlineActualMaterialsChange(
                                  row.customerId,
                                  row.jobId,
                                  e.target.value
                                )
                              }
                              placeholder="0"
                              className="w-full min-h-[34px] bg-[var(--bg)] border border-[var(--border)] focus:border-[#FACC15] text-[var(--text)] rounded-lg pl-5 pr-2 py-1 text-xs font-bold tabular-nums outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Origin Footnote */}
        <p className="text-[10.5px] text-[var(--text-muted)] leading-relaxed px-0.5">
          Origin: <strong className="text-[var(--text)]">{TAX_MILEAGE_ORIGIN}</strong> • Only checked customers are included in totals and the downloaded Annual Tax PDF.
        </p>

        {/* Single Primary Download Button */}
        <button
          type="button"
          data-download-annual-tax-pdf="true"
          disabled={generating}
          onClick={handleDownloadAnnualTaxPdf}
          className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#FACC15] hover:bg-[#eab308] disabled:opacity-60 text-[#111111] font-black text-sm tracking-wide cursor-pointer active:scale-[0.99] transition-all shadow-md flex items-center justify-center gap-2"
        >
          <FileDown className="w-4 h-4 shrink-0" />
          <span>{generating ? 'Generating Annual Tax PDF...' : 'Download Annual Tax PDF'}</span>
        </button>
      </div>
    </div>
  );
};
