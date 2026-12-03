import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarPlus,
  ChevronDown,
  ClipboardCheck,
  CloudSun,
  Contact,
  Copy,
  FileText,
  Lock,
  MoreVertical,
  Paintbrush,
  Percent,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import {
  Customer,
  JobProject,
  ProjectDocMode,
  ProjectDocumentSnapshot,
  RoomArea,
  RepairItem,
  PaymentEntry,
  SystemConstants,
} from '../../types';
import {
  PAINT_PRODUCT_OPTIONS,
  PAINT_SHEEN_OPTIONS,
  PREP_CHECKLIST_CATEGORIES,
  SURFACE_REPAIR_PRESETS,
  normalizePipelineStage,
  isPrepLineChecked,
  togglePrepScopeLine,
  hasAnyCheckedPrepLine,
  clearChecklistPrepLines,
  cleanOptionalSpec,
  computeRoomSqft,
  computeRoomGallons,
  parseAddressParts,
  formatAddressParts,
  createBlankDocumentSnapshot,
  deepCloneDocumentSnapshot,
  getEstimateSnapshot,
  getFinalBillSnapshot,
} from '../../utils/projectHelpers';
import {
  HOME_BASE,
  haversineMiles,
  resolveApproxWisconsinCoords,
} from '../../utils/mapHelpers';
import { exportSingleCustomerJobIcs } from '../../utils/calendarIcs';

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
  onDuplicateJob?: (sourceJob: JobProject, customerOverride?: Customer) => void;
  onDeleteJob?: (jobId: number, customerOverride?: Customer) => void;
  onSendToShoppingList?: (customer: Customer, job: JobProject) => void;
  onShareBusinessCard?: () => void;
  onToast: (msg: string) => void;
}

const createBlankRoom = (): RoomArea => ({
  n: '',
  r: 0,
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
  if (!snap.matVal || snap.matVal <= 0) return true;
  const gals = (snap.rooms || []).reduce(
    (sum, r) => sum + computeRoomGallons(r, spreadRate || 350),
    0
  );
  const autoCost = Math.round(gals * (paintPricePerGal || 65));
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

interface AccordionDrawerProps {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  icon: React.ReactNode;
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
  isOpen,
  onToggle,
  children,
}) => (
  <section
    data-accordion-id={id}
    data-accordion-open={isOpen ? 'true' : 'false'}
    className="bg-[var(--surface-subtle)]/75 border border-[var(--border)] rounded-2xl overflow-hidden transition-colors"
  >
    <button
      type="button"
      id={`accordion-trigger-${id}`}
      aria-expanded={isOpen}
      aria-controls={`accordion-panel-${id}`}
      onClick={onToggle}
      className="w-full min-h-[52px] px-3.5 py-3 flex items-center justify-between gap-2.5 text-left hover:bg-[var(--border)]/30 active:bg-[var(--border)]/45 transition-colors cursor-pointer"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="w-8 h-8 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] flex items-center justify-center shrink-0">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs sm:text-[13px] font-extrabold text-[var(--text)] leading-snug truncate">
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
          <span className="max-w-[125px] truncate text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)]">
            {badge}
          </span>
        )}
        <ChevronDown
          className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[var(--accent)]' : ''
          }`}
        />
      </div>
    </button>

    {isOpen && (
      <div
        id={`accordion-panel-${id}`}
        role="region"
        aria-labelledby={`accordion-trigger-${id}`}
        className="px-3.5 pb-4 pt-3 border-t border-[var(--border)] space-y-3.5 bg-[var(--surface)]/55"
      >
        {children}
      </div>
    )}
  </section>
);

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
  onDuplicateJob,
  onDeleteJob,
  onSendToShoppingList,
  onShareBusinessCard,
  onToast,
}) => {
  // Independent Estimate & Final Bill snapshots
  const initEstSnap = job
    ? getEstimateSnapshot(job)
    : createBlankDocumentSnapshot(constants.repairRate || 75);
  const initExistingBill = job ? getFinalBillSnapshot(job) : null;
  const startInBill = initialDocMode === 'FINAL_BILL';
  const initCopiedFromEst = startInBill && !initExistingBill;
  const initBillSnap = startInBill
    ? initExistingBill || deepCloneDocumentSnapshot(initEstSnap)
    : initExistingBill;
  const initialActiveSnap = startInBill && initBillSnap ? initBillSnap : initEstSnap;

  const [activeDocMode, setActiveDocMode] = useState<ProjectDocMode>(initialDocMode);
  const [estimateDraft, setEstimateDraft] = useState<ProjectDocumentSnapshot>(initEstSnap);
  const [finalBillDraft, setFinalBillDraft] = useState<ProjectDocumentSnapshot | null>(
    initBillSnap
  );
  const [copiedFromEstimateBanner, setCopiedFromEstimateBanner] =
    useState<boolean>(initCopiedFromEst);

  // Top-right "More (⋮)" dropdown menu state
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  // All 4 secondary accordion drawers start COLLAPSED by default
  const [openDrawers, setOpenDrawers] = useState<{
    prepShopping: boolean;
    paintSpecs: boolean;
    pricingTerms: boolean;
    internalNotes: boolean;
  }>({
    prepShopping: false,
    paintSpecs: false,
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

  const [rooms, setRooms] = useState<RoomArea[]>(
    initialActiveSnap.rooms && initialActiveSnap.rooms.length > 0
      ? initialActiveSnap.rooms.map(sanitizeRoom)
      : [createBlankRoom()]
  );
  const [customProductMode, setCustomProductMode] = useState<Record<number, boolean>>({});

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
  const [paintPricePerGal, setPaintPricePerGal] = useState<number>(
    constants.paintCostPerGal || 65
  );
  const [autoCalcCoatings, setAutoCalcCoatings] = useState<boolean>(() =>
    shouldAutoCalcCoatingsForSnapshot(
      initialActiveSnap,
      constants.spreadRate || 350,
      constants.paintCostPerGal || 65
    )
  );

  const initialAutoMiles =
    job?.rtMiles && job.rtMiles > 0
      ? job.rtMiles
      : estimateRoundTripMilesFromHomeBase(customer.address, customer.lat, customer.lng);
  const [rtMiles, setRtMiles] = useState<number>(initialAutoMiles);
  const [manualMiles, setManualMiles] = useState<boolean>(Boolean(job?.rtMiles && job.rtMiles > 0));
  const [workDays, setWorkDays] = useState<number>(job?.workDays || 1);

  const [payments, setPayments] = useState<PaymentEntry[]>(
    initialActiveSnap.payments ? initialActiveSnap.payments.map((p) => ({ ...p })) : []
  );
  const [clientSig, setClientSig] = useState<string>(job?.clientSig || '');
  const [expandedRoomPrep, setExpandedRoomPrep] = useState<Record<number, boolean>>({});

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

  // Ensure signature canvas context initializes whenever its accordion drawer opens
  useEffect(() => {
    if (openDrawers.pricingTerms) {
      initSignatureCanvas();
    }
  }, [openDrawers.pricingTerms]);

  const loadSnapshotIntoForm = (snap: ProjectDocumentSnapshot) => {
    setShowLaborTotal(snap.showLaborTotal ?? true);
    setShowOverallTotal(snap.showOverallTotal ?? false);
    setMatsIncluded(snap.matsIncluded ?? false);
    setCustomerSuppliedPaint(Boolean(snap.customerSuppliedPaint));
    setCustomerSuppliedSupplies(Boolean(snap.customerSuppliedSupplies));
    setInternalNotes(snap.internalNotes || '');
    setPrepScope(snap.prepScope || '');
    setScope(snap.scope || '');
    setRooms(
      snap.rooms && snap.rooms.length > 0 ? snap.rooms.map(sanitizeRoom) : [createBlankRoom()]
    );
    setCustomProductMode({});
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
      shouldAutoCalcCoatingsForSnapshot(
        snap,
        constants.spreadRate || 350,
        constants.paintCostPerGal || 65
      )
    );
    setPayments(snap.payments ? snap.payments.map((p) => ({ ...p })) : []);
    setExpandedRoomPrep({});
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
      ? getEstimateSnapshot(job)
      : createBlankDocumentSnapshot(constants.repairRate || 75);
    const existingBill = job ? getFinalBillSnapshot(job) : null;
    const openInBill = initialDocMode === 'FINAL_BILL';
    const copiedFresh = openInBill && !existingBill;
    const billSnap = openInBill
      ? existingBill || deepCloneDocumentSnapshot(estSnap)
      : existingBill;
    const activeSnap = openInBill && billSnap ? billSnap : estSnap;

    setActiveDocMode(initialDocMode);
    setEstimateDraft(estSnap);
    setFinalBillDraft(billSnap);
    setCopiedFromEstimateBanner(copiedFresh);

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
    setPaintPricePerGal(constants.paintCostPerGal || 65);
    loadSnapshotIntoForm(activeSnap);

    const autoRt =
      job?.rtMiles && job.rtMiles > 0
        ? job.rtMiles
        : estimateRoundTripMilesFromHomeBase(customer.address, customer.lat, customer.lng);
    setRtMiles(autoRt);
    setManualMiles(Boolean(job?.rtMiles && job.rtMiles > 0));
    setWorkDays(job?.workDays || 1);
    setClientSig(job?.clientSig || '');
    setWeatherAlert(null);
    setMoreMenuOpen(false);
    setOpenDrawers({
      prepShopping: false,
      paintSpecs: false,
      pricingTerms: false,
      internalNotes: false,
    });
  }, [customer.id, job?.id, initialDocMode]);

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

  // Helper to get paint gallons for an individual room (supports LxWxH, LxW, and name dimensions)
  const getRoomPaintGals = (r: RoomArea) => computeRoomGallons(r, constants.spreadRate || 350);

  // Live Calculations
  let laborSubtotal = 0;
  let totalSqft = 0;

  rooms.forEach((r) => {
    const rPrice = Math.round(Number(r.r) || 0);
    laborSubtotal += rPrice;
    totalSqft += computeRoomSqft(r);
  });

  const totalPaintGals = rooms.reduce((sum, r) => sum + getRoomPaintGals(r), 0);
  const autoCoatingsCost = Math.round(totalPaintGals * paintPricePerGal);

  let repairHoursTotal = 0;
  repairs.forEach((rep) => {
    repairHoursTotal += parseFloat(String(rep.h)) || 0;
  });
  const repairLaborSubtotal = Math.round(repairHoursTotal * repairRate);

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
  const totalTripMiles = Math.round(rtMiles * Math.max(1, workDays) * 10) / 10;
  const estMileageDeduction = (totalTripMiles * (constants.irsRate || 0.67)).toFixed(2);

  let totalPaid = 0;
  payments.forEach((p) => {
    totalPaid += Math.round(Number(p.amt) || 0);
  });
  const balanceDue = Math.max(0, grossTotal - totalPaid);

  const handleAddRoom = () => {
    setRooms([...rooms, createBlankRoom()]);
  };

  const handlePaintRateChange = (nextRateStr: string) => {
    setPaintRate(nextRateStr);
    const rate = parseFloat(nextRateStr);
    if (!Number.isFinite(rate) || rate <= 0) return;

    // Auto-recalculate labor on all non-manually-overridden rooms that have dimensions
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
        // Clearing manual labor price restores automatic dimension × rate calculation
        currentRoom.manualPrice = false;
        const sqft = computeRoomSqft(currentRoom);
        currentRoom.r = sqft > 0 ? Math.round(sqft * rate) : 0;
      }
    } else if (field === 'len' || field === 'wid' || field === 'hgt') {
      const parsed = val === '' || val === undefined ? undefined : parseFloat(String(val));
      currentRoom[field] = parsed && parsed > 0 ? parsed : undefined;
      if (!currentRoom.manualPrice) {
        const sqft = computeRoomSqft(currentRoom);
        currentRoom.r = sqft > 0 ? Math.round(sqft * rate) : 0;
      }
    } else if (field === 'n') {
      // Sync dimensions typed inline (e.g. "14x16" or "14x16x9") and recalculate unless manually overridden
      const str = String(val || '').toLowerCase();
      const dim3 = str.match(/(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)/);
      const dim2 = str.match(/(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)/);
      if (dim3) {
        currentRoom.len = parseFloat(dim3[1]);
        currentRoom.wid = parseFloat(dim3[2]);
        currentRoom.hgt = parseFloat(dim3[3]);
      } else if (dim2) {
        currentRoom.len = parseFloat(dim2[1]);
        currentRoom.wid = parseFloat(dim2[2]);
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

  const toggleRoomPrepItem = (roomIndex: number, item: string) => {
    const updated = [...rooms];
    const currentPrep = Array.isArray(updated[roomIndex].prep) ? updated[roomIndex].prep! : [];
    const exists = currentPrep.includes(item);
    updated[roomIndex] = {
      ...updated[roomIndex],
      prep: exists ? currentPrep.filter((p) => p !== item) : [...currentPrep, item],
    };
    setRooms(updated);
  };

  const clearRoomPrepItems = (roomIndex: number) => {
    const updated = [...rooms];
    updated[roomIndex] = { ...updated[roomIndex], prep: [] };
    setRooms(updated);
  };

  const removeRoom = (index: number) => {
    setRooms(rooms.filter((_, i) => i !== index));
  };

  const handleAddRepair = () => {
    if (!repairRate || repairRate <= 0) {
      setRepairRate(constants.repairRate || 75);
    }
    setRepairs([...repairs, { d: '', h: 1 }]);
  };

  const handleAddPresetRepair = (preset: { desc: string; defaultHours: number }) => {
    if (!repairRate || repairRate <= 0) {
      setRepairRate(constants.repairRate || 75);
    }
    setRepairs([...repairs, { d: preset.desc, h: preset.defaultHours }]);
    onToast(
      `✔ Added ${preset.desc} (${preset.defaultHours} hrs @ $${
        repairRate || constants.repairRate || 75
      }/hr)`
    );
  };

  const updateRepair = (index: number, field: keyof RepairItem, val: any) => {
    const updated = [...repairs];
    updated[index] = { ...updated[index], [field]: val };
    setRepairs(updated);
  };

  const removeRepair = (index: number) => {
    setRepairs(repairs.filter((_, i) => i !== index));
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

    const lat = customer.lat || 43.4253; // Default West Bend area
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
      showLaborTotal,
      showOverallTotal,
      matsIncluded,
      customerSuppliedPaint,
      customerSuppliedSupplies,
      internalNotes,
      paintRate,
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
      updatedAt: new Date().toISOString(),
    };
  };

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
      activeDocMode === 'ESTIMATE' ? activeSnapshot : deepCloneDocumentSnapshot(estimateDraft);
    let nextFinalBill =
      activeDocMode === 'FINAL_BILL'
        ? activeSnapshot
        : finalBillDraft
        ? deepCloneDocumentSnapshot(finalBillDraft)
        : null;

    if (options?.ensureFinalBill && !nextFinalBill) {
      nextFinalBill = deepCloneDocumentSnapshot(nextEstimate);
      nextFinalBill.updatedAt = new Date().toISOString();
    }

    const mirrorSnap = nextFinalBill || nextEstimate;

    return {
      id: job?.id || Date.now(),
      title: title.trim() || 'General Scope Project',
      date: job?.date || new Date().toLocaleDateString(),
      status,
      showLaborTotal: mirrorSnap.showLaborTotal,
      showOverallTotal: mirrorSnap.showOverallTotal,
      matsIncluded: mirrorSnap.matsIncluded,
      customerSuppliedPaint: Boolean(mirrorSnap.customerSuppliedPaint),
      customerSuppliedSupplies: Boolean(mirrorSnap.customerSuppliedSupplies),
      paintRate: mirrorSnap.paintRate,
      repairRate: mirrorSnap.repairRate,
      disc: mirrorSnap.disc,
      discType: mirrorSnap.discType,
      discLabel: mirrorSnap.discLabel,
      taxRate: Number(mirrorSnap.taxRate) || 0,
      paymentTerms: mirrorSnap.paymentTerms || '',
      matVal: mirrorSnap.matVal,
      sunVal: mirrorSnap.sunVal,
      depo: 0,
      payments: mirrorSnap.payments,
      internalNotes: mirrorSnap.internalNotes,
      prepScope: mirrorSnap.prepScope,
      scope: mirrorSnap.scope,
      rooms: mirrorSnap.rooms,
      repairs: mirrorSnap.repairs,
      rtMiles,
      workDays,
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
      setEstimateDraft(currentSnap);
      if (!finalBillDraft) {
        const copiedBill = deepCloneDocumentSnapshot(currentSnap);
        setFinalBillDraft(copiedBill);
        setCopiedFromEstimateBanner(true);
        loadSnapshotIntoForm(copiedBill);
      } else {
        setCopiedFromEstimateBanner(false);
        loadSnapshotIntoForm(finalBillDraft);
      }
      setActiveDocMode('FINAL_BILL');
    } else {
      setFinalBillDraft(currentSnap);
      setCopiedFromEstimateBanner(false);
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
        : '✔ Estimate Saved'
    );
    onClose();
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
    const sourceJob = buildSavedJobPayload();
    onDuplicateJob(sourceJob, customer);
  };

  const handleClearResetForm = () => {
    setMoreMenuOpen(false);
    if (!confirm('Clear all project fields and reset to a blank form?')) return;
    const blankSnap = createBlankDocumentSnapshot(constants.repairRate || 75);
    setTitle('');
    setStatus('PENDING');
    setSchedDate('');
    setSchedEndDate('');
    setWeatherAlert(null);
    setClientSig('');
    setWorkDays(1);
    loadSnapshotIntoForm(blankSnap);
    if (activeDocMode === 'ESTIMATE') {
      setEstimateDraft(blankSnap);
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
  const totalRoomPrepCount = rooms.reduce(
    (sum, r) => sum + (Array.isArray(r.prep) ? r.prep.length : 0),
    0
  );
  const hasJobPrepText = Boolean(prepScope.trim() || scope.trim());
  const prepSummaryBadge = (() => {
    const parts: string[] = [];
    if (totalRoomPrepCount > 0) parts.push(`${totalRoomPrepCount} room prep`);
    if (repairs.length > 0) parts.push(`${repairs.length} repair${repairs.length === 1 ? '' : 's'}`);
    if (customerSuppliedPaint || customerSuppliedSupplies) parts.push('Cust. supplied');
    if (parts.length === 0 && hasJobPrepText) parts.push('Scope set');
    return parts.slice(0, 2).join(' • ') || undefined;
  })();

  const configuredPaintRooms = rooms.filter(
    (r) => cleanOptionalSpec(r.prod) || cleanOptionalSpec(r.color) || cleanOptionalSpec(r.sheen)
  ).length;
  const paintSummaryBadge = (() => {
    if (matsIncluded) return 'Mats Included';
    if (configuredPaintRooms > 0 && totalPaintGals > 0) {
      return `${configuredPaintRooms} spec • ${totalPaintGals} gal`;
    }
    if (configuredPaintRooms > 0) return `${configuredPaintRooms} room spec`;
    if (totalPaintGals > 0) return `${totalPaintGals} gal ($${effectiveMatCost})`;
    return undefined;
  })();

  const pricingSummaryBadge = (() => {
    const parts: string[] = [];
    if (discountAmount > 0) parts.push(`-$${discountAmount}`);
    if (effectiveTaxRate > 0) parts.push(`${effectiveTaxRate}% tax`);
    if (payments.length > 0) parts.push(`Paid $${totalPaid}`);
    else if (grossTotal > 0) parts.push(`50% dep $${fiftyPercentDeposit}`);
    return parts.slice(0, 2).join(' • ') || undefined;
  })();

  const notesSummaryBadge = internalNotes.trim() ? 'Has notes' : undefined;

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
              <div className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10.5px] font-bold">
                Copied from Estimate — edits here only affect Final Bill.
              </div>
            )}
            {activeDocMode === 'FINAL_BILL' && !copiedFromEstimateBanner && (
              <div className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300/90 text-[10px] font-semibold">
                Separate Final Bill document — original Estimate stays untouched.
              </div>
            )}
            {activeDocMode === 'ESTIMATE' && finalBillDraft && (
              <div className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                Editing original Estimate — your separate Final Bill stays untouched.
              </div>
            )}
          </div>
        </header>

        {/* ZONE 2: Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 sm:px-5 py-4 space-y-4">
          {/* ESSENTIAL SECTION 1: Customer Name & Contact Info (Expanded Upfront) */}
          <section
            data-core-section="customer-contact"
            className="bg-[var(--surface-subtle)]/65 border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-[var(--accent)]">
                Customer &amp; Contact
              </h3>
              {clientCity && (
                <span className="text-[10px] font-bold text-[var(--text-muted)] truncate">
                  {clientCity}
                </span>
              )}
            </div>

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
                  Phone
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
                  Email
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
                  Street Address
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
          </section>

          {/* ESSENTIAL SECTION 2: Project Title, Status & Scheduled Date (Expanded Upfront) */}
          <section
            data-core-section="project-schedule"
            className="bg-[var(--surface-subtle)]/65 border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5"
          >
            <h3 className="text-[11px] font-black uppercase tracking-wider text-[var(--accent)]">
              Project Status &amp; Schedule
            </h3>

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
                placeholder="e.g. Living Room, Hallway & Kitchen Repaint"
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
                </select>
              </div>

              <div className="grid grid-cols-2 sm:contents gap-2">
                <div>
                  <label
                    htmlFor="estimate-start-date"
                    className="text-[9.5px] uppercase font-bold text-[var(--text-muted)] tracking-wider block mb-1"
                  >
                    Start Date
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
                    End Date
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

            {weatherAlert && (
              <div className="bg-[var(--bg)] border border-[var(--accent-border)] text-xs p-2.5 rounded-xl text-[var(--accent)] font-semibold flex items-start justify-between gap-2 leading-relaxed">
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

          {/* ESSENTIAL SECTION 3: Room / Line-Item Builder (Expanded Upfront) */}
          <section
            data-core-section="room-builder"
            className="bg-[var(--surface-subtle)]/65 border border-[var(--border)] rounded-2xl p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <h3 className="text-[11px] font-black uppercase tracking-wider text-[var(--accent)]">
                  Rooms &amp; Line Items
                </h3>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] tabular-nums">
                  {rooms.length}
                </span>
              </div>

              {(totalSqft > 0 || laborSubtotal > 0) && (
                <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[var(--text-muted)] tabular-nums">
                  {totalSqft > 0 && <span>{totalSqft.toLocaleString()} sq ft</span>}
                  {totalSqft > 0 && laborSubtotal > 0 && <span>•</span>}
                  {laborSubtotal > 0 && (
                    <span className="text-[var(--text)]">
                      Labor ${laborSubtotal.toLocaleString()}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              {rooms.map((room, idx) => {
                const roomSqft = computeRoomSqft(room);
                const roomGals = getRoomPaintGals(room);
                const cleanProd = cleanOptionalSpec(room.prod);
                const cleanSheen = cleanOptionalSpec(room.sheen);
                const cleanColor = cleanOptionalSpec(room.color);
                const roomPrepCount = Array.isArray(room.prep) ? room.prep.length : 0;
                const paintTagParts = [cleanProd, cleanSheen, cleanColor].filter(Boolean);

                return (
                  <div
                    key={idx}
                    data-room-card={idx}
                    className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10.5px] font-extrabold text-[var(--accent)] uppercase tracking-wide">
                          Room #{idx + 1}
                        </span>
                        {roomSqft > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] text-[var(--text)] border border-[var(--border)] tabular-nums">
                            {roomSqft} sq ft
                          </span>
                        )}
                        {roomGals > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] tabular-nums">
                            {roomGals} gal
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => removeRoom(idx)}
                        aria-label={`Remove Room ${idx + 1}`}
                        className="min-h-[30px] px-2 rounded-lg text-red-400 hover:bg-red-500/10 font-bold text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 min-[420px]:grid-cols-[1fr_126px] gap-2">
                      <div>
                        <label
                          htmlFor={`room-name-${idx}`}
                          className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1"
                        >
                          Room / Area Name
                        </label>
                        <input
                          id={`room-name-${idx}`}
                          type="text"
                          autoComplete="off"
                          value={room.n}
                          onChange={(e) => updateRoom(idx, 'n', e.target.value)}
                          placeholder="e.g. Master Bedroom 14x16"
                          className="w-full min-h-[40px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-2 text-sm sm:text-xs outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`room-labor-${idx}`}
                          className="text-[9px] uppercase font-bold text-[var(--text-muted)] flex items-center justify-between gap-1 mb-1"
                        >
                          <span>Price ($)</span>
                          <span className="text-[8.5px] font-bold text-[var(--accent)]">
                            {room.manualPrice ? 'Manual' : roomSqft > 0 ? `$${paintRate}/sf` : 'Auto'}
                          </span>
                        </label>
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
                          placeholder="Auto"
                          className="w-full min-h-[40px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-2 text-sm sm:text-xs outline-none font-bold tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Structured Room Dimensions (Length x Width x Height) */}
                    <div className="grid grid-cols-3 gap-2">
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
                          onChange={(e) => updateRoom(idx, 'len', e.target.value)}
                          placeholder="L"
                          className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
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
                          onChange={(e) => updateRoom(idx, 'wid', e.target.value)}
                          placeholder="W"
                          className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`room-hgt-${idx}`}
                          className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-0.5"
                        >
                          Height (opt.)
                        </label>
                        <input
                          id={`room-hgt-${idx}`}
                          type="number"
                          inputMode="decimal"
                          step="0.5"
                          min="0"
                          autoComplete="off"
                          value={room.hgt ?? ''}
                          onChange={(e) => updateRoom(idx, 'hgt', e.target.value)}
                          placeholder="H"
                          className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-sm sm:text-xs outline-none font-bold tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Subtle summary pills ONLY when paint specs or prep items are already set */}
                    {(paintTagParts.length > 0 || roomPrepCount > 0) && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {paintTagParts.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setOpenDrawers((prev) => ({ ...prev, paintSpecs: true }))
                            }
                            className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer truncate max-w-full"
                          >
                            Paint: {paintTagParts.join(' • ')}
                          </button>
                        )}
                        {roomPrepCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenDrawers((prev) => ({ ...prev, prepShopping: true }));
                              setExpandedRoomPrep((prev) => ({ ...prev, [idx]: true }));
                            }}
                            className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] cursor-pointer"
                          >
                            ✓ {roomPrepCount} prep item{roomPrepCount === 1 ? '' : 's'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleAddRoom}
              className="w-full min-h-[44px] py-2.5 bg-[var(--bg)] hover:bg-[var(--border)]/50 border border-dashed border-[var(--border)] hover:border-[var(--accent)] rounded-xl text-xs font-extrabold text-[var(--accent)] cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Add Room or Section</span>
            </button>
          </section>

          {/* SECONDARY ACCORDION DRAWERS (All Collapsed by Default) */}
          <div className="space-y-2.5" data-secondary-accordions="true">
            {/* DRAWER 1: Prep & Shopping List Checklist */}
            <AccordionDrawer
              id="prep-shopping"
              title="Prep & Shopping List Checklist"
              subtitle="Job prep, room checklists, repairs & shopping list"
              badge={prepSummaryBadge}
              icon={<ClipboardCheck className="w-4 h-4" />}
              isOpen={openDrawers.prepShopping}
              onToggle={() => toggleDrawer('prepShopping')}
            >
              {/* Quick-Tap Job Prep & Setup Checklist */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10px] uppercase font-extrabold text-[var(--accent)] tracking-wider">
                    Quick-Tap Job Prep &amp; Setup Checklist
                  </label>
                  {hasAnyCheckedPrepLine(prepScope) && (
                    <button
                      type="button"
                      onClick={() => setPrepScope((prev) => clearChecklistPrepLines(prev))}
                      className="text-[10px] font-bold text-red-400 hover:underline cursor-pointer"
                    >
                      Clear Prep
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {PREP_CHECKLIST_CATEGORIES.map((category) => (
                    <div
                      key={category.id}
                      className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-2.5 space-y-2"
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
                              title={prepOption.scopeText}
                              onClick={() =>
                                setPrepScope((prev) => togglePrepScopeLine(prev, prepOption))
                              }
                              className={`min-h-[34px] text-[11px] px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
                                checked
                                  ? 'bg-[#f1c40f] text-[#111111] border-[#f1c40f] font-black shadow-xs'
                                  : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:border-[#f1c40f]/60 font-semibold'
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
                  value={prepScope}
                  onChange={(e) => setPrepScope(e.target.value)}
                  placeholder="Selected prep scope lines appear here — or type custom prep notes..."
                  className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl p-2.5 text-xs leading-relaxed outline-none"
                />
              </div>

              {/* Per-Room Prep Checklists */}
              {rooms.length > 0 && (
                <div className="space-y-2 pt-1 border-t border-[var(--border)]/70">
                  <div className="text-[10px] uppercase font-extrabold text-[var(--text-muted)] tracking-wider">
                    Per-Room Prep Checklist
                  </div>
                  {rooms.map((room, idx) => {
                    const selectedRoomPrep = Array.isArray(room.prep) ? room.prep : [];
                    const isRoomPrepOpen = !!expandedRoomPrep[idx];
                    return (
                      <div
                        key={idx}
                        className="bg-[var(--bg)] border border-[var(--border)] rounded-xl overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedRoomPrep((prev) => ({ ...prev, [idx]: !prev[idx] }))
                          }
                          className="w-full min-h-[42px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--border)]/30 cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-bold text-[var(--text)] truncate">
                              {room.n.trim() || `Room #${idx + 1}`}
                            </span>
                            {selectedRoomPrep.length > 0 && (
                              <span className="text-[9.5px] font-black px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)] shrink-0">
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
                                className="text-[9.5px] font-bold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)] px-1.5 py-0.5 rounded"
                              >
                                ✓ {item}
                              </span>
                            ))}
                          </div>
                        )}

                        {isRoomPrepOpen && (
                          <div className="p-2.5 border-t border-[var(--border)] space-y-2.5 bg-[var(--surface)]/60">
                            {PREP_CHECKLIST_CATEGORIES.map((category) => (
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
                                            ? 'bg-[#f1c40f] text-[#111111] border-[#f1c40f] font-black'
                                            : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:border-[#f1c40f]/60 font-semibold'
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
                              <div className="flex justify-end pt-1 border-t border-[var(--border)]/60">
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
              <div className="pt-1 border-t border-[var(--border)]/70">
                <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                  General Scope Notes
                </label>
                <textarea
                  rows={2}
                  autoComplete="off"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                  placeholder="Apply 2 full coats of latex satin on walls, semi-gloss on baseboards and doors..."
                  className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl p-2.5 text-xs outline-none"
                />
              </div>

              {/* Surface Repairs & Carpentry */}
              <div className="space-y-2.5 pt-2 border-t border-[var(--border)]/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-extrabold text-[var(--text-muted)] tracking-wider">
                    Surface Repairs &amp; Carpentry (@ ${repairRate}/hr)
                  </span>
                  {repairLaborSubtotal > 0 && (
                    <span className="text-[10.5px] font-extrabold text-[var(--accent)] tabular-nums">
                      ${repairLaborSubtotal}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {SURFACE_REPAIR_PRESETS.map((preset) => (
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

                {repairs.map((rep, idx) => (
                  <div
                    key={idx}
                    className="flex gap-2 items-center bg-[var(--bg)] p-2 rounded-xl border border-[var(--border)]"
                  >
                    <input
                      type="text"
                      autoComplete="off"
                      value={rep.d}
                      onChange={(e) => updateRepair(idx, 'd', e.target.value)}
                      placeholder="Repair description (e.g. rotted sill replacement)"
                      className="flex-1 min-w-0 min-h-[36px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                    />
                    <input
                      type="number"
                      step="0.5"
                      inputMode="decimal"
                      autoComplete="off"
                      value={rep.h || ''}
                      onChange={(e) => updateRepair(idx, 'h', parseFloat(e.target.value) || 0)}
                      placeholder="Hrs"
                      className="w-16 min-h-[36px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2 py-1.5 text-xs outline-none text-center font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => removeRepair(idx)}
                      aria-label="Remove repair"
                      className="text-red-400 hover:bg-red-500/10 p-1.5 rounded-lg cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={handleAddRepair}
                  className="w-full min-h-[40px] py-2 bg-[var(--bg)] hover:bg-[var(--border)]/40 border border-dashed border-[var(--border)] rounded-xl text-xs font-bold text-[var(--accent)] cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Custom Repair / Carpentry Item</span>
                </button>
              </div>

              {/* Shopping List Flags & Action */}
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3 space-y-2.5">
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

            {/* DRAWER 2: Paint Sheen, Product & Color Details */}
            <AccordionDrawer
              id="paint-specs"
              title="Paint Sheen, Product & Color Details"
              subtitle="Per-room paint products, colors, sheens & coatings pricing"
              badge={paintSummaryBadge}
              icon={<Paintbrush className="w-4 h-4" />}
              isOpen={openDrawers.paintSpecs}
              onToggle={() => toggleDrawer('paintSpecs')}
            >
              {/* Per-Room Paint Spec Cards */}
              <div className="space-y-2.5">
                {rooms.map((room, idx) => {
                  const cleanProd = cleanOptionalSpec(room.prod);
                  const cleanSheen = cleanOptionalSpec(room.sheen);
                  const hasCustomLegacyProd =
                    Boolean(cleanProd) &&
                    !(PAINT_PRODUCT_OPTIONS as readonly string[]).includes(cleanProd);
                  const isCustomProdActive = Boolean(customProductMode[idx]);
                  const hasCustomLegacySheen =
                    Boolean(cleanSheen) &&
                    !(PAINT_SHEEN_OPTIONS as readonly string[]).includes(cleanSheen);

                  return (
                    <div
                      key={idx}
                      className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[var(--text)] truncate">
                          {room.n.trim() || `Room #${idx + 1}`}
                        </span>
                        <span className="text-[10.5px] font-bold text-[var(--accent)] shrink-0 tabular-nums">
                          {getRoomPaintGals(room)} Gal (2 coats)
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                            Product
                          </label>
                          {!isCustomProdActive ? (
                            <select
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
                          <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                            Color
                          </label>
                          <input
                            type="text"
                            autoComplete="off"
                            value={room.color || ''}
                            onChange={(e) => updateRoom(idx, 'color', e.target.value)}
                            placeholder="e.g. SW 7015"
                            className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                          />
                        </div>

                        <div>
                          <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                            Sheen
                          </label>
                          <select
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

                      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2 items-center pt-1">
                        <div>
                          <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                            Override Paint (Gals)
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            inputMode="decimal"
                            autoComplete="off"
                            value={room.og || ''}
                            onChange={(e) => updateRoom(idx, 'og', e.target.value)}
                            placeholder="Auto"
                            className="w-full min-h-[36px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold tabular-nums"
                          />
                        </div>
                        <label className="flex items-center gap-2 pt-3 cursor-pointer text-xs text-[var(--text-muted)] font-semibold">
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
                  );
                })}
              </div>

              {/* Unified Coatings, Sundries & Rates Calculator (Single Source of Truth) */}
              <div className="bg-[var(--bg)] border border-[var(--accent-border)] rounded-xl p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-black uppercase text-[var(--accent)] tracking-wider">
                    Coatings &amp; Materials Totaler
                  </span>
                  <span className="text-[10px] font-bold text-[var(--text-muted)]">
                    2 Full Coats
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 bg-[var(--surface)] p-2.5 rounded-xl border border-[var(--border)] items-center text-center">
                  <div>
                    <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                      Total Gallons
                    </span>
                    <span className="text-sm sm:text-base font-black text-[var(--accent)] tabular-nums">
                      {totalPaintGals} Gal
                    </span>
                  </div>
                  <div>
                    <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                      Price ($/gal)
                    </label>
                    <div className="flex items-center justify-center gap-1">
                      <span className="text-xs font-bold text-[var(--text)]">$</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        autoComplete="off"
                        value={paintPricePerGal}
                        onChange={(e) => setPaintPricePerGal(parseFloat(e.target.value) || 0)}
                        className="w-14 bg-[var(--bg)] border border-[var(--border)] rounded-md px-1.5 py-1 text-xs font-bold text-[var(--text)] outline-none text-center tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block">
                      Coatings
                    </span>
                    <span className="text-sm sm:text-base font-black text-[#30d158] tabular-nums">
                      {matsIncluded ? 'INCL.' : `$${effectiveMatCost}`}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={autoCalcCoatings}
                      onChange={(e) => setAutoCalcCoatings(e.target.checked)}
                      className="w-4 h-4 rounded"
                    />
                    <span>Auto-multiply gallons × price</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-[#30d158]">
                    <input
                      type="checkbox"
                      checked={matsIncluded}
                      onChange={(e) => setMatsIncluded(e.target.checked)}
                      className="w-4 h-4 rounded"
                    />
                    <span>Materials Included ($0)</span>
                  </label>
                </div>

                {!autoCalcCoatings && !matsIncluded && (
                  <div>
                    <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                      Manual Coatings Override ($)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      autoComplete="off"
                      value={matVal}
                      onChange={(e) => setMatVal(parseFloat(e.target.value) || 0)}
                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold tabular-nums"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-[var(--border)]/70">
                  <div>
                    <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                      Sundries &amp; Supplies ($)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={matsIncluded}
                      value={sunVal}
                      onChange={(e) => setSunVal(parseFloat(e.target.value) || 0)}
                      placeholder="Tape, plastic, caulk"
                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none disabled:opacity-40 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                      Labor Rate ($/sqft)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      inputMode="decimal"
                      autoComplete="off"
                      value={paintRate}
                      onChange={(e) => handlePaintRateChange(e.target.value)}
                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-[8.5px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                      Repair Rate ($/hr)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      autoComplete="off"
                      value={repairRate}
                      onChange={(e) => setRepairRate(parseFloat(e.target.value) || 0)}
                      className="w-full min-h-[38px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-1.5 text-xs outline-none font-bold tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </AccordionDrawer>

            {/* DRAWER 3: Discounts (% / $), Tax & 50% Deposit / Payment Terms */}
            <AccordionDrawer
              id="pricing-terms"
              title="Discounts (% / $), Tax & 50% Deposit / Payment Terms"
              subtitle="Discounts, sales tax, mileage, deposit, payments & signature"
              badge={pricingSummaryBadge}
              icon={<Percent className="w-4 h-4" />}
              isOpen={openDrawers.pricingTerms}
              onToggle={() => toggleDrawer('pricingTerms')}
            >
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

              {/* IRS Mileage Tax Deduction */}
              <div className="bg-[var(--bg)] p-3 rounded-xl border border-[var(--border)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-[var(--accent-secondary)] uppercase tracking-wider truncate">
                    IRS Mileage Deduction ({HOME_BASE.address})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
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
                      onToast(`✔ Round-trip mileage updated: ${recalced} mi`);
                    }}
                    className="text-[10px] font-bold text-[var(--accent)] hover:underline cursor-pointer shrink-0"
                  >
                    ↻ Recalc
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 items-end">
                  <div>
                    <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                      Round-Trip (mi)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      inputMode="decimal"
                      autoComplete="off"
                      value={rtMiles || ''}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setRtMiles(val);
                        setManualMiles(val > 0);
                      }}
                      placeholder="Auto"
                      className="w-full min-h-[36px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2 py-1 text-xs outline-none font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                      Work Days
                    </label>
                    <input
                      type="number"
                      min="1"
                      inputMode="numeric"
                      autoComplete="off"
                      value={workDays || 1}
                      onChange={(e) => setWorkDays(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-full min-h-[36px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2 py-1 text-xs outline-none font-bold tabular-nums"
                    />
                  </div>
                  <div className="min-h-[36px] bg-[var(--surface)] border border-[var(--border)] rounded-lg px-2 py-1 text-center flex flex-col justify-center">
                    <span className="text-[7.5px] uppercase font-bold text-[var(--text-muted)] block leading-tight">
                      IRS ({totalTripMiles} mi)
                    </span>
                    <span className="text-xs font-black text-[var(--accent-tertiary)] tabular-nums">
                      ${estMileageDeduction}
                    </span>
                  </div>
                </div>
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

            {/* DRAWER 4: Internal Job Notes */}
            <AccordionDrawer
              id="internal-notes"
              title="Internal Job Notes"
              subtitle="Private field notes — never printed on customer PDF"
              badge={notesSummaryBadge}
              icon={<Lock className="w-4 h-4" />}
              isOpen={openDrawers.internalNotes}
              onToggle={() => toggleDrawer('internalNotes')}
            >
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
            </AccordionDrawer>
          </div>
        </div>

        {/* ZONE 3: Sticky Bottom Summary & Single Primary Action Bar */}
        <footer
          data-sticky-estimate-bar="true"
          className="shrink-0 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] px-3.5 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.3)] z-20"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 shrink-0">
              <div className="text-[9.5px] sm:text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] leading-tight">
                {activeDocMode === 'FINAL_BILL' ? 'Final Bill Total' : 'Estimate Total'}
              </div>
              <div
                data-live-estimate-total="true"
                className={`text-xl sm:text-2xl font-black tabular-nums leading-tight ${
                  activeDocMode === 'FINAL_BILL' ? 'text-[#30d158]' : 'text-[var(--text)]'
                }`}
              >
                ${grossTotal.toLocaleString()}
              </div>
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
              <FileText className="w-4 h-4 shrink-0 hidden min-[370px]:block" />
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
