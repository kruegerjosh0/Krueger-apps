import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarPlus,
  ChevronDown,
  ClipboardCheck,
  CloudSun,
  CloudUpload,
  Contact,
  Copy,
  FileText,
  Home,
  Lock,
  MoreVertical,
  Paintbrush,
  Percent,
  Plus,
  Receipt,
  RotateCcw,
  Ruler,
  Save,
  Settings,
  ShoppingCart,
  Sun,
  Trash2,
  User,
  Wrench,
  X,
} from 'lucide-react';
import {
  Customer,
  JobProject,
  JobSurfaceType,
  ProjectDocMode,
  ProjectDocumentSnapshot,
  RoomArea,
  RepairItem,
  PaymentEntry,
  SystemConstants,
} from '../../types';
import {
  DEFAULT_PAINT_PRICE_PER_GAL,
  ROOM_SQFT_PRESETS,
  PAINT_PRODUCT_OPTIONS,
  PAINT_SHEEN_OPTIONS,
  getDefaultPaintPricePerGal,
  resolveEffectivePaintPricePerGal,
  getPrepCategoriesForJobType,
  getSurfaceRepairPresetsForJobType,
  normalizePipelineStage,
  formatScheduledDate,
  getLocalTodayIso,
  normalizeDocumentDateIso,
  formatDocumentDateMmDdYyyy,
  isPrepLineChecked,
  togglePrepScopeLine,
  hasAnyCheckedPrepLine,
  clearChecklistPrepLines,
  cleanOptionalSpec,
  computeRoomSqft,
  computeRoomExactGallons,
  computeProjectPaintGallons,
  computeRepairLineTotal,
  computeRepairsBreakdown,
  isRepairFlatPriced,
  formatRepairHours,
  formatRepairsSubtotalMeta,
  formatExactGallons,
  parseAddressParts,
  formatAddressParts,
  createBlankDocumentSnapshot,
  deepCloneDocumentSnapshot,
  getEstimateSnapshot,
  getFinalBillSnapshot,
  getDocumentSnapshotSyncFingerprint,
  syncEstimateIntoFinalBill,
} from '../../utils/projectHelpers';
import {
  HOME_BASE,
  haversineMiles,
  resolveApproxWisconsinCoords,
} from '../../utils/mapHelpers';
import { exportSingleCustomerJobIcs } from '../../utils/calendarIcs';
import { DEFAULT_IRS_MILEAGE_RATE, formatIrsRate } from '../../utils/annualTaxReport';

export interface CustomerContactPatch {
  name: string;
  phone: string;
  email: string;
  address: string;
}

interface JobModalProps {
  customer: Customer;
  customers?: Customer[];
  job?: JobProject | null;
  initialDocMode?: ProjectDocMode;
  constants: SystemConstants;
  onClose: () => void;
  onSelectCustomer?: (customer: Customer) => void;
  onUpdateCustomer?: (updatedCustomer: Customer) => void;
  onSaveJob: (savedJob: JobProject, customerPatch?: CustomerContactPatch) => void;
  onSaveAndPreviewPdf?: (
    savedJob: JobProject,
    docType: 'ESTIMATE' | 'BILL',
    customerPatch?: CustomerContactPatch
  ) => void;
  onSaveAndCloudSync?: (savedJob: JobProject, customerPatch?: CustomerContactPatch) => void;
  cloudSyncState?: 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
  onDuplicateJob?: (sourceJob: JobProject, customerOverride?: Customer) => void;
  onDeleteJob?: (jobId: number, customerOverride?: Customer) => void;
  onSendToShoppingList?: (customer: Customer, job: JobProject) => void;
  onShareBusinessCard?: () => void;
  onOpenSettings?: () => void;
  onToast: (msg: string) => void;
}

const createBlankRoom = (initialTitle = ''): RoomArea => ({
  n: initialTitle,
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
});

const sanitizeRoom = (r: RoomArea): RoomArea => ({
  ...r,
  coats: r.coats === 1 ? 1 : 2,
  prod: cleanOptionalSpec(r.prod),
  sheen: cleanOptionalSpec(r.sheen),
  color: cleanOptionalSpec(r.color),
  prep: Array.isArray(r.prep) ? [...r.prep] : [],
});

const shouldAutoCalcCoatingsForSnapshot = (
  snap: ProjectDocumentSnapshot,
  spreadRate: number,
  paintPricePerGal: number
): boolean => {
  if (snap.manualCoatingsOverride) return false;
  if (!snap.matVal || snap.matVal <= 0) return true;
  const { roundedTotal } = computeProjectPaintGallons(snap.rooms || [], spreadRate || 350);
  const autoCost = Math.round(roundedTotal * (paintPricePerGal || DEFAULT_PAINT_PRICE_PER_GAL));
  return Math.abs(Math.round(snap.matVal) - autoCost) <= 1;
};

const estimateRoundTripMilesFromHomeBase = (
  address: string,
  lat?: number,
  lng?: number
): number => {
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lng)
  ) {
    const oneWay = haversineMiles(HOME_BASE.lat, HOME_BASE.lng, lat, lng) * 1.24;
    return Math.max(0, Math.round(oneWay * 2 * 10) / 10);
  }
  const trimmed = (address || '').trim();
  if (!trimmed) return 0;
  const approx = resolveApproxWisconsinCoords(trimmed, trimmed);
  if (!approx) return 0;
  const oneWay = haversineMiles(HOME_BASE.lat, HOME_BASE.lng, approx.lat, approx.lng) * 1.24;
  return Math.max(0, Math.round(oneWay * 2 * 10) / 10);
};

interface AutoCustomTagProps {
  isCustom: boolean;
  autoHint?: string;
  customLabel?: string;
  resetTitle?: string;
  testId?: string;
  onReset: () => void;
}

const AutoCustomTag: React.FC<AutoCustomTagProps> = ({
  isCustom,
  autoHint,
  customLabel = 'Custom',
  resetTitle = 'Reset to auto-calculation',
  testId,
  onReset,
}) => {
  if (!isCustom) {
    return (
      <span
        data-calc-indicator={testId}
        data-calc-mode="auto"
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wider bg-emerald-500/12 text-emerald-400 border border-emerald-500/30 leading-none"
      >
        <span>Auto</span>
        {autoHint && <span className="opacity-80 font-bold normal-case">{autoHint}</span>}
      </span>
    );
  }

  return (
    <span
      data-calc-indicator={testId}
      data-calc-mode="custom"
      className="inline-flex items-center gap-1 pl-1.5 pr-0.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-400/45 leading-none whitespace-nowrap"
    >
      <span>{customLabel}</span>
      <button
        type="button"
        data-calc-reset={testId || 'true'}
        onClick={(e) => {
          e.stopPropagation();
          onReset();
        }}
        title={resetTitle}
        aria-label={resetTitle}
        className="w-4 h-4 rounded bg-amber-400/20 hover:bg-amber-400/35 text-amber-200 flex items-center justify-center cursor-pointer transition-colors"
      >
        <RotateCcw className="w-2.5 h-2.5" />
      </button>
    </span>
  );
};

const EditorZoneHeader: React.FC<{ id: string; label: string }> = ({ id, label }) => (
  <div data-zone-header={id} className="flex items-center gap-2.5 px-0.5">
    <span className="text-[10px] font-black uppercase tracking-[0.14em] text-[var(--text-muted)] shrink-0">
      {label}
    </span>
    <span className="h-px flex-1 bg-[var(--editor-muted-card-border)]" aria-hidden="true" />
  </div>
);

interface AccordionDrawerProps {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  icon: React.ReactNode;
  variant?: 'muted' | 'sky';
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const AccordionDrawer: React.FC<AccordionDrawerProps> = ({
  id,
  title,
  subtitle,
  badge,
  icon,
  variant = 'muted',
  isOpen,
  onToggle,
  children,
}) => {
  const isSky = variant === 'sky';
  return (
    <section
      data-accordion-id={id}
      data-accordion-open={isOpen ? 'true' : 'false'}
      data-accordion-variant={variant}
      className={
        isSky
          ? 'bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] border-l-4 border-l-[#38BDF8] rounded-2xl overflow-hidden transition-colors'
          : 'bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-2xl overflow-hidden transition-colors'
      }
    >
      <button
        type="button"
        id={`accordion-trigger-${id}`}
        aria-expanded={isOpen}
        aria-controls={`accordion-panel-${id}`}
        onClick={onToggle}
        className={`w-full min-h-[54px] px-3.5 py-3 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
          isSky
            ? 'bg-[#38BDF8]/[0.07] hover:bg-[#38BDF8]/[0.12] active:bg-[#38BDF8]/[0.16]'
            : 'hover:bg-white/[0.03] active:bg-white/[0.06]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              isSky
                ? 'bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[#38BDF8]'
                : 'bg-[var(--bg)]/80 border border-[var(--editor-muted-card-border)] text-[var(--text-muted)]'
            }`}
          >
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <div
              className={`text-xs sm:text-[13px] font-extrabold leading-snug truncate ${
                isSky ? 'text-[#38BDF8]' : 'text-[var(--text)]'
              }`}
            >
              {title}
            </div>
            {subtitle && !isOpen && (
              <div className="text-[10.5px] text-[var(--text-muted)] truncate mt-0.5">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {badge && (
            <span
              className={`max-w-[168px] sm:max-w-[240px] truncate text-[10px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                isSky
                  ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/35'
                  : 'bg-white/[0.06] text-[var(--text)] border border-[var(--editor-muted-card-border)]'
              }`}
            >
              {badge}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-200 ${
              isOpen ? (isSky ? 'rotate-180 text-[#38BDF8]' : 'rotate-180 text-[var(--text)]') : ''
            }`}
          />
        </div>
      </button>

      {isOpen && (
        <div
          id={`accordion-panel-${id}`}
          role="region"
          aria-labelledby={`accordion-trigger-${id}`}
          className={`px-3.5 pb-4 pt-3 space-y-3.5 bg-[var(--surface)]/55 ${
            isSky ? 'border-t border-[#38BDF8]/20' : 'border-t border-[var(--editor-muted-card-border)]'
          }`}
        >
          {children}
        </div>
      )}
    </section>
  );
};

export const JobModal: React.FC<JobModalProps> = ({
  customer,
  customers = [],
  job,
  initialDocMode = 'ESTIMATE',
  constants,
  onClose,
  onSelectCustomer,
  onUpdateCustomer,
  onSaveJob,
  onSaveAndPreviewPdf,
  onSaveAndCloudSync,
  cloudSyncState,
  onDuplicateJob,
  onDeleteJob,
  onSendToShoppingList,
  onShareBusinessCard,
  onOpenSettings,
  onToast,
}) => {
  // Configured Interior ($70 default) & Exterior ($75 default) per-gallon rates from App Settings
  const configuredInteriorGalRate = getDefaultPaintPricePerGal('INTERIOR', constants);
  const configuredExteriorGalRate = getDefaultPaintPricePerGal('EXTERIOR', constants);

  // Independent Estimate & Final Bill snapshots
  const initEstSnap = job
    ? getEstimateSnapshot(job, constants)
    : createBlankDocumentSnapshot(constants.repairRate || 75, 'INTERIOR', constants);
  const initExistingBill = job ? getFinalBillSnapshot(job, constants) : null;
  const startInBill = initialDocMode === 'FINAL_BILL';
  const initCopiedFromEst = startInBill && !initExistingBill;
  const initBillSnap = startInBill
    ? initExistingBill || syncEstimateIntoFinalBill(initEstSnap, null, constants)
    : initExistingBill;
  const initialActiveSnap = startInBill && initBillSnap ? initBillSnap : initEstSnap;

  const initJobType: JobSurfaceType =
    initialActiveSnap.jobType === 'EXTERIOR' || job?.jobType === 'EXTERIOR'
      ? 'EXTERIOR'
      : 'INTERIOR';
  const initManualPaintPrice = Boolean(initialActiveSnap.manualPaintPrice);
  const initPaintPricePerGal = resolveEffectivePaintPricePerGal(
    {
      jobType: initJobType,
      paintPricePerGal: initialActiveSnap.paintPricePerGal,
      manualPaintPrice: initManualPaintPrice,
    },
    constants
  );

  const [activeDocMode, setActiveDocMode] = useState<ProjectDocMode>(initialDocMode);
  const [estimateDraft, setEstimateDraft] = useState<ProjectDocumentSnapshot>(initEstSnap);
  const [finalBillDraft, setFinalBillDraft] = useState<ProjectDocumentSnapshot | null>(
    initBillSnap
  );
  const [copiedFromEstimateBanner, setCopiedFromEstimateBanner] =
    useState<boolean>(initCopiedFromEst);
  const [estimateSyncedToFinalBill, setEstimateSyncedToFinalBill] = useState<boolean>(false);
  const skipNextEstimateSyncRef = useRef<boolean>(true);
  const lastSyncedEstimateFingerprintRef = useRef<string>(
    getDocumentSnapshotSyncFingerprint(initEstSnap)
  );

  // Top-level Interior / Exterior mode switch
  const [jobType, setJobType] = useState<JobSurfaceType>(initJobType);
  const activeDefaultGalRate = getDefaultPaintPricePerGal(jobType, constants);

  // Top-right "More (⋮)" dropdown menu state
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  // Collapsible "Customer & Job Details" bar at top (starts collapsed when customer already has a name)
  const [customerDetailsOpen, setCustomerDetailsOpen] = useState<boolean>(
    !Boolean((customer.name || '').trim())
  );

  // Collapsible accordion drawers (Prep Checklist starts open inside Scope of Work; secondary drawers start collapsed)
  const [openDrawers, setOpenDrawers] = useState<{
    prepChecklist: boolean;
    repairsSection: boolean;
    pricingTerms: boolean;
    internalNotes: boolean;
  }>({
    prepChecklist: true,
    repairsSection: false,
    pricingTerms: false,
    internalNotes: false,
  });

  const toggleDrawer = (key: keyof typeof openDrawers) => {
    setOpenDrawers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Auto-populated customer / lead contact state
  const initialAddr = parseAddressParts(customer.address);
  const [clientName, setClientName] = useState(customer.name || '');
  const [clientPhone, setClientPhone] = useState(customer.phone || '');
  const [clientEmail, setClientEmail] = useState(customer.email || '');
  const [clientStreet, setClientStreet] = useState(initialAddr.street);
  const [clientCity, setClientCity] = useState(initialAddr.city);
  const [clientZip, setClientZip] = useState(initialAddr.zip);

  const [title, setTitle] = useState(job?.title || '');
  const [status, setStatus] = useState<JobProject['status']>(
    job?.status === 'DRAFT'
      ? 'DRAFT'
      : job?.status
      ? normalizePipelineStage(job.status)
      : 'PENDING'
  );
  const [schedDate, setSchedDate] = useState(job?.schedDate || '');
  const [schedEndDate, setSchedEndDate] = useState(job?.schedEndDate || '');
  const [documentDate, setDocumentDate] = useState<string>(
    normalizeDocumentDateIso(initialActiveSnap.documentDate) || getLocalTodayIso()
  );

  const [showLaborTotal, setShowLaborTotal] = useState(initialActiveSnap.showLaborTotal ?? true);
  const [showOverallTotal, setShowOverallTotal] = useState(
    initialActiveSnap.showOverallTotal ?? false
  );
  const [matsIncluded, setMatsIncluded] = useState(initialActiveSnap.matsIncluded ?? false);
  const [customerSuppliedPaint, setCustomerSuppliedPaint] = useState(
    Boolean(initialActiveSnap.customerSuppliedPaint ?? job?.customerSuppliedPaint)
  );
  const [customerSuppliedSupplies, setCustomerSuppliedSupplies] = useState(
    Boolean(initialActiveSnap.customerSuppliedSupplies ?? job?.customerSuppliedSupplies)
  );

  const [internalNotes, setInternalNotes] = useState(initialActiveSnap.internalNotes || '');
  const [prepScope, setPrepScope] = useState(initialActiveSnap.prepScope || '');
  const [scope, setScope] = useState(initialActiveSnap.scope || '');

  // New estimates start completely blank (zero pre-filled sample rooms or dummy data)
  const [rooms, setRooms] = useState<RoomArea[]>(
    Array.isArray(initialActiveSnap.rooms) ? initialActiveSnap.rooms.map(sanitizeRoom) : []
  );
  const [expandedRooms, setExpandedRooms] = useState<Record<number, boolean>>({});
  const [expandedRoomPrep, setExpandedRoomPrep] = useState<Record<number, boolean>>({});
  const [customProductMode, setCustomProductMode] = useState<Record<number, boolean>>({});
  const [expandedRoomMeasure, setExpandedRoomMeasure] = useState<Record<number, boolean>>({});
  const [roomMeasureSurface, setRoomMeasureSurface] = useState<Record<number, 'WALLS' | 'FLAT'>>(
    {}
  );

  const [repairs, setRepairs] = useState<RepairItem[]>(
    initialActiveSnap.repairs ? initialActiveSnap.repairs.map((rep) => ({ ...rep })) : []
  );

  const [paintRate, setPaintRate] = useState(initialActiveSnap.paintRate || '1.00');
  const [repairRate, setRepairRate] = useState<number>(
    initialActiveSnap.repairRate || constants.repairRate || 75
  );

  const [disc, setDisc] = useState<number>(initialActiveSnap.disc || 0);
  const [discType, setDiscType] = useState<'PCT' | 'FLAT'>(initialActiveSnap.discType || 'PCT');
  const [discLabel, setDiscLabel] = useState(initialActiveSnap.discLabel || '');
  const [taxRate, setTaxRate] = useState<number>(
    Number(initialActiveSnap.taxRate ?? job?.taxRate) || 0
  );
  const [paymentTerms, setPaymentTerms] = useState<string>(
    initialActiveSnap.paymentTerms ?? job?.paymentTerms ?? ''
  );

  const [matVal, setMatVal] = useState<number>(initialActiveSnap.matVal || 0);
  const [sunVal, setSunVal] = useState<number>(initialActiveSnap.sunVal || 0);
  const [paintPricePerGal, setPaintPricePerGal] = useState<number>(initPaintPricePerGal);
  const [manualPaintPrice, setManualPaintPrice] = useState<boolean>(initManualPaintPrice);
  const [autoCalcCoatings, setAutoCalcCoatings] = useState<boolean>(() =>
    shouldAutoCalcCoatingsForSnapshot(
      initialActiveSnap,
      constants.spreadRate || 350,
      initPaintPricePerGal
    )
  );

  const initialAutoMiles =
    job?.manualMiles
      ? Math.max(0, Number(job.rtMiles) || 0)
      : job?.rtMiles && job.rtMiles > 0
      ? job.rtMiles
      : estimateRoundTripMilesFromHomeBase(customer.address, customer.lat, customer.lng);
  const [rtMiles, setRtMiles] = useState<number>(initialAutoMiles);
  const [manualMiles, setManualMiles] = useState<boolean>(
    Boolean(job?.manualMiles || (job?.rtMiles && job.rtMiles > 0))
  );
  const resolveInitialWorkDays = (raw: unknown): number => {
    if (raw === 0 || raw === '0') return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 1;
  };
  const commitWorkDaysDraft = (raw: string): number => {
    const trimmed = raw.trim();
    if (trimmed === '') return 1;
    const parsed = parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return 1;
    return parsed;
  };

  const initialWorkDays = resolveInitialWorkDays(job?.workDays);
  const [workDays, setWorkDays] = useState<number>(initialWorkDays);
  const [workDaysInput, setWorkDaysInput] = useState<string>(String(initialWorkDays));
  const justFocusedWorkDaysRef = useRef<boolean>(false);
  const [actualMaterialsPaid, setActualMaterialsPaid] = useState<string>(
    job?.actualMaterialsPaid !== undefined && job?.actualMaterialsPaid !== null
      ? String(job.actualMaterialsPaid)
      : ''
  );

  const [payments, setPayments] = useState<PaymentEntry[]>(
    initialActiveSnap.payments ? initialActiveSnap.payments.map((p) => ({ ...p })) : []
  );
  const [clientSig, setClientSig] = useState<string>(job?.clientSig || '');

  // Weather check result for job
  const [weatherAlert, setWeatherAlert] = useState<string | null>(null);
  const [checkingWeather, setCheckingWeather] = useState(false);

  // Signature canvas
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  // Close More (⋮) dropdown on outside click or Escape
  useEffect(() => {
    if (!moreMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreMenuOpen]);

  const initSignatureCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#f1c40f';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  useEffect(() => {
    if (openDrawers.pricingTerms) {
      initSignatureCanvas();
    }
  }, [openDrawers.pricingTerms]);

  const loadSnapshotIntoForm = (snap: ProjectDocumentSnapshot) => {
    const nextJobType: JobSurfaceType = snap.jobType === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR';
    const nextManualPaintPrice = Boolean(snap.manualPaintPrice);
    const nextGalPrice = resolveEffectivePaintPricePerGal(
      {
        jobType: nextJobType,
        paintPricePerGal: snap.paintPricePerGal,
        manualPaintPrice: nextManualPaintPrice,
      },
      constants
    );
    setJobType(nextJobType);
    setPaintPricePerGal(nextGalPrice);
    setManualPaintPrice(nextManualPaintPrice);

    setShowLaborTotal(snap.showLaborTotal ?? true);
    setShowOverallTotal(snap.showOverallTotal ?? false);
    setMatsIncluded(snap.matsIncluded ?? false);
    setCustomerSuppliedPaint(Boolean(snap.customerSuppliedPaint));
    setCustomerSuppliedSupplies(Boolean(snap.customerSuppliedSupplies));
    setInternalNotes(snap.internalNotes || '');
    setPrepScope(snap.prepScope || '');
    setScope(snap.scope || '');
    setRooms(Array.isArray(snap.rooms) ? snap.rooms.map(sanitizeRoom) : []);
    setExpandedRooms({});
    setExpandedRoomPrep({});
    setCustomProductMode({});
    setExpandedRoomMeasure({});
    setRoomMeasureSurface({});
    setRepairs(snap.repairs ? snap.repairs.map((rep) => ({ ...rep })) : []);
    setPaintRate(snap.paintRate || '1.00');
    setRepairRate(snap.repairRate || constants.repairRate || 75);
    setDisc(snap.disc || 0);
    setDiscType(snap.discType || 'PCT');
    setDiscLabel(snap.discLabel || '');
    setTaxRate(Number(snap.taxRate) || 0);
    setPaymentTerms(snap.paymentTerms || '');
    setMatVal(snap.matVal || 0);
    setSunVal(snap.sunVal || 0);
    setAutoCalcCoatings(
      shouldAutoCalcCoatingsForSnapshot(snap, constants.spreadRate || 350, nextGalPrice)
    );
    setPayments(snap.payments ? snap.payments.map((p) => ({ ...p })) : []);
    setDocumentDate(normalizeDocumentDateIso(snap.documentDate) || getLocalTodayIso());
  };

  // Populate client contact fields and reset project state when switching customer or opening a different project
  useEffect(() => {
    const parsedAddr = parseAddressParts(customer.address);
    setClientName(customer.name || '');
    setClientPhone(customer.phone || '');
    setClientEmail(customer.email || '');
    setClientStreet(parsedAddr.street);
    setClientCity(parsedAddr.city);
    setClientZip(parsedAddr.zip);

    const estSnap = job
      ? getEstimateSnapshot(job, constants)
      : createBlankDocumentSnapshot(constants.repairRate || 75, 'INTERIOR', constants);
    const existingBill = job ? getFinalBillSnapshot(job, constants) : null;
    const openInBill = initialDocMode === 'FINAL_BILL';
    const copiedFresh = openInBill && !existingBill;
    const billSnap = openInBill
      ? existingBill || syncEstimateIntoFinalBill(estSnap, null, constants)
      : existingBill;
    const activeSnap = openInBill && billSnap ? billSnap : estSnap;

    setActiveDocMode(initialDocMode);
    setEstimateDraft(estSnap);
    setFinalBillDraft(billSnap);
    setCopiedFromEstimateBanner(copiedFresh);
    setEstimateSyncedToFinalBill(false);
    skipNextEstimateSyncRef.current = true;
    lastSyncedEstimateFingerprintRef.current = getDocumentSnapshotSyncFingerprint(estSnap);

    setTitle(job?.title || '');
    setStatus(
      job?.status === 'DRAFT'
        ? 'DRAFT'
        : job?.status
        ? normalizePipelineStage(job.status)
        : 'PENDING'
    );
    setSchedDate(job?.schedDate || '');
    setSchedEndDate(job?.schedEndDate || '');
    loadSnapshotIntoForm(activeSnap);

    const autoRt =
      job?.manualMiles
        ? Math.max(0, Number(job.rtMiles) || 0)
        : job?.rtMiles && job.rtMiles > 0
        ? job.rtMiles
        : estimateRoundTripMilesFromHomeBase(customer.address, customer.lat, customer.lng);
    setRtMiles(autoRt);
    setManualMiles(Boolean(job?.manualMiles || (job?.rtMiles && job.rtMiles > 0)));
    const nextWorkDays = resolveInitialWorkDays(job?.workDays);
    setWorkDays(nextWorkDays);
    setWorkDaysInput(String(nextWorkDays));
    setActualMaterialsPaid(
      job?.actualMaterialsPaid !== undefined && job?.actualMaterialsPaid !== null
        ? String(job.actualMaterialsPaid)
        : ''
    );
    setClientSig(job?.clientSig || '');
    setWeatherAlert(null);
    setMoreMenuOpen(false);
    setOpenDrawers({
      prepChecklist: true,
      repairsSection: false,
      pricingTerms: false,
      internalNotes: false,
    });
  }, [customer.id, job?.id, initialDocMode]);

  // Keep AUTO mode paint rate immediately synced whenever App Settings Interior/Exterior defaults change
  useEffect(() => {
    if (!manualPaintPrice) {
      setPaintPricePerGal(activeDefaultGalRate);
    }
  }, [activeDefaultGalRate, manualPaintPrice]);

  // Auto-update round-trip mileage from 2119 Barton Ave whenever address changes (unless manually overridden)
  useEffect(() => {
    if (manualMiles) return;
    const combinedAddr = formatAddressParts({
      street: clientStreet,
      city: clientCity,
      state: clientStreet || clientCity || clientZip ? 'WI' : '',
      zip: clientZip,
    });
    const useCoords = combinedAddr === (customer.address || '').trim();
    const nextMiles = estimateRoundTripMilesFromHomeBase(
      combinedAddr,
      useCoords ? customer.lat : undefined,
      useCoords ? customer.lng : undefined
    );
    setRtMiles(nextMiles);
  }, [clientStreet, clientCity, clientZip, manualMiles, customer.address, customer.lat, customer.lng]);

  // Switch Interior / Exterior mode -> updates AUTO rate to that mode's configured default while preserving CUSTOM overrides
  const handleSwitchJobType = (nextType: JobSurfaceType) => {
    if (nextType === jobType) return;
    const nextDefaultRate = getDefaultPaintPricePerGal(nextType, constants);
    setJobType(nextType);
    if (!manualPaintPrice) {
      setPaintPricePerGal(nextDefaultRate);
    }
    const activeRateAfterSwitch = manualPaintPrice ? paintPricePerGal : nextDefaultRate;
    onToast(
      nextType === 'EXTERIOR'
        ? `Exterior mode active — $${activeRateAfterSwitch}/gal${manualPaintPrice ? ' (Custom)' : ''}`
        : `Interior mode active — $${activeRateAfterSwitch}/gal${manualPaintPrice ? ' (Custom)' : ''}`
    );
  };

  const handleSelectExistingCustomer = (selectedIdStr: string) => {
    const selectedId = Number(selectedIdStr);
    const picked = customers.find((c) => c.id === selectedId);
    if (!picked) return;

    const parsed = parseAddressParts(picked.address);
    setClientName(picked.name || '');
    setClientPhone(picked.phone || '');
    setClientEmail(picked.email || '');
    setClientStreet(parsed.street);
    setClientCity(parsed.city);
    setClientZip(parsed.zip);
    setManualMiles(false);
    setRtMiles(estimateRoundTripMilesFromHomeBase(picked.address, picked.lat, picked.lng));
    if (onSelectCustomer && picked.id !== customer.id) {
      onSelectCustomer(picked);
    }
    onToast(`✔ Autofilled contact & mileage for ${picked.name}`);
  };

  const getCanvasCoords = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const clientX = 'touches' in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : (e as React.MouseEvent).clientY;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const handleStartDraw = (e: React.MouseEvent | React.TouchEvent) => {
    initSignatureCanvas();
    setIsDrawing(true);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const pos = getCanvasCoords(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };

  const handleDraw = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const pos = getCanvasCoords(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const handleStopDraw = () => {
    setIsDrawing(false);
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setClientSig('');
    onToast('Signature cleared');
  };

  const lockInPersonSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    setClientSig(dataUrl);
    if (status === 'PENDING') setStatus('SCHEDULED');
    onToast('✔ In-Person Signature Locked & Job Scheduled');
  };

  const lockRemoteApproval = () => {
    const timeStamp = new Date().toLocaleString();
    const canvas = document.createElement('canvas');
    canvas.width = 460;
    canvas.height = 110;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 460, 110);
    ctx.strokeStyle = '#cccccc';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 456, 106);

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('ELECTRONICALLY AUTHORIZED VIA EMAIL/SMS BY:', 12, 26);

    ctx.fillStyle = '#bf5af2';
    ctx.font = 'bold 20px monospace';
    ctx.fillText((clientName || customer.name).toUpperCase(), 12, 60);

    ctx.fillStyle = '#64748b';
    ctx.font = '11px sans-serif';
    ctx.fillText(`TIMESTAMP: ${timeStamp}  •  VERIFIED KRUEGER RECORD`, 12, 86);

    const stampData = canvas.toDataURL('image/png');
    setClientSig(stampData);
    if (status === 'PENDING') setStatus('SCHEDULED');
    onToast('✔ Remote Approval Stamp Generated');
  };

  // Exact per-room fractional gallons & project-wide Math.ceil() whole-gallon total
  const spreadRate = constants.spreadRate || 350;
  const getRoomExactGals = (r: RoomArea) => computeRoomExactGallons(r, spreadRate);

  let laborSubtotal = 0;
  let totalSqft = 0;
  rooms.forEach((r) => {
    laborSubtotal += Math.round(Number(r.r) || 0);
    totalSqft += computeRoomSqft(r);
  });

  const { exactTotal: exactPaintGals, roundedTotal: totalPaintGals } =
    computeProjectPaintGallons(rooms, spreadRate);
  const hasAnyCustomRoomGallons = rooms.some((r) => Boolean(r.og && parseFloat(r.og) > 0));
  const autoCoatingsCost = Math.round(totalPaintGals * paintPricePerGal);

  const savedDefaultRepairRate = constants.repairRate || 75;
  const repairsBreakdown = computeRepairsBreakdown(repairs, repairRate);
  const repairHoursTotal = repairsBreakdown.totalHours;
  const repairMaterialsTotal = repairsBreakdown.materialsTotal;
  const repairLaborSubtotal = repairsBreakdown.totalCost;

  const discountAmount =
    discType === 'PCT' ? Math.round(laborSubtotal * (disc / 100)) : Math.round(disc);

  const effectiveMatCost = matsIncluded
    ? 0
    : autoCalcCoatings
    ? autoCoatingsCost
    : Math.round(matVal);
  const effectiveSunCost = matsIncluded ? 0 : Math.round(sunVal);

  const preTaxSubtotal = Math.round(
    laborSubtotal - discountAmount + repairLaborSubtotal + effectiveMatCost + effectiveSunCost
  );
  const effectiveTaxRate = Math.max(0, Number(taxRate) || 0);
  const taxAmount =
    effectiveTaxRate > 0 ? Math.round(Math.max(0, preTaxSubtotal) * (effectiveTaxRate / 100)) : 0;
  const grossTotal = Math.round(preTaxSubtotal + taxAmount);

  const fiftyPercentDeposit = Math.round(grossTotal * 0.5);
  const effectiveIrsRate = Number(constants.irsRate) > 0 ? Number(constants.irsRate) : DEFAULT_IRS_MILEAGE_RATE;
  const effectiveWorkDays = Math.max(0, workDays);
  const totalTripMiles = Math.round(rtMiles * effectiveWorkDays * 10) / 10;
  const estMileageDeduction = (totalTripMiles * effectiveIrsRate).toFixed(2);

  let totalPaid = 0;
  payments.forEach((p) => {
    totalPaid += Math.round(Number(p.amt) || 0);
  });
  const balanceDue = Math.max(0, grossTotal - totalPaid);

  // Filtered prep categories & repair presets matching Interior / Exterior switch
  const filteredPrepCategories = getPrepCategoriesForJobType(jobType);
  const filteredRepairPresets = getSurfaceRepairPresetsForJobType(jobType);

  const shiftIndexMap = <T,>(map: Record<number, T>, removedIdx: number): Record<number, T> => {
    const next: Record<number, T> = {};
    Object.entries(map).forEach(([key, val]) => {
      const idx = Number(key);
      if (idx < removedIdx) next[idx] = val;
      else if (idx > removedIdx) next[idx - 1] = val;
    });
    return next;
  };

  const handleAddRoom = (presetTitle = '') => {
    const nextIdx = rooms.length;
    setRooms((prev) => [...prev, createBlankRoom(presetTitle)]);
    // Auto-expand the new room card and collapse previous rooms to keep mobile uncluttered
    setExpandedRooms({ [nextIdx]: true });
  };

  const toggleRoomCard = (idx: number) => {
    setExpandedRooms((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handlePaintRateChange = (nextRateStr: string) => {
    setPaintRate(nextRateStr);
    const rate = parseFloat(nextRateStr);
    if (!Number.isFinite(rate) || rate <= 0) return;

    setRooms((prev) =>
      prev.map((room) => {
        if (room.manualPrice) return room;
        const sqft = computeRoomSqft(room);
        if (sqft > 0) {
          return { ...room, r: Math.round(sqft * rate) };
        }
        return room;
      })
    );
  };

  const getRoomMeasureSurfaceMode = (index: number, room: RoomArea): 'WALLS' | 'FLAT' => {
    const explicit = roomMeasureSurface[index];
    if (explicit) return explicit;
    if (/ceiling|floor|deck|porch/i.test(room.n || '') && !(Number(room.hgt) > 0)) {
      return 'FLAT';
    }
    return 'WALLS';
  };

  const applyRoomSqft = (index: number, rawSqft: string | number) => {
    const rate = parseFloat(paintRate) || 1.0;
    const isEmpty = rawSqft === '' || rawSqft === null || rawSqft === undefined;
    const parsed = isEmpty ? 0 : Math.max(0, Math.round(parseFloat(String(rawSqft)) || 0));

    setRooms((prev) =>
      prev.map((room, idx) => {
        if (idx !== index) return room;
        const nextRoom: RoomArea = {
          ...room,
          sqft: parsed > 0 ? parsed : undefined,
        };
        if (parsed === 0) {
          // Clear legacy L/W/H so clearing Sq Ft never fights back
          nextRoom.len = undefined;
          nextRoom.wid = undefined;
          nextRoom.hgt = undefined;
        }
        if (!nextRoom.manualPrice) {
          nextRoom.r = parsed > 0 ? Math.round(parsed * rate) : 0;
        }
        return nextRoom;
      })
    );
  };

  const handleRoomCoatsChange = (index: number, nextCoats: 1 | 2) => {
    setRooms((prev) =>
      prev.map((room, idx) => (idx === index ? { ...room, coats: nextCoats } : room))
    );
  };

  const handleMeasureDimChange = (
    index: number,
    dimField: 'len' | 'wid' | 'hgt',
    rawVal: string
  ) => {
    const rate = parseFloat(paintRate) || 1.0;
    const parsed = rawVal === '' ? undefined : parseFloat(rawVal);
    const cleanVal = parsed && parsed > 0 ? parsed : undefined;

    setRooms((prev) =>
      prev.map((room, idx) => {
        if (idx !== index) return room;
        const nextRoom: RoomArea = { ...room, [dimField]: cleanVal };
        const surfaceMode = getRoomMeasureSurfaceMode(index, nextRoom);
        const l = Number(nextRoom.len) || 0;
        const w = Number(nextRoom.wid) || 0;
        const h = Number(nextRoom.hgt) || 0;

        let computedSqft = 0;
        if (surfaceMode === 'FLAT') {
          if (l > 0 && w > 0) computedSqft = Math.round(l * w);
        } else if (l > 0 && w > 0 && h > 0) {
          computedSqft = Math.round(2 * (l + w) * h);
        }

        if (computedSqft > 0) {
          nextRoom.sqft = computedSqft;
          if (!nextRoom.manualPrice) {
            nextRoom.r = Math.round(computedSqft * rate);
          }
        }
        return nextRoom;
      })
    );
  };

  const handleMeasureSurfaceChange = (index: number, nextSurface: 'WALLS' | 'FLAT') => {
    setRoomMeasureSurface((prev) => ({ ...prev, [index]: nextSurface }));
    const rate = parseFloat(paintRate) || 1.0;
    setRooms((prev) =>
      prev.map((room, idx) => {
        if (idx !== index) return room;
        const l = Number(room.len) || 0;
        const w = Number(room.wid) || 0;
        const h = Number(room.hgt) || 0;
        let computedSqft = 0;
        if (nextSurface === 'FLAT' && l > 0 && w > 0) {
          computedSqft = Math.round(l * w);
        } else if (nextSurface === 'WALLS' && l > 0 && w > 0 && h > 0) {
          computedSqft = Math.round(2 * (l + w) * h);
        }
        if (computedSqft > 0) {
          const nextRoom: RoomArea = { ...room, sqft: computedSqft };
          if (!nextRoom.manualPrice) {
            nextRoom.r = Math.round(computedSqft * rate);
          }
          return nextRoom;
        }
        return room;
      })
    );
  };

  const updateRoom = (index: number, field: keyof RoomArea, val: any) => {
    const updated = [...rooms];
    const currentRoom = { ...updated[index], [field]: val };
    const rate = parseFloat(paintRate) || 1.0;

    if (field === 'r') {
      const numericVal = typeof val === 'number' ? val : parseFloat(val) || 0;
      if (numericVal > 0) {
        currentRoom.r = numericVal;
        currentRoom.manualPrice = true;
      } else {
        currentRoom.manualPrice = false;
        const sqft = computeRoomSqft(currentRoom);
        currentRoom.r = sqft > 0 ? Math.round(sqft * rate) : 0;
      }
    } else if (field === 'n') {
      const str = String(val || '').toLowerCase();
      const dim3 = str.match(/(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)/);
      const dim2 = str.match(/(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)/);
      if (dim3) {
        const l = parseFloat(dim3[1]);
        const w = parseFloat(dim3[2]);
        const h = parseFloat(dim3[3]);
        currentRoom.len = l;
        currentRoom.wid = w;
        currentRoom.hgt = h;
        currentRoom.sqft = Math.round(2 * (l + w) * h);
      } else if (dim2) {
        const l = parseFloat(dim2[1]);
        const w = parseFloat(dim2[2]);
        currentRoom.len = l;
        currentRoom.wid = w;
        currentRoom.sqft = Math.round(l * w);
      }
      if (!currentRoom.manualPrice) {
        const sqft = computeRoomSqft(currentRoom);
        if (sqft > 0) {
          currentRoom.r = Math.round(sqft * rate);
        }
      }
    }

    updated[index] = currentRoom;
    setRooms(updated);
  };

  const resetRoomPriceToAuto = (index: number) => {
    const rate = parseFloat(paintRate) || 1.0;
    setRooms((prev) =>
      prev.map((room, idx) => {
        if (idx !== index) return room;
        const sqft = computeRoomSqft(room);
        return {
          ...room,
          manualPrice: false,
          r: sqft > 0 ? Math.round(sqft * rate) : 0,
        };
      })
    );
  };

  const resetRoomGallonsToAuto = (index: number) => {
    setRooms((prev) =>
      prev.map((room, idx) => (idx === index ? { ...room, og: '' } : room))
    );
  };

  const resetAllRoomGallonsToAuto = () => {
    setRooms((prev) => prev.map((room) => ({ ...room, og: '' })));
  };

  const toggleRoomPrepItem = (roomIndex: number, item: string) => {
    setRooms((prev) =>
      prev.map((room, idx) => {
        if (idx !== roomIndex) return room;
        const currentPrep = Array.isArray(room.prep) ? room.prep : [];
        const exists = currentPrep.includes(item);
        return {
          ...room,
          prep: exists ? currentPrep.filter((p) => p !== item) : [...currentPrep, item],
        };
      })
    );
  };

  const clearRoomPrepItems = (roomIndex: number) => {
    setRooms((prev) =>
      prev.map((room, idx) => (idx === roomIndex ? { ...room, prep: [] } : room))
    );
  };

  const removeRoom = (index: number) => {
    setRooms((prev) => prev.filter((_, i) => i !== index));
    setExpandedRooms((prev) => shiftIndexMap(prev, index));
    setExpandedRoomPrep((prev) => shiftIndexMap(prev, index));
    setExpandedRoomMeasure((prev) => shiftIndexMap(prev, index));
    setRoomMeasureSurface((prev) => shiftIndexMap(prev, index));
    setCustomProductMode((prev) => shiftIndexMap(prev, index));
  };

  const handleAddRepair = () => {
    if (!repairRate || repairRate <= 0) {
      setRepairRate(savedDefaultRepairRate);
    }
    setRepairs((prev) => [...prev, { d: '', h: 1 }]);
    setOpenDrawers((prev) => ({ ...prev, repairsSection: true }));
  };

  const handleAddPresetRepair = (preset: { desc: string; defaultHours: number }) => {
    if (!repairRate || repairRate <= 0) {
      setRepairRate(savedDefaultRepairRate);
    }
    setRepairs((prev) => [...prev, { d: preset.desc, h: preset.defaultHours }]);
    setOpenDrawers((prev) => ({ ...prev, repairsSection: true }));
    onToast(
      `✔ Added ${preset.desc} (${preset.defaultHours} hrs @ $${
        repairRate || savedDefaultRepairRate
      }/hr)`
    );
  };

  const updateRepair = (index: number, field: keyof RepairItem, val: any) => {
    setRepairs((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: val };
      return updated;
    });
  };

  const handleRepairHoursChange = (index: number, rawVal: string) => {
    const trimmed = rawVal.trim();
    setRepairs((prev) => {
      const updated = [...prev];
      const current = updated[index];
      if (!current) return prev;
      if (trimmed === '') {
        if (isRepairFlatPriced(current)) {
          updated[index] = { ...current, h: 0 };
        } else {
          const nextItem = { ...current, h: 0, isFlatPrice: false, manualCost: false };
          delete nextItem.cost;
          updated[index] = nextItem;
        }
        return updated;
      }
      const parsedHours = Math.max(0, parseFloat(trimmed) || 0);
      // Typing into Est. Hours switches to Hourly Mode (AUTO) and computes (Hours × Rate) + Materials
      const nextItem = { ...current, h: parsedHours, isFlatPrice: false, manualCost: false };
      delete nextItem.cost;
      updated[index] = nextItem;
      return updated;
    });
  };

  const handleRepairMaterialsChange = (index: number, rawVal: string) => {
    const trimmed = rawVal.trim();
    const parsedMats = trimmed === '' ? 0 : Math.max(0, parseFloat(trimmed) || 0);
    setRepairs((prev) => {
      const updated = [...prev];
      const current = updated[index];
      if (!current) return prev;
      if (isRepairFlatPriced(current)) {
        // Preserve Flat Price Mode if item is already flat-priced
        updated[index] = { ...current, m: parsedMats };
        return updated;
      }
      // In Hourly Mode, recalculate Line Total = (Hours × Rate) + Materials
      const nextItem = { ...current, m: parsedMats, isFlatPrice: false, manualCost: false };
      delete nextItem.cost;
      updated[index] = nextItem;
      return updated;
    });
  };

  const handleRepairLineTotalChange = (index: number, rawVal: string) => {
    const trimmed = rawVal.trim();
    setRepairs((prev) => {
      const updated = [...prev];
      const current = updated[index];
      if (!current) return prev;
      if (!trimmed) {
        // Stay in Flat Price Mode with empty value so user can type a fresh dollar amount cleanly
        updated[index] = { ...current, cost: 0, isFlatPrice: true, manualCost: true, h: 0 };
        return updated;
      }
      const parsed = Math.max(0, Math.round(parseFloat(trimmed) || 0));
      // Flat Price Mode: mark flat-priced, clear Est. Hours (h = 0), and do NOT back-calculate decimal hours
      updated[index] = {
        ...current,
        cost: parsed,
        isFlatPrice: true,
        manualCost: true,
        h: 0,
      };
      return updated;
    });
  };

  const handleResetRepairLineTotal = (index: number) => {
    setRepairs((prev) => {
      const updated = [...prev];
      const current = updated[index];
      if (!current) return prev;
      const nextItem = { ...current, isFlatPrice: false, manualCost: false };
      delete nextItem.cost;
      updated[index] = nextItem;
      return updated;
    });
  };

  const handleConvertRepairToFlat = (index: number) => {
    setRepairs((prev) => {
      const updated = [...prev];
      const current = updated[index];
      if (!current) return prev;
      const currentTotal = computeRepairLineTotal(current, repairRate);
      updated[index] = {
        ...current,
        cost: currentTotal,
        isFlatPrice: true,
        manualCost: true,
        h: 0,
      };
      return updated;
    });
  };

  const handleResetRepairRate = () => {
    setRepairRate(savedDefaultRepairRate);
  };

  const removeRepair = (index: number) => {
    setRepairs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddPayment = () => {
    setPayments([
      ...payments,
      { date: new Date().toISOString().split('T')[0], amt: 0 },
    ]);
  };

  const logFiftyPercentDeposit = () => {
    if (grossTotal <= 0) {
      alert('Calculate project totals before logging a deposit.');
      return;
    }
    const half = Math.round(grossTotal * 0.5);
    setPayments([
      ...payments,
      { date: new Date().toISOString().split('T')[0], amt: half },
    ]);
    onToast(`✔ 50% Deposit ($${half}) Logged`);
  };

  const markJobPaid = () => {
    if (balanceDue > 0) {
      setPayments([
        ...payments,
        { date: new Date().toISOString().split('T')[0], amt: balanceDue },
      ]);
    }
    setStatus('COMPLETED');
    onToast('✔ Job Marked as Paid in Full');
  };

  const checkWeatherForJob = async () => {
    if (!schedDate) {
      onToast('Set a Start Date first to check job weather');
      return;
    }
    setCheckingWeather(true);
    setWeatherAlert(null);

    const lat = customer.lat || 43.4253;
    const lng = customer.lng || -88.1834;

    try {
      const res = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto`
      );
      const data = await res.json();
      if (data?.daily?.time) {
        const idx = data.daily.time.indexOf(schedDate);
        if (idx > -1) {
          const rainProb = data.daily.precipitation_probability_max[idx] || 0;
          const maxTemp = Math.round((data.daily.temperature_2m_max[idx] * 9) / 5 + 32);
          const minTemp = Math.round((data.daily.temperature_2m_min[idx] * 9) / 5 + 32);
          const isRain = rainProb >= 30;
          setWeatherAlert(
            `${isRain ? '🌧️ Rain Risk Detected' : '☀️ Clear Spray Forecast'} (${schedDate}): High ${maxTemp}°F / Low ${minTemp}°F with ${rainProb}% rain probability.`
          );
        } else {
          setWeatherAlert(`Date ${schedDate} is beyond the 14-day live forecast window.`);
        }
      }
    } catch {
      setWeatherAlert('Could not load forecast data. Please check internet connection.');
    } finally {
      setCheckingWeather(false);
    }
  };

  const exportToGoogleCalendar = () => {
    if (!schedDate) {
      onToast('Set a Start Date first to add to Google Calendar');
      return;
    }
    const sFormatted = schedDate.replace(/-/g, '');
    const endDate = schedEndDate || schedDate;
    const eDateObj = new Date(endDate + 'T00:00:00');
    eDateObj.setDate(eDateObj.getDate() + 1);
    const eFormatted = eDateObj.toISOString().split('T')[0].replace(/-/g, '');

    const combinedAddress = formatAddressParts({
      street: clientStreet,
      city: clientCity,
      state: clientStreet || clientCity || clientZip ? 'WI' : '',
      zip: clientZip,
    });
    const details = `Krueger Painting Project: ${title || 'Interior/Exterior'}\nCustomer: ${
      clientName || customer.name
    }\nPhone: ${clientPhone || customer.phone || 'N/A'}\nScope:\n${scope || 'Painting'}`;
    const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
      `Krueger Painting: ${clientName || customer.name} (${status})`
    )}&dates=${sFormatted}/${eFormatted}&details=${encodeURIComponent(
      details
    )}&location=${encodeURIComponent(combinedAddress || customer.address || '')}`;
    window.open(url, '_blank');
  };

  const captureCurrentFormSnapshot = (): ProjectDocumentSnapshot => {
    const savedMatVal = matsIncluded
      ? 0
      : autoCalcCoatings
      ? autoCoatingsCost
      : Math.round(matVal);

    const cleanedRooms = rooms.map((r) => ({
      ...r,
      prod: cleanOptionalSpec(r.prod),
      sheen: cleanOptionalSpec(r.sheen),
      color: cleanOptionalSpec(r.color),
      prep: Array.isArray(r.prep) ? [...r.prep] : [],
    }));

    return {
      jobType,
      showLaborTotal,
      showOverallTotal,
      matsIncluded,
      customerSuppliedPaint,
      customerSuppliedSupplies,
      internalNotes,
      paintRate,
      paintPricePerGal,
      manualPaintPrice,
      manualCoatingsOverride: !autoCalcCoatings,
      repairRate,
      disc,
      discType,
      discLabel,
      taxRate: effectiveTaxRate,
      paymentTerms,
      matVal: savedMatVal,
      sunVal,
      depo: 0,
      payments: payments.map((p) => ({ ...p })),
      prepScope,
      scope,
      rooms: cleanedRooms,
      repairs: repairs.map((rep) => ({ ...rep })),
      documentDate: normalizeDocumentDateIso(documentDate) || getLocalTodayIso(),
      updatedAt: new Date().toISOString(),
    };
  };

  // One-way real-time auto-sync (Estimate -> Final Bill):
  // Any edit made on the Estimate tab immediately updates an initialized Final Bill
  // while strictly preserving any payments/deposits and Final Bill Date already recorded.
  // Edits made directly on the Final Bill tab never modify or overwrite the Estimate tab.
  useEffect(() => {
    if (activeDocMode !== 'ESTIMATE') return;
    const liveSnap = captureCurrentFormSnapshot();
    const nextFingerprint = getDocumentSnapshotSyncFingerprint(liveSnap);

    if (skipNextEstimateSyncRef.current) {
      skipNextEstimateSyncRef.current = false;
      lastSyncedEstimateFingerprintRef.current = nextFingerprint;
      return;
    }

    if (nextFingerprint === lastSyncedEstimateFingerprintRef.current) return;

    lastSyncedEstimateFingerprintRef.current = nextFingerprint;
    setEstimateDraft(liveSnap);
    setFinalBillDraft((prevBill) => {
      if (!prevBill) return prevBill;
      setEstimateSyncedToFinalBill(true);
      return syncEstimateIntoFinalBill(liveSnap, prevBill, constants);
    });
  }, [
    activeDocMode,
    jobType,
    showLaborTotal,
    showOverallTotal,
    matsIncluded,
    customerSuppliedPaint,
    customerSuppliedSupplies,
    internalNotes,
    paintRate,
    paintPricePerGal,
    manualPaintPrice,
    autoCalcCoatings,
    autoCoatingsCost,
    repairRate,
    disc,
    discType,
    discLabel,
    effectiveTaxRate,
    paymentTerms,
    matVal,
    sunVal,
    payments,
    prepScope,
    scope,
    rooms,
    repairs,
  ]);

  const getCustomerContactPatch = (): CustomerContactPatch | undefined => {
    const combinedAddress = formatAddressParts({
      street: clientStreet,
      city: clientCity,
      state: clientStreet || clientCity || clientZip ? 'WI' : '',
      zip: clientZip,
    });
    if (
      clientName.trim() !== (customer.name || '') ||
      clientPhone.trim() !== (customer.phone || '') ||
      clientEmail.trim() !== (customer.email || '') ||
      combinedAddress !== (customer.address || '')
    ) {
      return {
        name: clientName.trim() || customer.name,
        phone: clientPhone.trim(),
        email: clientEmail.trim(),
        address: combinedAddress,
      };
    }
    return undefined;
  };

  const buildSavedJobPayload = (options?: { ensureFinalBill?: boolean }): JobProject => {
    const activeSnapshot = captureCurrentFormSnapshot();
    const nextEstimate =
      activeDocMode === 'ESTIMATE'
        ? activeSnapshot
        : deepCloneDocumentSnapshot(estimateDraft, constants);

    let nextFinalBill: ProjectDocumentSnapshot | null;
    if (activeDocMode === 'FINAL_BILL') {
      nextFinalBill = activeSnapshot;
    } else if (finalBillDraft) {
      const estimateChangedSinceBaseline =
        getDocumentSnapshotSyncFingerprint(activeSnapshot) !==
        lastSyncedEstimateFingerprintRef.current;
      nextFinalBill = estimateChangedSinceBaseline
        ? syncEstimateIntoFinalBill(activeSnapshot, finalBillDraft, constants)
        : deepCloneDocumentSnapshot(finalBillDraft, constants);
    } else {
      nextFinalBill = null;
    }

    if (options?.ensureFinalBill && !nextFinalBill) {
      nextFinalBill = syncEstimateIntoFinalBill(nextEstimate, null, constants);
    }

    const estimateDocDate =
      normalizeDocumentDateIso(nextEstimate.documentDate) ||
      normalizeDocumentDateIso(job?.estimateDate) ||
      normalizeDocumentDateIso(job?.date) ||
      getLocalTodayIso();
    nextEstimate.documentDate = estimateDocDate;

    let finalBillDocDate: string | undefined;
    if (nextFinalBill) {
      finalBillDocDate =
        normalizeDocumentDateIso(nextFinalBill.documentDate) || getLocalTodayIso();
      nextFinalBill.documentDate = finalBillDocDate;
    }

    const mirrorSnap = nextFinalBill || nextEstimate;

    return {
      id: job?.id || Date.now(),
      title: title.trim() || 'General Scope Project',
      date: formatDocumentDateMmDdYyyy(estimateDocDate),
      estimateDate: estimateDocDate,
      ...(finalBillDocDate ? { finalBillDate: finalBillDocDate } : {}),
      jobType: mirrorSnap.jobType || jobType,
      status,
      showLaborTotal: mirrorSnap.showLaborTotal,
      showOverallTotal: mirrorSnap.showOverallTotal,
      matsIncluded: mirrorSnap.matsIncluded,
      customerSuppliedPaint: Boolean(mirrorSnap.customerSuppliedPaint),
      customerSuppliedSupplies: Boolean(mirrorSnap.customerSuppliedSupplies),
      paintRate: mirrorSnap.paintRate,
      paintPricePerGal: mirrorSnap.paintPricePerGal,
      manualPaintPrice: Boolean(mirrorSnap.manualPaintPrice),
      manualCoatingsOverride: Boolean(mirrorSnap.manualCoatingsOverride),
      repairRate: mirrorSnap.repairRate,
      disc: mirrorSnap.disc,
      discType: mirrorSnap.discType,
      discLabel: mirrorSnap.discLabel,
      taxRate: Number(mirrorSnap.taxRate) || 0,
      paymentTerms: mirrorSnap.paymentTerms || '',
      matVal: mirrorSnap.matVal,
      sunVal: mirrorSnap.sunVal,
      depo: Number(mirrorSnap.depo) || 0,
      payments: mirrorSnap.payments,
      internalNotes: mirrorSnap.internalNotes,
      prepScope: mirrorSnap.prepScope,
      scope: mirrorSnap.scope,
      rooms: mirrorSnap.rooms,
      repairs: mirrorSnap.repairs,
      rtMiles,
      workDays: commitWorkDaysDraft(workDaysInput),
      manualMiles,
      actualMaterialsPaid:
        actualMaterialsPaid.trim() === ''
          ? undefined
          : Math.max(0, Math.round((parseFloat(actualMaterialsPaid) || 0) * 100) / 100),
      taxIncluded: job?.taxIncluded,
      schedDate,
      schedEndDate,
      clientSig,
      googleEventId: job?.googleEventId,
      googleCalendarEventId: job?.googleCalendarEventId,
      estimate: nextEstimate,
      finalBill: nextFinalBill,
    };
  };

  const handleSwitchDocMode = (nextMode: ProjectDocMode) => {
    if (nextMode === activeDocMode) return;
    const currentSnap = captureCurrentFormSnapshot();

    if (nextMode === 'FINAL_BILL') {
      const currentFingerprint = getDocumentSnapshotSyncFingerprint(currentSnap);
      const estimateChanged =
        !skipNextEstimateSyncRef.current &&
        currentFingerprint !== lastSyncedEstimateFingerprintRef.current;
      setEstimateDraft(currentSnap);
      lastSyncedEstimateFingerprintRef.current = currentFingerprint;

      if (!finalBillDraft) {
        const copiedBill = syncEstimateIntoFinalBill(currentSnap, null, constants);
        setFinalBillDraft(copiedBill);
        setCopiedFromEstimateBanner(true);
        loadSnapshotIntoForm(copiedBill);
      } else if (estimateChanged) {
        const syncedBill = syncEstimateIntoFinalBill(currentSnap, finalBillDraft, constants);
        setFinalBillDraft(syncedBill);
        setCopiedFromEstimateBanner(true);
        loadSnapshotIntoForm(syncedBill);
      } else {
        setCopiedFromEstimateBanner(estimateSyncedToFinalBill);
        loadSnapshotIntoForm(finalBillDraft);
      }
      setEstimateSyncedToFinalBill(false);
      setActiveDocMode('FINAL_BILL');
    } else {
      setFinalBillDraft(currentSnap);
      setCopiedFromEstimateBanner(false);
      setEstimateSyncedToFinalBill(false);
      skipNextEstimateSyncRef.current = true;
      loadSnapshotIntoForm(estimateDraft);
      setActiveDocMode('ESTIMATE');
    }
  };

  const handleSaveOnly = () => {
    const patch = getCustomerContactPatch();
    const saved = buildSavedJobPayload();
    if (!onSaveJob && patch && onUpdateCustomer) {
      onUpdateCustomer({ ...customer, ...patch, lastActive: Date.now() });
    }
    onSaveJob(saved, patch);
    onToast(
      activeDocMode === 'FINAL_BILL'
        ? '✔ Final Bill Saved (Estimate untouched)'
        : saved.finalBill
        ? '✔ Estimate Saved & Synced to Final Bill'
        : '✔ Estimate Saved'
    );
    onClose();
  };

  const handleManualCloudSyncSave = () => {
    setMoreMenuOpen(false);
    const patch = getCustomerContactPatch();
    const saved = buildSavedJobPayload();
    if (onSaveAndCloudSync) {
      onSaveAndCloudSync(saved, patch);
      return;
    }
    onSaveJob(saved, patch);
    onToast('✔ Saved locally');
  };

  const handleAddChangeOrder = () => {
    handleAddRoom('Change Order — ');
    onToast('➕ Added Change Order line item to Final Bill');
  };

  const handleSaveAndPreview = (docType: 'ESTIMATE' | 'BILL') => {
    const patch = getCustomerContactPatch();
    const saved = buildSavedJobPayload({ ensureFinalBill: docType === 'BILL' });
    if (onSaveAndPreviewPdf) {
      onSaveAndPreviewPdf(saved, docType, patch);
      return;
    }
    onSaveJob(saved, patch);
    onToast(docType === 'BILL' ? '✔ Final Bill Saved' : '✔ Estimate Saved');
    onClose();
  };

  const handleTriggerShoppingList = () => {
    if (!onSendToShoppingList) return;
    const liveJob = buildSavedJobPayload();
    const patch = getCustomerContactPatch();
    const liveCustomer = patch ? { ...customer, ...patch } : customer;
    onSendToShoppingList(liveCustomer, liveJob);
  };

  const handleExportIcs = async () => {
    if (!schedDate) {
      onToast('Set a Start Date first to export Phone Calendar (.ics)');
      return;
    }
    const previewJob = buildSavedJobPayload();
    const patch = getCustomerContactPatch();
    const liveCustomer = patch ? { ...customer, ...patch } : customer;
    const res = await exportSingleCustomerJobIcs(liveCustomer, previewJob);
    if (res.exportedCount > 0) {
      onToast('📅 Downloaded Phone Calendar (.ics) event');
    }
  };

  const handleDuplicateCurrentProject = () => {
    setMoreMenuOpen(false);
    if (!onDuplicateJob) return;
    const patch = getCustomerContactPatch();
    const liveCustomer = patch ? { ...customer, ...patch } : customer;
    const sourceJob = buildSavedJobPayload();
    onDuplicateJob(sourceJob, liveCustomer);
  };

  const handleClearResetForm = () => {
    setMoreMenuOpen(false);
    if (!confirm('Clear all project fields and reset to a blank form?')) return;
    const blankSnap = createBlankDocumentSnapshot(constants.repairRate || 75, jobType);
    setTitle('');
    setStatus('PENDING');
    setSchedDate('');
    setSchedEndDate('');
    setWeatherAlert(null);
    setClientSig('');
    setWorkDays(1);
    setWorkDaysInput('1');
    loadSnapshotIntoForm(blankSnap);
    if (activeDocMode === 'ESTIMATE') {
      setEstimateDraft(blankSnap);
      lastSyncedEstimateFingerprintRef.current = getDocumentSnapshotSyncFingerprint(blankSnap);
      setFinalBillDraft((prevBill) =>
        prevBill ? syncEstimateIntoFinalBill(blankSnap, prevBill, constants) : prevBill
      );
    } else {
      setFinalBillDraft(blankSnap);
    }
    onToast('✔ Form cleared to blank slate');
  };

  const handleDeleteCurrentProject = () => {
    setMoreMenuOpen(false);
    if (!job || !onDeleteJob) return;
    onDeleteJob(job.id, customer);
  };

  // Compact badges for collapsed accordion bars
  const checkedJobPrepCount = filteredPrepCategories.reduce(
    (sum, category) =>
      sum + category.items.filter((opt) => isPrepLineChecked(prepScope, opt)).length,
    0
  );
  const totalRoomPrepCount = rooms.reduce(
    (sum, r) => sum + (Array.isArray(r.prep) ? r.prep.length : 0),
    0
  );
  const hasJobPrepText = Boolean(prepScope.trim() || scope.trim());

  const prepSummaryBadge = (() => {
    const parts: string[] = [];
    if (checkedJobPrepCount > 0) parts.push(`${checkedJobPrepCount} prep`);
    if (totalRoomPrepCount > 0) parts.push(`${totalRoomPrepCount} room prep`);
    if (customerSuppliedPaint || customerSuppliedSupplies) parts.push('Cust. supplied');
    if (parts.length === 0 && hasJobPrepText) parts.push('Scope set');
    return parts.slice(0, 2).join(' • ') || undefined;
  })();

  const repairsSummaryBadge =
    repairs.length > 0
      ? repairsBreakdown.isAllFlat
        ? `Flat • $${repairLaborSubtotal.toLocaleString()}`
        : repairsBreakdown.flatItemCount > 0
        ? `${formatRepairHours(repairsBreakdown.hourlyOnlyHours)}h + Flat • $${repairLaborSubtotal.toLocaleString()}`
        : `${formatRepairHours(repairHoursTotal)} ${
            repairHoursTotal === 1 ? 'hr' : 'hrs'
          } • $${repairLaborSubtotal.toLocaleString()}`
      : `$${repairRate}/hr`;

  const pricingSummaryBadge = (() => {
    const parts: string[] = [];
    if (discountAmount > 0) parts.push(`-$${discountAmount}`);
    if (effectiveTaxRate > 0) parts.push(`${effectiveTaxRate}% tax`);
    if (payments.length > 0) parts.push(`Paid $${totalPaid}`);
    else if (grossTotal > 0) parts.push(`50% dep $${fiftyPercentDeposit}`);
    return parts.slice(0, 2).join(' • ') || undefined;
  })();

  const notesSummaryBadge = (() => {
    const parts: string[] = [];
    const paidNum = actualMaterialsPaid.trim() !== '' ? parseFloat(actualMaterialsPaid) : NaN;
    if (Number.isFinite(paidNum) && paidNum > 0) {
      parts.push(`$${Math.round(paidNum).toLocaleString()} spent`);
    }
    if (totalTripMiles > 0) {
      parts.push(`${totalTripMiles} mi`);
    }
    if (internalNotes.trim() && parts.length < 2) {
      parts.push('Has notes');
    }
    return parts.slice(0, 2).join(' • ') || undefined;
  })();

  return (
    <div
      data-job-modal="true"
      className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex flex-col sm:items-center sm:justify-center sm:p-4 animate-in fade-in"
    >
      <form
        autoComplete="on"
        onSubmit={(e) => e.preventDefault()}
        className="w-full max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-[var(--surface)] sm:border sm:border-[var(--border)] sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* ZONE 1: Compact Sticky Header + Top-Right "More (⋮)" Dropdown */}
        <header className="shrink-0 bg-[var(--surface)] border-b border-[var(--border)] px-3.5 sm:px-5 py-2.5 space-y-2 z-20">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close editor"
                className="w-10 h-10 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--border)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0 flex-1">
                <span
                  className={`block text-[10px] font-black uppercase tracking-wider leading-tight ${
                    activeDocMode === 'FINAL_BILL' ? 'text-[#30d158]' : 'text-[#f1c40f]'
                  }`}
                >
                  {activeDocMode === 'FINAL_BILL'
                    ? 'Final Bill Editor'
                    : job
                    ? 'Estimate Editor'
                    : 'New Estimate'}
                </span>
                <h2 className="text-sm sm:text-base font-black text-[var(--text)] truncate leading-tight">
                  {clientName || customer.name || 'Customer Estimate'}
                </h2>
              </div>
            </div>

            {/* Single Top-Right "More (⋮)" Dropdown Menu */}
            <div className="relative shrink-0" ref={moreMenuRef}>
              <button
                type="button"
                data-job-more-menu-btn="true"
                aria-label="More actions"
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border text-xs font-extrabold flex items-center gap-1 cursor-pointer active:scale-95 transition-all ${
                  moreMenuOpen
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-subtle)] hover:bg-[var(--border)] border-[var(--border)] text-[var(--text)]'
                }`}
              >
                <span className="hidden min-[360px]:inline">More</span>
                <MoreVertical className="w-4 h-4 shrink-0" />
              </button>

              {moreMenuOpen && (
                <div
                  role="menu"
                  data-job-more-menu="true"
                  className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl py-1.5 z-50 overflow-hidden"
                >
                  {onDuplicateJob && (
                    <button
                      type="button"
                      role="menuitem"
                      data-more-action="duplicate"
                      onClick={handleDuplicateCurrentProject}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Copy className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>Duplicate Project</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    data-more-action="generate-final-bill-pdf"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      handleSaveAndPreview('BILL');
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <Receipt className="w-4 h-4 text-[#30d158] shrink-0" />
                    <span>Generate Final Bill PDF</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-more-action="manual-cloud-sync"
                    onClick={handleManualCloudSyncSave}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <CloudUpload className="w-4 h-4 text-sky-400 shrink-0" />
                    <span>
                      {cloudSyncState === 'syncing'
                        ? 'Syncing to Cloud...'
                        : 'Manual Cloud Sync / Save'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-more-action="save-only"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      handleSaveOnly();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <Save className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <span>Save Only (No PDF)</span>
                  </button>

                  <div className="my-1 border-t border-[var(--border)]" />

                  {onSendToShoppingList && (
                    <button
                      type="button"
                      role="menuitem"
                      data-more-action="shopping-list"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        handleTriggerShoppingList();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                    >
                      <ShoppingCart className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Materials &amp; Shopping List</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    data-job-ics-btn="true"
                    data-more-action="phone-calendar"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      handleExportIcs();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <CalendarPlus className="w-4 h-4 text-sky-400 shrink-0" />
                    <span>Add to Phone Calendar (.ics)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-more-action="google-calendar"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      exportToGoogleCalendar();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <Calendar className="w-4 h-4 text-[#0a84ff] shrink-0" />
                    <span>Open in Google Calendar</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-more-action="check-weather"
                    disabled={checkingWeather}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      checkWeatherForJob();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                  >
                    <CloudSun className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{checkingWeather ? 'Checking Weather...' : 'Check Job Weather'}</span>
                  </button>

                  {onShareBusinessCard && (
                    <button
                      type="button"
                      role="menuitem"
                      data-more-action="share-card"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onShareBusinessCard();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Contact className="w-4 h-4 text-[#f1c40f] shrink-0" />
                      <span>Share Business Card</span>
                    </button>
                  )}

                  {onOpenSettings && (
                    <button
                      type="button"
                      role="menuitem"
                      data-more-action="app-settings"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenSettings();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--surface-subtle)] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Settings className="w-4 h-4 text-[#34D399] shrink-0" />
                      <span>App Settings (Default Paint Rates)</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-[var(--border)]" />

                  <button
                    type="button"
                    role="menuitem"
                    data-more-action="clear-reset"
                    onClick={handleClearResetForm}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-amber-400 hover:bg-amber-500/10 flex items-center gap-2.5 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Clear / Reset Form</span>
                  </button>

                  {job && onDeleteJob && (
                    <button
                      type="button"
                      role="menuitem"
                      data-more-action="delete-project"
                      onClick={handleDeleteCurrentProject}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold text-red-400 hover:bg-red-500/10 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 shrink-0" />
                      <span>Delete Project</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Slim Estimate | Final Bill Two-Way Mode Switch */}
          <div data-doc-mode-switch="true" className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
              <button
                type="button"
                onClick={() => handleSwitchDocMode('ESTIMATE')}
                aria-pressed={activeDocMode === 'ESTIMATE'}
                className={`py-1.5 px-2.5 rounded-lg text-[11px] font-black tracking-wide transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeDocMode === 'ESTIMATE'
                    ? 'bg-[#f1c40f] text-[#111111] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Estimate</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchDocMode('FINAL_BILL')}
                aria-pressed={activeDocMode === 'FINAL_BILL'}
                className={`py-1.5 px-2.5 rounded-lg text-[11px] font-black tracking-wide transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeDocMode === 'FINAL_BILL'
                    ? 'bg-[#30d158] text-[#081c0d] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Receipt className="w-3.5 h-3.5 shrink-0" />
                <span>Final Bill</span>
              </button>
            </div>

            {activeDocMode === 'FINAL_BILL' && copiedFromEstimateBanner && (
              <div
                data-doc-sync-banner="final-bill-synced"
                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10.5px] font-bold"
              >
                Synced from Estimate — edits here only affect Final Bill (Estimate stays untouched).
              </div>
            )}
            {activeDocMode === 'FINAL_BILL' && !copiedFromEstimateBanner && (
              <div
                data-doc-sync-banner="final-bill-isolated"
                className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300/90 text-[10px] font-semibold"
              >
                Editing Final Bill — changes here stay on Final Bill and won&apos;t overwrite Estimate.
              </div>
            )}
            {activeDocMode === 'ESTIMATE' && finalBillDraft && (
              <div
                data-doc-sync-banner="estimate-autosync"
                className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-semibold"
              >
                Editing Estimate — changes auto-sync to Final Bill (logged payments preserved).
              </div>
            )}
          </div>
        </header>

        {/* ZONE 2: Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 sm:px-5 py-4 space-y-6">
          {/* VISUAL ZONE 1: JOB SETUP */}
          <div data-editor-zone="job-setup" className="space-y-2.5">
            <EditorZoneHeader id="job-setup" label="Job Setup" />

            {/* TOP-LEVEL INTERIOR / EXTERIOR MODE SWITCH */}
            <section
              data-core-section="job-type-switch"
              data-job-type-switch="true"
              className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-2xl p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                  Project Mode &amp; Default Paint Rate
                </span>
                <AutoCustomTag
                  testId="paint-gal-rate-top"
                  isCustom={manualPaintPrice}
                  autoHint={`$${paintPricePerGal}/gal`}
                  resetTitle={`Reset gallon rate to $${activeDefaultGalRate}/gal`}
                  onReset={() => {
                    setPaintPricePerGal(activeDefaultGalRate);
                    setManualPaintPrice(false);
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg)] border border-[var(--editor-muted-card-border)]">
                <button
                  type="button"
                  data-job-type-btn="INTERIOR"
                  aria-pressed={jobType === 'INTERIOR'}
                  onClick={() => handleSwitchJobType('INTERIOR')}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    jobType === 'INTERIOR'
                      ? 'bg-[var(--accent)] text-[#111111] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Home className="w-4 h-4 shrink-0" />
                  <span>Interior</span>
                  <span className="text-[10.5px] opacity-80 font-bold tabular-nums">
                    (${configuredInteriorGalRate}/gal)
                  </span>
                </button>
                <button
                  type="button"
                  data-job-type-btn="EXTERIOR"
                  aria-pressed={jobType === 'EXTERIOR'}
                  onClick={() => handleSwitchJobType('EXTERIOR')}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    jobType === 'EXTERIOR'
                      ? 'bg-[#0a84ff] text-white shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Sun className="w-4 h-4 shrink-0" />
                  <span>Exterior</span>
                  <span className="text-[10.5px] opacity-85 font-bold tabular-nums">
                    (${configuredExteriorGalRate}/gal)
                  </span>
                </button>
              </div>
            </section>

            {/* DOCUMENT DATE PICKER (Independent Estimate Date vs Final Bill Date shown in PDF top-right DATE: header) */}
            <section
              data-core-section="document-date"
              className={`bg-[var(--editor-muted-card-bg)] border rounded-2xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                activeDocMode === 'FINAL_BILL'
                  ? 'border-emerald-500/35'
                  : 'border-[#f1c40f]/30'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                    activeDocMode === 'FINAL_BILL'
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-[#30d158]'
                      : 'bg-[#f1c40f]/15 border-[#f1c40f]/35 text-[#f1c40f]'
                  }`}
                >
                  <Calendar className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <label
                    htmlFor="document-date-input"
                    className={`text-xs font-extrabold block leading-tight ${
                      activeDocMode === 'FINAL_BILL' ? 'text-[#30d158]' : 'text-[var(--text)]'
                    }`}
                  >
                    {activeDocMode === 'FINAL_BILL' ? 'Final Bill Date' : 'Estimate Date'}
                  </label>
                  <p className="text-[10.5px] text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
                    PDF Header DATE: <span className="font-bold text-[var(--text)]">{formatDocumentDateMmDdYyyy(documentDate)}</span>
                    {activeDocMode === 'FINAL_BILL' ? ' • Independent of Estimate' : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  id="document-date-input"
                  data-document-date-input="true"
                  data-doc-mode-date={activeDocMode}
                  type="date"
                  autoComplete="off"
                  value={documentDate}
                  onChange={(e) => setDocumentDate(e.target.value)}
                  className={`flex-1 sm:flex-none min-h-[38px] bg-[var(--bg)] border text-[var(--text)] rounded-xl px-2.5 py-1.5 text-sm sm:text-xs font-bold tabular-nums outline-none ${
                    activeDocMode === 'FINAL_BILL'
                      ? 'border-emerald-500/40 focus:border-[#30d158]'
                      : 'border-[var(--border)] focus:border-[#f1c40f]'
                  }`}
                />
                {normalizeDocumentDateIso(documentDate) !== getLocalTodayIso() && (
                  <button
                    type="button"
                    data-document-date-today-btn="true"
                    onClick={() => setDocumentDate(getLocalTodayIso())}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[var(--bg)] hover:bg-[var(--border)]/50 border border-[var(--border)] text-[10.5px] font-extrabold text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer transition-colors shrink-0"
                    title="Reset document date to today"
                  >
                    Today
                  </button>
                )}
              </div>
            </section>

            {/* FINAL BILL MODE PANEL: 50% Deposit Received, Balance Due, Change Orders & Extra Materials */}
            {activeDocMode === 'FINAL_BILL' && (
              <section
                data-final-bill-panel="true"
                className="bg-emerald-500/10 border border-emerald-500/35 border-l-4 border-l-[#34D399] rounded-2xl p-3.5 space-y-3"
              >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-[#30d158] shrink-0" />
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-[#30d158]">
                    Final Bill • Deposit &amp; Change Orders
                  </h3>
                </div>
                <span className="text-[10.5px] font-extrabold text-emerald-300 tabular-nums">
                  50% Day-One Deposit: ${fiftyPercentDeposit.toLocaleString()}
                </span>
              </div>

              {/* Live Gross / Deposit Paid / Remaining Balance Due */}
              <div className="grid grid-cols-3 gap-2 bg-[var(--bg)] p-2.5 rounded-xl border border-[var(--border)] text-center">
                <div className="min-w-0">
                  <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                    Bill Gross
                  </span>
                  <span
                    data-final-bill-gross="true"
                    className="text-xs sm:text-sm font-black text-[var(--text)] tabular-nums"
                  >
                    ${grossTotal.toLocaleString()}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                    Deposit / Paid
                  </span>
                  <span
                    data-final-bill-paid="true"
                    className="text-xs sm:text-sm font-black text-[#30d158] tabular-nums"
                  >
                    -${totalPaid.toLocaleString()}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                    Balance Due
                  </span>
                  <span
                    data-final-bill-balance="true"
                    className={`text-xs sm:text-sm font-black tabular-nums ${
                      balanceDue === 0 ? 'text-[#30d158]' : 'text-amber-300'
                    }`}
                  >
                    ${balanceDue.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Quick 50% Deposit & Payment Actions */}
              <div className="grid grid-cols-1 min-[390px]:grid-cols-2 gap-2">
                <button
                  type="button"
                  data-final-bill-log-deposit-btn="true"
                  onClick={logFiftyPercentDeposit}
                  className="min-h-[38px] py-2 px-3 bg-[var(--accent-secondary)] text-white text-xs font-extrabold rounded-xl cursor-pointer active:scale-95 transition-transform"
                >
                  ⚡ Log 50% Deposit (${fiftyPercentDeposit.toLocaleString()})
                </button>
                <button
                  type="button"
                  data-final-bill-mark-paid-btn="true"
                  onClick={markJobPaid}
                  className="min-h-[38px] py-2 px-3 bg-[#30d158] text-[#081c0d] text-xs font-black rounded-xl cursor-pointer active:scale-95 transition-transform"
                >
                  ✔ Mark Paid &amp; Close
                </button>
              </div>

              {/* Inline Deposit / Payments Received List */}
              {payments.length > 0 && (
                <div className="space-y-1.5">
                  {payments.map((p, idx) => (
                    <div
                      key={idx}
                      data-final-bill-payment={idx}
                      className="flex gap-2 items-center bg-[var(--bg)] p-2 rounded-lg border border-[var(--border)]"
                    >
                      <input
                        type="date"
                        autoComplete="off"
                        value={p.date}
                        onChange={(e) => {
                          const updated = [...payments];
                          updated[idx] = { ...updated[idx], date: e.target.value };
                          setPayments(updated);
                        }}
                        className="bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-md px-2 py-1 text-xs outline-none"
                      />
                      <div className="relative flex-1 min-w-0">
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[#30d158] pointer-events-none">
                          $
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          autoComplete="off"
                          value={p.amt || ''}
                          onChange={(e) => {
                            const updated = [...payments];
                            updated[idx] = {
                              ...updated[idx],
                              amt: parseFloat(e.target.value) || 0,
                            };
                            setPayments(updated);
                          }}
                          placeholder="Amount"
                          className="w-full bg-[var(--surface)] border border-[var(--border)] text-[#30d158] rounded-md pl-5 pr-2 py-1 text-xs outline-none font-black tabular-nums"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setPayments(payments.filter((_, i) => i !== idx))}
                        aria-label="Remove payment"
                        className="text-red-400 hover:bg-red-500/10 p-1.5 rounded-lg cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Post-Estimate Change Orders & Extra Materials */}
              <div className="grid grid-cols-1 min-[400px]:grid-cols-[1.2fr_1fr] gap-2 pt-2 border-t border-emerald-500/25 items-end">
                <button
                  type="button"
                  data-add-change-order-btn="true"
                  onClick={handleAddChangeOrder}
                  className="min-h-[38px] px-3 py-2 bg-[var(--bg)] hover:bg-[var(--border)]/40 border border-dashed border-emerald-400/60 text-emerald-300 text-xs font-extrabold rounded-xl cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Change Order / Extra Work</span>
                </button>
                <div className="min-w-0">
                  <label
                    htmlFor="final-bill-extra-mats"
                    className="text-[9px] uppercase font-bold text-emerald-300/90 block mb-1"
                  >
                    Extra Materials / Sundries ($)
                  </label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--text-muted)] pointer-events-none">
                      $
                    </span>
                    <input
                      id="final-bill-extra-mats"
                      data-final-bill-extra-mats="true"
                      type="number"
                      min="0"
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={matsIncluded}
                      value={sunVal || ''}
                      onChange={(e) => setSunVal(Math.max(0, parseFloat(e.target.value) || 0))}
                      placeholder={matsIncluded ? 'Included ($0)' : '0'}
                      className="w-full min-h-[38px] bg-[var(--bg)] border border-[var(--border)] focus:border-[#30d158] text-[var(--text)] rounded-xl pl-6 pr-2.5 py-1.5 text-xs font-bold outline-none disabled:opacity-45 tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* COLLAPSIBLE BAR: Customer & Job Details (Phone, Email, Address, Status & Scheduled Date) */}
          <section
            data-core-section="customer-job-details"
            className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-2xl overflow-hidden"
          >
            <button
              type="button"
              data-customer-details-toggle="true"
              aria-expanded={customerDetailsOpen}
              onClick={() => setCustomerDetailsOpen((prev) => !prev)}
              className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left hover:bg-white/[0.03] active:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="w-8 h-8 rounded-xl bg-[var(--bg)]/80 border border-[var(--editor-muted-card-border)] text-[var(--text-muted)] flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-[13px] font-extrabold text-[var(--text)]">
                      Customer &amp; Job Details
                    </span>
                    <span className="text-[9.5px] font-extrabold uppercase px-1.5 py-0.5 rounded-md bg-[var(--bg)]/80 border border-[var(--editor-muted-card-border)] text-[var(--text-muted)]">
                      {status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                    {[
                      clientName || customer.name || 'No name',
                      clientPhone || 'No phone',
                      clientEmail || undefined,
                      clientStreet || clientCity || undefined,
                      schedDate ? `Sched: ${formatScheduledDate(schedDate)}` : 'Date TBD',
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-bold text-[var(--text-muted)] hidden min-[380px]:inline">
                  {customerDetailsOpen ? 'Hide' : 'Edit'}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-200 ${
                    customerDetailsOpen ? 'rotate-180 text-[var(--text)]' : ''
                  }`}
                />
              </div>
            </button>

            {customerDetailsOpen && (
              <div
                data-customer-details-body="true"
                className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--editor-muted-card-border)] space-y-3"
              >
                {customers.length > 0 && (
                  <div>
                    <label
                      htmlFor="estimate-customer-select"
                      className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] tracking-wider block mb-1"
                    >
                      Existing Customer / Lead
                    </label>
                    <select
                      id="estimate-customer-select"
                      value={customer.id}
                      onChange={(e) => handleSelectExistingCustomer(e.target.value)}
                      className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs font-semibold outline-none cursor-pointer"
                    >
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.address ? ` — ${c.address}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="estimate-client-name"
                      className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                    >
                      Customer Name
                    </label>
                    <input
                      id="estimate-client-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="Client full name"
                      className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="estimate-client-phone"
                      className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                    >
                      Phone Number
                    </label>
                    <input
                      id="estimate-client-phone"
                      name="tel"
                      type="tel"
                      autoComplete="tel"
                      value={clientPhone}
                      onChange={(e) => setClientPhone(e.target.value)}
                      placeholder="(262) 000-0000"
                      className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="estimate-client-email"
                      className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                    >
                      Email Address
                    </label>
                    <input
                      id="estimate-client-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      placeholder="name@email.com"
                      className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1.5fr_1fr_0.65fr] gap-2">
                  <div>
                    <label
                      htmlFor="estimate-client-street"
                      className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                    >
                      Job Street Address
                    </label>
                    <input
                      id="estimate-client-street"
                      name="street-address"
                      type="text"
                      autoComplete="street-address"
                      value={clientStreet}
                      onChange={(e) => {
                        setClientStreet(e.target.value);
                        setManualMiles(false);
                      }}
                      placeholder="1425 Main St"
                      className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-[1fr_96px] sm:contents gap-2">
                    <div>
                      <label
                        htmlFor="estimate-client-city"
                        className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                      >
                        City
                      </label>
                      <input
                        id="estimate-client-city"
                        name="city"
                        type="text"
                        autoComplete="address-level2"
                        value={clientCity}
                        onChange={(e) => {
                          setClientCity(e.target.value);
                          setManualMiles(false);
                        }}
                        placeholder="West Bend"
                        className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="estimate-client-zip"
                        className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                      >
                        Zip
                      </label>
                      <input
                        id="estimate-client-zip"
                        name="postal-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="postal-code"
                        value={clientZip}
                        onChange={(e) => {
                          setClientZip(e.target.value);
                          setManualMiles(false);
                        }}
                        placeholder="53095"
                        className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Project Title, Status & Scheduled Job Dates */}
                <div className="pt-2.5 border-t border-[var(--border)]/60 space-y-2.5">
                  <div>
                    <label
                      htmlFor="estimate-project-title"
                      className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] tracking-wider block mb-1"
                    >
                      Project Title
                    </label>
                    <input
                      id="estimate-project-title"
                      type="text"
                      autoComplete="off"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={
                        jobType === 'EXTERIOR'
                          ? 'e.g. Exterior Siding, Fascia & Porch Repaint'
                          : 'e.g. Living Room, Hallway & Kitchen Repaint'
                      }
                      className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label
                        htmlFor="estimate-project-status"
                        className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] tracking-wider block mb-1"
                      >
                        Status
                      </label>
                      <select
                        id="estimate-project-status"
                        autoComplete="off"
                        value={status}
                        onChange={(e) => setStatus(e.target.value as JobProject['status'])}
                        className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-xl px-3 py-2 text-sm sm:text-xs font-semibold outline-none cursor-pointer"
                      >
                        <option value="DRAFT">Draft / Unquoted</option>
                        <option value="PENDING">Pending</option>
                        <option value="SCHEDULED">Scheduled</option>
                        <option value="ACTIVE">Active</option>
                        <option value="COMPLETED">Complete / Paid</option>
                        <option value="ARCHIVED">Archived / Not Paid</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-2 sm:contents gap-2">
                      <div>
                        <label
                          htmlFor="estimate-start-date"
                          className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] tracking-wider block mb-1"
                        >
                          Scheduled Start <span className="opacity-70 normal-case font-semibold">(Internal)</span>
                        </label>
                        <input
                          id="estimate-start-date"
                          type="date"
                          autoComplete="off"
                          value={schedDate}
                          onChange={(e) => setSchedDate(e.target.value)}
                          className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-xl px-2.5 py-2 text-sm sm:text-xs outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="estimate-end-date"
                          className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] tracking-wider block mb-1"
                        >
                          End Date <span className="opacity-70 normal-case font-semibold">(Internal)</span>
                        </label>
                        <input
                          id="estimate-end-date"
                          type="date"
                          autoComplete="off"
                          value={schedEndDate}
                          onChange={(e) => setSchedEndDate(e.target.value)}
                          className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-xl px-2.5 py-2 text-sm sm:text-xs outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {weatherAlert && (
              <div className="mx-3.5 mb-3 bg-[var(--bg)] border border-[var(--accent-border)] text-xs p-2.5 rounded-xl text-[var(--accent)] font-semibold flex items-start justify-between gap-2 leading-relaxed">
                <span>{weatherAlert}</span>
                <button
                  type="button"
                  onClick={() => setWeatherAlert(null)}
                  aria-label="Dismiss weather alert"
                  className="text-[var(--text-muted)] hover:text-[var(--text)] p-0.5 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>
          </div>

          {/* VISUAL ZONE 2: SCOPE OF WORK */}
          <div data-editor-zone="scope-of-work" className="space-y-3">
            <EditorZoneHeader id="scope-of-work" label="Scope of Work" />

          {/* ESSENTIAL SECTION 3: Room / Line-Item Builder + Quick-Add Preset Pills (Interior & Exterior) */}
          <section
            data-core-section="room-builder"
            className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] border-l-4 border-l-[#FACC15] rounded-2xl overflow-hidden"
          >
            <div className="px-3.5 py-2.5 bg-[#FACC15]/[0.07] border-b border-[#FACC15]/20 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-[#FACC15]/15 border border-[#FACC15]/35 text-[#FACC15] flex items-center justify-center shrink-0">
                  {jobType === 'EXTERIOR' ? (
                    <Sun className="w-3.5 h-3.5" />
                  ) : (
                    <Home className="w-3.5 h-3.5" />
                  )}
                </span>
                <h3 className="text-xs font-black uppercase tracking-wider text-[#FACC15]">
                  Rooms &amp; Line Items
                </h3>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#FACC15]/15 border border-[#FACC15]/35 text-[#FACC15] tabular-nums">
                  {rooms.length}
                </span>
              </div>

              {(totalSqft > 0 || totalPaintGals > 0 || laborSubtotal > 0) && (
                <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[var(--text-muted)] tabular-nums flex-wrap">
                  {totalSqft > 0 && <span>{totalSqft.toLocaleString()} sq ft</span>}
                  {totalPaintGals > 0 && (
                    <>
                      {totalSqft > 0 && <span>•</span>}
                      <span className="text-[#34D399]">
                        {totalPaintGals} Full {totalPaintGals === 1 ? 'Gal' : 'Gals'}
                      </span>
                    </>
                  )}
                  {laborSubtotal > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-[#FACC15] font-extrabold">
                        ${laborSubtotal.toLocaleString()}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="p-3.5 space-y-3">
            {/* Room Cards List (Empty on brand-new estimates until user adds one) */}
            {rooms.length === 0 ? (
              <div
                data-empty-rooms="true"
                className="bg-[var(--bg)]/80 border border-dashed border-[var(--editor-muted-card-border)] rounded-xl p-4 text-center space-y-1"
              >
                <p className="text-xs font-bold text-[var(--text)]">No rooms or surfaces added yet</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Tap &ldquo;+ Add Room or Section&rdquo; below to add a room or surface.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {rooms.map((room, idx) => {
                  const roomSqft = computeRoomSqft(room);
                  const roomCoats: 1 | 2 = room.coats === 1 ? 1 : 2;
                  const roomExactGals = getRoomExactGals(room);
                  const roomPriceRounded = Math.round(Number(room.r) || 0);
                  const isCustomRoomGals = Boolean(room.og && room.og.trim() !== '');
                  const isRoomOpen = Boolean(expandedRooms[idx]);
                  const isMeasureOpen = Boolean(expandedRoomMeasure[idx]);
                  const measureSurface = getRoomMeasureSurfaceMode(idx, room);
                  const roomPrepCount = Array.isArray(room.prep) ? room.prep.length : 0;
                  const cleanProd = cleanOptionalSpec(room.prod);
                  const cleanSheen = cleanOptionalSpec(room.sheen);
                  const cleanColor = cleanOptionalSpec(room.color);
                  const hasCustomLegacyProd =
                    Boolean(cleanProd) &&
                    !(PAINT_PRODUCT_OPTIONS as readonly string[]).includes(cleanProd);
                  const isCustomProdActive = Boolean(customProductMode[idx]);
                  const hasCustomLegacySheen =
                    Boolean(cleanSheen) &&
                    !(PAINT_SHEEN_OPTIONS as readonly string[]).includes(cleanSheen);
                  const paintTagParts = [cleanProd, cleanSheen, cleanColor].filter(Boolean);
                  const displayTitle = room.n.trim() || `Room #${idx + 1}`;
                  const galSummaryLabel = `${formatExactGallons(roomExactGals)} gal`;

                  return (
                    <div
                      key={idx}
                      data-room-card={idx}
                      data-room-expanded={isRoomOpen ? 'true' : 'false'}
                      className={`bg-[var(--editor-room-card-bg)] border rounded-xl overflow-hidden transition-colors shadow-xs ${
                        isRoomOpen
                          ? 'border-[#FACC15]/60'
                          : 'border-[var(--editor-room-card-border)] hover:border-[#FACC15]/40'
                      }`}
                    >
                      {/* Collapsible Room Summary Header */}
                      <div className="flex items-center gap-1 pr-2">
                        <button
                          type="button"
                          data-room-card-header={idx}
                          aria-expanded={isRoomOpen}
                          onClick={() => toggleRoomCard(idx)}
                          className="flex-1 min-w-0 min-h-[54px] px-3 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <span
                              data-room-summary-title={idx}
                              className="block text-xs sm:text-[13px] font-extrabold text-[var(--text)] leading-snug truncate"
                            >
                              {displayTitle}
                            </span>
                            <div
                              data-room-summary-meta={idx}
                              className="text-[10.5px] font-semibold text-[var(--text-muted)] tabular-nums truncate mt-0.5"
                            >
                              {[
                                galSummaryLabel,
                                !isRoomOpen && roomSqft > 0
                                  ? `${roomSqft} sq ft (${roomCoats === 1 ? '1 Coat' : '2 Coats'})`
                                  : '',
                                !isRoomOpen ? paintTagParts.join(' • ') : '',
                              ]
                                .filter(Boolean)
                                .join(' • ')}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              data-room-summary-price={idx}
                              className="min-w-[68px] text-right px-2.5 py-1 rounded-lg bg-[#FACC15]/14 border border-[#FACC15]/35 text-[#FACC15] text-xs sm:text-[13px] font-black tabular-nums leading-none whitespace-nowrap"
                            >
                              ${roomPriceRounded.toLocaleString()}
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
                                isRoomOpen ? 'rotate-180 text-[#FACC15]' : ''
                              }`}
                            />
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => removeRoom(idx)}
                          aria-label={`Remove Room ${idx + 1}`}
                          title={`Remove ${displayTitle}`}
                          className="w-8 h-8 rounded-lg text-red-400/80 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Expanded All-in-One Room Body */}
                      {isRoomOpen && (
                        <div
                          data-room-card-body={idx}
                          className="px-3 pb-3.5 pt-2.5 border-t border-[var(--editor-room-card-border)] space-y-3"
                        >
                          {/* (a) Top Row: Primary Pricing — Flat or Auto (No Sq Ft Required) */}
                          <div className="space-y-2.5">
                            <div>
                              <label
                                htmlFor={`room-name-${idx}`}
                                className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                              >
                                Room / Task Name
                              </label>
                              <input
                                id={`room-name-${idx}`}
                                type="text"
                                autoComplete="off"
                                value={room.n}
                                onChange={(e) => updateRoom(idx, 'n', e.target.value)}
                                placeholder="e.g. Master bathroom ceiling, 35 ft handrail"
                                className="w-full min-h-[40px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-2 text-sm sm:text-xs outline-none"
                              />
                            </div>

                            <div className="grid grid-cols-1 min-[350px]:grid-cols-2 gap-2">
                              {/* Line Price ($) — Flat or Auto */}
                              <div>
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <label
                                    htmlFor={`room-labor-${idx}`}
                                    className="text-[9px] uppercase font-bold text-[var(--text-muted)]"
                                  >
                                    Price ($)
                                  </label>
                                  <AutoCustomTag
                                    testId={`room-price-${idx}`}
                                    isCustom={Boolean(room.manualPrice)}
                                    autoHint={roomSqft > 0 ? `$${paintRate}/sf` : undefined}
                                    resetTitle="Reset to Auto"
                                    onReset={() => resetRoomPriceToAuto(idx)}
                                  />
                                </div>
                                <input
                                  id={`room-labor-${idx}`}
                                  type="number"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  value={room.r || ''}
                                  onChange={(e) =>
                                    updateRoom(
                                      idx,
                                      'r',
                                      e.target.value === '' ? 0 : parseFloat(e.target.value) || 0
                                    )
                                  }
                                  placeholder="Flat $ or Auto"
                                  className="w-full min-h-[40px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-2 text-sm sm:text-xs outline-none font-bold tabular-nums"
                                />
                              </div>

                              {/* Room Gallons — Direct or Auto */}
                              <div>
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <label
                                    htmlFor={`room-gal-${idx}`}
                                    className="text-[9px] uppercase font-bold text-[var(--text-muted)]"
                                  >
                                    Room Gallons
                                  </label>
                                  <AutoCustomTag
                                    testId={`room-gal-${idx}`}
                                    isCustom={isCustomRoomGals}
                                    resetTitle="Reset to Auto"
                                    onReset={() => resetRoomGallonsToAuto(idx)}
                                  />
                                </div>
                                <input
                                  id={`room-gal-${idx}`}
                                  data-room-gal-input={idx}
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  value={
                                    isCustomRoomGals
                                      ? room.og || ''
                                      : roomExactGals > 0
                                      ? formatExactGallons(roomExactGals)
                                      : ''
                                  }
                                  onChange={(e) => updateRoom(idx, 'og', e.target.value)}
                                  placeholder="e.g. 2"
                                  className="w-full min-h-[40px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-2 text-sm sm:text-xs outline-none font-bold tabular-nums"
                                />
                              </div>
                            </div>
                          </div>

                          {/* (b) Optional "Measure / Calc by Sq Ft" Sub-Toggle (Collapsed by Default) */}
                          <div className="bg-[var(--surface)]/70 border border-[var(--border)] rounded-xl overflow-hidden">
                            <button
                              type="button"
                              data-room-measure-toggle={idx}
                              aria-expanded={isMeasureOpen}
                              onClick={() =>
                                setExpandedRoomMeasure((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className="w-full min-h-[38px] px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--border)]/30 transition-colors cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-muted)] min-w-0">
                                <Ruler className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                <span className="truncate">Measure / Calc by Sq Ft</span>
                                {roomSqft > 0 && (
                                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-[var(--bg)] text-[var(--text)] border border-[var(--border)] tabular-nums shrink-0">
                                    {roomSqft} sf • {roomCoats === 1 ? '1 Coat' : '2 Coats'}
                                  </span>
                                )}
                              </span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform ${
                                  isMeasureOpen ? 'rotate-180 text-[var(--accent)]' : ''
                                }`}
                              />
                            </button>

                            {isMeasureOpen && (
                              <div
                                data-room-measure-panel={idx}
                                className="p-2.5 border-t border-[var(--border)] space-y-2.5 bg-[var(--bg)]/50"
                              >
                                {/* Direct Sq Ft + 1 Coat / 2 Coats Toggle */}
                                <div className="grid grid-cols-1 min-[360px]:grid-cols-[1fr_auto] gap-2 items-end">
                                  <div>
                                    <label
                                      htmlFor={`room-sqft-${idx}`}
                                      className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                                    >
                                      Square Footage (Sq Ft)
                                    </label>
                                    <input
                                      id={`room-sqft-${idx}`}
                                      type="number"
                                      inputMode="decimal"
                                      min="0"
                                      autoComplete="off"
                                      value={
                                        room.sqft !== undefined
                                          ? room.sqft
                                          : roomSqft > 0
                                          ? roomSqft
                                          : ''
                                      }
                                      onChange={(e) => applyRoomSqft(idx, e.target.value)}
                                      placeholder="e.g. 250"
                                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                                    />
                                  </div>

                                  <div
                                    data-room-coats-toggle={idx}
                                    className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] min-h-[38px] self-end"
                                  >
                                    {([1, 2] as const).map((coatCount) => (
                                      <button
                                        key={coatCount}
                                        type="button"
                                        data-room-coat-btn={`${idx}-${coatCount}`}
                                        aria-pressed={roomCoats === coatCount}
                                        onClick={() => handleRoomCoatsChange(idx, coatCount)}
                                        className={`min-h-[32px] px-2.5 py-1 rounded-md text-[10.5px] font-extrabold transition-all cursor-pointer ${
                                          roomCoats === coatCount
                                            ? 'bg-[var(--accent)] text-[#111111] shadow-xs'
                                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                                        }`}
                                      >
                                        {coatCount === 1 ? '1 Coat' : '2 Coats'}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                {/* Quick Sq Ft Preset Pills */}
                                <div
                                  data-room-sqft-presets={idx}
                                  className="flex items-center gap-1 flex-wrap"
                                >
                                  {ROOM_SQFT_PRESETS.map((preset) => {
                                    const isActivePreset = roomSqft === preset.sqft;
                                    return (
                                      <button
                                        key={preset.label}
                                        type="button"
                                        data-room-sqft-preset={`${idx}-${preset.sqft}`}
                                        onClick={() => applyRoomSqft(idx, preset.sqft)}
                                        className={`min-h-[30px] px-2 py-1 rounded-lg border text-[10.5px] font-bold transition-all cursor-pointer active:scale-95 ${
                                          isActivePreset
                                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-extrabold'
                                            : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)]/60'
                                        }`}
                                      >
                                        {preset.label}
                                      </button>
                                    );
                                  })}
                                </div>

                                {/* L × W Helper */}
                                <div className="pt-2 border-t border-[var(--border)]/60 space-y-2">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                                      <button
                                        type="button"
                                        data-measure-surface={`${idx}-WALLS`}
                                        aria-pressed={measureSurface === 'WALLS'}
                                        onClick={() => handleMeasureSurfaceChange(idx, 'WALLS')}
                                        className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition-all ${
                                          measureSurface === 'WALLS'
                                            ? 'bg-[var(--accent)] text-[#111111]'
                                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                                        }`}
                                      >
                                        Walls (Perim × H)
                                      </button>
                                      <button
                                        type="button"
                                        data-measure-surface={`${idx}-FLAT`}
                                        aria-pressed={measureSurface === 'FLAT'}
                                        onClick={() => handleMeasureSurfaceChange(idx, 'FLAT')}
                                        className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition-all ${
                                          measureSurface === 'FLAT'
                                            ? 'bg-[var(--accent)] text-[#111111]'
                                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                                        }`}
                                      >
                                        Ceiling / Floor (L × W)
                                      </button>
                                    </div>
                                    <span className="text-[10px] text-[var(--text-muted)] font-semibold">
                                      Auto-fills Sq Ft
                                    </span>
                                  </div>

                                  <div
                                    className={`grid ${
                                      measureSurface === 'WALLS' ? 'grid-cols-3' : 'grid-cols-2'
                                    } gap-2`}
                                  >
                                    <div>
                                      <label
                                        htmlFor={`room-len-${idx}`}
                                        className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-0.5"
                                      >
                                        Length (ft)
                                      </label>
                                      <input
                                        id={`room-len-${idx}`}
                                        type="number"
                                        inputMode="decimal"
                                        step="0.5"
                                        min="0"
                                        autoComplete="off"
                                        value={room.len ?? ''}
                                        onChange={(e) =>
                                          handleMeasureDimChange(idx, 'len', e.target.value)
                                        }
                                        placeholder="L"
                                        className="w-full min-h-[36px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                                      />
                                    </div>
                                    <div>
                                      <label
                                        htmlFor={`room-wid-${idx}`}
                                        className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-0.5"
                                      >
                                        Width (ft)
                                      </label>
                                      <input
                                        id={`room-wid-${idx}`}
                                        type="number"
                                        inputMode="decimal"
                                        step="0.5"
                                        min="0"
                                        autoComplete="off"
                                        value={room.wid ?? ''}
                                        onChange={(e) =>
                                          handleMeasureDimChange(idx, 'wid', e.target.value)
                                        }
                                        placeholder="W"
                                        className="w-full min-h-[36px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                                      />
                                    </div>
                                    {measureSurface === 'WALLS' && (
                                      <div>
                                        <label
                                          htmlFor={`room-hgt-${idx}`}
                                          className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-0.5"
                                        >
                                          Wall Height (ft)
                                        </label>
                                        <input
                                          id={`room-hgt-${idx}`}
                                          type="number"
                                          inputMode="decimal"
                                          step="0.5"
                                          min="0"
                                          autoComplete="off"
                                          value={room.hgt ?? ''}
                                          onChange={(e) =>
                                            handleMeasureDimChange(idx, 'hgt', e.target.value)
                                          }
                                          placeholder="e.g. 9"
                                          className="w-full min-h-[36px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                                        />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* (c) Paint Details Inside the Same Room Card */}
                          <div
                            data-room-paint-details={idx}
                            className="pt-2.5 border-t border-[var(--border)]/70 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                                <Paintbrush className="w-3 h-3 text-[var(--accent)]" />
                                <span>Paint Product &amp; Color</span>
                              </span>
                              {roomPrepCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenDrawers((prev) => ({ ...prev, prepChecklist: true }));
                                    setExpandedRoomPrep((prev) => ({ ...prev, [idx]: true }));
                                  }}
                                  className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] cursor-pointer"
                                >
                                  ✓ {roomPrepCount} prep item{roomPrepCount === 1 ? '' : 's'}
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div>
                                <label
                                  htmlFor={`room-prod-${idx}`}
                                  className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                                >
                                  Product
                                </label>
                                {!isCustomProdActive ? (
                                  <select
                                    id={`room-prod-${idx}`}
                                    autoComplete="off"
                                    value={cleanProd}
                                    onChange={(e) => {
                                      if (e.target.value === '__CUSTOM__') {
                                        setCustomProductMode((prev) => ({ ...prev, [idx]: true }));
                                        updateRoom(idx, 'prod', '');
                                      } else {
                                        updateRoom(idx, 'prod', e.target.value);
                                      }
                                    }}
                                    className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-semibold cursor-pointer"
                                  >
                                    <option value="">Select Product...</option>
                                    {PAINT_PRODUCT_OPTIONS.map((prodOpt) => (
                                      <option key={prodOpt} value={prodOpt}>
                                        {prodOpt}
                                      </option>
                                    ))}
                                    {hasCustomLegacyProd && cleanProd && (
                                      <option value={cleanProd}>{cleanProd}</option>
                                    )}
                                    <option value="__CUSTOM__">Other / Custom...</option>
                                  </select>
                                ) : (
                                  <div className="flex gap-1">
                                    <input
                                      id={`room-prod-${idx}`}
                                      type="text"
                                      autoComplete="off"
                                      value={cleanProd}
                                      onChange={(e) => updateRoom(idx, 'prod', e.target.value)}
                                      placeholder="Type product..."
                                      className="flex-1 min-w-0 min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCustomProductMode((prev) => ({ ...prev, [idx]: false }))
                                      }
                                      className="px-2 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-lg text-xs font-bold text-[var(--text-muted)] cursor-pointer"
                                      title="Back to product dropdown"
                                    >
                                      ↩
                                    </button>
                                  </div>
                                )}
                              </div>

                              <div>
                                <label
                                  htmlFor={`room-color-${idx}`}
                                  className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                                >
                                  Color
                                </label>
                                <input
                                  id={`room-color-${idx}`}
                                  type="text"
                                  autoComplete="off"
                                  value={room.color || ''}
                                  onChange={(e) => updateRoom(idx, 'color', e.target.value)}
                                  placeholder="e.g. SW 7015"
                                  className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`room-sheen-${idx}`}
                                  className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                                >
                                  Sheen
                                </label>
                                <select
                                  id={`room-sheen-${idx}`}
                                  autoComplete="off"
                                  value={cleanSheen}
                                  onChange={(e) => updateRoom(idx, 'sheen', e.target.value)}
                                  className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-semibold cursor-pointer"
                                >
                                  <option value="">Select Sheen...</option>
                                  {PAINT_SHEEN_OPTIONS.map((sheenOpt) => (
                                    <option key={sheenOpt} value={sheenOpt}>
                                      {sheenOpt}
                                    </option>
                                  ))}
                                  {hasCustomLegacySheen && cleanSheen && (
                                    <option value={cleanSheen}>{cleanSheen}</option>
                                  )}
                                </select>
                              </div>
                            </div>

                            <label className="flex items-center gap-2 pt-0.5 cursor-pointer text-xs text-[var(--text-muted)] font-semibold">
                              <input
                                type="checkbox"
                                checked={room.sp !== false}
                                onChange={(e) => updateRoom(idx, 'sp', e.target.checked)}
                                className="w-4 h-4 rounded"
                              />
                              <span>Show paint on estimate</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              data-add-blank-room-btn="true"
              onClick={() => handleAddRoom('')}
              className="w-full min-h-[44px] py-2.5 bg-[var(--bg)] hover:bg-[#FACC15]/10 border border-dashed border-[var(--editor-muted-card-border)] hover:border-[#FACC15]/60 rounded-xl text-xs font-extrabold text-[#FACC15] cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Add Room or Section</span>
            </button>
            </div>
          </section>

          {/* RESTORED QUICK-TAP PREP SECTION: Prep & Setup Checklist (Filtered by Interior / Exterior) */}
          <AccordionDrawer
            id="prep-checklist"
            title="Prep & Setup Checklist"
            subtitle={`Quick-tap ${jobType === 'EXTERIOR' ? 'Exterior' : 'Interior'} prep tasks, room prep & shopping flags`}
            badge={prepSummaryBadge}
            icon={<ClipboardCheck className="w-4 h-4" />}
            isOpen={openDrawers.prepChecklist}
            onToggle={() => toggleDrawer('prepChecklist')}
          >
            {/* Quick-Tap Job Prep & Setup Checklist (Filtered by Job Mode) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <label className="text-[10px] uppercase font-extrabold text-[#FACC15] tracking-wider">
                    {jobType === 'EXTERIOR' ? 'Exterior' : 'Interior'} Prep &amp; Setup Checklist
                  </label>
                  <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--editor-muted-card-border)] text-[var(--text-muted)]">
                    {jobType}
                  </span>
                </div>
                {hasAnyCheckedPrepLine(prepScope) && (
                  <button
                    type="button"
                    data-clear-prep-btn="true"
                    onClick={() => setPrepScope((prev) => clearChecklistPrepLines(prev))}
                    className="text-[10px] font-bold text-red-400 hover:underline cursor-pointer"
                  >
                    Clear Prep
                  </button>
                )}
              </div>

              <div className="space-y-2" data-prep-checklist-mode={jobType}>
                {filteredPrepCategories.map((category) => (
                  <div
                    key={category.id}
                    className="bg-[var(--bg)] border border-[var(--editor-muted-card-border)] rounded-xl p-2.5 space-y-2"
                  >
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                      <span>{category.icon}</span>
                      <span>{category.label}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {category.items.map((prepOption) => {
                        const checked = isPrepLineChecked(prepScope, prepOption);
                        return (
                          <button
                            key={prepOption.label}
                            type="button"
                            data-prep-option={prepOption.label}
                            aria-pressed={checked}
                            title={prepOption.scopeText}
                            onClick={() =>
                              setPrepScope((prev) => togglePrepScopeLine(prev, prepOption))
                            }
                            className={`min-h-[34px] text-[11px] px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
                              checked
                                ? 'bg-[#FACC15] text-[#111111] border-[#FACC15] font-black shadow-xs'
                                : 'bg-[var(--surface)] text-[var(--text)] border-[var(--editor-muted-card-border)] hover:border-[#FACC15]/60 font-semibold'
                            }`}
                          >
                            <span>{checked ? '✓' : '+'}</span>
                            <span>{prepOption.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <textarea
                rows={4}
                autoComplete="off"
                data-prep-scope-textarea="true"
                value={prepScope}
                onChange={(e) => setPrepScope(e.target.value)}
                placeholder="Selected prep scope lines appear here — or type custom prep notes..."
                className="w-full bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] rounded-xl p-2.5 text-xs leading-relaxed outline-none"
              />
            </div>

            {/* Per-Room Prep Checklists */}
            {rooms.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[var(--editor-muted-card-border)]/70">
                <div className="text-[10px] uppercase font-extrabold text-[var(--text-muted)] tracking-wider">
                  Per-Room Prep Checklist
                </div>
                {rooms.map((room, idx) => {
                  const selectedRoomPrep = Array.isArray(room.prep) ? room.prep : [];
                  const isRoomPrepOpen = !!expandedRoomPrep[idx];
                  return (
                    <div
                      key={idx}
                      className="bg-[var(--bg)] border border-[var(--editor-muted-card-border)] rounded-xl overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRoomPrep((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className="w-full min-h-[42px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-bold text-[var(--text)] truncate">
                            {room.n.trim() || `Room #${idx + 1}`}
                          </span>
                          {selectedRoomPrep.length > 0 && (
                            <span className="text-[9.5px] font-black px-1.5 py-0.5 rounded-full bg-[#FACC15]/15 text-[#FACC15] border border-[#FACC15]/35 shrink-0">
                              {selectedRoomPrep.length} selected
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-bold text-[var(--text-muted)] shrink-0">
                          {isRoomPrepOpen ? 'Hide' : 'Select'}
                        </span>
                      </button>

                      {!isRoomPrepOpen && selectedRoomPrep.length > 0 && (
                        <div className="px-3 pb-2 flex flex-wrap gap-1">
                          {selectedRoomPrep.map((item) => (
                            <span
                              key={item}
                              className="text-[9.5px] font-bold bg-[#FACC15]/15 text-[#FACC15] border border-[#FACC15]/35 px-1.5 py-0.5 rounded"
                            >
                              ✓ {item}
                            </span>
                          ))}
                        </div>
                      )}

                      {isRoomPrepOpen && (
                        <div className="p-2.5 border-t border-[var(--editor-muted-card-border)] space-y-2.5 bg-[var(--surface)]/60">
                          {filteredPrepCategories.map((category) => (
                            <div key={category.id} className="space-y-1.5">
                              <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                                <span>{category.icon}</span>
                                <span>{category.label}</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {category.items.map((prepOption) => {
                                  const isSelected = selectedRoomPrep.includes(prepOption.label);
                                  return (
                                    <button
                                      key={prepOption.label}
                                      type="button"
                                      title={prepOption.scopeText}
                                      onClick={() => toggleRoomPrepItem(idx, prepOption.label)}
                                      className={`min-h-[32px] text-[10.5px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer flex items-center gap-1 active:scale-95 ${
                                        isSelected
                                          ? 'bg-[#FACC15] text-[#111111] border-[#FACC15] font-black'
                                          : 'bg-[var(--bg)] text-[var(--text)] border-[var(--editor-muted-card-border)] hover:border-[#FACC15]/60 font-semibold'
                                      }`}
                                    >
                                      <span>{isSelected ? '✓' : '+'}</span>
                                      <span>{prepOption.label}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                          {selectedRoomPrep.length > 0 && (
                            <div className="flex justify-end pt-1 border-t border-[var(--editor-muted-card-border)]/60">
                              <button
                                type="button"
                                onClick={() => clearRoomPrepItems(idx)}
                                className="text-[10px] font-bold text-red-400 hover:underline cursor-pointer"
                              >
                                Clear room prep ({selectedRoomPrep.length})
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* General Scope Notes */}
            <div className="pt-2 border-t border-[var(--editor-muted-card-border)]/70">
              <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                General Scope Notes
              </label>
              <textarea
                rows={2}
                autoComplete="off"
                data-general-scope-textarea="true"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                placeholder="Apply 2 full coats of latex satin on walls, semi-gloss on baseboards and doors..."
                className="w-full bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] rounded-xl p-2.5 text-xs outline-none"
              />
            </div>

            {/* Shopping List Flags & Action */}
            <div className="bg-[var(--bg)] border border-[var(--editor-muted-card-border)] rounded-xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer font-bold text-[var(--text)]">
                  <input
                    type="checkbox"
                    data-customer-supplied-paint="true"
                    checked={customerSuppliedPaint}
                    onChange={(e) => setCustomerSuppliedPaint(e.target.checked)}
                    className="w-4 h-4 rounded"
                  />
                  <span>Customer Supplied Paint</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-bold text-[var(--text)]">
                  <input
                    type="checkbox"
                    data-customer-supplied-supplies="true"
                    checked={customerSuppliedSupplies}
                    onChange={(e) => setCustomerSuppliedSupplies(e.target.checked)}
                    className="w-4 h-4 rounded"
                  />
                  <span>Customer Supplied Supplies</span>
                </label>
              </div>

              {onSendToShoppingList && (
                <button
                  type="button"
                  data-job-send-shopping-btn="true"
                  onClick={handleTriggerShoppingList}
                  className="w-full min-h-[42px] py-2 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-400/50 text-emerald-200 font-extrabold text-xs rounded-xl cursor-pointer transition-transform active:scale-[0.99] flex items-center justify-center gap-2"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>Generate Materials &amp; Shopping List</span>
                </button>
              )}
            </div>
          </AccordionDrawer>

          {/* DEDICATED DRAWER: Repairs & Hourly Labor (Sky Blue Accent) */}
          <AccordionDrawer
            id="repairs-labor"
            title="Repairs & Hourly Labor"
            subtitle={
              repairs.length > 0
                ? formatRepairsSubtotalMeta(repairsBreakdown, repairRate, { compact: true }).replace(
                    ' × ',
                    ' @ '
                  )
                : `Drywall patches, caulking, wood filler, scraping (@ $${repairRate}/hr)`
            }
            badge={repairsSummaryBadge}
            icon={<Wrench className="w-4 h-4" />}
            variant="sky"
            isOpen={openDrawers.repairsSection}
            onToggle={() => toggleDrawer('repairsSection')}
          >
              {/* Repair Hourly Rate ($/hr) Setting */}
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <label
                      htmlFor="repair-hourly-rate"
                      className="text-[10px] uppercase font-extrabold text-[var(--accent)] tracking-wider"
                    >
                      Repair Hourly Rate ($/hr)
                    </label>
                    <AutoCustomTag
                      isCustom={repairRate !== savedDefaultRepairRate}
                      onReset={handleResetRepairRate}
                      resetTitle={`Reset to saved default ($${savedDefaultRepairRate}/hr)`}
                    />
                  </div>
                  <p className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                    Applied to all auto-calculated repair line items
                  </p>
                </div>
                <div className="relative w-28 shrink-0">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-black text-[var(--text-muted)] pointer-events-none">
                    $
                  </span>
                  <input
                    id="repair-hourly-rate"
                    data-repair-hourly-rate="true"
                    type="number"
                    min="0"
                    step="1"
                    inputMode="decimal"
                    autoComplete="off"
                    value={repairRate || ''}
                    onChange={(e) => setRepairRate(Math.max(0, parseFloat(e.target.value) || 0))}
                    placeholder={String(savedDefaultRepairRate)}
                    className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg pl-6 pr-8 py-1.5 text-sm font-black outline-none tabular-nums"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-[var(--text-muted)] pointer-events-none">
                    /hr
                  </span>
                </div>
              </div>

              {/* Quick-Add Repair Presets (Filtered by Interior / Exterior) */}
              <div className="space-y-1.5">
                <span className="text-[9.5px] uppercase font-extrabold text-[var(--text-muted)] tracking-wider block">
                  Quick-Add {jobType === 'EXTERIOR' ? 'Exterior' : 'Interior'} Repairs
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {filteredRepairPresets.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleAddPresetRepair(preset)}
                      className="min-h-[32px] text-[10.5px] px-2.5 py-1 rounded-lg border bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:border-[var(--accent)] font-semibold cursor-pointer active:scale-95 transition-all"
                    >
                      + {preset.label} ({preset.defaultHours}h)
                    </button>
                  ))}
                </div>
              </div>

              {/* Individual Repair Line Items */}
              {repairs.length === 0 ? (
                <div
                  data-empty-repairs="true"
                  className="bg-[var(--bg)] border border-dashed border-[var(--border)] rounded-xl p-4 text-center space-y-1"
                >
                  <p className="text-xs font-bold text-[var(--text)]">No repairs added yet</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Tap a quick-add repair above or press <strong className="text-[var(--accent)]">+ Add Repair</strong> below.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {repairs.map((rep, idx) => {
                    const repHours = Math.max(0, parseFloat(String(rep.h)) || 0);
                    const repMats = Math.max(0, parseFloat(String(rep.m)) || 0);
                    const lineTotal = computeRepairLineTotal(rep, repairRate);
                    const isFlatPrice = isRepairFlatPriced(rep);
                    return (
                      <div
                        key={idx}
                        data-repair-item={idx}
                        data-repair-flat={isFlatPrice ? 'true' : 'false'}
                        className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] space-y-2.5"
                      >
                        {/* Top Row: Description + Remove */}
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <label
                              htmlFor={`repair-desc-${idx}`}
                              className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                            >
                              Repair Description / Scope
                            </label>
                            <input
                              id={`repair-desc-${idx}`}
                              type="text"
                              autoComplete="off"
                              value={rep.d}
                              onChange={(e) => updateRepair(idx, 'd', e.target.value)}
                              placeholder="e.g. Drywall patch, caulking, wood filler, scraping"
                              className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removeRepair(idx)}
                            aria-label="Remove repair"
                            className="mt-5 min-w-[34px] min-h-[34px] flex items-center justify-center text-red-400 hover:bg-red-500/15 rounded-lg cursor-pointer shrink-0 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Bottom Row: Hours, Repair Materials ($), Editable Line Total ($) */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          <div className="min-w-0">
                            <label
                              htmlFor={`repair-hours-${idx}`}
                              className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                            >
                              Est. Hours
                            </label>
                            <input
                              id={`repair-hours-${idx}`}
                              type="number"
                              min="0"
                              step="0.25"
                              inputMode="decimal"
                              autoComplete="off"
                              value={isFlatPrice || rep.h === 0 ? '' : rep.h}
                              onChange={(e) => handleRepairHoursChange(idx, e.target.value)}
                              placeholder={isFlatPrice ? '—' : '1.5'}
                              className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none tabular-nums"
                            />
                          </div>

                          <div className="min-w-0">
                            <label
                              htmlFor={`repair-mats-${idx}`}
                              className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                            >
                              Materials ($)
                            </label>
                            <div className="relative">
                              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[var(--text-muted)] pointer-events-none">
                                $
                              </span>
                              <input
                                id={`repair-mats-${idx}`}
                                type="number"
                                min="0"
                                step="1"
                                inputMode="decimal"
                                autoComplete="off"
                                value={rep.m ? rep.m : ''}
                                onChange={(e) => handleRepairMaterialsChange(idx, e.target.value)}
                                placeholder="0"
                                className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg pl-5 pr-2 py-1.5 text-xs font-bold outline-none tabular-nums"
                              />
                            </div>
                          </div>

                          <div className="col-span-2 sm:col-span-1 min-w-0">
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label
                                htmlFor={`repair-total-${idx}`}
                                className="text-[9px] uppercase font-bold text-[var(--text-muted)] whitespace-nowrap"
                              >
                                Line Total ($)
                              </label>
                              <AutoCustomTag
                                testId={`repair-line-${idx}`}
                                isCustom={isFlatPrice}
                                customLabel="Flat"
                                onReset={() => handleResetRepairLineTotal(idx)}
                                resetTitle="Switch back to Hourly Mode (Hours × Rate + Materials)"
                              />
                            </div>
                            <div className="relative">
                              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-black text-[var(--accent)] pointer-events-none">
                                $
                              </span>
                              <input
                                id={`repair-total-${idx}`}
                                type="number"
                                min="0"
                                step="1"
                                inputMode="decimal"
                                autoComplete="off"
                                value={lineTotal || ''}
                                onChange={(e) => handleRepairLineTotalChange(idx, e.target.value)}
                                placeholder="0"
                                className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--accent)] rounded-lg pl-5 pr-2 py-1.5 text-xs font-black outline-none tabular-nums"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)] pt-1 border-t border-[var(--border)]/50">
                          <span className="tabular-nums">
                            {isFlatPrice
                              ? 'Flat-rate repair'
                              : `${formatRepairHours(repHours)}h × $${repairRate}/hr${
                                  repMats > 0 ? ` + $${Math.round(repMats)} mats` : ''
                                } = $${lineTotal}`}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            {!isFlatPrice && (
                              <button
                                type="button"
                                data-convert-repair-flat={idx}
                                onClick={() => handleConvertRepairToFlat(idx)}
                                className="min-h-[26px] px-2 py-0.5 rounded-md bg-amber-500/12 hover:bg-amber-500/22 border border-amber-400/40 text-amber-300 text-[9.5px] font-extrabold cursor-pointer active:scale-95 transition-all whitespace-nowrap"
                              >
                                Switch to Flat Price (Hide Hours)
                              </button>
                            )}
                            <span className="font-bold text-[var(--text)] tabular-nums">
                              ${lineTotal.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* + Add Repair Button */}
              <button
                type="button"
                data-add-repair-btn="true"
                onClick={handleAddRepair}
                className="w-full min-h-[42px] py-2 bg-[var(--bg)] hover:bg-[var(--border)]/40 border border-dashed border-[var(--border)] hover:border-[var(--accent)] rounded-xl text-xs font-extrabold text-[var(--accent)] cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>Add Repair</span>
              </button>

              {/* Repairs Section Subtotal */}
              <div
                data-repairs-subtotal="true"
                className="bg-[var(--bg)] border border-[var(--accent)]/40 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="text-[9.5px] uppercase font-extrabold text-[var(--accent)] tracking-wider block">
                    Repairs Subtotal
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {formatRepairsSubtotalMeta(repairsBreakdown, repairRate)}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-base font-black text-[var(--accent)] tabular-nums">
                    ${repairLaborSubtotal.toLocaleString()}
                  </span>
                </div>
              </div>
            </AccordionDrawer>

            {/* SINGLE CLEAN INPUT: Other Materials & Sundries ($) */}
            <div
              data-other-materials-sundries="true"
              className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] rounded-2xl px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5"
            >
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="other-materials-sundries-input"
                  className="text-xs sm:text-[13px] font-extrabold text-[var(--text)] leading-snug block"
                >
                  Other Materials &amp; Sundries ($)
                </label>
                <span className="text-[10.5px] text-[var(--text-muted)] block mt-0.5">
                  {matsIncluded
                    ? 'Materials Included ($0) is checked below'
                    : 'Optional flat amount added to total & 50% deposit'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!matsIncluded && sunVal > 0 && (
                  <button
                    type="button"
                    data-other-materials-clear="true"
                    onClick={() => setSunVal(0)}
                    className="text-[10.5px] font-bold text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <div className="relative w-28">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-black text-[var(--accent)] pointer-events-none">
                    $
                  </span>
                  <input
                    id="other-materials-sundries-input"
                    data-other-materials-sundries-input="true"
                    type="number"
                    min="0"
                    step="1"
                    inputMode="decimal"
                    autoComplete="off"
                    disabled={matsIncluded}
                    value={sunVal || ''}
                    onChange={(e) => setSunVal(Math.max(0, parseFloat(e.target.value) || 0))}
                    placeholder="0"
                    className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl pl-6 pr-2.5 py-1.5 text-sm font-black outline-none disabled:opacity-45 tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* VISUAL ZONE 3: COATINGS, TERMS & NOTES */}
          <div data-editor-zone="coatings-terms-notes" className="space-y-2.5">
            <EditorZoneHeader id="coatings-terms-notes" label="Coatings, Terms & Notes" />

            {/* Whole-Gallon Coatings Summary (Emerald Green Accent) */}
            <section
              data-coatings-summary-bar="true"
              data-coatings-totaler="true"
              className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] border-l-4 border-l-[#34D399] rounded-2xl overflow-hidden"
            >
              <div className="px-3.5 py-2.5 bg-[#34D399]/[0.07] border-b border-[#34D399]/20 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#34D399]/15 border border-[#34D399]/35 text-[#34D399] flex items-center justify-center shrink-0">
                    <Paintbrush className="w-3.5 h-3.5 shrink-0" />
                  </span>
                  <span className="text-xs font-black uppercase text-[#34D399] tracking-wider">
                    Whole-Gallon Coatings Summary
                  </span>
                </div>
                <span className="text-[10px] font-bold text-[var(--text-muted)]">
                  Always rounds up to the next full gallon
                </span>
              </div>

              <div className="p-3 space-y-2.5">
                <div className="grid grid-cols-1 min-[350px]:grid-cols-2 sm:grid-cols-3 gap-2">
                  {/* Rounded-Up Whole Gallons */}
                  <div className="min-[350px]:col-span-2 sm:col-span-1 bg-[var(--bg)] rounded-xl p-2 border border-[var(--editor-muted-card-border)] space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)]">
                        Billed Gallons
                      </span>
                      <AutoCustomTag
                        testId="project-gallons"
                        isCustom={hasAnyCustomRoomGallons}
                        resetTitle="Clear all room gallon overrides"
                        onReset={resetAllRoomGallonsToAuto}
                      />
                    </div>
                    <div className="flex items-baseline justify-between gap-1.5">
                      <span
                        data-totaler-rounded-gallons="true"
                        className="text-sm sm:text-base font-black text-[#34D399] tabular-nums"
                      >
                        {totalPaintGals} {totalPaintGals === 1 ? 'Full Gal' : 'Full Gals'}
                      </span>
                      {exactPaintGals > 0 && exactPaintGals !== totalPaintGals && (
                        <span className="text-[9.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                          {formatExactGallons(exactPaintGals)} → {totalPaintGals}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Rate ($/gal) — Mode-Aware Default (Interior $70 / Exterior $75, Editable in Settings) */}
                  <div className="bg-[var(--bg)] rounded-xl p-2 border border-[var(--editor-muted-card-border)] space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label
                        htmlFor="paint-price-per-gal"
                        className="text-[8.5px] uppercase font-bold text-[var(--text-muted)]"
                      >
                        Rate ($/gal)
                      </label>
                      <AutoCustomTag
                        testId="paint-gal-rate"
                        isCustom={manualPaintPrice}
                        resetTitle={`Reset to ${jobType === 'EXTERIOR' ? 'exterior' : 'interior'} default ($${activeDefaultGalRate}/gal)`}
                        onReset={() => {
                          setPaintPricePerGal(activeDefaultGalRate);
                          setManualPaintPrice(false);
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-bold text-[var(--text-muted)]">$</span>
                      <input
                        id="paint-price-per-gal"
                        type="number"
                        inputMode="decimal"
                        autoComplete="off"
                        value={paintPricePerGal}
                        onChange={(e) => {
                          const nextVal = parseFloat(e.target.value) || 0;
                          setPaintPricePerGal(nextVal);
                          setManualPaintPrice(nextVal !== activeDefaultGalRate);
                        }}
                        className="w-full min-h-[30px] bg-[var(--surface)] border border-[var(--border)] rounded-md px-2 py-0.5 text-xs font-black text-[var(--text)] outline-none tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Coatings Total ($) — Editable with Auto / Custom Reset */}
                  <div className="bg-[var(--bg)] rounded-xl p-2 border border-[var(--editor-muted-card-border)] space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label
                        htmlFor="coatings-total-input"
                        className="text-[8.5px] uppercase font-bold text-[var(--text-muted)]"
                      >
                        Coatings ($)
                      </label>
                      {!matsIncluded && (
                        <AutoCustomTag
                          testId="coatings-cost"
                          isCustom={!autoCalcCoatings}
                          resetTitle="Reset coatings total to Whole Gallons × Rate"
                          onReset={() => {
                            setAutoCalcCoatings(true);
                            setMatVal(autoCoatingsCost);
                          }}
                        />
                      )}
                    </div>
                    {matsIncluded ? (
                      <div className="text-sm font-black text-[#34D399] pt-0.5">INCLUDED</div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-bold text-[#34D399]">$</span>
                        <input
                          id="coatings-total-input"
                          type="number"
                          inputMode="decimal"
                          autoComplete="off"
                          value={autoCalcCoatings ? autoCoatingsCost : matVal}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setMatVal(val);
                            setAutoCalcCoatings(false);
                          }}
                          className="w-full min-h-[30px] bg-[var(--surface)] border border-[var(--border)] rounded-md px-2 py-0.5 text-xs font-black text-[#34D399] outline-none tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-[#34D399]">
                    <input
                      type="checkbox"
                      checked={matsIncluded}
                      onChange={(e) => setMatsIncluded(e.target.checked)}
                      className="w-4 h-4 rounded"
                    />
                    <span>Materials Included ($0)</span>
                  </label>
                  {!matsIncluded && (
                    <span className="text-[10.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                      {totalPaintGals} full gal × ${paintPricePerGal}/gal = ${autoCoatingsCost}
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* DRAWER 2: Discounts (% / $), Tax & 50% Deposit / Payment Terms */}
            <AccordionDrawer
              id="pricing-terms"
              title="Discounts (% / $), Tax & 50% Deposit / Payment Terms"
              subtitle="Discounts, labor rate, tax, deposit, payments & signature"
              badge={pricingSummaryBadge}
              icon={<Percent className="w-4 h-4" />}
              variant="muted"
              isOpen={openDrawers.pricingTerms}
              onToggle={() => toggleDrawer('pricingTerms')}
            >
              {/* Labor Rate ($/sqft) */}
              <div className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold text-[var(--accent)] uppercase tracking-wider block">
                    Labor Rate ($/sqft)
                  </span>
                  <span className="text-[10.5px] text-[var(--text-muted)]">
                    Used for Sq Ft auto-calculated room pricing
                  </span>
                </div>
                <input
                  type="number"
                  step="0.05"
                  inputMode="decimal"
                  autoComplete="off"
                  value={paintRate}
                  onChange={(e) => handlePaintRateChange(e.target.value)}
                  className="w-28 min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold tabular-nums"
                />
              </div>
              {/* Discounts (% / $) */}
              <div className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold text-[var(--accent)] uppercase tracking-wider">
                    Discounts (% / $)
                  </span>
                  {discountAmount > 0 && (
                    <span className="text-xs font-black text-emerald-400 tabular-nums">
                      -${discountAmount.toLocaleString()}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                      Reason
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      value={discLabel}
                      onChange={(e) => setDiscLabel(e.target.value)}
                      placeholder="Package Discount"
                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                      Type
                    </label>
                    <select
                      autoComplete="off"
                      value={discType}
                      onChange={(e) => setDiscType(e.target.value as 'PCT' | 'FLAT')}
                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none cursor-pointer"
                    >
                      <option value="PCT">% Off</option>
                      <option value="FLAT">$ Off</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                      Amount
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      autoComplete="off"
                      value={disc}
                      onChange={(e) => setDisc(parseFloat(e.target.value) || 0)}
                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Sales Tax (%) */}
              <div className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold text-[var(--accent)] uppercase tracking-wider">
                    Sales Tax (Optional)
                  </span>
                  <span className="text-xs font-extrabold text-[var(--text)] tabular-nums">
                    {taxAmount > 0 ? `+$${taxAmount.toLocaleString()}` : '$0 (Tax Exempt)'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="25"
                      inputMode="decimal"
                      autoComplete="off"
                      value={taxRate || ''}
                      onChange={(e) => setTaxRate(Math.max(0, parseFloat(e.target.value) || 0))}
                      placeholder="0"
                      className="w-20 min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs font-bold text-center outline-none tabular-nums"
                    />
                    <span className="text-xs font-bold text-[var(--text-muted)]">%</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[0, 5, 5.5].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTaxRate(preset)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                          effectiveTaxRate === preset
                            ? 'bg-[var(--accent)] text-[#111111] border-[var(--accent)] font-black'
                            : 'bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
                        }`}
                      >
                        {preset === 0 ? '0% Exempt' : `${preset}%`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 50% Deposit, Payment Terms & Payments Ledger */}
              <div className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold text-[var(--accent)] uppercase tracking-wider">
                    50% Deposit &amp; Payment Terms
                  </span>
                  <span className="text-xs font-black text-[var(--accent)] tabular-nums">
                    50% Deposit: ${fiftyPercentDeposit.toLocaleString()}
                  </span>
                </div>

                {/* Live Financial Breakdown Strip */}
                <div className="grid grid-cols-3 gap-2 bg-[var(--surface)] p-2.5 rounded-xl border border-[var(--border)] text-center">
                  <div>
                    <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                      Total
                    </span>
                    <span className="text-xs sm:text-sm font-black text-[var(--text)] tabular-nums">
                      ${grossTotal.toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                      Paid
                    </span>
                    <span className="text-xs sm:text-sm font-black text-[#30d158] tabular-nums">
                      ${totalPaid.toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                      Balance Due
                    </span>
                    <span className="text-xs sm:text-sm font-black text-red-400 tabular-nums">
                      ${balanceDue.toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Payment Terms Note */}
                <div>
                  <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                    Payment Terms (Optional override for PDF)
                  </label>
                  <textarea
                    rows={2}
                    autoComplete="off"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="Default: A 50% deposit is requested on the first day to initiate work. Remaining balance due upon completion."
                    className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
                  />
                </div>

                {/* PDF Total Display Toggles */}
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs pt-1 border-t border-[var(--border)]/60">
                  <label className="flex items-center gap-2 cursor-pointer text-[var(--text)] font-semibold">
                    <input
                      type="checkbox"
                      checked={showLaborTotal}
                      onChange={(e) => setShowLaborTotal(e.target.checked)}
                      className="w-4 h-4 rounded"
                    />
                    <span>Show Labor Total on PDF</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-[var(--accent-secondary)] font-semibold">
                    <input
                      type="checkbox"
                      checked={showOverallTotal}
                      onChange={(e) => setShowOverallTotal(e.target.checked)}
                      className="w-4 h-4 rounded"
                    />
                    <span>Show Overall Total on Estimate PDF</span>
                  </label>
                </div>

                {/* Payments Ledger Quick Actions */}
                <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 pt-1 border-t border-[var(--border)]/60">
                  <button
                    type="button"
                    onClick={logFiftyPercentDeposit}
                    className="min-h-[38px] py-2 px-3 bg-[var(--accent-secondary)] text-white text-xs font-bold rounded-xl cursor-pointer active:scale-95 transition-transform"
                  >
                    ⚡ Log 50% Deposit (${fiftyPercentDeposit.toLocaleString()})
                  </button>
                  <button
                    type="button"
                    onClick={markJobPaid}
                    className="min-h-[38px] py-2 px-3 bg-[var(--accent-tertiary)] text-[#081c0d] text-xs font-extrabold rounded-xl cursor-pointer active:scale-95 transition-transform"
                  >
                    ✔ Mark Paid &amp; Close
                  </button>
                </div>

                {payments.map((p, idx) => (
                  <div
                    key={idx}
                    className="flex gap-2 items-center bg-[var(--surface)] p-2 rounded-lg border border-[var(--border)]"
                  >
                    <input
                      type="date"
                      autoComplete="off"
                      value={p.date}
                      onChange={(e) => {
                        const updated = [...payments];
                        updated[idx].date = e.target.value;
                        setPayments(updated);
                      }}
                      className="bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-md px-2 py-1.5 text-xs outline-none"
                    />
                    <input
                      type="number"
                      inputMode="decimal"
                      autoComplete="off"
                      value={p.amt || ''}
                      onChange={(e) => {
                        const updated = [...payments];
                        updated[idx].amt = parseFloat(e.target.value) || 0;
                        setPayments(updated);
                      }}
                      placeholder="Amount"
                      className="flex-1 min-w-0 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-md px-2 py-1.5 text-xs outline-none font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setPayments(payments.filter((_, i) => i !== idx))}
                      aria-label="Remove payment"
                      className="text-red-400 hover:bg-red-500/10 p-1.5 rounded-lg cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={handleAddPayment}
                  className="w-full min-h-[38px] py-1.5 bg-[var(--surface)] hover:bg-[var(--border)]/50 border border-dashed border-[var(--border)] rounded-xl text-xs font-bold text-[var(--accent)] cursor-pointer"
                >
                  + Add Custom Payment
                </button>
              </div>

              {/* Client Signature & Authorization */}
              <div className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold text-[var(--text)] uppercase tracking-wider">
                    ✍️ Client Signature Approval
                  </span>
                  {clientSig && (
                    <span className="text-[10px] font-bold text-[#30d158]">✔ Verified</span>
                  )}
                </div>

                <div className="bg-[#07080a] border border-[var(--border)] rounded-xl p-2 text-center">
                  <canvas
                    ref={canvasRef}
                    width={360}
                    height={120}
                    onMouseDown={handleStartDraw}
                    onMouseMove={handleDraw}
                    onMouseUp={handleStopDraw}
                    onTouchStart={handleStartDraw}
                    onTouchMove={handleDraw}
                    onTouchEnd={handleStopDraw}
                    className="w-full h-28 touch-none bg-black rounded-lg cursor-crosshair"
                  />
                  <div className="text-[10px] text-[var(--text-muted)] font-semibold mt-1">
                    Sign with finger or stylus above
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={clearSignature}
                    className="min-h-[38px] py-1.5 px-3 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-bold text-xs rounded-xl cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={lockInPersonSignature}
                    className="flex-1 min-h-[38px] py-1.5 bg-[var(--accent-tertiary)] text-[#081c0d] font-extrabold text-xs rounded-xl cursor-pointer"
                  >
                    ✔ Lock In-Person Signature
                  </button>
                </div>

                <button
                  type="button"
                  onClick={lockRemoteApproval}
                  className="w-full min-h-[38px] py-2 bg-[var(--accent-secondary)] text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  📧 Mark Electronically Approved (Remote Email / SMS)
                </button>

                {clientSig && (
                  <div className="bg-white p-2 rounded-lg text-center border border-[var(--border)]">
                    <img src={clientSig} alt="Client Signature" className="max-h-12 mx-auto" />
                    <span className="text-[9.5px] text-green-700 font-bold block mt-1">
                      ✔ Signature Verified in Project File
                    </span>
                  </div>
                )}
              </div>
            </AccordionDrawer>

            {/* DRAWER 3: Internal Job Notes (Private — Never Printed on Customer PDFs) */}
            <AccordionDrawer
              id="internal-notes"
              title="Internal Job Notes"
              subtitle="Private actual spend, mileage & notes — never printed on customer PDF"
              badge={notesSummaryBadge}
              icon={<Lock className="w-4 h-4" />}
              variant="muted"
              isOpen={openDrawers.internalNotes}
              onToggle={() => toggleDrawer('internalNotes')}
            >
              <div className="space-y-3">
                {/* Private Actual Spend & Mileage (Tax Tracking Only) */}
                <div
                  data-internal-actual-spend-box="true"
                  className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#FACC15]">
                      Private Actual Spend &amp; Mileage (Tax Only)
                    </span>
                    <AutoCustomTag
                      testId="mileage-rt"
                      isCustom={manualMiles}
                      resetTitle="Recalculate round-trip mileage from 2119 Barton Ave, West Bend, WI"
                      onReset={() => {
                        const combinedAddr = formatAddressParts({
                          street: clientStreet,
                          city: clientCity,
                          state: clientStreet || clientCity || clientZip ? 'WI' : '',
                          zip: clientZip,
                        });
                        const recalced = estimateRoundTripMilesFromHomeBase(
                          combinedAddr,
                          combinedAddr === (customer.address || '').trim() ? customer.lat : undefined,
                          combinedAddr === (customer.address || '').trim() ? customer.lng : undefined
                        );
                        setManualMiles(false);
                        setRtMiles(recalced);
                        onToast(`✔ Round-trip mileage reset: ${recalced} mi`);
                      }}
                    />
                  </div>

                  {/* Field 1: Actual Paint & Materials Paid ($) */}
                  <div>
                    <label
                      htmlFor="internal-actual-materials-paid"
                      className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                    >
                      Actual Paint &amp; Materials Paid ($)
                    </label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--text-muted)]">
                        $
                      </span>
                      <input
                        id="internal-actual-materials-paid"
                        data-internal-actual-materials="true"
                        type="number"
                        step="0.01"
                        min="0"
                        inputMode="decimal"
                        autoComplete="off"
                        value={actualMaterialsPaid}
                        onChange={(e) => setActualMaterialsPaid(e.target.value)}
                        placeholder="0.00 (out-of-pocket store spend)"
                        className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[#FACC15] text-[var(--text)] rounded-lg pl-6 pr-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                      />
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)] mt-1">
                      What you actually paid at Sherwin-Williams/stores (separate from customer-billed $70/$75/gal).
                    </p>
                  </div>

                  {/* Fields 2 & 3: Round-Trip Miles + Job Days / Trips */}
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-2.5 items-end">
                    <div>
                      <label
                        htmlFor="internal-rt-miles"
                        className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                      >
                        Round-Trip Miles (from 2119 Barton Ave, West Bend, WI)
                      </label>
                      <input
                        id="internal-rt-miles"
                        data-internal-rt-miles="true"
                        type="number"
                        step="0.5"
                        min="0"
                        inputMode="decimal"
                        autoComplete="off"
                        value={rtMiles === 0 && !manualMiles ? '' : Math.round(rtMiles * 10) / 10}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setRtMiles(0);
                            setManualMiles(true);
                            return;
                          }
                          const val = Math.max(0, parseFloat(raw) || 0);
                          setRtMiles(val);
                          setManualMiles(true);
                        }}
                        placeholder="Auto"
                        className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[#38BDF8] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="internal-job-days"
                        className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                      >
                        Job Days / Trips
                      </label>
                      <input
                        id="internal-job-days"
                        data-internal-job-days="true"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        value={workDaysInput}
                        placeholder="1"
                        onFocus={(e) => {
                          const el = e.currentTarget;
                          justFocusedWorkDaysRef.current = true;
                          el.select();
                          requestAnimationFrame(() => {
                            try {
                              el.setSelectionRange(0, el.value.length);
                            } catch {
                              // Ignore selection errors on unsupported inputs
                            }
                          });
                        }}
                        onMouseUp={(e) => {
                          if (justFocusedWorkDaysRef.current) {
                            e.preventDefault();
                            justFocusedWorkDaysRef.current = false;
                          }
                        }}
                        onChange={(e) => {
                          justFocusedWorkDaysRef.current = false;
                          const digitsOnly = e.target.value.replace(/[^\d]/g, '');
                          setWorkDaysInput(digitsOnly);
                          if (digitsOnly !== '') {
                            const parsed = parseInt(digitsOnly, 10);
                            if (Number.isFinite(parsed) && parsed >= 0) {
                              setWorkDays(parsed);
                            }
                          }
                        }}
                        onBlur={() => {
                          justFocusedWorkDaysRef.current = false;
                          const committed = commitWorkDaysDraft(workDaysInput);
                          setWorkDays(committed);
                          setWorkDaysInput(String(committed));
                        }}
                        className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[#38BDF8] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Auto-multiplied Total Driving Miles Summary */}
                  <div
                    data-internal-mileage-summary="true"
                    className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-lg px-2.5 py-2 text-[11px]"
                  >
                    <span className="font-bold text-[var(--text)] tabular-nums">
                      Total Miles: <strong className="text-[#38BDF8]">{totalTripMiles.toFixed(1)} mi</strong>{' '}
                      <span className="text-[var(--text-muted)] font-normal">
                        ({(Math.round(rtMiles * 10) / 10).toFixed(1)} × {effectiveWorkDays}{' '}
                        {effectiveWorkDays === 1 ? 'trip' : 'trips'})
                      </span>
                    </span>
                    <span className="font-black text-[#34D399] tabular-nums">
                      Est. IRS: ${estMileageDeduction} (@ ${formatIrsRate(effectiveIrsRate)}/mi)
                    </span>
                  </div>
                </div>

                {/* Private Text Notes */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="estimate-internal-notes"
                    className="text-[10px] uppercase font-bold text-[var(--text-muted)] block"
                  >
                    Private Notes (Not on PDF)
                  </label>
                  <textarea
                    id="estimate-internal-notes"
                    rows={4}
                    autoComplete="off"
                    value={internalNotes}
                    onChange={(e) => setInternalNotes(e.target.value)}
                    placeholder="Private notes about the job, gate codes, crew reminders, materials, or client preferences..."
                    className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl p-2.5 text-sm sm:text-xs leading-relaxed outline-none"
                  />
                </div>
              </div>
            </AccordionDrawer>
          </div>
        </div>

        {/* ZONE 3: Sticky Bottom Summary (Live Estimate Total + Rounded Whole Gallons) & Single Primary Button */}
        <footer
          data-sticky-estimate-bar="true"
          className="shrink-0 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] px-3.5 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.3)] z-20"
        >
          <div className="flex items-center justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0 shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] leading-tight">
                  {activeDocMode === 'FINAL_BILL'
                    ? totalPaid > 0
                      ? 'Balance Due'
                      : 'Final Bill'
                    : 'Estimate Total'}
                </span>
                <span
                  data-live-rounded-gallons="true"
                  className="text-[9.5px] font-black px-1.5 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)] tabular-nums leading-none whitespace-nowrap"
                >
                  {totalPaintGals} {totalPaintGals === 1 ? 'Gal' : 'Gals'}
                </span>
              </div>
              <div
                data-live-estimate-total="true"
                className={`text-xl sm:text-2xl font-black tabular-nums leading-tight mt-0.5 ${
                  activeDocMode === 'FINAL_BILL' ? 'text-[#30d158]' : 'text-[var(--text)]'
                }`}
              >
                ${(activeDocMode === 'FINAL_BILL' && totalPaid > 0 ? balanceDue : grossTotal).toLocaleString()}
              </div>
              {activeDocMode === 'FINAL_BILL' && totalPaid > 0 && (
                <div className="text-[9.5px] font-bold text-[var(--text-muted)] tabular-nums leading-tight">
                  Gross ${grossTotal.toLocaleString()} • Paid -${totalPaid.toLocaleString()}
                </div>
              )}
            </div>

            <button
              type="button"
              data-save-preview-pdf-btn="true"
              onClick={() =>
                handleSaveAndPreview(activeDocMode === 'FINAL_BILL' ? 'BILL' : 'ESTIMATE')
              }
              className={`min-h-[46px] flex-1 max-w-[260px] px-3 sm:px-5 py-2.5 rounded-xl font-black text-[11.5px] min-[390px]:text-xs sm:text-[13px] leading-tight tracking-tight shadow-lg cursor-pointer active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 text-center ${
                activeDocMode === 'FINAL_BILL'
                  ? 'bg-[#30d158] hover:opacity-95 text-[#081c0d]'
                  : 'bg-[#f1c40f] hover:bg-[#e5ba0e] text-[#111111]'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0 hidden min-[390px]:block" />
              <span>
                {activeDocMode === 'FINAL_BILL'
                  ? 'Save & Preview Final Bill PDF'
                  : 'Save & Preview Estimate PDF'}
              </span>
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
};
