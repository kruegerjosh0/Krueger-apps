export interface RoomArea {
  n: string; // Name (e.g. "Living Room 12x15")
  r: number; // Labor price ($)
  sqft?: number; // Direct square footage input
  coats?: 1 | 2; // Number of coats (defaults to 2)
  len?: number; // Length (ft)
  wid?: number; // Width (ft)
  hgt?: number; // Height (ft)
  manualPrice?: boolean; // True when user explicitly typed a manual labor price override
  og?: string; // Override paint gallons
  ol?: string; // Override labor ($)
  sp?: boolean; // Show paint on estimate
  prod?: string; // Paint product (blank by default)
  color?: string; // Color code (e.g. "SW 7015 Repose Gray")
  sheen?: string; // Sheen (blank by default)
  prep?: string[]; // Room-specific prep & setup checklist items
}

export interface RepairItem {
  d: string; // Description
  h: number; // Hours (0 when flat-priced; supports decimals like 0.5, 1.5, 2.0)
  m?: number; // Optional Repair Materials ($)
  cost?: number; // Flat price ($) when isFlatPrice is true
  isFlatPrice?: boolean; // True when priced as a flat dollar amount (no invented hours)
  manualCost?: boolean; // Legacy alias for backward compatibility with saved records
}

export interface PaymentEntry {
  date: string;
  amt: number;
}

export interface CustomerFile {
  id: number;
  name: string;
  tag: 'BEFORE' | 'ACTIVE' | 'AFTER' | 'DOC' | 'ESTIMATE' | 'BILL';
  data: string; // Data URL
  isImg: boolean;
  type: string;
}

export type ProjectDocMode = 'ESTIMATE' | 'FINAL_BILL';
export type JobSurfaceType = 'INTERIOR' | 'EXTERIOR';

export interface ProjectDocumentSnapshot {
  jobType?: JobSurfaceType;
  showLaborTotal: boolean;
  showOverallTotal: boolean;
  matsIncluded: boolean;
  customerSuppliedPaint?: boolean;
  customerSuppliedSupplies?: boolean;
  internalNotes?: string;
  paintRate: string;
  paintPricePerGal?: number;
  manualPaintPrice?: boolean;
  manualCoatingsOverride?: boolean;
  repairRate: number;
  disc: number;
  discType: 'PCT' | 'FLAT';
  discLabel: string;
  taxRate?: number;
  paymentTerms?: string;
  matVal: number;
  sunVal: number;
  depo: number;
  payments: PaymentEntry[];
  prepScope: string;
  scope: string;
  rooms: RoomArea[];
  repairs: RepairItem[];
  /** Independent document date in YYYY-MM-DD format (Estimate Date or Final Bill Date) */
  documentDate?: string;
  updatedAt?: string;
}

export interface JobProject {
  id: number;
  title: string;
  date: string;
  /** Independent Estimate document date (YYYY-MM-DD) */
  estimateDate?: string;
  /** Independent Final Bill document date (YYYY-MM-DD) */
  finalBillDate?: string;
  jobType?: JobSurfaceType;
  status:
    | 'DRAFT'
    | 'PENDING'
    | 'SCHEDULED'
    | 'ACTIVE'
    | 'COMPLETED'
    | 'PAID'
    | 'ARCHIVED'
    | 'ON HOLD'
    | 'DECLINED'
    | 'OTHER';
  showLaborTotal: boolean;
  showOverallTotal: boolean;
  matsIncluded: boolean;
  customerSuppliedPaint?: boolean;
  customerSuppliedSupplies?: boolean;
  internalNotes?: string;
  paintRate: string;
  paintPricePerGal?: number;
  manualPaintPrice?: boolean;
  manualCoatingsOverride?: boolean;
  repairRate: number;
  disc: number;
  discType: 'PCT' | 'FLAT';
  discLabel: string;
  taxRate?: number;
  paymentTerms?: string;
  matVal: number;
  sunVal: number;
  depo: number;
  payments: PaymentEntry[];
  prepScope: string;
  scope: string;
  rooms: RoomArea[];
  repairs: RepairItem[];
  rtMiles: number;
  workDays: number;
  manualMiles?: boolean;
  /** Private actual out-of-pocket paint & materials paid at stores (never printed on customer PDFs) */
  actualMaterialsPaid?: number;
  /** Explicit inclusion flag for Annual Tax PDF checklist (undefined = auto default by status) */
  taxIncluded?: boolean;
  schedDate: string;
  scheduledDate?: string;
  startDate?: string;
  schedEndDate: string;
  clientSig?: string;
  googleEventId?: string;
  googleCalendarEventId?: string;
  /** Independent original Estimate document snapshot */
  estimate?: ProjectDocumentSnapshot;
  /** Independent Final Bill document snapshot (null until created/edited) */
  finalBill?: ProjectDocumentSnapshot | null;
}

export interface Customer {
  id: number;
  name: string;
  address: string;
  phone: string;
  email: string;
  notes: string;
  statusOverride: string;
  schedDate?: string;
  scheduledDate?: string;
  startDate?: string;
  isPinned?: boolean;
  files: CustomerFile[];
  jobs: JobProject[];
  createdAt?: string;
  lastActive: number;
  lat?: number;
  lng?: number;
  googleContactId?: string;
  googleContactEtag?: string;
  calendarSequence?: number;
  lastCalendarSyncedAt?: number;
  calendarUpdatedAt?: number;
}

export interface NoteFolder {
  id: string;
  name: string;
  icon?: string;
  isBuiltIn?: boolean;
}

export interface FieldNote {
  id: number;
  title: string;
  category: string;
  body: string;
  date: string;
  folderId?: string;
  pinned?: boolean;
  dueAt?: string;
  completed?: boolean;
  snoozedUntil?: number;
  alertedAt?: number;
  isChecklist?: boolean;
  linkedCustomerId?: number;
}

export interface MileageEntry {
  id: number;
  projId?: number;
  customerId?: number;
  customerName?: string;
  date: string;
  vehicle: string;
  miles: number;
  purpose: string;
  autoLogKey?: string;
}

export interface ExpenseEntry {
  id: number;
  date: string;
  vendor: string;
  category: string;
  amount: number;
  customerId?: number;
  customerName?: string;
  jobId?: number;
  jobTitle?: string;
}

export type ShoppingStoreGroup = 'Sherwin-Williams' | 'Menards' | 'Other';

export interface ShoppingItem {
  id: number;
  name: string;
  qty: string;
  checked: boolean;
  store?: ShoppingStoreGroup;
  section?: 'COATINGS' | 'SUPPLIES';
  customerSupplied?: boolean;
  customerName?: string;
  jobTitle?: string;
  details?: string;
}

export interface ColorArchiveEntry {
  id: string;
  color: string;
  prod: string;
  sheen: string;
  formula?: string;
  roomName: string;
  customerId: number;
  customerName: string;
  jobId: number;
  jobTitle: string;
  completedDate: string;
}

export interface PriceBookItem {
  id: number;
  name: string;
  supplier: string;
  price: number;
  unit: string;
}

export interface WebPhoto {
  id: number;
  name: string;
  data: string;
}

export interface SystemConstants {
  spreadRate: number;
  repairRate: number;
  irsRate: number;
  paintCostPerGal: number;
  interiorPaintRate?: number;
  exteriorPaintRate?: number;
}

export interface PrintSettings {
  hdr: string;
  motto: string;
  t1: string;
  t2: string;
  t3: string;
  t4: string;
}

export interface LocationInfo {
  name: string;
  region?: string;
  country?: string;
  lat: number;
  lng: number;
  isGps?: boolean;
}

export type PrecipType = 'NONE' | 'SNOW' | 'FREEZING_RAIN' | 'WINTRY_MIX' | 'RAIN';

export type PrecipMode = 'DRY' | 'RAIN' | 'SNOW' | 'WINTRY_MIX';

export type WorkabilityStatus = 'GO' | 'CAUTION' | 'SNOW_ICE_RISK';

export interface NextTwoHoursSlot {
  isoTime: string;
  minuteOffset: number;
  timeStr: string;
  rainIn: number;
  snowfallIn: number;
  precipIn: number;
  precipProb: number;
  mode: PrecipMode;
}

export interface WeatherCondition {
  temp: number;
  feelsLike: number;
  humidity: number;
  dewPoint: number;
  cloudCover: number;
  visibilityMi?: number;
  windSpeed: number;
  windGusts: number;
  precipitation: number;
  rainIn: number;
  snowfallIn: number;
  weatherCode: number;
  wmoDescription: string;
  rainProb: number;
  precipMode: PrecipMode;
  precipIcon: string;
  precipType: PrecipType;
  precipTypeLabel: string;
  workability: WorkabilityStatus;
  workabilityLabel: string;
  conditionText: string;
  badgeBg: string;
  badgeText: string;
  advice: string;
}

export interface HourlyForecast {
  isoTime: string;
  dateStr: string;
  dayLabel: string;
  dayDividerLabel: string;
  timeStr: string;
  temp: number;
  feelsLike: number;
  humidity: number;
  dewPoint: number;
  cloudCover?: number;
  visibilityMi?: number;
  rainProb: number;
  windSpeed: number;
  windGusts: number;
  rainIn: number;
  snowfallIn: number;
  precipIn: number;
  weatherCode: number;
  wmoDescription: string;
  precipMode: PrecipMode;
  precipLabel: string;
  precipType: PrecipType;
  precipIcon: string;
}

export interface DailyForecast {
  dateStr: string;
  dayName: string;
  shortDateLabel: string;
  tempMax: number;
  tempMin: number;
  feelsLikeMax: number;
  feelsLikeMin: number;
  humidityMean: number;
  dewPointMean: number;
  sunrise?: string;
  sunset?: string;
  sunriseIso?: string;
  sunsetIso?: string;
  rainProb: number;
  rainSumIn: number;
  snowfallIn: number;
  precipSumIn: number;
  windSpeedMax: number;
  windGustsMax: number;
  weatherCode: number;
  wmoDescription: string;
  dayCondition: string;
  nightCondition: string;
  nightIcon: string;
  nightPrecipProb: number;
  nightWindSpeed: number;
  nightWindGusts: number;
  precipMode: PrecipMode;
  precipType: PrecipType;
  precipTypeLabel: string;
  precipIcon: string;
  workability: WorkabilityStatus;
  workabilityLabel: string;
  workabilityHint: string;
}

export interface ExteriorGuardCheck {
  id: 'temp' | 'wind' | 'humidity' | 'precip';
  label: string;
  reading: string;
  status: 'PASS' | 'WARN' | 'HOLD';
  detail: string;
}

export interface ExteriorGuardSummary {
  paintingStatus: 'GO' | 'CAUTION' | 'HOLD';
  paintingLabel: string;
  paintingSummary: string;
  washingStatus: 'GO' | 'CAUTION' | 'HOLD';
  washingLabel: string;
  washingSummary: string;
  bestWindowLabel: string;
  checks: ExteriorGuardCheck[];
  hasSnowOrFreeze7d: boolean;
  snowDays7d: Array<{ dayName: string; snowfallIn: number; rainSumIn: number; precipProb: number; precipMode: PrecipMode }>;
  freezeDays7d: Array<{ dayName: string; tempMin: number }>;
  lowestTemp7d: number;
  totalSnow7dIn: number;
}

export interface WinterAdvisoryItem {
  icon: string;
  title: string;
  detail: string;
  tone: 'danger' | 'warn' | 'cold' | 'ok';
}

export interface WinterOutlookSummary {
  snow48hIn: number;
  snow7dIn: number;
  snow10dIn: number;
  snowDaysCount7d: number;
  lowestTemp7d: number;
  lowestFeelsLike7d: number;
  peakGust7d: number;
  freezingNights7d: number;
  hasFreezingRainRisk: boolean;
  severity: 'CLEAR' | 'COLD_WATCH' | 'ADVISORY' | 'STORM_ALERT';
  headline: string;
  advisories: WinterAdvisoryItem[];
  nextSnowEvent?: {
    dayName: string;
    snowfallIn: number;
    precipProb: number;
    windGustsMax: number;
    precipTypeLabel: string;
  };
}

export interface RegionalWeatherSnapshot {
  location: LocationInfo;
  temp: number;
  feelsLike: number;
  windGusts: number;
  snow48hIn: number;
  snow7dIn: number;
  precipType: PrecipType;
  precipTypeLabel: string;
  workability: WorkabilityStatus;
  workabilityLabel: string;
}

export type SupplyPinCategory = 'PAINT_STORE' | 'GAS_STOP' | 'HARDWARE' | 'STORAGE';

export interface SupplyStopPin {
  id: string;
  name: string;
  category: SupplyPinCategory;
  address: string;
  lat: number;
  lng: number;
  phone?: string;
  notes?: string;
  isPreset?: boolean;
}

export type JobMapStatus = 'UNQUOTED' | 'QUOTED' | 'SCHEDULED' | 'COMPLETED';

export interface RouteStopItem {
  id: string;
  kind: 'CUSTOMER' | 'SUPPLY';
  refId: string | number;
  name: string;
  address: string;
  lat: number;
  lng: number;
  subtitle?: string;
}
