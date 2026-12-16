import { Customer, JobProject, MileageEntry, SystemConstants } from '../types';
import {
  computeSnapshotTotals,
  getEstimateSnapshot,
  getFinalBillSnapshot,
  isJobArchivedOrDeclined,
  isJobCompletedOrPaid,
  normalizePipelineStage,
  PIPELINE_STAGE_META,
  resolveJobScheduledDate,
} from './projectHelpers';
import { estimateDriveFromBase, resolveApproxWisconsinCoords } from './mapHelpers';

export const TAX_MILEAGE_ORIGIN = '2119 Barton Ave, West Bend, WI 53090';
export const DEFAULT_IRS_MILEAGE_RATE = 0.725;

/**
 * Formats an IRS $/mi rate cleanly (e.g. 0.725 -> "0.725", 0.70 -> "0.70").
 */
export function formatIrsRate(rate: number): string {
  const safe = Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_IRS_MILEAGE_RATE;
  const rounded3 = Math.round(safe * 1000) / 1000;
  return Math.round(rounded3 * 1000) % 10 !== 0
    ? rounded3.toFixed(3)
    : rounded3.toFixed(2);
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface AnnualTaxJobRow {
  jobId: number;
  customerId: number;
  dateIso: string;
  monthIndex: number; // 0..11
  customerName: string;
  cityOrAddress: string;
  jobTitle: string;
  status: string;
  statusLabel: string;
  isCompletedOrPaid: boolean;
  isArchived: boolean;
  /** Whether this job is checked/included in the tax summary & Annual Tax PDF */
  taxIncluded: boolean;
  grossPaid: number;
  /** Out-of-pocket paint & materials paid at stores (null if not yet entered) */
  actualMaterialsPaid: number | null;
  hasActualMaterials: boolean;
  /** Customer-billed coatings for reference only (never counted as tax expense) */
  billedCoatingsCost: number;
  /** Effective per-job paint & materials cost used in tax totals (= actualMaterialsPaid ?? 0) */
  coatingsCost: number;
  sundriesCost: number;
  repairsCost: number;
  singleRoundTripMiles: number;
  roundTripMiles: number;
  workDays: number;
}

export interface AnnualTaxMonthRow {
  monthIndex: number;
  monthName: string;
  jobCount: number;
  grossRevenue: number;
  paintAndMaterialsCost: number;
  sundriesCost: number;
  businessMiles: number;
  netBeforeMileage: number;
}

export interface AnnualTaxReportOptions {
  irsMileageRateOverride?: number;
  supplierStatementOverride?: number | null;
}

export interface AnnualTaxReportData {
  year: number;
  totalCompletedJobs: number;
  grossRevenue: number;
  /** Sum of per-job Actual Paint & Materials Paid ($) for checked/included jobs */
  jobLoggedMaterialsTotal: number;
  /** Optional annual Sherwin-Williams / supplier statement total override */
  supplierStatementOverride: number | null;
  usingSupplierOverride: boolean;
  /** Effective annual Paint & Materials Cost (supplier override if entered, else per-job actual spend) */
  paintAndMaterialsCost: number;
  sundriesCost: number;
  repairsTotal: number;
  totalMaterialsAndSundries: number;
  netIncomeBeforeMileage: number;
  totalBusinessMiles: number;
  irsMileageRate: number;
  estMileageDeduction: number;
  netProfitAfterMileage: number;
  months: AnnualTaxMonthRow[];
  /** Strictly the checked/included jobs printed in the Annual Tax PDF and summed in totals */
  jobs: AnnualTaxJobRow[];
  /** All jobs in the selected tax year (checked & unchecked) for the Tax Checklist UI */
  allYearJobs: AnnualTaxJobRow[];
  standaloneMileageTrips: MileageEntry[];
}

/**
 * Parses common ISO (YYYY-MM-DD / ISO timestamp) and US locale (M/D/YYYY) date strings
 * into a canonical YYYY-MM-DD string, or empty string if unparseable.
 */
export function normalizeToIsoDate(raw?: string | null): string {
  const s = (raw || '').trim();
  if (!s) return '';

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const usMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (usMatch) {
    const m = usMatch[1].padStart(2, '0');
    const d = usMatch[2].padStart(2, '0');
    const y = usMatch[3];
    return `${y}-${m}-${d}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return '';
}

function resolveCanonicalJobTaxDateIso(job: JobProject, customer: Customer): string {
  const activeSnap = job.finalBill || job.estimate;
  const payments = Array.isArray(activeSnap?.payments)
    ? activeSnap.payments
    : Array.isArray(job.payments)
      ? job.payments
      : [];

  // 1. Prefer the latest payment date if payments were logged on this job
  const paymentDates = payments
    .map((p) => normalizeToIsoDate(p.date))
    .filter(Boolean)
    .sort();
  if (paymentDates.length > 0) {
    return paymentDates[paymentDates.length - 1];
  }

  // 2. Scheduled date (end date or start date)
  const schedEnd = normalizeToIsoDate(job.schedEndDate);
  if (schedEnd) return schedEnd;
  const sched = normalizeToIsoDate(resolveJobScheduledDate(job, customer));
  if (sched) return sched;

  // 3. Final Bill or Estimate updated timestamp
  const billUpdated = normalizeToIsoDate(job.finalBill?.updatedAt);
  if (billUpdated) return billUpdated;

  // 4. Job creation / display date
  const jobDate = normalizeToIsoDate(job.date);
  if (jobDate) return jobDate;

  // 5. Fallback to estimate updatedAt or customer createdAt
  const estUpdated = normalizeToIsoDate(job.estimate?.updatedAt);
  if (estUpdated) return estUpdated;

  return normalizeToIsoDate(customer.createdAt);
}

export function resolveJobTaxIncluded(job: JobProject, customer: Customer): boolean {
  if (typeof job.taxIncluded === 'boolean') {
    return job.taxIncluded;
  }
  const folderArchived =
    Boolean(customer.statusOverride) &&
    customer.statusOverride !== 'AUTO' &&
    isJobArchivedOrDeclined(customer.statusOverride);
  if (isJobArchivedOrDeclined(job.status) || folderArchived) {
    return false;
  }
  const folderCompleted =
    Boolean(customer.statusOverride) &&
    customer.statusOverride !== 'AUTO' &&
    isJobCompletedOrPaid(customer.statusOverride);
  if (isJobCompletedOrPaid(job.status) || folderCompleted) {
    return true;
  }
  if (job.finalBill) return true;
  const snapPayments = job.estimate?.payments || job.payments || [];
  if (snapPayments.some((p) => Number(p.amt) > 0)) return true;
  return false;
}

function extractYearFromIso(iso: string): number | null {
  if (!iso || iso.length < 4) return null;
  const yr = parseInt(iso.slice(0, 4), 10);
  if (!Number.isFinite(yr) || yr < 2000 || yr > 2100) return null;
  return yr;
}

/**
 * Dynamically discovers every tax year present across saved jobs and mileage records,
 * always including the current calendar year, sorted newest-first.
 */
export function getAvailableTaxYears(
  customers: Customer[],
  mileage: MileageEntry[],
  currentYear = new Date().getFullYear()
): number[] {
  const years = new Set<number>([currentYear]);

  customers.forEach((c) => {
    (c.jobs || []).forEach((j) => {
      const iso = resolveCanonicalJobTaxDateIso(j, c);
      const yr = extractYearFromIso(iso);
      if (yr) years.add(yr);
    });
  });

  mileage.forEach((m) => {
    const iso = normalizeToIsoDate(m.date);
    const yr = extractYearFromIso(iso);
    if (yr) years.add(yr);
  });

  return Array.from(years).sort((a, b) => b - a);
}

/**
 * Builds the complete Year-End Annual Tax Report using actual out-of-pocket
 * paint & materials spend (never customer-billed $70/$75/gal estimate rates),
 * optional Year-End Supplier Statement override, sundries, and accurate
 * business mileage (Round-Trip Miles × Job Days/Trips from 2119 Barton Ave).
 *
 * `allYearJobs` contains every job from the selected tax year for the interactive
 * Tax Checklist; `jobs` and all report totals include strictly checked jobs.
 */
export function buildAnnualTaxReport(
  year: number,
  customers: Customer[],
  mileage: MileageEntry[],
  constants: SystemConstants,
  options?: AnnualTaxReportOptions
): AnnualTaxReportData {
  const yearPrefix = String(year);
  const overrideRate = Number(options?.irsMileageRateOverride);
  const irsMileageRate =
    Number.isFinite(overrideRate) && overrideRate > 0
      ? Math.round(overrideRate * 1000) / 1000
      : Number(constants.irsRate) > 0
        ? Math.round(Number(constants.irsRate) * 1000) / 1000
        : DEFAULT_IRS_MILEAGE_RATE;

  const rawSupplierOverride = options?.supplierStatementOverride;
  const hasSupplierOverride =
    rawSupplierOverride !== null &&
    rawSupplierOverride !== undefined &&
    Number.isFinite(Number(rawSupplierOverride)) &&
    Number(rawSupplierOverride) >= 0;
  const supplierStatementOverride = hasSupplierOverride
    ? Math.round(Number(rawSupplierOverride) * 100) / 100
    : null;

  // Map logged mileage entries tied to specific jobs to avoid double counting
  const mileageByJobKey = new Map<string, MileageEntry[]>();
  const matchedMileageIds = new Set<number>();

  mileage.forEach((m) => {
    if (typeof m.projId === 'number' && typeof m.customerId === 'number') {
      const key = `${m.customerId}:${m.projId}`;
      const arr = mileageByJobKey.get(key) || [];
      arr.push(m);
      mileageByJobKey.set(key, arr);
    } else if (m.autoLogKey && m.autoLogKey.startsWith('job-complete:')) {
      const parts = m.autoLogKey.split(':');
      if (parts.length === 3) {
        const key = `${parts[1]}:${parts[2]}`;
        const arr = mileageByJobKey.get(key) || [];
        arr.push(m);
        mileageByJobKey.set(key, arr);
      }
    }
  });

  const allYearJobs: AnnualTaxJobRow[] = [];

  customers.forEach((c) => {
    const folderArchived =
      Boolean(c.statusOverride) &&
      c.statusOverride !== 'AUTO' &&
      isJobArchivedOrDeclined(c.statusOverride);
    const folderCompleted =
      Boolean(c.statusOverride) &&
      c.statusOverride !== 'AUTO' &&
      isJobCompletedOrPaid(c.statusOverride);

    (c.jobs || []).forEach((j) => {
      const dateIso = resolveCanonicalJobTaxDateIso(j, c);
      if (!dateIso || !dateIso.startsWith(yearPrefix)) return;

      const isArchived = isJobArchivedOrDeclined(j.status) || folderArchived;
      const isCompletedOrPaid =
        !isArchived && (isJobCompletedOrPaid(j.status) || folderCompleted);
      const effectiveStage = isArchived
        ? 'ARCHIVED'
        : isCompletedOrPaid
          ? 'COMPLETED'
          : normalizePipelineStage(j.status);
      const statusLabel = PIPELINE_STAGE_META[effectiveStage].shortLabel;
      const taxIncluded = resolveJobTaxIncluded(j, c);

      const monthIdx = Math.max(0, Math.min(11, parseInt(dateIso.slice(5, 7), 10) - 1 || 0));
      const snap = getFinalBillSnapshot(j, constants) || getEstimateSnapshot(j, constants);
      const totals = computeSnapshotTotals(snap, constants);

      const grossPaid =
        totals.totalPaid > 0 && !isCompletedOrPaid
          ? Math.round(totals.totalPaid)
          : Math.round(totals.grossTotal);

      // Actual out-of-pocket paint & materials paid at stores (NEVER use customer-billed $70/$75/gal)
      const hasActualMaterials =
        j.actualMaterialsPaid !== undefined &&
        j.actualMaterialsPaid !== null &&
        Number.isFinite(Number(j.actualMaterialsPaid));
      const actualMaterialsPaid = hasActualMaterials
        ? Math.max(0, Math.round(Number(j.actualMaterialsPaid) * 100) / 100)
        : null;
      const billedCoatingsCost = Math.round(totals.matCost || 0);
      const coatingsCost = actualMaterialsPaid !== null ? actualMaterialsPaid : 0;

      const sundriesCost = Math.round(totals.sundriesCost || 0);
      const repairsCost = Math.round(totals.repairLaborTotal || 0);
      const workDays = j.workDays === 0 ? 0 : Math.max(1, Number(j.workDays) || 1);

      // Always mark linked mileage entries as matched so unchecked jobs never leak mileage into standalone trips
      const jobKey = `${c.id}:${j.id}`;
      const linkedTrips = mileageByJobKey.get(jobKey) || [];
      linkedTrips.forEach((t) => matchedMileageIds.add(t.id));

      // Resolve total job driving miles:
      // 1) Explicit user mileage on the job (manualMiles or rtMiles > 0) -> rtMiles * workDays
      // 2) Legacy auto-logged job mileage trips
      // 3) Auto-estimated round-trip from 2119 Barton Ave, West Bend, WI * workDays
      let singleRoundTripMiles = 0;
      let roundTripMiles = 0;
      if (j.manualMiles) {
        singleRoundTripMiles = Math.max(0, Number(j.rtMiles) || 0);
        roundTripMiles = singleRoundTripMiles * workDays;
      } else if (Number(j.rtMiles) > 0) {
        singleRoundTripMiles = Number(j.rtMiles);
        roundTripMiles = singleRoundTripMiles * workDays;
      } else if (linkedTrips.length > 0) {
        linkedTrips.forEach((t) => {
          roundTripMiles += Number(t.miles) || 0;
        });
        singleRoundTripMiles = workDays > 0 ? roundTripMiles / workDays : roundTripMiles;
      } else if ((c.address || '').trim()) {
        const hasCoords =
          typeof c.lat === 'number' &&
          typeof c.lng === 'number' &&
          Number.isFinite(c.lat) &&
          Number.isFinite(c.lng);
        const coords = hasCoords
          ? { lat: c.lat as number, lng: c.lng as number }
          : resolveApproxWisconsinCoords(c.address, c.id);
        singleRoundTripMiles = estimateDriveFromBase(coords.lat, coords.lng).roundTripMiles;
        roundTripMiles = singleRoundTripMiles * workDays;
      }
      singleRoundTripMiles = Math.round(singleRoundTripMiles * 10) / 10;
      roundTripMiles = Math.round(roundTripMiles * 10) / 10;

      allYearJobs.push({
        jobId: j.id,
        customerId: c.id,
        dateIso,
        monthIndex: monthIdx,
        customerName: (c.name || 'Customer').trim(),
        cityOrAddress: (c.address || 'West Bend Area, WI').trim(),
        jobTitle: (j.title || 'Painting Project').trim(),
        status: j.status,
        statusLabel,
        isCompletedOrPaid,
        isArchived,
        taxIncluded,
        grossPaid,
        actualMaterialsPaid,
        hasActualMaterials,
        billedCoatingsCost,
        coatingsCost,
        sundriesCost,
        repairsCost,
        singleRoundTripMiles,
        roundTripMiles,
        workDays,
      });
    });
  });

  // Sort checklist: checked/included jobs first (by date), then unchecked/archived jobs (by date)
  allYearJobs.sort(
    (a, b) =>
      Number(b.taxIncluded) - Number(a.taxIncluded) ||
      a.dateIso.localeCompare(b.dateIso) ||
      a.jobId - b.jobId
  );

  // Strictly checked jobs are summed into totals and printed on the Annual Tax PDF
  const jobs = allYearJobs
    .filter((row) => row.taxIncluded)
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.jobId - b.jobId);

  // Identify customers whose jobs for this year are ALL unchecked so their standalone trips are also excluded
  const includedCustomerIds = new Set<number>(jobs.map((r) => r.customerId));
  const yearCustomerIds = new Set<number>(allYearJobs.map((r) => r.customerId));
  const excludedCustomerIds = new Set<number>();
  yearCustomerIds.forEach((cid) => {
    if (!includedCustomerIds.has(cid)) {
      excludedCustomerIds.add(cid);
    }
  });

  // Additional logged business mileage trips in this tax year not tied to excluded customers or already accounted for
  const standaloneMileageTrips: MileageEntry[] = [];
  mileage.forEach((m) => {
    if (matchedMileageIds.has(m.id)) return;
    if (typeof m.customerId === 'number' && excludedCustomerIds.has(m.customerId)) return;
    const iso = normalizeToIsoDate(m.date);
    if (!iso || !iso.startsWith(yearPrefix)) return;
    if ((Number(m.miles) || 0) <= 0) return;
    standaloneMileageTrips.push({ ...m, date: iso });
  });
  standaloneMileageTrips.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const months: AnnualTaxMonthRow[] = MONTH_NAMES.map((monthName, monthIndex) => ({
    monthIndex,
    monthName,
    jobCount: 0,
    grossRevenue: 0,
    paintAndMaterialsCost: 0,
    sundriesCost: 0,
    businessMiles: 0,
    netBeforeMileage: 0,
  }));

  let grossRevenue = 0;
  let jobLoggedMaterialsTotal = 0;
  let sundriesCost = 0;
  let repairsTotal = 0;
  let totalBusinessMiles = 0;

  jobs.forEach((row) => {
    grossRevenue += row.grossPaid;
    jobLoggedMaterialsTotal += row.coatingsCost;
    sundriesCost += row.sundriesCost;
    repairsTotal += row.repairsCost;
    totalBusinessMiles += row.roundTripMiles;

    const m = months[row.monthIndex];
    if (m) {
      m.jobCount += 1;
      m.grossRevenue += row.grossPaid;
      m.paintAndMaterialsCost = Math.round((m.paintAndMaterialsCost + row.coatingsCost) * 100) / 100;
      m.sundriesCost += row.sundriesCost;
      m.businessMiles = Math.round((m.businessMiles + row.roundTripMiles) * 10) / 10;
      m.netBeforeMileage = Math.round((m.grossRevenue - m.paintAndMaterialsCost - m.sundriesCost) * 100) / 100;
    }
  });

  standaloneMileageTrips.forEach((trip) => {
    const mi = Number(trip.miles) || 0;
    totalBusinessMiles += mi;
    const monthIdx = Math.max(0, Math.min(11, parseInt(trip.date.slice(5, 7), 10) - 1 || 0));
    const m = months[monthIdx];
    if (m) {
      m.businessMiles = Math.round((m.businessMiles + mi) * 10) / 10;
    }
  });

  jobLoggedMaterialsTotal = Math.round(jobLoggedMaterialsTotal * 100) / 100;
  const paintAndMaterialsCost = hasSupplierOverride
    ? (supplierStatementOverride as number)
    : jobLoggedMaterialsTotal;

  totalBusinessMiles = Math.round(totalBusinessMiles * 10) / 10;
  const totalMaterialsAndSundries = Math.round((paintAndMaterialsCost + sundriesCost) * 100) / 100;
  const netIncomeBeforeMileage = Math.round((grossRevenue - totalMaterialsAndSundries) * 100) / 100;
  const estMileageDeduction = Math.round(totalBusinessMiles * irsMileageRate);
  const netProfitAfterMileage = Math.round((netIncomeBeforeMileage - estMileageDeduction) * 100) / 100;

  return {
    year,
    totalCompletedJobs: jobs.length,
    grossRevenue,
    jobLoggedMaterialsTotal,
    supplierStatementOverride,
    usingSupplierOverride: hasSupplierOverride,
    paintAndMaterialsCost,
    sundriesCost,
    repairsTotal,
    totalMaterialsAndSundries,
    netIncomeBeforeMileage,
    totalBusinessMiles,
    irsMileageRate,
    estMileageDeduction,
    netProfitAfterMileage,
    months,
    jobs,
    allYearJobs,
    standaloneMileageTrips,
  };
}
