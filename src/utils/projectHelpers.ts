import {
  Customer,
  JobProject,
  JobSurfaceType,
  ProjectDocumentSnapshot,
  RepairItem,
  RoomArea,
  SystemConstants,
} from '../types';

export const INTERIOR_DEFAULT_GAL_RATE = 70;
export const EXTERIOR_DEFAULT_GAL_RATE = 75;
export const DEFAULT_PAINT_PRICE_PER_GAL = INTERIOR_DEFAULT_GAL_RATE;

export function getDefaultPaintPricePerGal(
  jobType: JobSurfaceType = 'INTERIOR',
  constants?: Partial<SystemConstants> | null
): number {
  if (jobType === 'EXTERIOR') {
    const configured = Number(constants?.exteriorPaintRate);
    return Number.isFinite(configured) && configured > 0
      ? Math.round(configured * 100) / 100
      : EXTERIOR_DEFAULT_GAL_RATE;
  }
  const configured = Number(constants?.interiorPaintRate);
  return Number.isFinite(configured) && configured > 0
    ? Math.round(configured * 100) / 100
    : INTERIOR_DEFAULT_GAL_RATE;
}

/**
 * Resolves the effective $/gal paint rate for a project or snapshot.
 * Preserves an explicitly overridden custom manual rate, while ensuring estimates
 * in AUTO mode use the configured Interior ($70 default) or Exterior ($75 default) rate.
 */
export function resolveEffectivePaintPricePerGal(
  snap: Pick<ProjectDocumentSnapshot, 'jobType' | 'paintPricePerGal' | 'manualPaintPrice'>,
  constants?: Partial<SystemConstants> | null
): number {
  const jobType: JobSurfaceType = snap.jobType === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';
  if (
    snap.manualPaintPrice &&
    snap.paintPricePerGal !== undefined &&
    Number(snap.paintPricePerGal) > 0
  ) {
    return Math.round(Number(snap.paintPricePerGal) * 100) / 100;
  }
  if (constants) {
    return getDefaultPaintPricePerGal(jobType, constants);
  }
  if (snap.paintPricePerGal !== undefined && Number(snap.paintPricePerGal) > 0) {
    return Math.round(Number(snap.paintPricePerGal) * 100) / 100;
  }
  return getDefaultPaintPricePerGal(jobType);
}

export const ROOM_QUICK_PRESETS: readonly { label: string; title: string }[] = [
  { label: '+ Bedroom', title: 'Bedroom' },
  { label: '+ Bathroom', title: 'Bathroom' },
  { label: '+ Kitchen/Living', title: 'Kitchen / Living Room' },
  { label: '+ Trim & Doors', title: 'Trim & Doors' },
  { label: '+ Ceiling', title: 'Ceiling' },
  { label: '+ Exterior Siding', title: 'Exterior Siding' },
] as const;

export const EXTERIOR_ROOM_QUICK_PRESETS: readonly { label: string; title: string }[] = [
  { label: '+ Exterior Siding', title: 'Exterior Siding' },
  { label: '+ Fascia & Soffits', title: 'Fascia & Soffits' },
  { label: '+ Ext. Trim & Doors', title: 'Exterior Trim & Doors' },
  { label: '+ Deck / Porch', title: 'Deck / Porch' },
  { label: '+ Garage / Shed', title: 'Garage / Shed' },
  { label: '+ Foundation / Stucco', title: 'Foundation / Stucco' },
  { label: '+ Interior Room', title: 'Interior Room' },
] as const;

export function getRoomQuickPresetsForJobType(
  jobType: JobSurfaceType
): readonly { label: string; title: string }[] {
  return jobType === 'EXTERIOR' ? EXTERIOR_ROOM_QUICK_PRESETS : ROOM_QUICK_PRESETS;
}

export const ROOM_SQFT_PRESETS: readonly { label: string; sqft: number }[] = [
  { label: 'Small (100 sf)', sqft: 100 },
  { label: 'Medium (250 sf)', sqft: 250 },
  { label: 'Large (450 sf)', sqft: 450 },
  { label: 'Ceiling (150 sf)', sqft: 150 },
] as const;

export const PAINT_PRODUCT_OPTIONS = [
  'Sherwin-Williams Emerald',
  'Sherwin-Williams Duration',
  'Sherwin-Williams SuperPaint',
  'Sherwin-Williams Cashmere',
  'Sherwin-Williams ProClassic',
  'Sherwin-Williams ProMar 200',
  'Hallman Lindsay Earthcoat',
  'Hallman Lindsay PureHide',
  'Hallman Lindsay Weatherguard',
  'Benjamin Moore Regal Select',
  'Benjamin Moore Aura',
  'Zinsser B-I-N Primer',
  'Kilz 2 / Stain-Blocking Primer',
] as const;

export const PAINT_SHEEN_OPTIONS = [
  'Flat / Matte',
  'Eggshell',
  'Satin',
  'Semi-Gloss',
  'High-Gloss',
  'Primer / Sealer',
] as const;

export const SURFACE_REPAIR_PRESETS: readonly {
  label: string;
  desc: string;
  defaultHours: number;
  jobScope: 'BOTH' | JobSurfaceType;
}[] = [
  {
    label: 'Drywall Patching',
    desc: 'Drywall patching, taping, skim & sand smooth',
    defaultHours: 2,
    jobScope: 'INTERIOR',
  },
  {
    label: 'Scrape & Sand Exterior',
    desc: 'Scrape loose/peeling paint & feather-sand edges',
    defaultHours: 3,
    jobScope: 'EXTERIOR',
  },
  {
    label: 'Trim & Gap Caulking',
    desc: 'Caulk trim seams, nail holes & open gaps',
    defaultHours: 1.5,
    jobScope: 'BOTH',
  },
  {
    label: 'Stain / Spot Priming',
    desc: 'Spot-prime water stains & bare wood/drywall',
    defaultHours: 1.5,
    jobScope: 'BOTH',
  },
  {
    label: 'Pressure Wash Prep',
    desc: 'Exterior pressure wash & mildew removal',
    defaultHours: 2.5,
    jobScope: 'EXTERIOR',
  },
  {
    label: 'Wood Rot / Carpentry',
    desc: 'Rotted wood trim / sill repair & replacement',
    defaultHours: 3,
    jobScope: 'EXTERIOR',
  },
] as const;

export function cleanOptionalSpec(val?: string | null): string {
  if (val === null || val === undefined) return '';
  const trimmed = String(val).trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'undefined' || lower === 'null') return '';
  return trimmed;
}

export function computeRoomSqft(
  room: Pick<RoomArea, 'n' | 'sqft' | 'len' | 'wid' | 'hgt'>
): number {
  if (room.sqft !== undefined && Number(room.sqft) > 0) {
    return Math.round(Number(room.sqft));
  }

  const len = Number(room.len) || 0;
  const wid = Number(room.wid) || 0;
  const hgt = Number(room.hgt) || 0;

  if (len > 0 && wid > 0) {
    if (hgt > 0) {
      return Math.round(2 * (len + wid) * hgt);
    }
    return Math.round(len * wid);
  }

  const nameStr = (room.n || '').toLowerCase();
  const dim3 = nameStr.match(/(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)/);
  if (dim3) {
    const l = parseFloat(dim3[1]);
    const w = parseFloat(dim3[2]);
    const h = parseFloat(dim3[3]);
    if (l > 0 && w > 0 && h > 0) return Math.round(2 * (l + w) * h);
  }

  const dim2 = nameStr.match(/(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)/);
  if (dim2) {
    const l = parseFloat(dim2[1]);
    const w = parseFloat(dim2[2]);
    if (l > 0 && w > 0) return Math.round(l * w);
  }

  return 0;
}

/**
 * Calculates exact fractional gallons for a single room/surface.
 * Uses manual `room.og` override when > 0, otherwise exact `(sqft * coats) / spreadRate` (defaults to 2 coats, 350 sf/gal).
 */
export function computeRoomExactGallons(room: RoomArea, spreadRate = 350): number {
  const override = room.og !== undefined && room.og !== '' ? parseFloat(String(room.og)) : 0;
  if (Number.isFinite(override) && override > 0) {
    return override;
  }
  const sqft = computeRoomSqft(room);
  const coats = room.coats === 1 ? 1 : 2;
  if (sqft > 0) {
    return (sqft * coats) / (spreadRate || 350);
  }
  return 0;
}

/**
 * Formats fractional gallons cleanly (e.g., 2.00 -> "2", 2.50 -> "2.5", 1.142 -> "1.14").
 */
export function formatExactGallons(gals: number): string {
  if (!Number.isFinite(gals) || gals <= 0) return '0';
  const rounded = Math.round(gals * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

/**
 * Backwards-compatible alias returning exact fractional gallons per room so callers can sum
 * exact room quantities first and round up to whole gallons at the project / bucket level.
 */
export function computeRoomGallons(room: RoomArea, spreadRate = 350): number {
  return computeRoomExactGallons(room, spreadRate);
}

/**
 * Sums exact fractional gallons across all rooms/surfaces and ALWAYS rounds the project total
 * UP to the next whole integer via Math.ceil() so half-gallons are never billed.
 */
export function computeProjectPaintGallons(
  rooms: readonly RoomArea[],
  spreadRate = 350
): { exactTotal: number; roundedTotal: number } {
  const exactRaw = (rooms || []).reduce(
    (sum, r) => sum + computeRoomExactGallons(r, spreadRate),
    0
  );
  // Guard tiny floating-point artifacts (e.g. 2.0000000000000004 -> 2)
  const cleanExact = Math.round(exactRaw * 10000) / 10000;
  const roundedTotal = cleanExact > 0 ? Math.ceil(cleanExact) : 0;
  return {
    exactTotal: Math.round(cleanExact * 100) / 100,
    roundedTotal,
  };
}

export interface ParsedAddressParts {
  street: string;
  city: string;
  state: string;
  zip: string;
}

export function parseAddressParts(rawAddress?: string | null): ParsedAddressParts {
  const raw = (rawAddress || '').trim();
  if (!raw) return { street: '', city: '', state: 'WI', zip: '' };

  let zip = '';
  let state = 'WI';
  let remaining = raw;

  const zipMatch = remaining.match(/\b(\d{5})(?:-\d{4})?\b/);
  if (zipMatch) {
    zip = zipMatch[1];
    remaining = remaining.replace(zipMatch[0], '').trim();
  }

  const stateMatch = remaining.match(/(?:,\s*|\s+)(WI|Wisconsin|IL|MN|MI|IA)\s*$/i);
  if (stateMatch) {
    const st = stateMatch[1].toUpperCase();
    state = st === 'WISCONSIN' ? 'WI' : st;
    remaining = remaining.slice(0, stateMatch.index).trim().replace(/,+$/, '').trim();
  }

  const commaParts = remaining
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (commaParts.length >= 2) {
    return {
      street: commaParts.slice(0, -1).join(', '),
      city: commaParts[commaParts.length - 1],
      state,
      zip,
    };
  }

  return {
    street: commaParts[0] || '',
    city: '',
    state,
    zip,
  };
}

export function formatAddressParts(parts: ParsedAddressParts): string {
  const street = (parts.street || '').trim();
  const city = (parts.city || '').trim();
  const state = (parts.state || '').trim();
  const zip = (parts.zip || '').trim();

  const stateZip = [state && (city || zip || street) ? state : '', zip].filter(Boolean).join(' ');
  return [street, city, stateZip].filter(Boolean).join(', ');
}

export interface PrepChecklistOption {
  label: string;
  scopeText: string;
  jobScope: 'BOTH' | JobSurfaceType;
}

export interface PrepCategory {
  id: 'protection' | 'surface';
  label: string;
  icon: string;
  items: readonly PrepChecklistOption[];
}

export const PREP_CHECKLIST_CATEGORIES: readonly PrepCategory[] = [
  {
    id: 'protection',
    label: 'Protection & Masking',
    icon: '🛡️',
    items: [
      {
        label: 'Mask baseboards & pull plates',
        scopeText: '- Tape and mask all baseboards and remove all switch and outlet plates',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Mask windows & trim',
        scopeText: '- Mask and protect all windows, casings, and adjacent trim surfaces',
        jobScope: 'BOTH',
      },
      {
        label: 'Cover furniture & fixtures',
        scopeText: '- Cover all furniture, cabinetry, and fixtures with new plastic sheeting',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Lay canvas drop cloths',
        scopeText: '- Cover all floors and walkways with heavy-duty canvas drop cloths',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Lay rosin paper / floor protection',
        scopeText: '- Protect hard flooring and high-traffic paths with rosin paper and tape',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Cover landscaping & walkways',
        scopeText: '- Cover exterior landscaping, shrubs, decks, and walkways with drop cloths and plastic',
        jobScope: 'EXTERIOR',
      },
      {
        label: 'Mask lights, doors & brickwork',
        scopeText: '- Mask exterior light fixtures, entry doors, gutters, and masonry/brickwork',
        jobScope: 'EXTERIOR',
      },
    ],
  },
  {
    id: 'surface',
    label: 'Surface Prep',
    icon: '🔧',
    items: [
      {
        label: 'Fill nail holes & minor cracks',
        scopeText: '- Fill all nail holes and minor cracks with nail hole filler',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Patch nail holes & minor drywall',
        scopeText: '- Patch all nail holes, dings, and minor drywall imperfections, sand smooth, and spot-prime',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Full drywall patch process',
        scopeText:
          '- Drywall Patches: Cut/replace damaged drywall as needed, apply drywall tape to joints, apply two coats of drywall compound (sanding smooth between coats), and apply matching texture to blend with existing surface',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Sand & scuff surfaces',
        scopeText: '- Scuff-sand all glossy or previously painted surfaces to ensure proper paint adhesion',
        jobScope: 'BOTH',
      },
      {
        label: 'Scrape loose/peeling paint',
        scopeText: '- Scrape and feather-sand all loose or peeling paint areas necessary to ensure proper bonding',
        jobScope: 'BOTH',
      },
      {
        label: 'Caulk trim & gaps',
        scopeText: '- Caulk trim, gaps, and seams in all areas necessary for a smooth finish',
        jobScope: 'BOTH',
      },
      {
        label: 'Degrease / wash walls (Spray Nine)',
        scopeText: '- Clean and degrease soiled walls and high-touch surfaces (Spray Nine) prior to coating',
        jobScope: 'INTERIOR',
      },
      {
        label: 'Prime all areas necessary',
        scopeText: '- Prime all areas necessary with appropriate primer',
        jobScope: 'BOTH',
      },
      {
        label: 'Prime stains / bare spots',
        scopeText:
          '- Spot-prime all water stains, bare wood/drywall, and patched areas with appropriate bonding/stain-blocking primer',
        jobScope: 'BOTH',
      },
      {
        label: 'Pressure wash exterior',
        scopeText: '- Pressure wash exterior surfaces to remove dirt, chalking, and mildew in preparation for coating',
        jobScope: 'EXTERIOR',
      },
      {
        label: 'Scrape & prime bare wood/siding',
        scopeText: '- Scrape peeling siding/fascia and spot-prime all exposed bare wood prior to topcoating',
        jobScope: 'EXTERIOR',
      },
      {
        label: 'Mildew & chalking wash',
        scopeText: '- Treat and wash exterior mildew and chalky siding for clean topcoat adhesion',
        jobScope: 'EXTERIOR',
      },
    ],
  },
] as const;

export const ALL_PREP_CHECKLIST_OPTIONS: readonly PrepChecklistOption[] =
  PREP_CHECKLIST_CATEGORIES.flatMap((category) => category.items);

export function getPrepCategoriesForJobType(jobType: JobSurfaceType): PrepCategory[] {
  return PREP_CHECKLIST_CATEGORIES.map((category) => ({
    ...category,
    items: category.items.filter(
      (item) => item.jobScope === 'BOTH' || item.jobScope === jobType
    ),
  })).filter((category) => category.items.length > 0);
}

export function getSurfaceRepairPresetsForJobType(jobType: JobSurfaceType) {
  return SURFACE_REPAIR_PRESETS.filter(
    (preset) => preset.jobScope === 'BOTH' || preset.jobScope === jobType
  );
}

export type PipelineStage = 'ACTIVE' | 'SCHEDULED' | 'PENDING' | 'COMPLETED' | 'ARCHIVED';

export const PIPELINE_STAGE_META: Record<
  PipelineStage,
  {
    label: string;
    shortLabel: string;
    color: string;
    textColor: string;
    icon: string;
  }
> = {
  ACTIVE: {
    label: 'Active',
    shortLabel: 'Active',
    color: '#30d158',
    textColor: '#ffffff',
    icon: '🎨',
  },
  SCHEDULED: {
    label: 'Scheduled',
    shortLabel: 'Scheduled',
    color: '#0a84ff',
    textColor: '#ffffff',
    icon: '📅',
  },
  PENDING: {
    label: 'Pending',
    shortLabel: 'Pending',
    color: '#f1c40f',
    textColor: '#1a1207',
    icon: '⏳',
  },
  COMPLETED: {
    label: 'Complete / Paid',
    shortLabel: 'Complete / Paid',
    color: '#38bdf8',
    textColor: '#0c1926',
    icon: '✅',
  },
  ARCHIVED: {
    label: 'Archived / Not Paid',
    shortLabel: 'Archived / Not Paid',
    color: '#64748b',
    textColor: '#f8fafc',
    icon: '🗄️',
  },
};

export function isJobArchivedOrDeclined(rawStatus?: string | null): boolean {
  const upper = (rawStatus || '').trim().toUpperCase().replace(/\s+/g, ' ');
  return (
    upper === 'ARCHIVE' ||
    upper === 'ARCHIVED' ||
    upper === 'ARCHIVED / NOT PAID' ||
    upper === 'ARCHIVED/NOT PAID' ||
    upper === 'ARCHIVED / DID NOT CLOSE' ||
    upper === 'DID NOT CLOSE' ||
    upper === 'NOT PAID' ||
    upper === 'DECLINED'
  );
}

export function isJobCompletedOrPaid(rawStatus?: string | null): boolean {
  const upper = (rawStatus || '').trim().toUpperCase().replace(/\s+/g, ' ');
  return (
    upper === 'COMPLETE' ||
    upper === 'COMPLETED' ||
    upper === 'PAID' ||
    upper === 'COMPLETE / PAID' ||
    upper === 'COMPLETE/PAID' ||
    upper === 'COMPLETED / PAID' ||
    upper === 'COMPLETED/PAID'
  );
}

export function normalizePipelineStage(rawStatus?: string | null): PipelineStage {
  const upper = (rawStatus || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (upper === 'ACTIVE') return 'ACTIVE';
  if (upper === 'SCHEDULED') return 'SCHEDULED';
  if (isJobArchivedOrDeclined(upper)) return 'ARCHIVED';
  if (isJobCompletedOrPaid(upper) || upper === 'OTHER') {
    return 'COMPLETED';
  }
  return 'PENDING';
}

/**
 * Extracts the first valid scheduled date string across all known date field variants
 * (`schedDate`, `scheduledDate`, `startDate`, plus nested `estimate` / `finalBill` snapshots).
 */
export function extractRecordScheduledDate(rec: any): string {
  if (!rec || typeof rec !== 'object') return '';
  const candidates: unknown[] = [
    rec.schedDate,
    rec.scheduledDate,
    rec.startDate,
    rec.estimate?.schedDate,
    rec.estimate?.scheduledDate,
    rec.estimate?.startDate,
    rec.finalBill?.schedDate,
    rec.finalBill?.scheduledDate,
    rec.finalBill?.startDate,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim() && parseLocalDateMs(val) !== null) {
      return val.trim();
    }
  }
  return '';
}

/**
 * Resolves the effective scheduled date for a job, falling back to any
 * customer-level scheduled date fields if the job itself has none.
 */
export function resolveJobScheduledDate(job: JobProject, customer?: Customer): string {
  const fromJob = extractRecordScheduledDate(job);
  if (fromJob) return fromJob;
  if (customer) {
    return extractRecordScheduledDate(customer);
  }
  return '';
}

/**
 * Resolves the earliest valid scheduled date across ALL date fields on a customer
 * (`schedDate`, `scheduledDate`, `startDate`) AND any non-completed child
 * `jobs[]`, `projects[]`, or `estimates[]`.
 */
export function resolveEarliestCustomerScheduledDate(
  customer: Customer,
  opts?: { todayMs?: number; excludePast?: boolean }
): { schedDate: string; sortMs: number | null; job?: JobProject } {
  const candidates: Array<{ schedDate: string; sortMs: number; job?: JobProject }> = [];

  const pushCandidate = (raw: string, job?: JobProject) => {
    if (!raw) return;
    const ms = parseLocalDateMs(raw);
    if (ms === null) return;
    if (opts?.excludePast && typeof opts.todayMs === 'number' && ms < opts.todayMs) {
      return;
    }
    candidates.push({ schedDate: raw, sortMs: ms, job });
  };

  // 1. Inspect every active/open child in customer.jobs[]
  (customer.jobs || []).forEach((j) => {
    if (isJobCompletedOrPaid(j.status) || isJobArchivedOrDeclined(j.status)) return;
    const jobDate = extractRecordScheduledDate(j);
    if (jobDate) pushCandidate(jobDate, j);
  });

  // 2. Inspect any legacy child projects[] or estimates[] arrays if present
  const legacyCust = customer as any;
  if (Array.isArray(legacyCust.projects)) {
    legacyCust.projects.forEach((p: any) => {
      if (p && !isJobCompletedOrPaid(p.status) && !isJobArchivedOrDeclined(p.status)) {
        const d = extractRecordScheduledDate(p);
        if (d) pushCandidate(d);
      }
    });
  }
  if (Array.isArray(legacyCust.estimates)) {
    legacyCust.estimates.forEach((est: any) => {
      if (est && !isJobCompletedOrPaid(est.status) && !isJobArchivedOrDeclined(est.status)) {
        const d = extractRecordScheduledDate(est);
        if (d) pushCandidate(d);
      }
    });
  }

  // 3. Inspect top-level customer date fields (`schedDate`, `scheduledDate`, `startDate`)
  const custLevelDate = extractRecordScheduledDate(customer);
  if (custLevelDate) {
    pushCandidate(custLevelDate);
  }

  if (candidates.length === 0) {
    return { schedDate: '', sortMs: null };
  }

  candidates.sort((a, b) => a.sortMs - b.sortMs);
  return candidates[0];
}

/**
 * Keeps scheduled dates synchronized across both the customer object
 * (`customer.schedDate` / `customer.scheduledDate`) and child `jobs[]`
 * (`job.schedDate` / `job.scheduledDate`) whenever saved or edited.
 */
export function syncCustomerScheduledDates(
  customer: Customer,
  opts?: { jobsAuthoritative?: boolean }
): Customer {
  const custLevelDate = opts?.jobsAuthoritative ? '' : extractRecordScheduledDate(customer);

  const syncedJobs = (customer.jobs || []).map((j) => {
    const jobDate = extractRecordScheduledDate(j);
    if (jobDate) {
      return {
        ...j,
        schedDate: jobDate,
        scheduledDate: jobDate,
      };
    }
    // If a non-completed/non-archived job is marked SCHEDULED with no date, inherit customer-level scheduled date if available
    if (
      !isJobCompletedOrPaid(j.status) &&
      !isJobArchivedOrDeclined(j.status) &&
      normalizePipelineStage(j.status) === 'SCHEDULED' &&
      custLevelDate
    ) {
      return {
        ...j,
        schedDate: custLevelDate,
        scheduledDate: custLevelDate,
      };
    }
    return {
      ...j,
      schedDate: '',
      scheduledDate: undefined,
      startDate: undefined,
    };
  });

  // Compute earliest valid scheduled date across open jobs (or retain customer-level date if no jobs have one)
  const datedJobDates: Array<{ date: string; ms: number }> = [];
  syncedJobs.forEach((j) => {
    if (isJobCompletedOrPaid(j.status) || isJobArchivedOrDeclined(j.status)) return;
    const d = extractRecordScheduledDate(j);
    const ms = parseLocalDateMs(d);
    if (d && ms !== null) datedJobDates.push({ date: d, ms });
  });
  datedJobDates.sort((a, b) => a.ms - b.ms);

  const earliestJobDate = datedJobDates[0]?.date || '';
  const effectiveCustomerDate = earliestJobDate || custLevelDate || '';

  return {
    ...customer,
    jobs: syncedJobs,
    ...(effectiveCustomerDate
      ? { schedDate: effectiveCustomerDate, scheduledDate: effectiveCustomerDate }
      : { schedDate: undefined, scheduledDate: undefined, startDate: undefined }),
  };
}

export function isJobScheduled(job: JobProject, customer?: Customer): boolean {
  if (isJobCompletedOrPaid(job.status) || isJobArchivedOrDeclined(job.status)) return false;
  const stage = normalizePipelineStage(job.status);
  if (stage === 'COMPLETED' || stage === 'ARCHIVED') return false;
  if (stage === 'SCHEDULED') return true;
  if (stage === 'ACTIVE' && Boolean(resolveJobScheduledDate(job, customer))) return true;
  return false;
}

/**
 * Strictly determines whether a job should appear in the Scheduled Jobs Quick List
 * and Google Calendar scheduled sync (never includes Complete/Paid or Archived/Not Paid).
 */
export function isJobEligibleForScheduledList(customer: Customer, job: JobProject): boolean {
  if (isJobCompletedOrPaid(job.status) || isJobArchivedOrDeclined(job.status)) return false;
  if (
    customer.statusOverride &&
    customer.statusOverride !== 'AUTO' &&
    (isJobCompletedOrPaid(customer.statusOverride) || isJobArchivedOrDeclined(customer.statusOverride))
  ) {
    return false;
  }
  const jobStage = normalizePipelineStage(job.status);
  if (jobStage === 'COMPLETED' || jobStage === 'ARCHIVED') return false;
  const resolvedDate = extractRecordScheduledDate(job);
  if (jobStage === 'SCHEDULED') return true;
  if (jobStage === 'ACTIVE' && Boolean(resolvedDate)) return true;
  // Also include a dated non-completed job when the customer folder itself is set to SCHEDULED
  if (
    customer.statusOverride &&
    normalizePipelineStage(customer.statusOverride) === 'SCHEDULED' &&
    Boolean(resolvedDate)
  ) {
    return true;
  }
  return false;
}

export function getCustomerPipelineStage(customer: Customer): PipelineStage {
  if (customer.statusOverride && customer.statusOverride !== 'AUTO') {
    return normalizePipelineStage(customer.statusOverride);
  }

  const jobs = customer.jobs || [];
  if (jobs.length === 0) {
    return 'PENDING';
  }

  if (jobs.some((j) => normalizePipelineStage(j.status) === 'ACTIVE')) {
    return 'ACTIVE';
  }

  if (jobs.some((j) => isJobScheduled(j, customer))) {
    return 'SCHEDULED';
  }

  if (jobs.some((j) => normalizePipelineStage(j.status) === 'PENDING')) {
    return 'PENDING';
  }

  if (jobs.some((j) => normalizePipelineStage(j.status) === 'COMPLETED')) {
    return 'COMPLETED';
  }

  return 'ARCHIVED';
}

export interface CustomerFolderAutoSyncAction {
  previousStage: PipelineStage;
  nextStage: PipelineStage;
  /** Value to restore on customer.statusOverride if user clicks Undo */
  undoStatusOverride: string;
  toastMessage: string;
}

export interface CustomerFolderSyncResult {
  customer: Customer;
  autoSyncAction: CustomerFolderAutoSyncAction | null;
}

/**
 * Automatically synchronizes a parent Customer Folder's status (`statusOverride`) whenever
 * an individual child job's status changes or a new job is added, while preserving manual
 * folder-level status overrides when the user directly changes the folder dropdown.
 */
export function syncCustomerFolderStatusFromJobs(
  prevCustomer: Customer | undefined,
  nextCustomer: Customer
): CustomerFolderSyncResult {
  if (!prevCustomer) {
    return { customer: nextCustomer, autoSyncAction: null };
  }

  const normalizeOverrideKey = (raw?: string | null): string => {
    const trimmed = (raw || '').trim().toUpperCase();
    if (!trimmed || trimmed === 'AUTO') return 'AUTO';
    return normalizePipelineStage(trimmed);
  };

  const prevOverride = normalizeOverrideKey(prevCustomer.statusOverride);
  const nextOverride = normalizeOverrideKey(nextCustomer.statusOverride);

  // Respect explicit manual changes to the parent folder's status dropdown
  if (prevOverride !== nextOverride) {
    return { customer: nextCustomer, autoSyncAction: null };
  }

  const prevJobs = prevCustomer.jobs || [];
  const nextJobs = nextCustomer.jobs || [];
  const prevJobStageById = new Map<number, PipelineStage>();
  prevJobs.forEach((j) => {
    prevJobStageById.set(j.id, normalizePipelineStage(j.status));
  });

  const addedJobs: JobProject[] = [];
  const statusChangedJobs: Array<{
    job: JobProject;
    prevStage?: PipelineStage;
    nextStage: PipelineStage;
  }> = [];

  nextJobs.forEach((j) => {
    const nextStage = normalizePipelineStage(j.status);
    if (!prevJobStageById.has(j.id)) {
      addedJobs.push(j);
      statusChangedJobs.push({ job: j, nextStage });
    } else {
      const prevStage = prevJobStageById.get(j.id)!;
      if (prevStage !== nextStage) {
        statusChangedJobs.push({ job: j, prevStage, nextStage });
      }
    }
  });

  const removedJobsCount = prevJobs.filter(
    (pj) => !nextJobs.some((nj) => nj.id === pj.id)
  ).length;

  if (statusChangedJobs.length === 0 && addedJobs.length === 0 && removedJobsCount === 0) {
    return { customer: nextCustomer, autoSyncAction: null };
  }

  const prevEffectiveStage = getCustomerPipelineStage(prevCustomer);
  const nextStages = nextJobs.map((j) => normalizePipelineStage(j.status));
  const hasActive = nextStages.includes('ACTIVE');
  const hasCompleted = nextStages.includes('COMPLETED');

  const openJobs = nextJobs.filter((j) => {
    const stage = normalizePipelineStage(j.status);
    return stage !== 'COMPLETED' && stage !== 'ARCHIVED';
  });
  const allOpenAreScheduled =
    openJobs.length > 0 &&
    openJobs.every(
      (j) => normalizePipelineStage(j.status) === 'SCHEDULED' || isJobScheduled(j, nextCustomer)
    );
  const allClosedWithComplete =
    nextJobs.length > 0 &&
    hasCompleted &&
    nextJobs.every((j) => {
      const stage = normalizePipelineStage(j.status);
      return stage === 'COMPLETED' || stage === 'ARCHIVED';
    });

  const customerLabel = (nextCustomer.name || 'Customer').trim() || 'Customer';
  let targetStage: PipelineStage | null = null;
  let toastMessage = '';

  if (allClosedWithComplete && prevEffectiveStage !== 'COMPLETED') {
    targetStage = 'COMPLETED';
    toastMessage = `All jobs complete — moved ${customerLabel} to Completed`;
  } else if (openJobs.length > 0) {
    const markedActive = statusChangedJobs.some((c) => c.nextStage === 'ACTIVE');
    const markedScheduled = statusChangedJobs.some((c) => c.nextStage === 'SCHEDULED');
    const reopenedFromClosed = statusChangedJobs.some(
      (c) =>
        c.nextStage === 'PENDING' &&
        (c.prevStage === 'COMPLETED' || c.prevStage === 'ARCHIVED')
    );
    const jobAdded = addedJobs.length > 0;

    if (markedActive) {
      if (prevEffectiveStage !== 'ACTIVE') {
        targetStage = 'ACTIVE';
        toastMessage = `Moved ${customerLabel} to Active`;
      }
    } else if (markedScheduled) {
      const desired: PipelineStage = hasActive ? 'ACTIVE' : 'SCHEDULED';
      if (prevEffectiveStage !== desired) {
        targetStage = desired;
        toastMessage = `Moved ${customerLabel} to ${desired === 'ACTIVE' ? 'Active' : 'Scheduled'}`;
      }
    } else if (
      (jobAdded || reopenedFromClosed) &&
      (prevEffectiveStage === 'COMPLETED' || prevEffectiveStage === 'ARCHIVED')
    ) {
      const desired: PipelineStage = hasActive
        ? 'ACTIVE'
        : allOpenAreScheduled
        ? 'SCHEDULED'
        : 'ACTIVE';
      targetStage = desired;
      toastMessage = `Moved ${customerLabel} to ${desired === 'ACTIVE' ? 'Active' : 'Scheduled'}`;
    }
  }

  if (!targetStage) {
    return { customer: nextCustomer, autoSyncAction: null };
  }

  // Ensure Undo genuinely restores the previous visible folder stage even if statusOverride was AUTO
  const undoStatusOverride = prevOverride !== 'AUTO' ? prevOverride : prevEffectiveStage;

  return {
    customer: {
      ...nextCustomer,
      statusOverride: targetStage,
      lastActive: Date.now(),
    },
    autoSyncAction: {
      previousStage: prevEffectiveStage,
      nextStage: targetStage,
      undoStatusOverride,
      toastMessage,
    },
  };
}

export type JobSummaryBadgeTone = 'active' | 'scheduled' | 'pending' | 'completed' | 'archived' | 'muted';

export interface CustomerJobSummaryBadge {
  text: string;
  tone: JobSummaryBadgeTone;
  totalJobs: number;
}

/**
 * Formats a compact job-count summary badge for Customer Folder cards
 * (e.g., "1/1 Complete", "1 Active, 1 Complete", "2 Scheduled", "0 Jobs").
 */
export function getCustomerJobSummaryBadge(customer: Customer): CustomerJobSummaryBadge {
  const jobs = customer.jobs || [];
  const totalJobs = jobs.length;
  if (totalJobs === 0) {
    return { text: '0 Jobs', tone: 'muted', totalJobs: 0 };
  }

  let active = 0;
  let scheduled = 0;
  let pending = 0;
  let complete = 0;
  let archived = 0;

  jobs.forEach((j) => {
    const stage = normalizePipelineStage(j.status);
    if (stage === 'ACTIVE') active += 1;
    else if (stage === 'SCHEDULED') scheduled += 1;
    else if (stage === 'COMPLETED') complete += 1;
    else if (stage === 'ARCHIVED') archived += 1;
    else pending += 1;
  });

  if (complete === totalJobs) {
    return { text: `${complete}/${totalJobs} Complete`, tone: 'completed', totalJobs };
  }

  if (archived === totalJobs) {
    return { text: `${archived}/${totalJobs} Archived`, tone: 'archived', totalJobs };
  }

  const parts: string[] = [];
  if (active > 0) parts.push(`${active} Active`);
  if (scheduled > 0) parts.push(`${scheduled} Scheduled`);
  if (pending > 0) parts.push(`${pending} Pending`);
  if (complete > 0) parts.push(`${complete} Complete`);
  if (archived > 0) parts.push(`${archived} Archived`);

  let tone: JobSummaryBadgeTone = 'muted';
  if (active > 0) tone = 'active';
  else if (scheduled > 0) tone = 'scheduled';
  else if (pending > 0) tone = 'pending';
  else if (complete > 0) tone = 'completed';
  else if (archived > 0) tone = 'archived';

  return {
    text: parts.join(', '),
    tone,
    totalJobs,
  };
}

/**
 * Safely parses a YYYY-MM-DD date string into local midnight timestamp (avoids UTC shift bugs).
 */
export function parseLocalDateMs(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!Number.isNaN(year) && !Number.isNaN(month) && !Number.isNaN(day)) {
      return new Date(year, month - 1, day).getTime();
    }
  }
  const fallback = Date.parse(trimmed);
  return Number.isNaN(fallback) ? null : fallback;
}

/**
 * Formats YYYY-MM-DD as a clear human-readable date such as "Thu, Apr 1, 2027".
 */
export function formatScheduledDate(dateStr?: string | null): string {
  const ms = parseLocalDateMs(dateStr);
  if (ms === null) return 'Date TBD';
  const d = new Date(ms);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

/**
 * Returns today's date in local YYYY-MM-DD format.
 */
export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Normalizes a saved document date (YYYY-MM-DD, M/D/YYYY, MM/DD/YYYY, or ISO timestamp)
 * into a local YYYY-MM-DD string suitable for `<input type="date">` without UTC shift bugs.
 * Returns empty string when empty or unparseable.
 */
export function normalizeDocumentDateIso(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const isoDateOnly = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnly) {
    const year = Number(isoDateOnly[1]);
    const month = Number(isoDateOnly[2]);
    const day = Number(isoDateOnly[3]);
    const probe = new Date(year, month - 1, day);
    if (
      probe.getFullYear() === year &&
      probe.getMonth() === month - 1 &&
      probe.getDate() === day
    ) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return '';
  }

  const usDateOnly = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usDateOnly) {
    const month = Number(usDateOnly[1]);
    const day = Number(usDateOnly[2]);
    const year = Number(usDateOnly[3]);
    const probe = new Date(year, month - 1, day);
    if (
      probe.getFullYear() === year &&
      probe.getMonth() === month - 1 &&
      probe.getDate() === day
    ) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return '';
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return '';
}

/**
 * Formats a document date cleanly as zero-padded MM/DD/YYYY (e.g., "04/05/2026")
 * for customer-facing Estimate and Final Bill PDF headers.
 */
export function formatDocumentDateMmDdYyyy(
  raw?: string | null,
  fallbackToToday = true
): string {
  const iso = normalizeDocumentDateIso(raw) || (fallbackToToday ? getLocalTodayIso() : '');
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
}

function normalizePrepLine(line: string): string {
  return line
    .replace(/^[-•*]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getOptionMatchTargets(option: PrepChecklistOption | string): Set<string> {
  if (typeof option === 'string') {
    const matched = ALL_PREP_CHECKLIST_OPTIONS.find(
      (opt) =>
        normalizePrepLine(opt.label) === normalizePrepLine(option) ||
        normalizePrepLine(opt.scopeText) === normalizePrepLine(option)
    );
    if (matched) {
      return new Set([normalizePrepLine(matched.scopeText), normalizePrepLine(matched.label)]);
    }
    return new Set([normalizePrepLine(option)]);
  }
  return new Set([normalizePrepLine(option.scopeText), normalizePrepLine(option.label)]);
}

/**
 * Checks if a checklist option's descriptive estimate line (or legacy short label)
 * is currently present in a multiline prepScope string.
 */
export function isPrepLineChecked(prepScope: string, option: PrepChecklistOption | string): boolean {
  const targets = getOptionMatchTargets(option);
  return prepScope
    .split('\n')
    .some((line) => targets.has(normalizePrepLine(line)));
}

/**
 * Cleanly toggles a checklist option's descriptive scope line inside a multiline prepScope string
 * without corrupting any custom manual notes.
 */
export function togglePrepScopeLine(
  prepScope: string,
  option: PrepChecklistOption | string
): string {
  const targets = getOptionMatchTargets(option);
  const scopeTextToInsert =
    typeof option === 'string'
      ? ALL_PREP_CHECKLIST_OPTIONS.find(
          (opt) => normalizePrepLine(opt.label) === normalizePrepLine(option)
        )?.scopeText || (option.trim().startsWith('-') ? option.trim() : `- ${option.trim()}`)
      : option.scopeText;

  const lines = prepScope.split('\n').map((l) => l.trimEnd());
  const exists = lines.some((line) => targets.has(normalizePrepLine(line)));

  if (exists) {
    return lines
      .filter((line) => !targets.has(normalizePrepLine(line)))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const trimmed = prepScope.trim();
  return trimmed ? `${trimmed}\n${scopeTextToInsert}` : scopeTextToInsert;
}

/**
 * Returns true if at least one quick-tap checklist option is present in prepScope.
 */
export function hasAnyCheckedPrepLine(prepScope: string): boolean {
  return ALL_PREP_CHECKLIST_OPTIONS.some((opt) => isPrepLineChecked(prepScope, opt));
}

/**
 * Removes all quick-tap checklist lines from prepScope while preserving any
 * custom text typed manually by the contractor.
 */
export function clearChecklistPrepLines(prepScope: string): string {
  const allTargets = new Set<string>();
  ALL_PREP_CHECKLIST_OPTIONS.forEach((opt) => {
    allTargets.add(normalizePrepLine(opt.scopeText));
    allTargets.add(normalizePrepLine(opt.label));
  });

  return prepScope
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((line) => !allTargets.has(normalizePrepLine(line)))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Resolves a stored room-level prep label to its full client-ready description (without leading dash)
 * for professional PDF output, falling back to the raw string for custom items.
 */
export function resolvePrepOptionScopeText(labelOrText: string): string {
  const norm = normalizePrepLine(labelOrText);
  if (norm === 'mask/tape baseboards') {
    return 'Tape and mask all baseboards and remove all switch and outlet plates';
  }
  const matched = ALL_PREP_CHECKLIST_OPTIONS.find(
    (opt) => normalizePrepLine(opt.label) === norm || normalizePrepLine(opt.scopeText) === norm
  );
  if (matched) {
    return matched.scopeText.replace(/^[-•*]\s*/, '').trim();
  }
  return labelOrText.replace(/^[-•*]\s*/, '').trim();
}

export function createBlankRoomArea(): RoomArea {
  return {
    n: '',
    r: 0,
    sqft: undefined,
    coats: 2,
    len: undefined,
    wid: undefined,
    hgt: undefined,
    manualPrice: false,
    og: '',
    sp: true,
    prod: '',
    color: '',
    sheen: '',
    prep: [],
  };
}

export function deepCloneRoomArea(r: RoomArea): RoomArea {
  return {
    ...r,
    coats: r.coats === 1 ? 1 : 2,
    prod: cleanOptionalSpec(r.prod),
    sheen: cleanOptionalSpec(r.sheen),
    color: cleanOptionalSpec(r.color),
    prep: Array.isArray(r.prep) ? [...r.prep] : [],
  };
}

export function deepCloneDocumentSnapshot(
  snap: ProjectDocumentSnapshot,
  constants?: Partial<SystemConstants> | null
): ProjectDocumentSnapshot {
  const jobType: JobSurfaceType = snap.jobType === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';
  const effectiveGalRate = resolveEffectivePaintPricePerGal(
    {
      jobType,
      paintPricePerGal: snap.paintPricePerGal,
      manualPaintPrice: snap.manualPaintPrice,
    },
    constants
  );
  const effectiveRepairRate = Number(snap.repairRate) || 75;
  return {
    jobType,
    showLaborTotal: snap.showLaborTotal ?? true,
    showOverallTotal: snap.showOverallTotal ?? false,
    matsIncluded: snap.matsIncluded ?? false,
    customerSuppliedPaint: Boolean(snap.customerSuppliedPaint),
    customerSuppliedSupplies: Boolean(snap.customerSuppliedSupplies),
    internalNotes: snap.internalNotes || '',
    paintRate: snap.paintRate || '1.00',
    paintPricePerGal: effectiveGalRate,
    manualPaintPrice: Boolean(snap.manualPaintPrice),
    manualCoatingsOverride: Boolean(snap.manualCoatingsOverride),
    repairRate: effectiveRepairRate,
    disc: Number(snap.disc) || 0,
    discType: snap.discType || 'PCT',
    discLabel: snap.discLabel || '',
    taxRate: Number(snap.taxRate) || 0,
    paymentTerms: snap.paymentTerms || '',
    matVal: Number(snap.matVal) || 0,
    sunVal: Number(snap.sunVal) || 0,
    depo: Number(snap.depo) || 0,
    payments: Array.isArray(snap.payments) ? snap.payments.map((p) => ({ ...p })) : [],
    prepScope: snap.prepScope || '',
    scope: snap.scope || '',
    rooms: Array.isArray(snap.rooms) ? snap.rooms.map(deepCloneRoomArea) : [],
    repairs: Array.isArray(snap.repairs)
      ? snap.repairs.map((rep) => normalizeRepairItem(rep, effectiveRepairRate))
      : [],
    documentDate: normalizeDocumentDateIso(snap.documentDate) || undefined,
    updatedAt: snap.updatedAt,
  };
}

export function createBlankDocumentSnapshot(
  defaultRepairRate = 75,
  jobType: JobSurfaceType = 'INTERIOR',
  constants?: Partial<SystemConstants> | null
): ProjectDocumentSnapshot {
  return {
    jobType,
    showLaborTotal: true,
    showOverallTotal: false,
    matsIncluded: false,
    customerSuppliedPaint: false,
    customerSuppliedSupplies: false,
    internalNotes: '',
    paintRate: '1.00',
    paintPricePerGal: getDefaultPaintPricePerGal(jobType, constants),
    manualPaintPrice: false,
    manualCoatingsOverride: false,
    repairRate: defaultRepairRate || 75,
    disc: 0,
    discType: 'PCT',
    discLabel: '',
    taxRate: 0,
    paymentTerms: '',
    matVal: 0,
    sunVal: 0,
    depo: 0,
    payments: [],
    prepScope: '',
    scope: '',
    rooms: [],
    repairs: [],
    documentDate: getLocalTodayIso(),
  };
}

/**
 * Extracts a project's Estimate snapshot. For legacy saved projects that do not yet
 * have an explicit `estimate` property, seamlessly maps their existing top-level fields.
 */
export function getEstimateSnapshot(
  job: JobProject,
  constants?: Partial<SystemConstants> | null
): ProjectDocumentSnapshot {
  const resolvedEstimateDate =
    normalizeDocumentDateIso(job.estimate?.documentDate) ||
    normalizeDocumentDateIso(job.estimateDate) ||
    normalizeDocumentDateIso(job.date) ||
    getLocalTodayIso();

  if (job.estimate) {
    return deepCloneDocumentSnapshot(
      {
        ...job.estimate,
        jobType: job.estimate.jobType || job.jobType || 'INTERIOR',
        documentDate: resolvedEstimateDate,
      },
      constants
    );
  }
  const jobType: JobSurfaceType = job.jobType === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';
  return deepCloneDocumentSnapshot(
    {
      jobType,
      showLaborTotal: job.showLaborTotal ?? true,
      showOverallTotal: job.showOverallTotal ?? false,
      matsIncluded: job.matsIncluded ?? false,
      customerSuppliedPaint: Boolean(job.customerSuppliedPaint),
      customerSuppliedSupplies: Boolean(job.customerSuppliedSupplies),
      internalNotes: job.internalNotes || '',
      paintRate: job.paintRate || '1.00',
      paintPricePerGal: resolveEffectivePaintPricePerGal(
        {
          jobType,
          paintPricePerGal: job.paintPricePerGal,
          manualPaintPrice: job.manualPaintPrice,
        },
        constants
      ),
      manualPaintPrice: Boolean(job.manualPaintPrice),
      manualCoatingsOverride: Boolean(job.manualCoatingsOverride),
      repairRate: Number(job.repairRate) || 75,
      disc: Number(job.disc) || 0,
      discType: job.discType || 'PCT',
      discLabel: job.discLabel || '',
      taxRate: Number(job.taxRate) || 0,
      paymentTerms: job.paymentTerms || '',
      matVal: Number(job.matVal) || 0,
      sunVal: Number(job.sunVal) || 0,
      depo: Number(job.depo) || 0,
      payments: Array.isArray(job.payments) ? job.payments : [],
      prepScope: job.prepScope || '',
      scope: job.scope || '',
      rooms: Array.isArray(job.rooms) ? job.rooms : [],
      repairs: Array.isArray(job.repairs) ? job.repairs : [],
      documentDate: resolvedEstimateDate,
    },
    constants
  );
}

/**
 * Returns a deep clone of `job.finalBill` if created, or `null` otherwise.
 */
export function getFinalBillSnapshot(
  job: JobProject,
  constants?: Partial<SystemConstants> | null
): ProjectDocumentSnapshot | null {
  if (!job.finalBill) return null;
  const resolvedBillDate =
    normalizeDocumentDateIso(job.finalBill.documentDate) ||
    normalizeDocumentDateIso(job.finalBillDate) ||
    normalizeDocumentDateIso(job.date) ||
    getLocalTodayIso();
  return deepCloneDocumentSnapshot(
    {
      ...job.finalBill,
      documentDate: resolvedBillDate,
    },
    constants
  );
}

export function hasFinalBill(job: JobProject): boolean {
  return Boolean(job.finalBill);
}

/**
 * Produces a deterministic fingerprint of all document fields (excluding `updatedAt` and `documentDate`)
 * so real-time Estimate -> Final Bill sync only fires when scope/pricing fields change
 * while keeping Estimate Date and Final Bill Date completely independent.
 */
export function getDocumentSnapshotSyncFingerprint(snap: ProjectDocumentSnapshot): string {
  const { updatedAt: _ignoreUpdatedAt, documentDate: _ignoreDocumentDate, ...comparable } = snap;
  return JSON.stringify(comparable);
}

/**
 * One-way sync: projects all rooms, prep, scope, repairs, paint rates, gallons/coatings,
 * sundries, discounts, tax, terms, and flags from the Estimate snapshot into the Final Bill
 * snapshot, while strictly preserving any payments/deposits and independent Final Bill Date
 * already recorded on the Final Bill (or defaulting a newly created Final Bill to today's date).
 */
export function syncEstimateIntoFinalBill(
  estimateSnap: ProjectDocumentSnapshot,
  existingFinalBill?: ProjectDocumentSnapshot | null,
  constants?: Partial<SystemConstants> | null
): ProjectDocumentSnapshot {
  const synced = deepCloneDocumentSnapshot(estimateSnap, constants);
  const existingPayments = Array.isArray(existingFinalBill?.payments)
    ? existingFinalBill.payments.map((p) => ({ ...p }))
    : [];
  const existingDepo = Number(existingFinalBill?.depo) || 0;
  const preservedBillDate = normalizeDocumentDateIso(existingFinalBill?.documentDate);

  if (existingPayments.length > 0) {
    synced.payments = existingPayments;
  }
  if (existingDepo > 0) {
    synced.depo = existingDepo;
  }
  synced.documentDate = preservedBillDate || getLocalTodayIso();
  synced.updatedAt = new Date().toISOString();
  return synced;
}

/**
 * Normalizes a legacy project record so `estimate` is explicitly populated
 * and `finalBill` defaults to `null` if undefined.
 */
export function normalizeLegacyJob(job: JobProject): JobProject {
  const estimate = getEstimateSnapshot(job);
  const finalBill = getFinalBillSnapshot(job);
  return {
    ...job,
    estimateDate: estimate.documentDate,
    ...(finalBill?.documentDate ? { finalBillDate: finalBill.documentDate } : {}),
    estimate,
    finalBill,
  };
}

/**
 * Detects legacy back-calculated decimal hours (e.g., 1.33, 13.83, or > 2 decimal places)
 * that are not clean quarter-hour increments (0.25, 0.5, 0.75, or whole numbers).
 */
export function isLegacyBackCalculatedHours(hours: unknown): boolean {
  const h = parseFloat(String(hours));
  if (!Number.isFinite(h) || h <= 0) return false;
  const scaledQuarter = h * 4;
  return Math.abs(scaledQuarter - Math.round(scaledQuarter)) > 0.001;
}

/**
 * Returns true when a repair item should be treated as Flat-Priced:
 * - Explicitly flagged `isFlatPrice: true` or legacy `manualCost: true`, OR
 * - Legacy saved item (no explicit `isFlatPrice: false`) whose hours are non-quarter-hour
 *   back-calculated decimals such as `1.33` or `13.83`.
 */
export function isRepairFlatPriced(rep: RepairItem): boolean {
  if (rep.isFlatPrice === true || rep.manualCost === true) return true;
  if (rep.isFlatPrice === false) return false;
  return isLegacyBackCalculatedHours(rep.h);
}

/**
 * Normalizes a repair item loaded from storage/Firebase so legacy flat or back-calculated
 * repairs cleanly carry `isFlatPrice: true`, their exact rounded `cost`, and `h: 0`.
 */
export function normalizeRepairItem(rep: RepairItem, repairRate: number): RepairItem {
  const cloned: RepairItem = { ...rep };
  if (isRepairFlatPriced(cloned)) {
    const resolvedCost = computeRepairLineTotal(cloned, repairRate);
    return {
      ...cloned,
      cost: resolvedCost,
      isFlatPrice: true,
      manualCost: true,
      h: 0,
    };
  }
  return cloned;
}

export function computeRepairLineAutoTotal(rep: RepairItem, repairRate: number): number {
  const hours = Math.max(0, parseFloat(String(rep.h)) || 0);
  const rate = Math.max(0, Number(repairRate) || 0);
  const mats = Math.max(0, parseFloat(String(rep.m)) || 0);
  return Math.round(hours * rate + mats);
}

export function computeRepairLineTotal(rep: RepairItem, repairRate: number): number {
  if (
    isRepairFlatPriced(rep) &&
    rep.cost !== undefined &&
    rep.cost !== null &&
    Number.isFinite(Number(rep.cost))
  ) {
    return Math.max(0, Math.round(Number(rep.cost)));
  }
  return computeRepairLineAutoTotal(rep, repairRate);
}

export interface RepairsBreakdown {
  totalHours: number;
  hourlyOnlyHours: number;
  hourlyItemCount: number;
  flatItemCount: number;
  hourlyMaterialsTotal: number;
  laborOnlyTotal: number;
  materialsTotal: number;
  totalCost: number;
  hasManualOverride: boolean;
  isAllFlat: boolean;
}

export function computeRepairsBreakdown(
  repairs: RepairItem[] | undefined | null,
  repairRate: number
): RepairsBreakdown {
  let hourlyOnlyHours = 0;
  let hourlyItemCount = 0;
  let flatItemCount = 0;
  let hourlyMaterialsTotal = 0;
  let laborOnlyTotal = 0;
  let materialsTotal = 0;
  let totalCost = 0;
  let hasManualOverride = false;
  const rate = Math.max(0, Number(repairRate) || 0);
  const list = repairs || [];

  list.forEach((rep) => {
    const hours = Math.max(0, parseFloat(String(rep.h)) || 0);
    const mats = Math.max(0, parseFloat(String(rep.m)) || 0);
    const isFlat = isRepairFlatPriced(rep);
    materialsTotal += mats;
    if (isFlat) {
      hasManualOverride = true;
      flatItemCount += 1;
    } else {
      hourlyItemCount += 1;
      hourlyOnlyHours += hours;
      laborOnlyTotal += hours * rate;
      hourlyMaterialsTotal += mats;
    }
    totalCost += computeRepairLineTotal(rep, rate);
  });

  const cleanHourlyHours = Math.round(hourlyOnlyHours * 100) / 100;

  return {
    totalHours: cleanHourlyHours,
    hourlyOnlyHours: cleanHourlyHours,
    hourlyItemCount,
    flatItemCount,
    hourlyMaterialsTotal: Math.round(hourlyMaterialsTotal),
    laborOnlyTotal: Math.round(laborOnlyTotal),
    materialsTotal: Math.round(materialsTotal),
    totalCost: Math.round(totalCost),
    hasManualOverride,
    isAllFlat: list.length > 0 && flatItemCount === list.length,
  };
}

export function formatRepairHours(hours: number): string {
  const clean = Math.round((Number(hours) || 0) * 100) / 100;
  return String(clean);
}

/**
 * Formats a clean human-readable Repairs Subtotal breakdown string.
 * Only sums hours from Hourly Mode repairs; shows "Flat-Rate Repairs" when all repairs are flat-priced.
 */
export function formatRepairsSubtotalMeta(
  breakdown: RepairsBreakdown,
  repairRate: number,
  options?: { compact?: boolean }
): string {
  const compact = Boolean(options?.compact);

  // All flat-priced repairs (zero hours calculation)
  if (breakdown.isAllFlat) {
    return 'Flat-Rate Repairs';
  }

  // Mix of Hourly Mode repairs and Flat Price Mode repairs
  if (breakdown.flatItemCount > 0 && breakdown.hourlyItemCount > 0) {
    const hrsLabel = `${formatRepairHours(breakdown.hourlyOnlyHours)} ${
      breakdown.hourlyOnlyHours === 1 ? 'hr' : 'hrs'
    }`;
    const hourlyMatsSuffix =
      breakdown.hourlyMaterialsTotal > 0
        ? compact
          ? ` + $${breakdown.hourlyMaterialsTotal} mats`
          : ` + $${breakdown.hourlyMaterialsTotal} materials`
        : '';
    const flatLabel = `${breakdown.flatItemCount} flat-rate ${
      breakdown.flatItemCount === 1 ? 'item' : 'items'
    }`;
    return `${hrsLabel} @ $${repairRate}/hr${hourlyMatsSuffix} + ${flatLabel}`;
  }

  // Standard hourly-only repairs (or empty)
  const hrsLabel = `${formatRepairHours(breakdown.hourlyOnlyHours)} ${
    breakdown.hourlyOnlyHours === 1 ? 'hr' : 'hrs'
  }`;
  const matsSuffix =
    breakdown.hourlyMaterialsTotal > 0
      ? compact
        ? ` + $${breakdown.hourlyMaterialsTotal} mats`
        : ` + $${breakdown.hourlyMaterialsTotal} materials`
      : '';
  return `${hrsLabel} × $${repairRate}/hr${matsSuffix}`;
}

export interface SnapshotTotals {
  laborSubtotal: number;
  repairLaborTotal: number;
  repairHoursTotal: number;
  repairMaterialsTotal: number;
  discountAmount: number;
  matCost: number;
  sundriesCost: number;
  taxRate: number;
  taxAmount: number;
  grossTotal: number;
  totalPaid: number;
  balanceDue: number;
  exactPaintGals: number;
  computedPaintGals: number;
}

export function computeSnapshotTotals(
  snap: ProjectDocumentSnapshot,
  constants?: Partial<SystemConstants>
): SnapshotTotals {
  const spreadRate = constants?.spreadRate || 350;
  const perGalPrice = resolveEffectivePaintPricePerGal(snap, constants);
  const repairRate = Math.round(snap.repairRate || constants?.repairRate || 75);

  let laborSubtotal = 0;
  (snap.rooms || []).forEach((r) => {
    laborSubtotal += Math.round(Number(r.r) || 0);
  });

  // Sum exact fractional gallons across all rooms, then ALWAYS round UP to whole gallons
  const { exactTotal: exactPaintGals, roundedTotal: computedPaintGals } =
    computeProjectPaintGallons(snap.rooms || [], spreadRate);

  const repairsBreakdown = computeRepairsBreakdown(snap.repairs, repairRate);
  const repairLaborTotal = repairsBreakdown.totalCost;

  const dVal = parseFloat(String(snap.disc)) || 0;
  const discountAmount =
    (snap.discType || 'PCT') === 'PCT'
      ? Math.round(laborSubtotal * (dVal / 100))
      : Math.round(dVal);
  const finalLabor = laborSubtotal - discountAmount;

  let matCost = 0;
  if (!snap.matsIncluded) {
    if (snap.manualCoatingsOverride && snap.matVal !== undefined) {
      matCost = Math.round(Number(snap.matVal) || 0);
    } else if (computedPaintGals > 0) {
      matCost = Math.round(computedPaintGals * perGalPrice);
    } else if (snap.matVal && Number(snap.matVal) > 0) {
      matCost = Math.round(Number(snap.matVal));
    }
  }
  const sundriesCost = snap.matsIncluded ? 0 : Math.round(parseFloat(String(snap.sunVal)) || 0);
  const preTaxTotal = Math.round(finalLabor + repairLaborTotal + matCost + sundriesCost);
  const taxRate = Math.max(0, parseFloat(String(snap.taxRate)) || 0);
  const taxAmount = taxRate > 0 ? Math.round(Math.max(0, preTaxTotal) * (taxRate / 100)) : 0;
  const grossTotal = Math.round(preTaxTotal + taxAmount);

  let totalPaid = 0;
  if (snap.payments && snap.payments.length > 0) {
    snap.payments.forEach((p) => {
      totalPaid += Math.round(Number(p.amt) || 0);
    });
  } else if (snap.depo > 0) {
    totalPaid = Math.round(snap.depo);
  }
  const balanceDue = Math.max(0, grossTotal - totalPaid);

  return {
    laborSubtotal,
    repairLaborTotal,
    repairHoursTotal: repairsBreakdown.totalHours,
    repairMaterialsTotal: repairsBreakdown.materialsTotal,
    discountAmount,
    matCost,
    sundriesCost,
    taxRate,
    taxAmount,
    grossTotal,
    totalPaid,
    balanceDue,
    exactPaintGals,
    computedPaintGals,
  };
}

/**
 * Projects the appropriate independent snapshot (`estimate` vs `finalBill`) onto a JobProject
 * object before passing it into the PDF renderer so Estimate PDFs always render `project.estimate`
 * and Final Bill PDFs always render `project.finalBill`.
 */
export function applySnapshotToJobForPdf(
  job: JobProject,
  type: 'ESTIMATE' | 'BILL' | 'MASTER RECORD'
): JobProject {
  const estSnap = getEstimateSnapshot(job);
  const billSnap = getFinalBillSnapshot(job);
  const snap = type === 'ESTIMATE' ? estSnap : billSnap || estSnap;

  const resolvedDocDateIso =
    type === 'ESTIMATE'
      ? normalizeDocumentDateIso(estSnap.documentDate) ||
        normalizeDocumentDateIso(job.estimateDate) ||
        normalizeDocumentDateIso(job.date) ||
        getLocalTodayIso()
      : normalizeDocumentDateIso(billSnap?.documentDate) ||
        normalizeDocumentDateIso(job.finalBillDate) ||
        getLocalTodayIso();

  return {
    ...job,
    date: formatDocumentDateMmDdYyyy(resolvedDocDateIso),
    estimateDate: estSnap.documentDate,
    ...(billSnap?.documentDate ? { finalBillDate: billSnap.documentDate } : {}),
    jobType: snap.jobType || job.jobType || 'INTERIOR',
    showLaborTotal: snap.showLaborTotal,
    showOverallTotal: snap.showOverallTotal,
    matsIncluded: snap.matsIncluded,
    customerSuppliedPaint: Boolean(snap.customerSuppliedPaint),
    customerSuppliedSupplies: Boolean(snap.customerSuppliedSupplies),
    internalNotes: snap.internalNotes || '',
    paintRate: snap.paintRate,
    paintPricePerGal: snap.paintPricePerGal,
    manualPaintPrice: Boolean(snap.manualPaintPrice),
    manualCoatingsOverride: Boolean(snap.manualCoatingsOverride),
    repairRate: snap.repairRate,
    disc: snap.disc,
    discType: snap.discType,
    discLabel: snap.discLabel,
    taxRate: Number(snap.taxRate) || 0,
    paymentTerms: snap.paymentTerms || '',
    matVal: snap.matVal,
    sunVal: snap.sunVal,
    depo: snap.depo,
    payments: snap.payments,
    prepScope: snap.prepScope,
    scope: snap.scope,
    rooms: snap.rooms,
    repairs: snap.repairs,
  };
}

/**
 * Creates a deep copy of a project under the same customer named `"[Project Name] (Copy)"`,
 * resetting `finalBill` to `null`, clearing payments/schedule/signature, and setting status to `DRAFT`
 * ("Draft / Unquoted") so existing room dimensions, prep tasks, and scope can be reused cleanly.
 */
export function duplicateJobProject(source: JobProject): JobProject {
  const todayIso = getLocalTodayIso();
  const estCopy = getEstimateSnapshot(source);
  estCopy.payments = [];
  estCopy.depo = 0;
  estCopy.documentDate = todayIso;
  estCopy.updatedAt = new Date().toISOString();

  const baseTitle = (source.title || 'Project').trim();
  const copyTitle = `${baseTitle} (Copy)`;

  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    title: copyTitle,
    date: formatDocumentDateMmDdYyyy(todayIso),
    estimateDate: todayIso,
    finalBillDate: undefined,
    jobType: estCopy.jobType || source.jobType || 'INTERIOR',
    status: 'DRAFT',
    showLaborTotal: estCopy.showLaborTotal,
    showOverallTotal: estCopy.showOverallTotal,
    matsIncluded: estCopy.matsIncluded,
    customerSuppliedPaint: Boolean(estCopy.customerSuppliedPaint),
    customerSuppliedSupplies: Boolean(estCopy.customerSuppliedSupplies),
    internalNotes: estCopy.internalNotes || '',
    paintRate: estCopy.paintRate,
    paintPricePerGal: estCopy.paintPricePerGal,
    manualPaintPrice: Boolean(estCopy.manualPaintPrice),
    manualCoatingsOverride: Boolean(estCopy.manualCoatingsOverride),
    repairRate: estCopy.repairRate,
    disc: estCopy.disc,
    discType: estCopy.discType,
    discLabel: estCopy.discLabel,
    taxRate: Number(estCopy.taxRate) || 0,
    paymentTerms: estCopy.paymentTerms || '',
    matVal: estCopy.matVal,
    sunVal: estCopy.sunVal,
    depo: 0,
    payments: [],
    prepScope: estCopy.prepScope,
    scope: estCopy.scope,
    rooms: estCopy.rooms,
    repairs: estCopy.repairs,
    rtMiles: source.rtMiles || 0,
    workDays: source.workDays || 1,
    manualMiles: Boolean(source.manualMiles),
    actualMaterialsPaid: undefined,
    schedDate: '',
    schedEndDate: '',
    clientSig: '',
    estimate: estCopy,
    finalBill: null,
  };
}


