import { Customer, JobProject, MileageEntry, SystemConstants } from '../types';
import {
  computeSnapshotTotals,
  getEstimateSnapshot,
  getFinalBillSnapshot,
  isJobCompletedOrPaid,
  resolveJobScheduledDate,
} from './projectHelpers';
import { estimateDriveFromBase, resolveApproxWisconsinCoords } from './mapHelpers';

export const TAX_MILEAGE_ORIGIN = '2119 Barton Ave, West Bend, WI 53090';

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
  grossPaid: number;
  coatingsCost: number;
  sundriesCost: number;
  repairsCost: number;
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

export interface AnnualTaxReportData {
  year: number;
  totalCompletedJobs: number;
  grossRevenue: number;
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
  jobs: AnnualTaxJobRow[];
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

function isJobIncludedInTaxReport(job: JobProject, customer: Customer): boolean {
  if (isJobCompletedOrPaid(job.status) || isJobCompletedOrPaid(customer.statusOverride)) {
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
 * Builds the complete Year-End Annual Tax Report from silently tracked completed jobs,
 * Final Bills, coatings/materials, sundries, repairs, and job/business mileage.
 */
export function buildAnnualTaxReport(
  year: number,
  customers: Customer[],
  mileage: MileageEntry[],
  constants: SystemConstants
): AnnualTaxReportData {
  const yearPrefix = String(year);
  const irsMileageRate = Number(constants.irsRate) > 0 ? Number(constants.irsRate) : 0.67;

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

  const jobs: AnnualTaxJobRow[] = [];

  customers.forEach((c) => {
    (c.jobs || []).forEach((j) => {
      if (!isJobIncludedInTaxReport(j, c)) return;

      const dateIso = resolveCanonicalJobTaxDateIso(j, c);
      if (!dateIso || !dateIso.startsWith(yearPrefix)) return;

      const monthIdx = Math.max(0, Math.min(11, parseInt(dateIso.slice(5, 7), 10) - 1 || 0));
      const snap = getFinalBillSnapshot(j, constants) || getEstimateSnapshot(j, constants);
      const totals = computeSnapshotTotals(snap, constants);

      const grossPaid =
        totals.totalPaid > 0 && !isJobCompletedOrPaid(j.status)
          ? Math.round(totals.totalPaid)
          : Math.round(totals.grossTotal);
      const coatingsCost = Math.round(totals.matCost || 0);
      const sundriesCost = Math.round(totals.sundriesCost || 0);
      const repairsCost = Math.round(totals.repairLaborTotal || 0);
      const workDays = Math.max(1, Number(j.workDays) || 1);

      // Resolve round-trip job mileage (prefer logged job mileage -> job.rtMiles * workDays -> auto-estimated from 2119 Barton Ave)
      const jobKey = `${c.id}:${j.id}`;
      const linkedTrips = mileageByJobKey.get(jobKey) || [];
      let roundTripMiles = 0;
      if (linkedTrips.length > 0) {
        linkedTrips.forEach((t) => {
          matchedMileageIds.add(t.id);
          roundTripMiles += Number(t.miles) || 0;
        });
      } else if (Number(j.rtMiles) > 0) {
        roundTripMiles = Number(j.rtMiles) * workDays;
      } else if ((c.address || '').trim()) {
        const hasCoords =
          typeof c.lat === 'number' &&
          typeof c.lng === 'number' &&
          Number.isFinite(c.lat) &&
          Number.isFinite(c.lng);
        const coords = hasCoords
          ? { lat: c.lat as number, lng: c.lng as number }
          : resolveApproxWisconsinCoords(c.address, c.id);
        const singleRt = estimateDriveFromBase(coords.lat, coords.lng).roundTripMiles;
        roundTripMiles = singleRt * workDays;
      }
      roundTripMiles = Math.round(roundTripMiles * 10) / 10;

      jobs.push({
        jobId: j.id,
        customerId: c.id,
        dateIso,
        monthIndex: monthIdx,
        customerName: (c.name || 'Customer').trim(),
        cityOrAddress: (c.address || 'West Bend Area, WI').trim(),
        jobTitle: (j.title || 'Painting Project').trim(),
        status: j.status,
        grossPaid,
        coatingsCost,
        sundriesCost,
        repairsCost,
        roundTripMiles,
        workDays,
      });
    });
  });

  jobs.sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.jobId - b.jobId);

  // Additional logged business mileage trips in this tax year not already accounted for by a job row
  const standaloneMileageTrips: MileageEntry[] = [];
  mileage.forEach((m) => {
    if (matchedMileageIds.has(m.id)) return;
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
  let paintAndMaterialsCost = 0;
  let sundriesCost = 0;
  let repairsTotal = 0;
  let totalBusinessMiles = 0;

  jobs.forEach((row) => {
    grossRevenue += row.grossPaid;
    paintAndMaterialsCost += row.coatingsCost;
    sundriesCost += row.sundriesCost;
    repairsTotal += row.repairsCost;
    totalBusinessMiles += row.roundTripMiles;

    const m = months[row.monthIndex];
    if (m) {
      m.jobCount += 1;
      m.grossRevenue += row.grossPaid;
      m.paintAndMaterialsCost += row.coatingsCost;
      m.sundriesCost += row.sundriesCost;
      m.businessMiles = Math.round((m.businessMiles + row.roundTripMiles) * 10) / 10;
      m.netBeforeMileage = m.grossRevenue - m.paintAndMaterialsCost - m.sundriesCost;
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

  totalBusinessMiles = Math.round(totalBusinessMiles * 10) / 10;
  const totalMaterialsAndSundries = paintAndMaterialsCost + sundriesCost;
  const netIncomeBeforeMileage = grossRevenue - totalMaterialsAndSundries;
  const estMileageDeduction = Math.round(totalBusinessMiles * irsMileageRate);
  const netProfitAfterMileage = netIncomeBeforeMileage - estMileageDeduction;

  return {
    year,
    totalCompletedJobs: jobs.length,
    grossRevenue,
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
    standaloneMileageTrips,
  };
}
