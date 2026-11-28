import {
  ColorArchiveEntry,
  Customer,
  ExpenseEntry,
  JobProject,
  MileageEntry,
  ShoppingItem,
  ShoppingStoreGroup,
} from '../types';
import {
  computeRoomGallons,
  computeSnapshotTotals,
  getEstimateSnapshot,
  getFinalBillSnapshot,
  getLocalTodayIso,
  isJobCompletedOrPaid,
} from './projectHelpers';

export const IRS_SCHEDULE_C_CATEGORIES = [
  'Paint & Materials',
  'Supplies / Tools',
  'Fuel / Vehicle',
  'Equipment Rental',
  'Advertising / Admin',
] as const;

export type IrsScheduleCCategory = (typeof IRS_SCHEDULE_C_CATEGORIES)[number];

/**
 * Normalizes legacy expense categories into the 5 IRS Schedule C buckets
 * without mutating stored historical entries.
 */
export function normalizeIrsCategory(raw?: string | null): IrsScheduleCCategory {
  const s = (raw || '').trim().toLowerCase();
  if (
    s.includes('paint') ||
    s.includes('coat') ||
    s.includes('material') ||
    s.includes('primer') ||
    s.includes('stain')
  ) {
    return 'Paint & Materials';
  }
  if (s.includes('rental') || s.includes('rent')) {
    return 'Equipment Rental';
  }
  if (s.includes('fuel') || s.includes('gas') || s.includes('van') || s.includes('vehicle') || s.includes('truck')) {
    return 'Fuel / Vehicle';
  }
  if (
    s.includes('suppl') ||
    s.includes('sundr') ||
    s.includes('prep') ||
    s.includes('tool') ||
    s.includes('equipment')
  ) {
    return 'Supplies / Tools';
  }
  return 'Advertising / Admin';
}

export interface CustomerProfitSummary {
  grossRevenue: number;
  assignedExpensesTotal: number;
  assignedExpenseCount: number;
  customerMileageTotal: number;
  customerMileageDeduction: number;
  netProfit: number;
  profitMarginPct: number | null;
}

/**
 * Computes job revenue, assigned receipt material/expense costs, customer-linked mileage,
 * and estimated net profit for a Customer Folder.
 */
export function computeCustomerProfitSummary(
  customer: Customer,
  expenses: ExpenseEntry[],
  mileage: MileageEntry[],
  irsRate = 0.67
): CustomerProfitSummary {
  let grossRevenue = 0;
  (customer.jobs || []).forEach((j) => {
    const snap = getFinalBillSnapshot(j) || getEstimateSnapshot(j);
    const totals = computeSnapshotTotals(snap);
    grossRevenue += Math.round(totals.grossTotal || 0);
  });

  const jobIds = new Set((customer.jobs || []).map((j) => j.id));
  const custNameLower = (customer.name || '').trim().toLowerCase();

  const matchingExpenses = (expenses || []).filter((e) => {
    if (typeof e.customerId === 'number' && e.customerId === customer.id) return true;
    if (typeof e.jobId === 'number' && jobIds.has(e.jobId)) return true;
    return false;
  });

  const assignedExpensesTotal = Math.round(
    matchingExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
  );

  const matchingMileage = (mileage || []).filter((m) => {
    if (typeof m.customerId === 'number' && m.customerId === customer.id) return true;
    if (typeof m.projId === 'number' && jobIds.has(m.projId)) return true;
    if (custNameLower && (m.purpose || '').toLowerCase().includes(custNameLower)) return true;
    return false;
  });

  const customerMileageTotal =
    Math.round(matchingMileage.reduce((sum, m) => sum + (Number(m.miles) || 0), 0) * 10) / 10;
  const customerMileageDeduction = Math.round(customerMileageTotal * irsRate);

  const netProfit = grossRevenue - assignedExpensesTotal;
  const profitMarginPct =
    grossRevenue > 0 ? Math.round((netProfit / grossRevenue) * 100) : null;

  return {
    grossRevenue,
    assignedExpensesTotal,
    assignedExpenseCount: matchingExpenses.length,
    customerMileageTotal,
    customerMileageDeduction,
    netProfit,
    profitMarginPct,
  };
}

/**
 * Infers whether a shopping item belongs to Sherwin-Williams, Menards, or Other.
 */
export function inferShoppingStore(item: Pick<ShoppingItem, 'name' | 'store' | 'details'>): ShoppingStoreGroup {
  if (item.store === 'Sherwin-Williams' || item.store === 'Menards' || item.store === 'Other') {
    return item.store;
  }
  const combined = `${item.name || ''} ${item.details || ''}`.toLowerCase();
  if (
    combined.includes('sherwin') ||
    combined.includes('emerald') ||
    combined.includes('duration') ||
    combined.includes('superpaint') ||
    combined.includes('cashmere') ||
    combined.includes('proclassic') ||
    combined.includes('promar') ||
    /\bsw\s*\d{3,4}\b/i.test(combined)
  ) {
    return 'Sherwin-Williams';
  }
  if (
    combined.includes('menards') ||
    combined.includes('tape') ||
    combined.includes('plastic') ||
    combined.includes('rosin') ||
    combined.includes('drop cloth') ||
    combined.includes('caulk') ||
    combined.includes('spackle') ||
    combined.includes('sandpaper') ||
    combined.includes('drywall') ||
    combined.includes('roller') ||
    combined.includes('brush') ||
    combined.includes('kilz') ||
    combined.includes('zinsser') ||
    combined.includes('spray nine') ||
    combined.includes('sundries')
  ) {
    return 'Menards';
  }
  return 'Other';
}

/**
 * Extracts grouped paint products/colors/sheens/gallons (Sherwin-Williams) and prep sundries (Menards)
 * from a project/estimate ready to insert directly into the Rolling Shopping List.
 */
export function buildShoppingItemsFromJob(
  customer: Customer,
  job: JobProject,
  spreadRate = 350
): Array<Omit<ShoppingItem, 'id' | 'checked'>> {
  const snap = getFinalBillSnapshot(job) || getEstimateSnapshot(job);
  const rooms = snap.rooms || job.rooms || [];
  const jobLabel = job.title || 'Project';
  const items: Array<Omit<ShoppingItem, 'id' | 'checked'>> = [];

  // 1. Group paint coatings by Product + Sheen + Color and sum calculated gallons
  const paintBuckets = new Map<
    string,
    { prod: string; sheen: string; color: string; gallons: number; rooms: string[] }
  >();

  rooms.forEach((r) => {
    const prod = (r.prod || '').trim();
    const sheen = (r.sheen || '').trim();
    const color = (r.color || '').trim();
    const gals = computeRoomGallons(r, spreadRate);
    if (!prod && !color && !sheen && gals <= 0) return;

    const effectiveProd = prod || 'Interior / Exterior Paint';
    const key = `${effectiveProd.toLowerCase()}||${sheen.toLowerCase()}||${color.toLowerCase()}`;
    const existing = paintBuckets.get(key);
    const roomLabel = (r.n || '').trim();
    if (existing) {
      existing.gallons += gals > 0 ? gals : 1;
      if (roomLabel && !existing.rooms.includes(roomLabel)) {
        existing.rooms.push(roomLabel);
      }
    } else {
      paintBuckets.set(key, {
        prod: effectiveProd,
        sheen,
        color,
        gallons: gals > 0 ? gals : 1,
        rooms: roomLabel ? [roomLabel] : [],
      });
    }
  });

  paintBuckets.forEach((bucket) => {
    const lowerProd = bucket.prod.toLowerCase();
    const store: ShoppingStoreGroup =
      lowerProd.includes('zinsser') || lowerProd.includes('kilz')
        ? 'Menards'
        : 'Sherwin-Williams';
    const specParts = [bucket.prod, bucket.sheen, bucket.color].filter(Boolean);
    const qtyRounded = Math.max(1, Math.ceil(bucket.gallons));
    items.push({
      name: specParts.join(' — '),
      qty: `${qtyRounded} gal`,
      store,
      customerName: customer.name,
      jobTitle: jobLabel,
      details: bucket.rooms.length > 0 ? `Rooms: ${bucket.rooms.join(', ')}` : undefined,
    });
  });

  // 2. Scan prepScope & room prep checklists for standard Menards supply items
  const allPrepText = [
    snap.prepScope || '',
    snap.scope || '',
    ...rooms.flatMap((r) => r.prep || []),
  ]
    .join('\n')
    .toLowerCase();

  const sundryMatchers: Array<{ match: RegExp; name: string; qty: string }> = [
    { match: /tape|mask|baseboard/, name: 'Painter Tape & Masking Film', qty: '2 rolls' },
    { match: /plastic|sheeting|cover furniture/, name: 'Plastic Sheeting Roll', qty: '1 roll' },
    { match: /rosin paper/, name: 'Rosin Paper Roll', qty: '1 roll' },
    { match: /caulk/, name: 'Paintable Acrylic Caulk Tubes', qty: '3 tubes' },
    { match: /patch|drywall|nail hole|spackle/, name: 'Drywall Compound / Spackle & Sandpaper', qty: '1 kit' },
    { match: /prime|stain/, name: 'Stain-Blocking Primer', qty: '1 gal' },
    { match: /degrease|spray nine/, name: 'Spray Nine Cleaner & Rags', qty: '1 bottle' },
  ];

  sundryMatchers.forEach((m) => {
    if (m.match.test(allPrepText)) {
      items.push({
        name: m.name,
        qty: m.qty,
        store: 'Menards',
        customerName: customer.name,
        jobTitle: jobLabel,
      });
    }
  });

  // If sundries allowance is budgeted but no specific prep keywords matched, add a general sundries line
  if ((snap.sunVal || 0) > 0 && !items.some((i) => i.store === 'Menards')) {
    items.push({
      name: 'Job Sundries (Tape, Rollers, Plastic, Caulk)',
      qty: `$${Math.round(snap.sunVal)} budget`,
      store: 'Menards',
      customerName: customer.name,
      jobTitle: jobLabel,
    });
  }

  return items;
}

function buildColorArchiveKey(entry: Pick<ColorArchiveEntry, 'customerId' | 'jobId' | 'roomName' | 'color' | 'prod' | 'sheen'>): string {
  return [
    entry.customerId,
    entry.jobId,
    (entry.roomName || '').trim().toLowerCase(),
    (entry.color || '').trim().toLowerCase(),
    (entry.prod || '').trim().toLowerCase(),
    (entry.sheen || '').trim().toLowerCase(),
  ].join('::');
}

/**
 * Extracts ColorArchiveEntry rows for all completed/paid projects on a customer.
 */
export function extractCompletedColorArchiveEntries(
  customer: Customer,
  completedDate = getLocalTodayIso()
): ColorArchiveEntry[] {
  const folderCompleted = isJobCompletedOrPaid(customer.statusOverride);
  const results: ColorArchiveEntry[] = [];

  (customer.jobs || []).forEach((j) => {
    if (!folderCompleted && !isJobCompletedOrPaid(j.status)) return;
    const snap = getFinalBillSnapshot(j) || getEstimateSnapshot(j);
    const rooms = snap.rooms || j.rooms || [];
    rooms.forEach((r, idx) => {
      const color = (r.color || '').trim();
      const prod = (r.prod || '').trim();
      const sheen = (r.sheen || '').trim();
      if (!color && !prod && !sheen) return;

      const roomName = (r.n || '').trim() || `Room #${idx + 1}`;
      const base: Omit<ColorArchiveEntry, 'id'> = {
        color: color || prod || 'Custom Finish',
        prod,
        sheen,
        formula: [prod, sheen].filter(Boolean).join(' • ') || undefined,
        roomName,
        customerId: customer.id,
        customerName: customer.name || 'Customer',
        jobId: j.id,
        jobTitle: j.title || 'Project',
        completedDate,
      };
      results.push({
        id: buildColorArchiveKey(base),
        ...base,
      });
    });
  });

  return results;
}

/**
 * Merges incoming completed color entries into the existing archive without duplicates.
 */
export function mergeColorArchiveEntries(
  existing: ColorArchiveEntry[],
  incoming: ColorArchiveEntry[]
): { merged: ColorArchiveEntry[]; addedCount: number } {
  const byKey = new Map<string, ColorArchiveEntry>();
  (existing || []).forEach((item) => {
    if (!item) return;
    const key = item.id || buildColorArchiveKey(item);
    byKey.set(key, { ...item, id: key });
  });

  let addedCount = 0;
  (incoming || []).forEach((item) => {
    const key = item.id || buildColorArchiveKey(item);
    if (!byKey.has(key)) {
      byKey.set(key, { ...item, id: key });
      addedCount += 1;
    }
  });

  const merged = Array.from(byKey.values()).sort((a, b) =>
    (b.completedDate || '').localeCompare(a.completedDate || '')
  );

  return { merged, addedCount };
}

/**
 * Formats the Backup & Restore tile subtitle badge ("Last backup: X days ago")
 * and flags amber when >= 14 days have passed without a .JSON download.
 */
export function formatBackupAgeBadge(
  lastBackupTs: number | null,
  nowMs = Date.now()
): { label: string; isOverdue: boolean; daysAgo: number | null } {
  if (!lastBackupTs || !Number.isFinite(lastBackupTs) || lastBackupTs <= 0) {
    return {
      label: 'Last backup: Never',
      isOverdue: true,
      daysAgo: null,
    };
  }
  const diffMs = Math.max(0, nowMs - lastBackupTs);
  const daysAgo = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (daysAgo === 0) {
    return { label: 'Last backup: Today', isOverdue: false, daysAgo: 0 };
  }
  if (daysAgo === 1) {
    return { label: 'Last backup: 1 day ago', isOverdue: false, daysAgo: 1 };
  }
  return {
    label: `Last backup: ${daysAgo} days ago`,
    isOverdue: daysAgo >= 14,
    daysAgo,
  };
}
