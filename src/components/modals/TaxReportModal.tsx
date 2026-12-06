import React, { useMemo, useState } from 'react';
import { FileDown, X } from 'lucide-react';
import { Customer, MileageEntry, PrintSettings, SystemConstants } from '../../types';
import {
  buildAnnualTaxReport,
  getAvailableTaxYears,
  TAX_MILEAGE_ORIGIN,
} from '../../utils/annualTaxReport';
import { downloadPdfFile, generateAnnualTaxPdf } from '../../utils/pdfGenerator';

interface TaxReportModalProps {
  customers: Customer[];
  mileage: MileageEntry[];
  constants: SystemConstants;
  settings: PrintSettings;
  customLogo?: string | null;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export const TaxReportModal: React.FC<TaxReportModalProps> = ({
  customers,
  mileage,
  constants,
  settings,
  customLogo,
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

  const report = useMemo(
    () => buildAnnualTaxReport(selectedYear, customers, mileage, constants),
    [selectedYear, customers, mileage, constants]
  );

  const fmtMoney = (n: number) => {
    const rounded = Math.round(n || 0);
    return rounded < 0 ? `-$${Math.abs(rounded).toLocaleString()}` : `$${rounded.toLocaleString()}`;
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

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col p-3 sm:p-5 overflow-y-auto animate-in fade-in">
      <div
        data-tax-report-modal="true"
        data-annual-tax-modal="true"
        className="max-w-lg w-full mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-4 my-auto"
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

        {/* Tax Year Selector */}
        <div className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-xl px-3.5 py-3 flex items-center justify-between gap-3">
          <label
            htmlFor="annual-tax-year-select"
            className="text-xs font-extrabold uppercase tracking-wider text-[var(--text)]"
          >
            Tax Year
          </label>
          <select
            id="annual-tax-year-select"
            data-annual-tax-year="true"
            value={selectedYear}
            onChange={(e) => setSelectedYear(parseInt(e.target.value, 10) || currentYear)}
            className="min-h-[38px] bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] rounded-lg px-3 py-1.5 text-sm font-black tabular-nums outline-none cursor-pointer"
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>

        {/* Live Annual Totals Preview (6 Key Metrics) */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="bg-[var(--editor-room-card-bg)] border border-[var(--editor-room-card-border)] rounded-xl p-3">
            <span className="text-[9.5px] uppercase font-extrabold tracking-wider text-[var(--text-muted)] block">
              Completed Jobs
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
            <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
              Est. IRS: {fmtMoney(report.estMileageDeduction)} (@ ${report.irsMileageRate.toFixed(2)}/mi)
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
          </div>
        </div>

        {/* Silent Background Tracking Note */}
        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed px-0.5">
          Automatically compiled from saved completed jobs, Final Bills, coatings, sundries, repairs,
          and round-trip mileage from <strong className="text-[var(--text)]">{TAX_MILEAGE_ORIGIN}</strong>.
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
