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
  irsRate = 0.725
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
    combined.includes('angled') ||
    combined.includes('sash brush') ||
    combined.includes('roller cover') ||
    combined.includes('roller frame') ||
    combined.includes('roller grid') ||
    combined.includes('paint tray') ||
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
    combined.includes('nail hole') ||
    combined.includes('sandpaper') ||
    combined.includes('drywall') ||
    combined.includes('kilz') ||
    combined.includes('zinsser') ||
    combined.includes('spray nine') ||
    combined.includes('sundries')
  ) {
    return 'Menards';
  }
  return 'Other';
}

export function inferShoppingSection(
  item: Pick<ShoppingItem, 'name' | 'section' | 'qty'>
): 'COATINGS' | 'SUPPLIES' {
  if (item.section === 'COATINGS' || item.section === 'SUPPLIES') {
    return item.section;
  }
  const combined = `${item.name || ''} ${item.qty || ''}`.toLowerCase();
  if (
    combined.includes('brush') ||
    combined.includes('roller') ||
    combined.includes('bucket') ||
    combined.includes('grid') ||
    combined.includes('tray') ||
    combined.includes('tape') ||
    combined.includes('plastic') ||
    combined.includes('caulk') ||
    combined.includes('spackle') ||
    combined.includes('nail hole') ||
    combined.includes('rosin') ||
    combined.includes('drop cloth') ||
    combined.includes('sundries')
  ) {
    return 'SUPPLIES';
  }
  if (
    combined.includes('gal') ||
    combined.includes('qt') ||
    combined.includes('quart') ||
    combined.includes('emerald') ||
    combined.includes('duration') ||
    combined.includes('superpaint') ||
    combined.includes('cashmere') ||
    combined.includes('proclassic') ||
    combined.includes('promar') ||
    combined.includes('primer') ||
    combined.includes('paint')
  ) {
    return 'COATINGS';
  }
  return 'SUPPLIES';
}

function parseExplicitGallonsOrQuarts(og?: string): { gallons: number; isExplicitQuart: boolean } | null {
  const raw = (og || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw.includes('qt') || raw.includes('quart')) {
    const num = parseFloat(raw) || 1;
    return { gallons: num * 0.25, isExplicitQuart: num <= 2 };
  }
  const num = parseFloat(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return { gallons: num, isExplicitQuart: num <= 0.35 };
}

/**
 * Generates a complete, store-grouped Paint + Auto-Calculated Brushes, Rollers & Prep Supplies
 * shopping list from a project/estimate:
 *  - Sherwin-Williams: exact paint coatings (gal/qt) + 1 angled brush per color +
 *    1 roller cover per color (2 covers if 3+ gal) + 1 bucket & grid per color
 *    (or tray + liner for quart-only accent/trim colors) + 1x 9" roller frame.
 *  - Menards: room-scaled painter's tape (1 roll / 2 rooms, min 1), plastic sheeting (min 1 roll),
 *    caulk (scaled by room/trim scope, min 1-2 tubes), and 1x nail hole filler / spackle.
 *  - Respects "Customer Supplied Paint" & "Customer Supplied Supplies" checkboxes (flags & pre-checks).
 */
export function buildShoppingItemsFromJob(
  customer: Customer,
  job: JobProject,
  spreadRate = 350
): Array<Omit<ShoppingItem, 'id'>> {
  const snap = getFinalBillSnapshot(job) || getEstimateSnapshot(job);
  const rooms = snap.rooms || job.rooms || [];
  const jobLabel = job.title || 'Project';
  const items: Array<Omit<ShoppingItem, 'id'>> = [];

  const allProse = [snap.prepScope || '', snap.scope || '', snap.internalNotes || '']
    .join('\n')
    .toLowerCase();

  const customerSuppliedPaint = Boolean(
    snap.customerSuppliedPaint ||
      job.customerSuppliedPaint ||
      /customer\s+supplied\s+paint|homeowner\s+supplied\s+paint|client\s+providing\s+paint/i.test(
        allProse
      )
  );
  const customerSuppliedSupplies = Boolean(
    snap.customerSuppliedSupplies ||
      job.customerSuppliedSupplies ||
      /customer\s+supplied\s+supplies|homeowner\s+supplied\s+supplies|client\s+providing\s+supplies/i.test(
        allProse
      )
  );

  // 1. Group Paint & Coatings by Product + Sheen + Color, AND track distinct colors for applicator scaling
  const coatingBuckets = new Map<
    string,
    {
      prod: string;
      sheen: string;
      color: string;
      colorLabel: string;
      gallons: number;
      isQuartOnly: boolean;
      rooms: string[];
    }
  >();

  const distinctColors = new Map<
    string,
    {
      colorLabel: string;
      gallons: number;
      isQuartOnly: boolean;
      isAccentOrTrim: boolean;
    }
  >();

  rooms.forEach((r) => {
    const prod = (r.prod || '').trim();
    const sheen = (r.sheen || '').trim();
    const color = (r.color || '').trim();
    const roomLabel = (r.n || '').trim();
    const explicit = parseExplicitGallonsOrQuarts(r.og);
    const computedGals = explicit ? explicit.gallons : computeRoomGallons(r, spreadRate);

    if (!prod && !color && !sheen && computedGals <= 0) return;

    const effectiveProd = prod || 'Interior / Exterior Paint';
    const colorLabel = color || [effectiveProd, sheen].filter(Boolean).join(' ');
    const gallonsToAdd = computedGals > 0 ? computedGals : 1;
    const isAccentOrTrim =
      /trim|door|accent|baseboard|casing|cabinet|shutter|rail/i.test(
        `${roomLabel} ${color} ${sheen}`
      );
    const roomIsQuart =
      Boolean(explicit?.isExplicitQuart) || (gallonsToAdd <= 0.35 && gallonsToAdd > 0);

    const coatingKey = `${effectiveProd.toLowerCase()}||${sheen.toLowerCase()}||${color.toLowerCase()}`;
    const existingCoating = coatingBuckets.get(coatingKey);
    if (existingCoating) {
      existingCoating.gallons += gallonsToAdd;
      existingCoating.isQuartOnly = existingCoating.gallons <= 0.35;
      if (roomLabel && !existingCoating.rooms.includes(roomLabel)) {
        existingCoating.rooms.push(roomLabel);
      }
    } else {
      coatingBuckets.set(coatingKey, {
        prod: effectiveProd,
        sheen,
        color,
        colorLabel,
        gallons: gallonsToAdd,
        isQuartOnly: roomIsQuart,
        rooms: roomLabel ? [roomLabel] : [],
      });
    }

    const colorKey = colorLabel.toLowerCase();
    const existingColor = distinctColors.get(colorKey);
    if (existingColor) {
      existingColor.gallons += gallonsToAdd;
      existingColor.isQuartOnly = existingColor.gallons <= 0.35;
      existingColor.isAccentOrTrim = existingColor.isAccentOrTrim && isAccentOrTrim;
    } else {
      distinctColors.set(colorKey, {
        colorLabel,
        gallons: gallonsToAdd,
        isQuartOnly: roomIsQuart,
        isAccentOrTrim,
      });
    }
  });

  // Push Section 1: Paint & Coatings
  coatingBuckets.forEach((bucket) => {
    const lowerProd = bucket.prod.toLowerCase();
    const store: ShoppingStoreGroup =
      lowerProd.includes('zinsser') || lowerProd.includes('kilz')
        ? 'Menards'
        : 'Sherwin-Williams';
    const specParts = [bucket.prod, bucket.sheen, bucket.color].filter(Boolean);
    const qtyLabel = bucket.isQuartOnly
      ? '1 qt'
      : `${Math.max(1, Math.ceil(bucket.gallons))} gal`;
    const roomDetail = bucket.rooms.length > 0 ? `Rooms: ${bucket.rooms.join(', ')}` : '';
    const detailText = [
      customerSuppliedPaint ? 'Customer Supplied Paint (Verify on site)' : '',
      roomDetail,
    ]
      .filter(Boolean)
      .join(' • ');

    items.push({
      name: specParts.join(' — '),
      qty: qtyLabel,
      checked: customerSuppliedPaint,
      customerSupplied: customerSuppliedPaint,
      store,
      section: 'COATINGS',
      customerName: customer.name,
      jobTitle: jobLabel,
      details: detailText || undefined,
    });
  });

  // Push Section 2A (Sherwin-Williams): Auto-Calculated Brushes, Rollers, Buckets/Grids (or Tray/Liner) & Frame
  const supplyDetailNote = customerSuppliedSupplies
    ? 'Customer Supplied Supplies (Verify on site)'
    : undefined;

  const colorList = Array.from(distinctColors.values());
  const effectiveColors =
    colorList.length > 0
      ? colorList
      : rooms.length > 0
        ? [{ colorLabel: 'Primary Color', gallons: 1, isQuartOnly: false, isAccentOrTrim: false }]
        : [];

  effectiveColors.forEach((col) => {
    const coverCount = col.gallons >= 3 ? 2 : 1;

    // 1 Angled Brush per distinct paint color
    items.push({
      name: `2.5" Angled Sash Brush — ${col.colorLabel}`,
      qty: '1 brush',
      checked: customerSuppliedSupplies,
      customerSupplied: customerSuppliedSupplies,
      store: 'Sherwin-Williams',
      section: 'SUPPLIES',
      customerName: customer.name,
      jobTitle: jobLabel,
      details: supplyDetailNote || `Dedicated brush for ${col.colorLabel}`,
    });

    // 1 Roller Cover per distinct paint color (2 covers if 3+ gallons)
    items.push({
      name: `9" Roller Cover — ${col.colorLabel}`,
      qty: coverCount === 2 ? '2 covers' : '1 cover',
      checked: customerSuppliedSupplies,
      customerSupplied: customerSuppliedSupplies,
      store: 'Sherwin-Williams',
      section: 'SUPPLIES',
      customerName: customer.name,
      jobTitle: jobLabel,
      details:
        supplyDetailNote ||
        (coverCount === 2
          ? `3+ gal (${Math.ceil(col.gallons)} gal) — 2 covers for ${col.colorLabel}`
          : `Dedicated cover for ${col.colorLabel}`),
    });

    // 1 Bucket + 1 Roller Grid per distinct gallon color, OR Tray + Liner for quart-only accent/trim colors
    if (col.isQuartOnly) {
      items.push({
        name: `Paint Tray + Disposable Liner — ${col.colorLabel}`,
        qty: '1 tray + liner',
        checked: customerSuppliedSupplies,
        customerSupplied: customerSuppliedSupplies,
        store: 'Sherwin-Williams',
        section: 'SUPPLIES',
        customerName: customer.name,
        jobTitle: jobLabel,
        details: supplyDetailNote || `Quart-only accent/trim setup for ${col.colorLabel}`,
      });
    } else {
      items.push({
        name: `Paint Bucket + Roller Grid — ${col.colorLabel}`,
        qty: '1 bucket + 1 grid',
        checked: customerSuppliedSupplies,
        customerSupplied: customerSuppliedSupplies,
        store: 'Sherwin-Williams',
        section: 'SUPPLIES',
        customerName: customer.name,
        jobTitle: jobLabel,
        details: supplyDetailNote || `Dedicated bucket & grid for ${col.colorLabel}`,
      });
    }
  });

  if (effectiveColors.length > 0) {
    // 1x 9" Roller Frame
    items.push({
      name: '9" Heavy-Duty Roller Frame',
      qty: '1 frame',
      checked: customerSuppliedSupplies,
      customerSupplied: customerSuppliedSupplies,
      store: 'Sherwin-Williams',
      section: 'SUPPLIES',
      customerName: customer.name,
      jobTitle: jobLabel,
      details: supplyDetailNote || 'Standard 9" cage frame',
    });
  }

  // Push Section 2B (Menards): Room-Scaled Masking & Prep Sundries
  const activeRoomsCount = rooms.filter(
    (r) =>
      (r.n || '').trim().length > 0 ||
      Number(r.r) > 0 ||
      computeRoomGallons(r, spreadRate) > 0 ||
      Boolean((r.prod || '').trim() || (r.color || '').trim())
  ).length;
  const roomCount = Math.max(1, activeRoomsCount);

  const allPrepText = [
    snap.prepScope || '',
    snap.scope || '',
    ...rooms.flatMap((r) => [r.n || '', ...(r.prep || [])]),
  ]
    .join('\n')
    .toLowerCase();

  const tapeRolls = Math.max(1, Math.ceil(roomCount / 2));
  const plasticRolls = Math.max(1, Math.ceil(roomCount / 3));
  const hasTrimOrCaulkScope = /caulk|trim|baseboard|casing|window|door|molding/i.test(allPrepText);
  const caulkTubes = hasTrimOrCaulkScope
    ? Math.max(2, Math.ceil(roomCount * 0.75))
    : Math.max(1, Math.ceil(roomCount / 2));

  items.push({
    name: `Painter's Tape (1.5" Blue / FrogTape)`,
    qty: `${tapeRolls} roll${tapeRolls === 1 ? '' : 's'}`,
    checked: customerSuppliedSupplies,
    customerSupplied: customerSuppliedSupplies,
    store: 'Menards',
    section: 'SUPPLIES',
    customerName: customer.name,
    jobTitle: jobLabel,
    details: supplyDetailNote || `Scaled for ${roomCount} room${roomCount === 1 ? '' : 's'} (1 roll / 2 rooms)`,
  });

  items.push({
    name: 'Plastic Sheeting Roll (Masking / Furniture)',
    qty: `${plasticRolls} roll${plasticRolls === 1 ? '' : 's'}`,
    checked: customerSuppliedSupplies,
    customerSupplied: customerSuppliedSupplies,
    store: 'Menards',
    section: 'SUPPLIES',
    customerName: customer.name,
    jobTitle: jobLabel,
    details: supplyDetailNote || `Scaled for ${roomCount} room${roomCount === 1 ? '' : 's'}`,
  });

  items.push({
    name: 'Paintable Acrylic Caulk',
    qty: `${caulkTubes} tube${caulkTubes === 1 ? '' : 's'}`,
    checked: customerSuppliedSupplies,
    customerSupplied: customerSuppliedSupplies,
    store: 'Menards',
    section: 'SUPPLIES',
    customerName: customer.name,
    jobTitle: jobLabel,
    details:
      supplyDetailNote ||
      (hasTrimOrCaulkScope
        ? `Trim/caulk scope (${roomCount} room${roomCount === 1 ? '' : 's'})`
        : `Standard prep (${roomCount} room${roomCount === 1 ? '' : 's'})`),
  });

  items.push({
    name: 'Nail Hole Filler / Lightweight Spackle',
    qty: '1 container',
    checked: customerSuppliedSupplies,
    customerSupplied: customerSuppliedSupplies,
    store: 'Menards',
    section: 'SUPPLIES',
    customerName: customer.name,
    jobTitle: jobLabel,
    details: supplyDetailNote || 'Standard surface patch prep',
  });

  if (/rosin paper/i.test(allPrepText)) {
    items.push({
      name: 'Rosin Paper Floor Protection Roll',
      qty: '1 roll',
      checked: customerSuppliedSupplies,
      customerSupplied: customerSuppliedSupplies,
      store: 'Menards',
      section: 'SUPPLIES',
      customerName: customer.name,
      jobTitle: jobLabel,
      details: supplyDetailNote,
    });
  }

  if (/degrease|spray nine/i.test(allPrepText)) {
    items.push({
      name: 'Spray Nine Cleaner & Shop Rags',
      qty: '1 bottle',
      checked: customerSuppliedSupplies,
      customerSupplied: customerSuppliedSupplies,
      store: 'Menards',
      section: 'SUPPLIES',
      customerName: customer.name,
      jobTitle: jobLabel,
      details: supplyDetailNote,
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
