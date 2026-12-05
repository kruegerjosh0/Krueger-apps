import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { User } from 'firebase/auth';
import {
  Customer,
  JobProject,
  ProjectDocMode,
  RoomArea,
  RepairItem,
  FieldNote,
  NoteFolder,
  MileageEntry,
  ExpenseEntry,
  ShoppingItem,
  PriceBookItem,
  ColorArchiveEntry,
  WebPhoto,
  PrintSettings,
  SystemConstants,
  LocationInfo,
  WeatherCondition,
  SupplyStopPin,
} from './types';
import {
  buildShoppingItemsFromJob,
  extractCompletedColorArchiveEntries,
  mergeColorArchiveEntries,
} from './utils/toolsInterconnect';
import {
  ACCENT_SWATCHES,
  AccentStyleMode,
  BaseThemeMode,
  applyVisualTheme,
  normalizeAccentStyle,
  normalizeBaseTheme,
} from './utils/themeHelpers';
import {
  DEFAULT_NOTE_FOLDERS,
  BUILT_IN_FOLDER_IDS,
  normalizeNoteFolders,
  normalizeFieldNote,
  inferDefaultFolderId,
  isNoteActionNeeded,
  isNoteAlertDueNow,
  formatNoteDueLabel,
  playReminderChime,
  downloadNoteReminderIcs,
  toggleChecklistLine,
  extractLeadContactFromNote,
} from './utils/noteHelpers';
import {
  loadRecord,
  saveRecord,
  DEFAULT_PRINT_SETTINGS,
  DEFAULT_SYSTEM_CONSTANTS,
  normalizeSystemConstants,
  buildFullBackupPayload,
  getFullBackupFilename,
  parseBackupJson,
  restoreRawStorageEntries,
  runOneTimeDemoDataPurge,
  NormalizedRestorePayload,
} from './utils/db';
import {
  generateEstimateOrBillPdf,
  generateCustomerRecordPdf,
  dataUrlToPdfResult,
  openPdfDirectly,
  downloadPdfFile,
} from './utils/pdfGenerator';
import {
  fetchFullWeather,
  DEFAULT_WISCONSIN_PRESETS,
  getCurrentGpsPosition,
  watchDeviceLocation,
} from './utils/weatherService';

// Main views
import { Header } from './components/Header';
import { Navigation, TabType } from './components/Navigation';
import { DashboardView } from './components/DashboardView';
import { JobsiteMapView } from './components/JobsiteMapView';
import { WeatherView } from './components/WeatherView';
import { NotesView } from './components/NotesView';
import { ToolsView } from './components/ToolsView';
import { CloudSyncAccountProps, CloudSyncState } from './components/CloudSyncAccountCard';

// Modals
import { CustomerModal } from './components/modals/CustomerModal';
import { FolderViewModal } from './components/modals/FolderViewModal';
import { JobModal, CustomerContactPatch } from './components/modals/JobModal';
import { TaxReportModal } from './components/modals/TaxReportModal';
import { PaintCalcModal, CalcToEstimatePayload } from './components/modals/PaintCalcModal';
import { ExpenseModal } from './components/modals/ExpenseModal';
import { ShoppingListModal } from './components/modals/ShoppingListModal';
import { PriceBookModal } from './components/modals/PriceBookModal';
import { ColorDbModal } from './components/modals/ColorDbModal';
import { RegionalMapModal } from './components/modals/RegionalMapModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { DayPopupModal } from './components/modals/DayPopupModal';
import { ImageViewerModal } from './components/modals/ImageViewerModal';
import { DataBackupModal } from './components/modals/DataBackupModal';
import { LetterheadModal } from './components/modals/LetterheadModal';
import { CalendarSyncModal } from './components/modals/CalendarSyncModal';
import { ShareBusinessCardModal } from './components/modals/ShareBusinessCardModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  GoogleCalendarEvent,
  deleteGoogleCalendarEvent,
} from './utils/googleWorkspace';
import {
  ADMIN_CLOUD_EMAIL,
  LAST_CLOUD_SYNC_LABEL_KEY,
  CloudAppMetaPayload,
  firebaseAuth,
  isAuthorizedAdminUser,
  subscribeToCloudAuth,
  signInAdminWithEmail,
  sendAdminPasswordReset,
  signOutCloudAdmin,
  saveCustomersBatchToCloud,
  saveAppMetaToCloud,
  deleteCustomerFromCloud,
  loadMasterCloudWorkspace,
  sanitizeCustomerForCloudSync,
  calculateMasterCloudStorageStats,
  formatFirestoreSyncError,
  getLocalLastUpdated,
  setLocalLastUpdated,
  getLocalMetaLastUpdated,
  setLocalMetaLastUpdated,
  getLocalCustomerUpdatedMap,
  setLocalCustomerUpdatedMap,
  getLocalDeletedCustomerMap,
  setLocalDeletedCustomerMap,
  loadPendingSyncState,
  savePendingSyncState,
  clearPendingSyncState,
} from './utils/firebaseSync';
import {
  hasCalendarRelevantChanges,
  buildGoogleCalendarTemplateUrl,
} from './utils/calendarIcs';
import {
  estimateDriveFromBase,
  fetchDriveFromBase,
  geocodeAddressWithNominatim,
  resolveApproxWisconsinCoords,
} from './utils/mapHelpers';
import {
  computeProjectPaintGallons,
  duplicateJobProject,
  getDefaultPaintPricePerGal,
  getLocalTodayIso,
  isJobCompletedOrPaid,
  normalizeLegacyJob,
  resolveEffectivePaintPricePerGal,
  syncCustomerScheduledDates,
} from './utils/projectHelpers';

function readLocalCacheSync<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

function buildCustomerFingerprint(customer: Customer): string {
  return JSON.stringify(sanitizeCustomerForCloudSync(customer));
}

function buildMetaFingerprint(data: {
  notes: FieldNote[];
  noteFolders: NoteFolder[];
  expenses: ExpenseEntry[];
  mileage: MileageEntry[];
  shoppingList: ShoppingItem[];
  priceBook: PriceBookItem[];
  colorArchive: ColorArchiveEntry[];
  customSupplyPins: SupplyStopPin[];
  settings: PrintSettings;
  constants: SystemConstants;
}): string {
  return JSON.stringify(data);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabType>('dash');

  // Core Data (instant offline-first hydration from localStorage, reconciled with IndexedDB on mount)
  const [customers, setCustomers] = useState<Customer[]>(() => {
    const cached = readLocalCacheSync<Customer[]>('KMaster_C', []);
    if (!Array.isArray(cached)) return [];
    return cached.map((c) => ({
      ...c,
      jobs: Array.isArray(c.jobs) ? c.jobs.map(normalizeLegacyJob) : [],
    }));
  });
  const [noteFolders, setNoteFolders] = useState<NoteFolder[]>(() => {
    const cached = readLocalCacheSync<NoteFolder[]>('KMaster_NoteFolders', DEFAULT_NOTE_FOLDERS);
    return normalizeNoteFolders(cached);
  });
  const [notes, setNotes] = useState<FieldNote[]>(() => {
    const cachedFolders = normalizeNoteFolders(
      readLocalCacheSync<NoteFolder[]>('KMaster_NoteFolders', DEFAULT_NOTE_FOLDERS)
    );
    const cached = readLocalCacheSync<FieldNote[]>('KMaster_Notes', []);
    return Array.isArray(cached) ? cached.map((n) => normalizeFieldNote(n, cachedFolders)) : [];
  });
  const [expenses, setExpenses] = useState<ExpenseEntry[]>(() => {
    const cached = readLocalCacheSync<ExpenseEntry[]>('KMaster_Exp', []);
    return Array.isArray(cached) ? cached : [];
  });
  const [mileage, setMileage] = useState<MileageEntry[]>(() => {
    const cached = readLocalCacheSync<MileageEntry[]>('KMaster_Mil', []);
    return Array.isArray(cached) ? cached : [];
  });
  const [shoppingList, setShoppingList] = useState<ShoppingItem[]>(() => {
    const cached = readLocalCacheSync<ShoppingItem[]>('KMaster_Shopping', []);
    return Array.isArray(cached) ? cached : [];
  });
  const [priceBook, setPriceBook] = useState<PriceBookItem[]>(() => {
    const cached = readLocalCacheSync<PriceBookItem[]>('KMaster_PriceBook', []);
    return Array.isArray(cached) ? cached : [];
  });
  const [colorArchive, setColorArchive] = useState<ColorArchiveEntry[]>(() => {
    const cached = readLocalCacheSync<ColorArchiveEntry[]>('KMaster_ColorDb', []);
    return Array.isArray(cached) ? cached : [];
  });
  const [webPhotos, setWebPhotos] = useState<WebPhoto[]>([]);
  const [customSupplyPins, setCustomSupplyPins] = useState<SupplyStopPin[]>(() => {
    const cached = readLocalCacheSync<SupplyStopPin[]>('KMaster_MapPins', []);
    return Array.isArray(cached) ? cached : [];
  });
  const [settings, setSettings] = useState<PrintSettings>(() =>
    readLocalCacheSync<PrintSettings>('KMaster_Settings', DEFAULT_PRINT_SETTINGS)
  );
  const [constants, setConstants] = useState<SystemConstants>(() =>
    normalizeSystemConstants(
      readLocalCacheSync<SystemConstants>('KMaster_Constants', DEFAULT_SYSTEM_CONSTANTS)
    )
  );
  const [customLogo, setCustomLogo] = useState<string | null>(null);

  // Firebase Auth & Manual Per-Customer Master Cloud Sync State (shared kpwebsite-83a6b project)
  const initialPendingSync = useRef(loadPendingSyncState()).current;
  const [isLocalHydrated, setIsLocalHydrated] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(firebaseAuth.currentUser);
  const [cloudAuthReady, setCloudAuthReady] = useState(false);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
  );
  const [lastCloudSyncLabel, setLastCloudSyncLabel] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_CLOUD_SYNC_LABEL_KEY);
    } catch {
      return null;
    }
  });
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [unsyncedCount, setUnsyncedCount] = useState<number>(
    () =>
      initialPendingSync.customerIds.length +
      initialPendingSync.deletedIds.length +
      (initialPendingSync.metaDirty ? 1 : 0)
  );

  const isAuthorizedCloudAdmin = isAuthorizedAdminUser(cloudUser);
  const hasUnsyncedChanges = unsyncedCount > 0;

  const localLastUpdatedRef = useRef<number>(getLocalLastUpdated());
  const localMetaLastUpdatedRef = useRef<number>(getLocalMetaLastUpdated());
  const customerUpdatedMapRef = useRef<Record<string, number>>(getLocalCustomerUpdatedMap());
  const deletedCustomerMapRef = useRef<Record<string, number>>(getLocalDeletedCustomerMap());

  const customerFingerprintsRef = useRef<Map<number, string> | null>(null);
  const metaFingerprintRef = useRef<string | null>(null);
  const pendingCustomerIdsRef = useRef<Set<number>>(new Set(initialPendingSync.customerIds));
  const pendingDeletedIdsRef = useRef<Set<number>>(new Set(initialPendingSync.deletedIds));
  const pendingMetaPushRef = useRef<boolean>(initialPendingSync.metaDirty);

  const isApplyingRemoteRef = useRef<boolean>(false);
  const isSyncInFlightRef = useRef<boolean>(false);

  const workspaceSnapshotRef = useRef({
    customers,
    notes,
    noteFolders,
    expenses,
    mileage,
    shoppingList,
    priceBook,
    colorArchive,
    customSupplyPins,
    settings,
    constants,
  });
  workspaceSnapshotRef.current = {
    customers,
    notes,
    noteFolders,
    expenses,
    mileage,
    shoppingList,
    priceBook,
    colorArchive,
    customSupplyPins,
    settings,
    constants,
  };

  // Theme, Accents & Accent Intensity Style (instant hydration to prevent flash)
  const [baseTheme, setBaseTheme] = useState<BaseThemeMode>(() =>
    normalizeBaseTheme(readLocalCacheSync<string>('KMaster_BaseMode', 'dark'))
  );
  const [accent1, setAccent1] = useState<string>(() =>
    readLocalCacheSync<string>('KMaster_Accent1', '#f1c40f')
  );
  const [accent2, setAccent2] = useState<string>(() =>
    readLocalCacheSync<string>('KMaster_Accent2', '#0a84ff')
  );
  const [accent3, setAccent3] = useState<string>(() =>
    readLocalCacheSync<string>('KMaster_Accent3', '#30d158')
  );
  const [accentStyle, setAccentStyle] = useState<AccentStyleMode>(() =>
    normalizeAccentStyle(readLocalCacheSync<string>('KMaster_AccentStyle', 'bold'))
  );

  useEffect(() => {
    applyVisualTheme({
      baseTheme,
      accent: accent1,
      accentSecondary: accent2,
      accentTertiary: accent3,
      accentStyle,
    });
  }, [baseTheme, accent1, accent2, accent3, accentStyle]);

  // Location & Weather
  const [currentLocation, setCurrentLocation] = useState<LocationInfo>(DEFAULT_WISCONSIN_PRESETS[0]);
  const [currentWeather, setCurrentWeather] = useState<WeatherCondition | null>(null);
  const [isFollowingGps, setIsFollowingGps] = useState<boolean>(false);

  // Backup health
  const [lastBackupTs, setLastBackupTs] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem('KMaster_LastBackupTS');
      if (!raw) return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  });
  const [isBackupDue, setIsBackupDue] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modals
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [activeFolderCustomer, setActiveFolderCustomer] = useState<Customer | null>(null);
  const [jobModalCustomer, setJobModalCustomer] = useState<Customer | null>(null);
  const [activeEditingJob, setActiveEditingJob] = useState<JobProject | null>(null);
  const [jobModalInitialMode, setJobModalInitialMode] = useState<ProjectDocMode>('ESTIMATE');

  const [taxReportOpen, setTaxReportOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expenseInitialCustomerId, setExpenseInitialCustomerId] = useState<number | null>(null);
  const [shoppingListOpen, setShoppingListOpen] = useState(false);
  const [priceBookOpen, setPriceBookOpen] = useState(false);
  const [colorDbOpen, setColorDbOpen] = useState(false);
  const [regionalMapOpen, setRegionalMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [dayPopupDate, setDayPopupDate] = useState<string | null>(null);
  const [dayPopupJobs, setDayPopupJobs] = useState<
    { customerName: string; customerId: number; job: JobProject; address?: string; phone?: string }[]
  >([]);
  const [dayPopupGoogleEvents, setDayPopupGoogleEvents] = useState<GoogleCalendarEvent[]>([]);
  const [viewerImageUrl, setViewerImageUrl] = useState<string | null>(null);

  const [editingNote, setEditingNote] = useState<FieldNote | null>(null);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteModalDefaultFolderId, setNoteModalDefaultFolderId] = useState<string>('job-estimate');
  const [noteFormDueAt, setNoteFormDueAt] = useState<string>('');
  const [noteFormBody, setNoteFormBody] = useState<string>('');
  const [noteFormIsChecklist, setNoteFormIsChecklist] = useState<boolean>(false);
  const [noteFormLinkedCustomerId, setNoteFormLinkedCustomerId] = useState<string>('');
  const [isDictatingNote, setIsDictatingNote] = useState<boolean>(false);
  const [noteDictationInterim, setNoteDictationInterim] = useState<string>('');
  const noteSpeechRecRef = useRef<any>(null);
  const [activeReminderNoteId, setActiveReminderNoteId] = useState<number | null>(null);
  const [reminderNowMs, setReminderNowMs] = useState<number>(() => Date.now());
  const lastChimedKeyRef = useRef<string | null>(null);
  const [cloudSyncOpen, setCloudSyncOpen] = useState(false);
  const [letterheadOpen, setLetterheadOpen] = useState(false);
  const [calendarSyncOpen, setCalendarSyncOpen] = useState(false);
  const [shareBusinessCardOpen, setShareBusinessCardOpen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2500);
  }, []);

  // Handle restoring full-state or legacy JSON backup into localStorage, IndexedDB, and live React state
  const handleApplyBackup = async (payload: NormalizedRestorePayload) => {
    let customersCount = 0;
    let settingsGroupsRestored = 0;
    let rawKeysRestored = 0;
    const details: string[] = [];

    if (Array.isArray(payload.customers)) {
      const normalizedCustomers = payload.customers.map((c) => ({
        ...c,
        jobs: Array.isArray(c.jobs) ? c.jobs.map(normalizeLegacyJob) : [],
      }));
      setCustomers(normalizedCustomers);
      await saveRecord('KMaster_C', normalizedCustomers);
      customersCount = normalizedCustomers.length;
      details.push(`${customersCount} customers`);
    }

    if (Array.isArray(payload.notes)) {
      setNotes(payload.notes);
      await saveRecord('KMaster_Notes', payload.notes);
      settingsGroupsRestored += 1;
      details.push(`${payload.notes.length} notes`);
    }

    if (Array.isArray(payload.expenses)) {
      setExpenses(payload.expenses);
      await saveRecord('KMaster_Exp', payload.expenses);
      settingsGroupsRestored += 1;
      details.push(`${payload.expenses.length} expenses`);
    }

    if (Array.isArray(payload.mileage)) {
      setMileage(payload.mileage);
      await saveRecord('KMaster_Mil', payload.mileage);
      settingsGroupsRestored += 1;
      details.push(`${payload.mileage.length} mileage logs`);
    }

    if (Array.isArray(payload.shoppingList)) {
      setShoppingList(payload.shoppingList);
      await saveRecord('KMaster_Shopping', payload.shoppingList);
      settingsGroupsRestored += 1;
      details.push(`${payload.shoppingList.length} shopping items`);
    }

    if (Array.isArray(payload.priceBook)) {
      setPriceBook(payload.priceBook);
      await saveRecord('KMaster_PriceBook', payload.priceBook);
      settingsGroupsRestored += 1;
      details.push(`${payload.priceBook.length} price book items`);
    }

    if (Array.isArray(payload.webPhotos)) {
      setWebPhotos(payload.webPhotos);
      await saveRecord('KMaster_WebPhotos', payload.webPhotos);
      settingsGroupsRestored += 1;
    }

    if (payload.terms) {
      setSettings(payload.terms);
      await saveRecord('KMaster_Settings', payload.terms);
      settingsGroupsRestored += 1;
      details.push('PDF header & contract terms');
    }

    if (payload.constants) {
      const normalizedRestoredConstants = normalizeSystemConstants(payload.constants);
      setConstants(normalizedRestoredConstants);
      await saveRecord('KMaster_Constants', normalizedRestoredConstants);
      settingsGroupsRestored += 1;
      details.push('custom rates & presets');
    }

    if (payload.hasCustomLogo) {
      setCustomLogo(payload.customLogo ?? null);
      await saveRecord('KMaster_Logo', payload.customLogo ?? null);
      settingsGroupsRestored += 1;
      details.push('company logo');
    }

    if (payload.baseTheme) {
      setBaseTheme(payload.baseTheme);
      applyTheme(payload.baseTheme);
      await saveRecord('KMaster_BaseMode', payload.baseTheme);
      settingsGroupsRestored += 1;
    }

    if (payload.accent1 || payload.accent2 || payload.accent3) {
      const nextA1 = payload.accent1 || accent1;
      const nextA2 = payload.accent2 || accent2;
      const nextA3 = payload.accent3 || accent3;
      setAccent1(nextA1);
      setAccent2(nextA2);
      setAccent3(nextA3);
      applyAccents(nextA1, nextA2, nextA3);
      if (payload.accent1) await saveRecord('KMaster_Accent1', nextA1);
      if (payload.accent2) await saveRecord('KMaster_Accent2', nextA2);
      if (payload.accent3) await saveRecord('KMaster_Accent3', nextA3);
      settingsGroupsRestored += 1;
    }

    if (payload.weatherLocation) {
      setCurrentLocation(payload.weatherLocation);
      await saveRecord('KMaster_WeatherLoc', payload.weatherLocation);
      settingsGroupsRestored += 1;
    }

    if (payload.rawStorage && Object.keys(payload.rawStorage).length > 0) {
      rawKeysRestored = await restoreRawStorageEntries(payload.rawStorage);
      const restoredPins = await loadRecord<SupplyStopPin[]>('KMaster_MapPins', []);
      if (Array.isArray(restoredPins)) {
        setCustomSupplyPins(restoredPins);
      }
    }

    localStorage.setItem('KMaster_LastBackupTS', Date.now().toString());
    setIsBackupDue(false);

    return {
      customersCount,
      settingsGroupsRestored,
      rawKeysRestored,
      details,
    };
  };

  // Initial Load from IDB / LocalStorage
  useEffect(() => {
    const initializeData = async () => {
      const savedTheme = normalizeBaseTheme(
        await loadRecord<string>('KMaster_BaseMode', 'dark')
      );
      setBaseTheme(savedTheme);

      const a1 = await loadRecord<string>('KMaster_Accent1', '#f1c40f');
      const a2 = await loadRecord<string>('KMaster_Accent2', '#0a84ff');
      const a3 = await loadRecord<string>('KMaster_Accent3', '#30d158');
      const savedStyle = normalizeAccentStyle(
        await loadRecord<string>('KMaster_AccentStyle', 'bold')
      );
      setAccent1(a1);
      setAccent2(a2);
      setAccent3(a3);
      setAccentStyle(savedStyle);
      applyVisualTheme({
        baseTheme: savedTheme,
        accent: a1,
        accentSecondary: a2,
        accentTertiary: a3,
        accentStyle: savedStyle,
      });

      let activeCustomers = await loadRecord<Customer[]>('KMaster_C', []);
      activeCustomers = await runOneTimeDemoDataPurge(activeCustomers);
      const loadedNoteFolders = await loadRecord<NoteFolder[]>(
        'KMaster_NoteFolders',
        DEFAULT_NOTE_FOLDERS
      );
      const activeNoteFolders = normalizeNoteFolders(loadedNoteFolders);
      let activeNotes = await loadRecord<FieldNote[]>('KMaster_Notes', []);
      let activeExpenses = await loadRecord<ExpenseEntry[]>('KMaster_Exp', []);
      let activeMileage = await loadRecord<MileageEntry[]>('KMaster_Mil', []);
      let activeShopping = await loadRecord<ShoppingItem[]>('KMaster_Shopping', []);
      let activePriceBook = await loadRecord<PriceBookItem[]>('KMaster_PriceBook', []);
      let activeColorArchive = await loadRecord<ColorArchiveEntry[]>('KMaster_ColorDb', []);
      let activeWebPhotos = await loadRecord<WebPhoto[]>('KMaster_WebPhotos', []);
      const activeCustomPins = await loadRecord<SupplyStopPin[]>('KMaster_MapPins', []);
      let activeSettings = await loadRecord<PrintSettings>('KMaster_Settings', DEFAULT_PRINT_SETTINGS);
      let activeConstants = normalizeSystemConstants(
        await loadRecord<SystemConstants>('KMaster_Constants', DEFAULT_SYSTEM_CONSTANTS)
      );

      // Check if workspace data was injected into the standalone HTML file on export
      const injectedWorkspace = typeof window !== 'undefined' ? (window as any).__INITIAL_KRUEGER_WORKSPACE__ : null;
      const injectedCustomers = typeof window !== 'undefined' ? (window as any).__INITIAL_KRUEGER_CUSTOMERS__ : null;

      if (activeCustomers.length === 0) {
        if (injectedWorkspace && Array.isArray(injectedWorkspace.customers) && injectedWorkspace.customers.length > 0) {
          activeCustomers = injectedWorkspace.customers;
          saveRecord('KMaster_C', activeCustomers);
          if (Array.isArray(injectedWorkspace.notes)) {
            activeNotes = injectedWorkspace.notes;
            saveRecord('KMaster_Notes', activeNotes);
          }
          if (Array.isArray(injectedWorkspace.expenses)) {
            activeExpenses = injectedWorkspace.expenses;
            saveRecord('KMaster_Exp', activeExpenses);
          }
          if (Array.isArray(injectedWorkspace.mileage)) {
            activeMileage = injectedWorkspace.mileage;
            saveRecord('KMaster_Mil', activeMileage);
          }
          if (Array.isArray(injectedWorkspace.shoppingList)) {
            activeShopping = injectedWorkspace.shoppingList;
            saveRecord('KMaster_Shopping', activeShopping);
          }
          if (Array.isArray(injectedWorkspace.priceBook)) {
            activePriceBook = injectedWorkspace.priceBook;
            saveRecord('KMaster_PriceBook', activePriceBook);
          }
          if (injectedWorkspace.settings && injectedWorkspace.settings.hdr) {
            activeSettings = injectedWorkspace.settings;
            saveRecord('KMaster_Settings', activeSettings);
          }
          if (injectedWorkspace.constants && injectedWorkspace.constants.spreadRate) {
            activeConstants = normalizeSystemConstants(injectedWorkspace.constants);
            saveRecord('KMaster_Constants', activeConstants);
          }
        } else if (Array.isArray(injectedCustomers) && injectedCustomers.length > 0) {
          activeCustomers = injectedCustomers;
          saveRecord('KMaster_C', activeCustomers);
        }
      }

      activeCustomers = activeCustomers.map((c) => ({
        ...c,
        jobs: Array.isArray(c.jobs) ? c.jobs.map(normalizeLegacyJob) : [],
      }));

      const normalizedNotes = Array.isArray(activeNotes)
        ? activeNotes.map((n) => normalizeFieldNote(n, activeNoteFolders))
        : [];
      const normalizedCustomPins = Array.isArray(activeCustomPins) ? activeCustomPins : [];
      const normalizedColorArchive = Array.isArray(activeColorArchive) ? activeColorArchive : [];
      setCustomers(activeCustomers);
      setNoteFolders(activeNoteFolders);
      setNotes(normalizedNotes);
      setExpenses(activeExpenses);
      setMileage(activeMileage);
      setShoppingList(activeShopping);
      setPriceBook(activePriceBook);
      setColorArchive(normalizedColorArchive);
      setWebPhotos(activeWebPhotos);
      setCustomSupplyPins(normalizedCustomPins);
      setSettings(activeSettings);
      setConstants(activeConstants);

      const initCustomerFp = new Map<number, string>();
      activeCustomers.forEach((c) => {
        initCustomerFp.set(c.id, buildCustomerFingerprint(c));
      });
      customerFingerprintsRef.current = initCustomerFp;
      metaFingerprintRef.current = buildMetaFingerprint({
        notes: normalizedNotes,
        noteFolders: activeNoteFolders,
        expenses: activeExpenses,
        mileage: activeMileage,
        shoppingList: activeShopping,
        priceBook: activePriceBook,
        colorArchive: normalizedColorArchive,
        customSupplyPins: normalizedCustomPins,
        settings: activeSettings,
        constants: activeConstants,
      });
      setIsLocalHydrated(true);

      const loadedLogo = await loadRecord<string | null>('KMaster_Logo', null);
      if (loadedLogo) {
        setCustomLogo(loadedLogo);
      }

      // Initialize location: prioritize user's current device location, else West Bend / Washington County default
      try {
        const freshGps = await getCurrentGpsPosition();
        setCurrentLocation(freshGps);
        setIsFollowingGps(true);
      } catch {
        const savedLoc = await loadRecord<LocationInfo>('KMaster_WeatherLoc', DEFAULT_WISCONSIN_PRESETS[0]);
        setCurrentLocation(savedLoc);
        setIsFollowingGps(false);
      }
    };

    initializeData();
  }, []);

  const recordCloudSyncTime = useCallback(() => {
    const label = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setLastCloudSyncLabel(label);
    try {
      localStorage.setItem(LAST_CLOUD_SYNC_LABEL_KEY, label);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const applyMergedCloudState = useCallback(
    async (params: {
      customers?: Customer[];
      customerTimestamps?: Record<string, number>;
      meta?: CloudAppMetaPayload | null;
      applyMeta?: boolean;
      mergedDeletedMap?: Record<string, number>;
    }) => {
      isApplyingRemoteRef.current = true;
      try {
        const currentLocal = workspaceSnapshotRef.current;

        const nextCustomers = params.customers
          ? params.customers.map((c) => ({
              ...sanitizeCustomerForCloudSync(c),
              jobs: Array.isArray(c.jobs) ? c.jobs.map(normalizeLegacyJob) : [],
            }))
          : currentLocal.customers;

        const nextNoteFolders =
          params.applyMeta && params.meta && Array.isArray(params.meta.noteFolders)
            ? normalizeNoteFolders(params.meta.noteFolders)
            : currentLocal.noteFolders;
        const nextNotes =
          params.applyMeta && params.meta && Array.isArray(params.meta.notes)
            ? params.meta.notes.map((n) => normalizeFieldNote(n, nextNoteFolders))
            : currentLocal.notes;
        const nextExpenses =
          params.applyMeta && params.meta && Array.isArray(params.meta.expenses)
            ? params.meta.expenses
            : currentLocal.expenses;
        const nextMileage =
          params.applyMeta && params.meta && Array.isArray(params.meta.mileage)
            ? params.meta.mileage
            : currentLocal.mileage;
        const nextShopping =
          params.applyMeta && params.meta && Array.isArray(params.meta.shoppingList)
            ? params.meta.shoppingList
            : currentLocal.shoppingList;
        const nextPriceBook =
          params.applyMeta && params.meta && Array.isArray(params.meta.priceBook)
            ? params.meta.priceBook
            : currentLocal.priceBook;
        const nextColorArchive =
          params.applyMeta && params.meta && Array.isArray(params.meta.colorArchive)
            ? params.meta.colorArchive
            : currentLocal.colorArchive;
        const nextCustomPins =
          params.applyMeta && params.meta && Array.isArray(params.meta.customSupplyPins)
            ? params.meta.customSupplyPins
            : currentLocal.customSupplyPins;
        const nextSettings =
          params.applyMeta && params.meta?.settings?.hdr
            ? params.meta.settings
            : currentLocal.settings;
        const nextConstants =
          params.applyMeta && params.meta?.constants?.spreadRate
            ? normalizeSystemConstants(params.meta.constants)
            : currentLocal.constants;

        const nextCustomerFps = new Map<number, string>();
        nextCustomers.forEach((c) => {
          nextCustomerFps.set(c.id, buildCustomerFingerprint(c));
        });
        customerFingerprintsRef.current = nextCustomerFps;

        metaFingerprintRef.current = buildMetaFingerprint({
          notes: nextNotes,
          noteFolders: nextNoteFolders,
          expenses: nextExpenses,
          mileage: nextMileage,
          shoppingList: nextShopping,
          priceBook: nextPriceBook,
          colorArchive: nextColorArchive,
          customSupplyPins: nextCustomPins,
          settings: nextSettings,
          constants: nextConstants,
        });

        workspaceSnapshotRef.current = {
          customers: nextCustomers,
          notes: nextNotes,
          noteFolders: nextNoteFolders,
          expenses: nextExpenses,
          mileage: nextMileage,
          shoppingList: nextShopping,
          priceBook: nextPriceBook,
          colorArchive: nextColorArchive,
          customSupplyPins: nextCustomPins,
          settings: nextSettings,
          constants: nextConstants,
        };

        if (params.customers) {
          setCustomers(nextCustomers);
          setActiveFolderCustomer((prev) => {
            if (!prev) return null;
            return nextCustomers.find((c) => c.id === prev.id) || null;
          });
        }

        if (params.applyMeta) {
          setNoteFolders(nextNoteFolders);
          setNotes(nextNotes);
          setExpenses(nextExpenses);
          setMileage(nextMileage);
          setShoppingList(nextShopping);
          setPriceBook(nextPriceBook);
          setColorArchive(nextColorArchive);
          setCustomSupplyPins(nextCustomPins);
          setSettings(nextSettings);
          setConstants(nextConstants);
        }

        const saves: Promise<void>[] = [];
        if (params.customers) {
          saves.push(saveRecord('KMaster_C', nextCustomers));
        }
        if (params.applyMeta) {
          saves.push(
            saveRecord('KMaster_NoteFolders', nextNoteFolders),
            saveRecord('KMaster_Notes', nextNotes),
            saveRecord('KMaster_Exp', nextExpenses),
            saveRecord('KMaster_Mil', nextMileage),
            saveRecord('KMaster_Shopping', nextShopping),
            saveRecord('KMaster_PriceBook', nextPriceBook),
            saveRecord('KMaster_ColorDb', nextColorArchive),
            saveRecord('KMaster_MapPins', nextCustomPins),
            saveRecord('KMaster_Settings', nextSettings),
            saveRecord('KMaster_Constants', nextConstants)
          );
        }
        await Promise.all(saves);

        if (params.customerTimestamps) {
          customerUpdatedMapRef.current = params.customerTimestamps;
          setLocalCustomerUpdatedMap(params.customerTimestamps);
        }
        if (params.mergedDeletedMap) {
          deletedCustomerMapRef.current = params.mergedDeletedMap;
          setLocalDeletedCustomerMap(params.mergedDeletedMap);
        }
        if (params.applyMeta && params.meta && params.meta.lastUpdated > 0) {
          localMetaLastUpdatedRef.current = params.meta.lastUpdated;
          setLocalMetaLastUpdated(params.meta.lastUpdated);
        }

        const maxTs = Math.max(
          localLastUpdatedRef.current,
          localMetaLastUpdatedRef.current,
          ...Object.values(customerUpdatedMapRef.current)
        );
        if (maxTs > 0) {
          localLastUpdatedRef.current = maxTs;
          setLocalLastUpdated(maxTs);
        }

        recordCloudSyncTime();
      } finally {
        window.setTimeout(() => {
          isApplyingRemoteRef.current = false;
        }, 0);
      }
    },
    [recordCloudSyncTime]
  );

  const persistPendingSyncState = useCallback(() => {
    const customerIds = Array.from(pendingCustomerIdsRef.current);
    const deletedIds = Array.from(pendingDeletedIdsRef.current);
    const metaDirty = pendingMetaPushRef.current;
    savePendingSyncState({ customerIds, deletedIds, metaDirty });
    setUnsyncedCount(customerIds.length + deletedIds.length + (metaDirty ? 1 : 0));
  }, []);

  /**
   * Manual Two-Way Master Sync (ONLY invoked when user taps "Sync / Refresh" or "Force Sync Now").
   * Never runs automatically on keystroke, focus, or startup—preserving Firestore daily read/write quota.
   */
  const syncWithCloud = useCallback(async () => {
    const activeUser = firebaseAuth.currentUser;
    if (!isAuthorizedAdminUser(activeUser) || !activeUser?.uid) {
      showToast('Sign in with krueptg@gmail.com in Tools → Cloud Sync Account to sync');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCloudSyncState('offline');
      showToast('Offline — changes are saved locally. Tap Sync / Refresh once back online.');
      return;
    }

    if (isSyncInFlightRef.current) return;
    isSyncInFlightRef.current = true;
    setCloudSyncState('syncing');
    setCloudSyncError(null);

    try {
      // 1. Flush any explicitly deleted customer docs first so they do not reappear
      const queuedDeletes = Array.from(pendingDeletedIdsRef.current);
      for (const delId of queuedDeletes) {
        await deleteCustomerFromCloud(activeUser.uid, delId);
        pendingDeletedIdsRef.current.delete(delId);
      }

      // 2. Load master per-customer collection + meta/appState
      //    (automatically migrates legacy users/${uid}/estimatorData/main on first manual sync if needed)
      const master = await loadMasterCloudWorkspace(activeUser.uid, true);
      if (!master) return;

      const snap = workspaceSnapshotRef.current;
      const localCustTsMap: Record<string, number> = { ...customerUpdatedMapRef.current };
      const mergedDeletedMap: Record<string, number> = {
        ...(master.meta?.deletedCustomerIds || {}),
        ...deletedCustomerMapRef.current,
      };
      for (const [k, v] of Object.entries(master.meta?.deletedCustomerIds || {})) {
        mergedDeletedMap[k] = Math.max(mergedDeletedMap[k] || 0, v || 0);
      }

      const localById = new Map<number, Customer>();
      snap.customers.forEach((c) => localById.set(c.id, c));

      const cloudById = new Map<number, { customer: Customer; lastUpdated: number }>();
      master.customerRecords.forEach((rec) => {
        cloudById.set(rec.customer.id, {
          customer: rec.customer,
          lastUpdated: rec.lastUpdated,
        });
      });

      const mergedCustomers: Customer[] = [];
      const customersToPush: Array<{ customer: Customer; lastUpdated: number }> = [];
      const cloudIdsToDelete: number[] = [];
      let localCustomersChanged = false;

      // 3. Reconcile all cloud customers against local state & tombstones
      for (const [cId, cloudEntry] of cloudById.entries()) {
        const key = String(cId);
        const delTs = mergedDeletedMap[key] || 0;
        if (delTs > 0 && delTs >= cloudEntry.lastUpdated) {
          cloudIdsToDelete.push(cId);
          if (localById.has(cId)) {
            localCustomersChanged = true;
          }
          continue;
        }

        const localCustomer = localById.get(cId);
        const localTs = localCustTsMap[key] ?? (localCustomer ? localLastUpdatedRef.current : 0);
        const isLocallyDirty = pendingCustomerIdsRef.current.has(cId);

        if (!localCustomer) {
          mergedCustomers.push(cloudEntry.customer);
          localCustTsMap[key] = cloudEntry.lastUpdated;
          localCustomersChanged = true;
        } else if (cloudEntry.lastUpdated > localTs) {
          mergedCustomers.push(cloudEntry.customer);
          localCustTsMap[key] = cloudEntry.lastUpdated;
          pendingCustomerIdsRef.current.delete(cId);
          localCustomersChanged = true;
        } else if (localTs > cloudEntry.lastUpdated || isLocallyDirty) {
          const pushTs = Math.max(localTs, cloudEntry.lastUpdated + 1, Date.now());
          mergedCustomers.push(localCustomer);
          localCustTsMap[key] = pushTs;
          customersToPush.push({ customer: localCustomer, lastUpdated: pushTs });
        } else {
          // Identical timestamps and untouched locally: zero Firestore writes!
          mergedCustomers.push(localCustomer);
          localCustTsMap[key] = Math.max(localTs, cloudEntry.lastUpdated);
        }
      }

      // 4. Reconcile local-only customers (newly created locally or first-time cloud seed)
      for (const [cId, localCustomer] of localById.entries()) {
        if (cloudById.has(cId)) continue;
        const key = String(cId);
        const localTs = localCustTsMap[key] ?? localCustomer.lastActive ?? localLastUpdatedRef.current ?? 0;
        const delTs = mergedDeletedMap[key] || 0;

        if (delTs > 0 && delTs >= localTs) {
          localCustomersChanged = true;
          pendingCustomerIdsRef.current.delete(cId);
          continue;
        }

        const pushTs = Math.max(localTs || Date.now(), 1);
        mergedCustomers.push(localCustomer);
        localCustTsMap[key] = pushTs;
        customersToPush.push({ customer: localCustomer, lastUpdated: pushTs });
      }

      mergedCustomers.sort((a, b) => (b.lastActive || b.id) - (a.lastActive || a.id));

      // 5. Reconcile global appState meta document (settings, Price Book, notes, mileage, expenses)
      const cloudMeta = master.meta;
      const localMetaTs = localMetaLastUpdatedRef.current;
      const hasLocalMetaData =
        snap.notes.length > 0 ||
        snap.noteFolders.some((f) => !f.isBuiltIn) ||
        snap.mileage.length > 0 ||
        snap.expenses.length > 0 ||
        snap.shoppingList.length > 0 ||
        snap.priceBook.length > 0 ||
        snap.customSupplyPins.length > 0 ||
        Object.keys(mergedDeletedMap).length > 0;

      let applyCloudMeta = false;
      let pushLocalMeta = false;

      if (cloudMeta && cloudMeta.lastUpdated > localMetaTs) {
        applyCloudMeta = true;
        pendingMetaPushRef.current = false;
      } else if (
        (!cloudMeta && hasLocalMetaData) ||
        (cloudMeta && localMetaTs > cloudMeta.lastUpdated) ||
        pendingMetaPushRef.current ||
        queuedDeletes.length > 0 ||
        cloudIdsToDelete.length > 0
      ) {
        pushLocalMeta = true;
      }

      // Apply any remote updates locally first
      if (localCustomersChanged || applyCloudMeta) {
        await applyMergedCloudState({
          customers: localCustomersChanged ? mergedCustomers : undefined,
          customerTimestamps: localCustTsMap,
          meta: applyCloudMeta ? cloudMeta : null,
          applyMeta: applyCloudMeta,
          mergedDeletedMap,
        });
      } else {
        customerUpdatedMapRef.current = localCustTsMap;
        setLocalCustomerUpdatedMap(localCustTsMap);
        deletedCustomerMapRef.current = mergedDeletedMap;
        setLocalDeletedCustomerMap(mergedDeletedMap);
      }

      // Delete any tombstoned cloud customer docs
      for (const delId of cloudIdsToDelete) {
        await deleteCustomerFromCloud(activeUser.uid, delId);
      }

      // Push ONLY modified/added customer documents to users/${uid}/customers/${id}
      if (customersToPush.length > 0) {
        await saveCustomersBatchToCloud(activeUser.uid, customersToPush);
        customersToPush.forEach((item) => {
          pendingCustomerIdsRef.current.delete(item.customer.id);
        });
      }

      // Push global meta/appState only if modified
      if (pushLocalMeta) {
        const nextMetaTs = Math.max(
          Date.now(),
          localMetaTs,
          (cloudMeta?.lastUpdated || 0) + 1
        );
        const latestSnap = workspaceSnapshotRef.current;
        const res = await saveAppMetaToCloud(
          activeUser.uid,
          {
            notes: latestSnap.notes,
            noteFolders: latestSnap.noteFolders,
            expenses: latestSnap.expenses,
            mileage: latestSnap.mileage,
            shoppingList: latestSnap.shoppingList,
            priceBook: latestSnap.priceBook,
            colorArchive: latestSnap.colorArchive,
            customSupplyPins: latestSnap.customSupplyPins,
            settings: latestSnap.settings,
            constants: latestSnap.constants,
            deletedCustomerIds: mergedDeletedMap,
          },
          nextMetaTs
        );
        if (res.saved) {
          localMetaLastUpdatedRef.current = res.lastUpdated;
          setLocalMetaLastUpdated(res.lastUpdated);
          pendingMetaPushRef.current = false;
        }
      }

      // Clear unsynced badges & persist clean state
      pendingCustomerIdsRef.current.clear();
      pendingDeletedIdsRef.current.clear();
      pendingMetaPushRef.current = false;
      clearPendingSyncState();
      setUnsyncedCount(0);

      recordCloudSyncTime();
      setCloudSyncState('synced');

      const timeNow = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (master.migratedFromLegacy) {
        showToast(
          `✔ Migrated ${master.migratedCustomerCount} customer${
            master.migratedCustomerCount === 1 ? '' : 's'
          } to Master Cloud • Last synced: ${timeNow}`
        );
      } else if (localCustomersChanged || applyCloudMeta) {
        showToast(`✔ Pulled updates (${mergedCustomers.length} clients) • Last synced: ${timeNow}`);
      } else if (customersToPush.length > 0 || pushLocalMeta || queuedDeletes.length > 0) {
        showToast(
          `✔ Pushed ${
            customersToPush.length > 0
              ? `${customersToPush.length} updated client${customersToPush.length === 1 ? '' : 's'}`
              : 'changes'
          } • Last synced: ${timeNow}`
        );
      } else {
        showToast(`✔ Up to date (${mergedCustomers.length} clients) • Last synced: ${timeNow}`);
      }
    } catch (err: any) {
      console.error('Manual Firestore sync error:', err);
      setCloudSyncState('error');
      const msg = formatFirestoreSyncError(err, err?.payloadBytes);
      setCloudSyncError(msg);
      persistPendingSyncState();
      showToast(`⚠️ ${msg}`);
    } finally {
      isSyncInFlightRef.current = false;
    }
  }, [applyMergedCloudState, persistPendingSyncState, recordCloudSyncTime, showToast]);

  // Subscribe to persistent Firebase Auth state only (zero Firestore reads/writes on startup)
  useEffect(() => {
    const unsubscribe = subscribeToCloudAuth((user) => {
      setCloudUser(user);
      setCloudAuthReady(true);
      if (!isAuthorizedAdminUser(user)) {
        setCloudSyncError(null);
        setCloudSyncState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle');
      }
    });
    return () => unsubscribe();
  }, []);

  // Track browser online/offline status for UI indicator only (zero automatic Firestore calls)
  useEffect(() => {
    const handleOffline = () => setCloudSyncState('offline');
    const handleOnline = () => {
      setCloudSyncState((prev) => (prev === 'offline' ? 'idle' : prev));
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Locally track per-customer edits so ONLY modified customer docs are pushed on next manual sync
  useEffect(() => {
    if (!isLocalHydrated) return;

    if (isApplyingRemoteRef.current) {
      const syncedMap = new Map<number, string>();
      customers.forEach((c) => syncedMap.set(c.id, buildCustomerFingerprint(c)));
      customerFingerprintsRef.current = syncedMap;
      return;
    }

    if (customerFingerprintsRef.current === null) {
      const initMap = new Map<number, string>();
      customers.forEach((c) => initMap.set(c.id, buildCustomerFingerprint(c)));
      customerFingerprintsRef.current = initMap;
      return;
    }

    const prevMap = customerFingerprintsRef.current;
    const nextMap = new Map<number, string>();
    const changedIds: number[] = [];

    for (const c of customers) {
      const fp = buildCustomerFingerprint(c);
      nextMap.set(c.id, fp);
      if (prevMap.get(c.id) !== fp) {
        changedIds.push(c.id);
      }
    }

    customerFingerprintsRef.current = nextMap;

    if (changedIds.length === 0) return;

    const now = Date.now();
    changedIds.forEach((id) => {
      customerUpdatedMapRef.current[String(id)] = now;
      pendingCustomerIdsRef.current.add(id);
      if (deletedCustomerMapRef.current[String(id)]) {
        delete deletedCustomerMapRef.current[String(id)];
      }
    });
    setLocalCustomerUpdatedMap(customerUpdatedMapRef.current);
    localLastUpdatedRef.current = now;
    setLocalLastUpdated(now);
    persistPendingSyncState();
  }, [isLocalHydrated, customers, persistPendingSyncState]);

  // Locally track global appState edits (notes, noteFolders, mileage, expenses, shopping, price book, pins, settings, constants)
  useEffect(() => {
    if (!isLocalHydrated) return;

    const currentMetaFp = buildMetaFingerprint({
      notes,
      noteFolders,
      expenses,
      mileage,
      shoppingList,
      priceBook,
      colorArchive,
      customSupplyPins,
      settings,
      constants,
    });

    if (isApplyingRemoteRef.current || metaFingerprintRef.current === null) {
      metaFingerprintRef.current = currentMetaFp;
      return;
    }

    if (currentMetaFp === metaFingerprintRef.current) {
      return;
    }

    metaFingerprintRef.current = currentMetaFp;
    const now = Date.now();
    localMetaLastUpdatedRef.current = now;
    setLocalMetaLastUpdated(now);
    localLastUpdatedRef.current = now;
    setLocalLastUpdated(now);
    pendingMetaPushRef.current = true;
    persistPendingSyncState();
  }, [
    isLocalHydrated,
    notes,
    noteFolders,
    expenses,
    mileage,
    shoppingList,
    priceBook,
    colorArchive,
    customSupplyPins,
    settings,
    constants,
    persistPendingSyncState,
  ]);

  const handleCloudSignIn = useCallback(
    async (email: string, password: string) => {
      const user = await signInAdminWithEmail(email, password);
      setCloudUser(user);
      setCloudAuthReady(true);
      if (isAuthorizedAdminUser(user)) {
        showToast(`✔ Signed in as ${ADMIN_CLOUD_EMAIL} • Tap Sync / Refresh to sync`);
      } else {
        showToast('Signed in, but cloud sync is restricted to the admin account (local-only mode)');
      }
    },
    [showToast]
  );

  const handleCloudPasswordReset = useCallback(
    async (email: string) => {
      await sendAdminPasswordReset(email);
      showToast('✔ Password reset email sent');
    },
    [showToast]
  );

  const handleCloudForceSync = useCallback(async () => {
    await syncWithCloud();
  }, [syncWithCloud]);

  const handleCloudSignOut = useCallback(async () => {
    await signOutCloudAdmin();
    setCloudUser(null);
    setCloudSyncError(null);
    setCloudSyncState('idle');
    showToast('Signed out • Switched to local device storage');
  }, [showToast]);

  const storageStats = useMemo(
    () =>
      calculateMasterCloudStorageStats(
        {
          customers,
          notes,
          noteFolders,
          expenses,
          mileage,
          shoppingList,
          priceBook,
          colorArchive,
          customSupplyPins,
          settings,
          constants,
        },
        cloudUser?.uid || 'admin_preview_uid',
        localLastUpdatedRef.current || 1
      ),
    [
      customers,
      notes,
      noteFolders,
      expenses,
      mileage,
      shoppingList,
      priceBook,
      colorArchive,
      customSupplyPins,
      settings,
      constants,
      cloudUser?.uid,
    ]
  );

  const cloudSyncAccountProps: CloudSyncAccountProps = {
    currentUser: cloudUser,
    isAuthorizedAdmin: isAuthorizedCloudAdmin,
    authReady: cloudAuthReady,
    syncState: cloudSyncState,
    lastSyncLabel: lastCloudSyncLabel,
    syncError: cloudSyncError,
    hasUnsyncedChanges,
    unsyncedCount,
    storageStats,
    onSignIn: handleCloudSignIn,
    onPasswordReset: handleCloudPasswordReset,
    onForceSync: handleCloudForceSync,
    onSignOut: handleCloudSignOut,
  };

  // Continuously watch and follow device location in real-time when enabled
  useEffect(() => {
    if (!isFollowingGps) return;

    const unwatch = watchDeviceLocation((newLoc) => {
      setCurrentLocation((prev) => {
        // Update if position changed or wasn't GPS tagged
        if (!prev.isGps || Math.abs(prev.lat - newLoc.lat) > 0.001 || Math.abs(prev.lng - newLoc.lng) > 0.001) {
          return newLoc;
        }
        return prev;
      });
    });

    return () => {
      unwatch();
    };
  }, [isFollowingGps]);

  // Fetch weather when currentLocation updates
  useEffect(() => {
    fetchWeatherForLocation(currentLocation.lat, currentLocation.lng);
    saveRecord('KMaster_WeatherLoc', currentLocation);
  }, [currentLocation]);

  const handleToggleFollowMe = async (follow: boolean) => {
    setIsFollowingGps(follow);
    if (follow) {
      try {
        const freshGps = await getCurrentGpsPosition();
        setCurrentLocation(freshGps);
        showToast(`🛰️ Live GPS Following: ${freshGps.name}`);
      } catch {
        showToast('Device location request active');
      }
    } else {
      showToast(`Fixed location: ${currentLocation.name}`);
    }
  };

  const fetchWeatherForLocation = async (lat: number, lng: number) => {
    try {
      const data = await fetchFullWeather(lat, lng);
      setCurrentWeather(data.current);
    } catch {
      // Offline fallback
    }
  };

  const applyTheme = (theme: BaseThemeMode) => {
    applyVisualTheme({
      baseTheme: theme,
      accent: accent1,
      accentSecondary: accent2,
      accentTertiary: accent3,
      accentStyle,
    });
  };

  const applyAccents = (a1: string, a2: string, a3: string) => {
    applyVisualTheme({
      baseTheme,
      accent: a1,
      accentSecondary: a2,
      accentTertiary: a3,
      accentStyle,
    });
  };

  const handleUpdateTheme = (theme: BaseThemeMode) => {
    const normalized = normalizeBaseTheme(theme);
    setBaseTheme(normalized);
    applyVisualTheme({
      baseTheme: normalized,
      accent: accent1,
      accentSecondary: accent2,
      accentTertiary: accent3,
      accentStyle,
    });
    saveRecord('KMaster_BaseMode', normalized);
    const label =
      normalized === 'oled'
        ? 'OLED True Black'
        : normalized === 'light'
          ? 'Daylight Light'
          : 'Dark Slate';
    showToast(`Base Surface: ${label}`);
  };

  const handlePickAccent = (hex: string) => {
    setAccent1(hex);
    applyVisualTheme({
      baseTheme,
      accent: hex,
      accentSecondary: accent2,
      accentTertiary: accent3,
      accentStyle,
    });
    saveRecord('KMaster_Accent1', hex);
    const matched = ACCENT_SWATCHES.find((s) => s.hex.toLowerCase() === hex.toLowerCase());
    showToast(`Accent Color: ${matched ? matched.name : hex}`);
  };

  const handleUpdateAccentStyle = (style: AccentStyleMode) => {
    const normalized = normalizeAccentStyle(style);
    setAccentStyle(normalized);
    applyVisualTheme({
      baseTheme,
      accent: accent1,
      accentSecondary: accent2,
      accentTertiary: accent3,
      accentStyle: normalized,
    });
    saveRecord('KMaster_AccentStyle', normalized);
    const label =
      normalized === 'minimal' ? 'Minimal' : normalized === 'glow' ? 'Glow Trim' : 'Bold Trim';
    showToast(`Accent Style: ${label}`);
  };

  const geocodeTimersRef = useRef<Map<number, number>>(new Map());

  const scheduleCustomerAddressGeocode = useCallback(
    (customerId: number, rawAddress: string, immediate = false) => {
      const trimmed = (rawAddress || '').trim();
      const existingTimer = geocodeTimersRef.current.get(customerId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        geocodeTimersRef.current.delete(customerId);
      }
      if (trimmed.length < 5) return;

      const delayMs = immediate ? 50 : 900;
      const timerId = window.setTimeout(async () => {
        geocodeTimersRef.current.delete(customerId);
        const geo = await geocodeAddressWithNominatim(trimmed);
        if (!geo) return;

        setCustomers((prev) => {
          const idx = prev.findIndex((c) => c.id === customerId);
          if (idx === -1) return prev;
          const target = prev[idx];
          // Only apply if the customer's address still matches what we geocoded
          if ((target.address || '').trim().toLowerCase() !== trimmed.toLowerCase()) {
            return prev;
          }
          if (target.lat === geo.lat && target.lng === geo.lng) {
            return prev;
          }
          const patched: Customer = { ...target, lat: geo.lat, lng: geo.lng };
          const updated = prev.map((c, i) => (i === idx ? patched : c));
          saveRecord('KMaster_C', updated);
          setActiveFolderCustomer((cur) => (cur?.id === customerId ? patched : cur));
          return updated;
        });
      }, delayMs);

      geocodeTimersRef.current.set(customerId, timerId);
    },
    []
  );

  // Customers Management
  const handleSaveCustomer = (partial: Partial<Customer>) => {
    const hasCoords =
      typeof partial.lat === 'number' &&
      typeof partial.lng === 'number' &&
      Number.isFinite(partial.lat) &&
      Number.isFinite(partial.lng);

    const newCust: Customer = {
      id: partial.id || Date.now(),
      name: partial.name || 'Valued Customer',
      address: partial.address || '',
      phone: partial.phone || '',
      email: partial.email || '',
      notes: partial.notes || '',
      statusOverride: partial.statusOverride || 'AUTO',
      isPinned: partial.isPinned || false,
      files: partial.files || [],
      jobs: partial.jobs || [],
      createdAt: partial.createdAt || new Date().toISOString(),
      calendarSequence: partial.calendarSequence ?? 0,
      calendarUpdatedAt: partial.calendarUpdatedAt ?? Date.now(),
      lastActive: Date.now(),
      ...(hasCoords ? { lat: partial.lat, lng: partial.lng } : {}),
    };
    const updated = [newCust, ...customers];
    setCustomers(updated);
    saveRecord('KMaster_C', updated);
    setCustomerModalOpen(false);
    showToast('✔ Customer Folder Created');

    // Geocode once on creation and cache lat/lng directly onto the customer record
    if (!hasCoords && newCust.address.trim().length >= 5) {
      scheduleCustomerAddressGeocode(newCust.id, newCust.address, true);
    }
  };

  // Silent Background Mileage Auto-Logger (zero popups / zero UI clutter)
  const recordSilentMileage = (entry: MileageEntry) => {
    setMileage((prev) => {
      if (entry.autoLogKey && prev.some((m) => m.autoLogKey === entry.autoLogKey)) {
        return prev;
      }
      const updated = [entry, ...prev];
      saveRecord('KMaster_Mil', updated);
      return updated;
    });
  };

  const upsertSilentMileage = (entry: MileageEntry) => {
    setMileage((prev) => {
      if (entry.autoLogKey) {
        const idx = prev.findIndex((m) => m.autoLogKey === entry.autoLogKey);
        if (idx !== -1) {
          const updated = prev.map((m, i) =>
            i === idx ? { ...m, miles: entry.miles, purpose: entry.purpose } : m
          );
          saveRecord('KMaster_Mil', updated);
          return updated;
        }
      }
      const updated = [entry, ...prev];
      saveRecord('KMaster_Mil', updated);
      return updated;
    });
  };

  // Quietly log round-trip miles once per day per destination when opening Google Maps
  const handleSilentDispatchMileage = (payload: {
    destKey: string;
    destName: string;
    roundTripMiles: number;
  }) => {
    const miles = Math.round((Number(payload.roundTripMiles) || 0) * 10) / 10;
    if (miles <= 0) return;
    const today = getLocalTodayIso();
    const normDest = payload.destKey.trim().toLowerCase().replace(/\s+/g, ' ');
    const autoLogKey = `dispatch:${today}:${normDest}`;
    recordSilentMileage({
      id: Date.now() + Math.floor(Math.random() * 1000),
      date: today,
      vehicle: 'Work Van / Truck',
      miles,
      purpose: `Dispatch RT (from 2119 Barton Ave): ${payload.destName}`,
      autoLogKey,
    });
  };

  const handleUpdateCustomer = (updatedCust: Customer) => {
    const prevCust = customers.find((c) => c.id === updatedCust.id);
    let nextCust = syncCustomerScheduledDates(updatedCust);
    if (prevCust && hasCalendarRelevantChanges(prevCust, nextCust)) {
      nextCust = {
        ...nextCust,
        calendarSequence: (prevCust.calendarSequence ?? 0) + 1,
        calendarUpdatedAt: Date.now(),
      };
    }

    const prevAddrNorm = (prevCust?.address || '').trim().toLowerCase();
    const nextAddrNorm = (nextCust.address || '').trim().toLowerCase();
    const addressChanged = Boolean(prevCust && prevAddrNorm !== nextAddrNorm);
    const coordsExplicitlyUpdated =
      typeof updatedCust.lat === 'number' &&
      typeof updatedCust.lng === 'number' &&
      (updatedCust.lat !== prevCust?.lat || updatedCust.lng !== prevCust?.lng);

    if (addressChanged && !coordsExplicitlyUpdated) {
      // Clear stale cached coordinates so pin updates once Nominatim resolves the new address
      nextCust = { ...nextCust, lat: undefined, lng: undefined };
    }

    const updatedList = customers.map((c) => (c.id === nextCust.id ? nextCust : c));
    setCustomers(updatedList);
    saveRecord('KMaster_C', updatedList);
    if (activeFolderCustomer?.id === nextCust.id) {
      setActiveFolderCustomer(nextCust);
    }

    if (addressChanged && !coordsExplicitlyUpdated && nextCust.address.trim().length >= 5) {
      scheduleCustomerAddressGeocode(nextCust.id, nextCust.address, false);
    }

    // Silent background mileage calculation whenever a customer job (or folder stage) is marked Completed
    const prevJobsById = new Map<number, JobProject>();
    (prevCust?.jobs || []).forEach((j) => prevJobsById.set(j.id, j));

    const newlyCompletedJobs = (nextCust.jobs || []).filter((job) => {
      if (!isJobCompletedOrPaid(job.status)) return false;
      const prevJob = prevJobsById.get(job.id);
      return !prevJob || !isJobCompletedOrPaid(prevJob.status);
    });

    const folderJustCompleted =
      (prevCust?.statusOverride || '').toUpperCase() !== 'COMPLETED' &&
      (nextCust.statusOverride || '').toUpperCase() === 'COMPLETED';

    const jobsToAutoLog: Array<{ id: number | 'folder'; title: string; workDays: number }> =
      newlyCompletedJobs.map((j) => ({
        id: j.id,
        title: j.title || '',
        workDays: Math.max(1, Number(j.workDays) || 1),
      }));

    if (jobsToAutoLog.length === 0 && folderJustCompleted) {
      const targetJob =
        (nextCust.jobs || []).find((j) => !isJobCompletedOrPaid(j.status)) ||
        (nextCust.jobs || [])[0] ||
        null;
      jobsToAutoLog.push({
        id: targetJob ? targetJob.id : 'folder',
        title: targetJob?.title || '',
        workDays: Math.max(1, Number(targetJob?.workDays) || 1),
      });
    }

    if (jobsToAutoLog.length > 0) {
      const hasCoords =
        typeof nextCust.lat === 'number' &&
        typeof nextCust.lng === 'number' &&
        Number.isFinite(nextCust.lat) &&
        Number.isFinite(nextCust.lng);
      const coords = hasCoords
        ? { lat: nextCust.lat as number, lng: nextCust.lng as number }
        : resolveApproxWisconsinCoords(nextCust.address || '', nextCust.id);

      const fallbackDrive = estimateDriveFromBase(coords.lat, coords.lng);
      const today = getLocalTodayIso();

      jobsToAutoLog.forEach((job, idx) => {
        const autoLogKey = `job-complete:${nextCust.id}:${job.id}`;
        const baseRtMiles = fallbackDrive.roundTripMiles;
        const estTotalMiles = Math.round(baseRtMiles * job.workDays * 10) / 10;

        // Log immediately with local road estimate, then silently refine with live OSRM road distance
        recordSilentMileage({
          id: Date.now() + idx,
          projId: typeof job.id === 'number' ? job.id : undefined,
          customerId: nextCust.id,
          customerName: nextCust.name,
          date: today,
          vehicle: 'Work Van / Truck',
          miles: estTotalMiles,
          purpose: `Completed job (${job.workDays}d × ${baseRtMiles.toFixed(1)} mi RT): ${nextCust.name}${job.title ? ` — ${job.title}` : ''}`,
          autoLogKey,
        });

        fetchDriveFromBase(coords.lat, coords.lng).then((roadDrive) => {
          if (!roadDrive.isRoadData) return;
          const roadTotal = Math.round(roadDrive.roundTripMiles * job.workDays * 10) / 10;
          upsertSilentMileage({
            id: Date.now() + idx,
            projId: typeof job.id === 'number' ? job.id : undefined,
            customerId: nextCust.id,
            customerName: nextCust.name,
            date: today,
            vehicle: 'Work Van / Truck',
            miles: roadTotal,
            purpose: `Completed job (${job.workDays}d × ${roadDrive.roundTripMiles.toFixed(1)} mi RT): ${nextCust.name}${job.title ? ` — ${job.title}` : ''}`,
            autoLogKey,
          });
        });
      });
    }

    // Auto-archive paint colors, sheens, formulas & room names to Color DB whenever a customer or job is Complete / Paid
    const hasCompletedWork =
      isJobCompletedOrPaid(nextCust.statusOverride) ||
      (nextCust.jobs || []).some((j) => isJobCompletedOrPaid(j.status));
    if (hasCompletedWork) {
      const incomingArchive = extractCompletedColorArchiveEntries(nextCust, getLocalTodayIso());
      if (incomingArchive.length > 0) {
        setColorArchive((prevArchive) => {
          const { merged, addedCount } = mergeColorArchiveEntries(prevArchive, incomingArchive);
          if (addedCount > 0) {
            saveRecord('KMaster_ColorDb', merged);
            showToast(`🎨 Archived ${addedCount} paint formula${addedCount === 1 ? '' : 's'} to Color DB`);
            return merged;
          }
          return prevArchive;
        });
      }
    }
  };

  // One-tap Round-Trip IRS Mileage logger from Customer Folder (2119 Barton Ave -> customer -> 2119 Barton Ave)
  const handleLogCustomerRoundTripMileage = (cust: Customer) => {
    const hasCoords =
      typeof cust.lat === 'number' &&
      typeof cust.lng === 'number' &&
      Number.isFinite(cust.lat) &&
      Number.isFinite(cust.lng);
    const coords = hasCoords
      ? { lat: cust.lat as number, lng: cust.lng as number }
      : resolveApproxWisconsinCoords(cust.address || '', cust.id);

    const fallbackDrive = estimateDriveFromBase(coords.lat, coords.lng);
    const today = getLocalTodayIso();
    const entryId = Date.now();
    const autoLogKey = `manual-rt:${cust.id}:${entryId}`;
    const estMiles = Math.max(0.2, Math.round(fallbackDrive.roundTripMiles * 10) / 10);

    const entry: MileageEntry = {
      id: entryId,
      customerId: cust.id,
      customerName: cust.name,
      date: today,
      vehicle: 'Work Van / Truck',
      miles: estMiles,
      purpose: `Round-Trip IRS Mileage (from 2119 Barton Ave): ${cust.name}`,
      autoLogKey,
    };

    setMileage((prev) => {
      const updated = [entry, ...prev];
      saveRecord('KMaster_Mil', updated);
      return updated;
    });

    showToast(
      `🚗 Logged ${estMiles.toFixed(1)} mi RT IRS mileage for ${cust.name} → Tax Report`
    );

    fetchDriveFromBase(coords.lat, coords.lng).then((roadDrive) => {
      if (!roadDrive.isRoadData) return;
      const roadMiles = Math.max(0.2, Math.round(roadDrive.roundTripMiles * 10) / 10);
      upsertSilentMileage({
        ...entry,
        miles: roadMiles,
      });
    });
  };

  // Generate complete color-scaled paint + brushes/rollers/prep supplies shopping list from any project
  const handleSendJobToShoppingList = (
    cust: Customer,
    job: JobProject,
    openShoppingModal = true
  ) => {
    const generated = buildShoppingItemsFromJob(cust, job, constants.spreadRate || 350);
    if (generated.length === 0) {
      showToast('Add rooms, paint products, or prep items to generate a materials list');
      return;
    }

    const existingKeys = new Set(
      shoppingList.map(
        (i) => `${(i.customerName || '').toLowerCase()}::${(i.jobTitle || '').toLowerCase()}::${i.name.toLowerCase()}`
      )
    );

    const baseId = Date.now();
    const toAdd: ShoppingItem[] = [];
    generated.forEach((item, idx) => {
      const key = `${(item.customerName || '').toLowerCase()}::${(item.jobTitle || '').toLowerCase()}::${item.name.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        toAdd.push({
          id: baseId + idx,
          name: item.name,
          qty: item.qty,
          checked: Boolean(item.checked),
          store: item.store,
          section: item.section,
          customerSupplied: Boolean(item.customerSupplied),
          customerName: item.customerName,
          jobTitle: item.jobTitle,
          details: item.details,
        });
      }
    });

    if (toAdd.length > 0) {
      const updated = [...toAdd, ...shoppingList];
      setShoppingList(updated);
      saveRecord('KMaster_Shopping', updated);
      showToast(
        `🛒 Generated ${toAdd.length} materials & supply item${toAdd.length === 1 ? '' : 's'} for ${cust.name}`
      );
    } else {
      showToast(`Materials list for ${cust.name} is already on your Shopping List`);
    }

    if (openShoppingModal) {
      setShoppingListOpen(true);
    }
  };

  // Push Calculator surface sqft & 2-coat gallons directly into a Customer Estimate as a room line item
  const handleSendCalcToEstimate = (payload: CalcToEstimatePayload) => {
    const newRoom: RoomArea = {
      n: payload.roomName,
      r: Math.max(0, Math.round(payload.netSqft * 1.0)),
      sqft: payload.netSqft > 0 ? Math.round(payload.netSqft) : undefined,
      coats: 2,
      len: payload.length > 0 ? payload.length : undefined,
      hgt: payload.height > 0 ? payload.height : undefined,
      og: payload.gallons,
      sp: true,
      prod: '',
      color: '',
      sheen: '',
      prep: [],
    };

    let targetCust: Customer | null = null;
    let targetJob: JobProject | null = null;

    const defaultIntGalRate = getDefaultPaintPricePerGal('INTERIOR', constants);
    const calcSingleRoomRoundedGals = computeProjectPaintGallons(
      [newRoom],
      constants.spreadRate || 350
    ).roundedTotal;

    if (payload.customerId === 'NEW') {
      const now = Date.now();
      const newJob: JobProject = {
        id: now + 1,
        title: 'Calculated Paint Estimate',
        date: new Date().toLocaleDateString(),
        jobType: 'INTERIOR',
        status: 'DRAFT',
        showLaborTotal: true,
        showOverallTotal: false,
        matsIncluded: false,
        paintRate: '1.00',
        paintPricePerGal: defaultIntGalRate,
        manualPaintPrice: false,
        manualCoatingsOverride: false,
        repairRate: constants.repairRate || 75,
        disc: 0,
        discType: 'PCT',
        discLabel: '',
        matVal: Math.round(calcSingleRoomRoundedGals * defaultIntGalRate),
        sunVal: 0,
        depo: 0,
        payments: [],
        prepScope: '',
        scope: `${payload.roomName} — ${payload.netSqft} net sq ft (${payload.gallons} gal 2-coat estimate)`,
        rooms: [newRoom],
        repairs: [],
        rtMiles: 0,
        workDays: 1,
        schedDate: '',
        schedEndDate: '',
      };
      const newCust: Customer = {
        id: now,
        name: payload.newCustomerName || 'New Customer',
        address: '',
        phone: '',
        email: '',
        notes: '',
        statusOverride: 'AUTO',
        files: [],
        jobs: [newJob],
        createdAt: new Date().toISOString(),
        lastActive: now,
      };
      const updatedCustomers = [newCust, ...customers];
      setCustomers(updatedCustomers);
      saveRecord('KMaster_C', updatedCustomers);
      targetCust = newCust;
      targetJob = newJob;
    } else {
      const existing = customers.find((c) => c.id === payload.customerId);
      if (!existing) return;

      const existingJobs = [...(existing.jobs || [])];
      const openJobIdx = existingJobs.findIndex((j) => !isJobCompletedOrPaid(j.status));
      if (openJobIdx > -1) {
        const job = existingJobs[openJobIdx];
        const nextRooms = [...(job.rooms || []), newRoom];
        const jobGalRate = resolveEffectivePaintPricePerGal(job, constants);
        const nextRoundedGals = computeProjectPaintGallons(
          nextRooms,
          constants.spreadRate || 350
        ).roundedTotal;
        const nextMatVal = job.matsIncluded
          ? 0
          : job.manualCoatingsOverride
          ? job.matVal
          : Math.round(nextRoundedGals * jobGalRate);
        const nextEstimate = job.estimate
          ? (() => {
              const estRooms = [...(job.estimate.rooms || []), newRoom];
              const estRounded = computeProjectPaintGallons(
                estRooms,
                constants.spreadRate || 350
              ).roundedTotal;
              const estRate = resolveEffectivePaintPricePerGal(job.estimate, constants);
              return {
                ...job.estimate,
                rooms: estRooms,
                matVal: job.estimate.matsIncluded
                  ? 0
                  : job.estimate.manualCoatingsOverride
                  ? job.estimate.matVal
                  : Math.round(estRounded * estRate),
                updatedAt: new Date().toISOString(),
              };
            })()
          : undefined;
        const updatedJob: JobProject = {
          ...job,
          rooms: nextRooms,
          matVal: nextMatVal,
          ...(nextEstimate ? { estimate: nextEstimate } : {}),
        };
        existingJobs[openJobIdx] = updatedJob;
        targetJob = updatedJob;
      } else {
        const newJob: JobProject = {
          id: Date.now(),
          title: 'Calculated Paint Estimate',
          date: new Date().toLocaleDateString(),
          jobType: 'INTERIOR',
          status: 'DRAFT',
          showLaborTotal: true,
          showOverallTotal: false,
          matsIncluded: false,
          paintRate: '1.00',
          paintPricePerGal: defaultIntGalRate,
          manualPaintPrice: false,
          manualCoatingsOverride: false,
          repairRate: constants.repairRate || 75,
          disc: 0,
          discType: 'PCT',
          discLabel: '',
          matVal: Math.round(calcSingleRoomRoundedGals * defaultIntGalRate),
          sunVal: 0,
          depo: 0,
          payments: [],
          prepScope: '',
          scope: `${payload.roomName} — ${payload.netSqft} net sq ft (${payload.gallons} gal 2-coat estimate)`,
          rooms: [newRoom],
          repairs: [],
          rtMiles: 0,
          workDays: 1,
          schedDate: '',
          schedEndDate: '',
        };
        existingJobs.push(newJob);
        targetJob = newJob;
      }

      const updatedCust: Customer = {
        ...existing,
        jobs: existingJobs,
        lastActive: Date.now(),
      };
      handleUpdateCustomer(updatedCust);
      targetCust = updatedCust;
    }

    setCalcOpen(false);
    if (targetCust && targetJob) {
      setActiveFolderCustomer(targetCust);
      setJobModalCustomer(targetCust);
      setActiveEditingJob(targetJob);
      setJobModalInitialMode('ESTIMATE');
      showToast(
        `📐 Added "${payload.roomName}" (${payload.netSqft} sqft • ${payload.gallons} gal) → ${targetCust.name}`
      );
    }
  };

  const handleDeleteCustomer = (id: number) => {
    const updated = customers.filter((c) => c.id !== id);
    setCustomers(updated);
    saveRecord('KMaster_C', updated);
    setActiveFolderCustomer(null);

    const now = Date.now();
    pendingCustomerIdsRef.current.delete(id);
    customerFingerprintsRef.current?.delete(id);
    delete customerUpdatedMapRef.current[String(id)];
    setLocalCustomerUpdatedMap(customerUpdatedMapRef.current);

    deletedCustomerMapRef.current[String(id)] = now;
    setLocalDeletedCustomerMap(deletedCustomerMapRef.current);
    pendingDeletedIdsRef.current.add(id);
    localMetaLastUpdatedRef.current = now;
    setLocalMetaLastUpdated(now);
    localLastUpdatedRef.current = now;
    setLocalLastUpdated(now);
    pendingMetaPushRef.current = true;
    persistPendingSyncState();

    showToast('Customer Folder Deleted');
  };

  const handleTogglePin = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = customers.map((c) => (c.id === id ? { ...c, isPinned: !c.isPinned } : c));
    setCustomers(updated);
    saveRecord('KMaster_C', updated);
    showToast('Pinned status updated');
  };

  // Project / Job Management
  const buildUpdatedCustomerWithJob = (
    baseCustomer: Customer,
    savedJob: JobProject,
    customerPatch?: CustomerContactPatch
  ): Customer => {
    const existingIdx = (baseCustomer.jobs || []).findIndex((j) => j.id === savedJob.id);
    const updatedJobs = [...(baseCustomer.jobs || [])];
    if (existingIdx > -1) {
      updatedJobs[existingIdx] = savedJob;
    } else {
      updatedJobs.push(savedJob);
    }

    return syncCustomerScheduledDates(
      {
        ...baseCustomer,
        ...(customerPatch || {}),
        jobs: updatedJobs,
        lastActive: Date.now(),
      },
      { jobsAuthoritative: true }
    );
  };

  const handleSaveJob = (savedJob: JobProject, customerPatch?: CustomerContactPatch) => {
    if (!jobModalCustomer) return;
    const latestBase =
      customers.find((c) => c.id === jobModalCustomer.id) || jobModalCustomer;
    const updatedCust = buildUpdatedCustomerWithJob(latestBase, savedJob, customerPatch);

    handleUpdateCustomer(updatedCust);
    setJobModalCustomer(null);
    setActiveEditingJob(null);
  };

  const handleSaveJobAndPreviewPdf = (
    savedJob: JobProject,
    docType: 'ESTIMATE' | 'BILL',
    customerPatch?: CustomerContactPatch
  ) => {
    if (!jobModalCustomer) return;
    // Pre-open tab synchronously within click gesture before state updates / async PDF generation
    const preWin = window.open('', '_blank');
    const latestBase =
      customers.find((c) => c.id === jobModalCustomer.id) || jobModalCustomer;
    const updatedCust = buildUpdatedCustomerWithJob(latestBase, savedJob, customerPatch);

    handleUpdateCustomer(updatedCust);
    setJobModalCustomer(null);
    setActiveEditingJob(null);
    setJobModalInitialMode('ESTIMATE');

    void handleGenerateDoc(savedJob, docType, 'OPEN', updatedCust, preWin);
  };

  const handleSaveJobAndCloudSync = (
    savedJob: JobProject,
    customerPatch?: CustomerContactPatch
  ) => {
    if (!jobModalCustomer) return;
    const latestBase =
      customers.find((c) => c.id === jobModalCustomer.id) || jobModalCustomer;
    const updatedCust = buildUpdatedCustomerWithJob(latestBase, savedJob, customerPatch);

    handleUpdateCustomer(updatedCust);
    setJobModalCustomer(updatedCust);
    setActiveEditingJob(savedJob);
    showToast('✔ Saved locally — triggering Cloud Sync...');

    window.setTimeout(() => {
      void handleCloudForceSync();
    }, 60);
  };

  const handleDeleteJob = (jobId: number, customerOverride?: Customer) => {
    const targetCustomer = customerOverride || activeFolderCustomer || jobModalCustomer;
    if (!targetCustomer) return;
    const latestBase =
      customers.find((c) => c.id === targetCustomer.id) || targetCustomer;
    if (confirm('Delete this project?')) {
      const updatedJobs = (latestBase.jobs || []).filter((j) => j.id !== jobId);
      const updatedCust = {
        ...latestBase,
        jobs: updatedJobs,
      };
      handleUpdateCustomer(updatedCust);
      if (activeEditingJob?.id === jobId) {
        setJobModalCustomer(null);
        setActiveEditingJob(null);
        setJobModalInitialMode('ESTIMATE');
      }
      showToast('Project Deleted');
    }
  };

  const handleDuplicateJob = (sourceJob: JobProject, customerOverride?: Customer) => {
    const targetCustomer = customerOverride || activeFolderCustomer || jobModalCustomer;
    if (!targetCustomer) return;
    const latestBase =
      customers.find((c) => c.id === targetCustomer.id) || targetCustomer;
    const duplicated = duplicateJobProject(sourceJob);
    const updatedJobs = [...(latestBase.jobs || []), duplicated];
    const updatedCust: Customer = {
      ...latestBase,
      jobs: updatedJobs,
      lastActive: Date.now(),
    };
    handleUpdateCustomer(updatedCust);
    if (jobModalCustomer?.id === updatedCust.id) {
      setJobModalCustomer(updatedCust);
    }
    showToast(`✔ Duplicated "${duplicated.title}"`);
  };

  // Direct 1-Tap PDF Generation (No Intermediate Preview Modal)
  const handleGenerateDoc = async (
    job: JobProject,
    type: 'ESTIMATE' | 'BILL' | 'MASTER RECORD',
    action: 'OPEN' | 'DOWNLOAD' = 'OPEN',
    customerOverride?: Customer,
    existingPreWin?: Window | null
  ) => {
    const targetCustomer =
      customerOverride ||
      activeFolderCustomer ||
      customers.find((c) => c.jobs?.some((j) => j.id === job.id));
    if (!targetCustomer) {
      if (existingPreWin && !existingPreWin.closed) existingPreWin.close();
      return;
    }

    // Pre-open window synchronously on click when opening PDF to avoid mobile/desktop popup blockers
    const preWin =
      action === 'OPEN'
        ? existingPreWin !== undefined
          ? existingPreWin
          : window.open('', '_blank')
        : null;
    showToast(action === 'OPEN' ? 'Opening official PDF...' : 'Downloading official PDF...');

    try {
      const result = await generateEstimateOrBillPdf(
        targetCustomer,
        job,
        type,
        settings,
        constants,
        customLogo || undefined
      );

      if (action === 'DOWNLOAD') {
        downloadPdfFile(result);
        showToast(`✔ Downloaded ${result.fileName}`);
      } else {
        openPdfDirectly(result, preWin);
        showToast(`✔ Opened ${type} PDF`);
      }
    } catch (err) {
      if (preWin && !preWin.closed) preWin.close();
      console.error('PDF error:', err);
      showToast('Failed to generate PDF');
    }
  };

  // 1-Page Master Customer Record Dossier PDF (Krueger-Painting-Customer-Record-[ClientName].pdf)
  const handleGenerateCustomerRecord = async (cust: Customer) => {
    showToast('Generating 1-page Customer Record PDF...');
    try {
      const result = await generateCustomerRecordPdf(
        cust,
        settings,
        constants,
        customLogo || undefined
      );
      downloadPdfFile(result);
      showToast(`✔ Downloaded ${result.fileName}`);
    } catch (err) {
      console.error('Customer Record PDF error:', err);
      showToast('Failed to generate Customer Record PDF');
    }
  };

  // Record lastCalendarSyncedAt on exported customers without bumping calendarSequence
  const handleMarkCustomersCalendarSynced = (customerIds: number[], syncedAt: number) => {
    const idSet = new Set<number>(customerIds);
    setCustomers((prev) => {
      const updated = prev.map((c) =>
        idSet.has(c.id)
          ? {
              ...c,
              calendarSequence: c.calendarSequence ?? 0,
              lastCalendarSyncedAt: syncedAt,
            }
          : c
      );
      saveRecord('KMaster_C', updated);
      return updated;
    });

    setActiveFolderCustomer((prevActive) =>
      prevActive && idSet.has(prevActive.id)
        ? {
            ...prevActive,
            calendarSequence: prevActive.calendarSequence ?? 0,
            lastCalendarSyncedAt: syncedAt,
          }
        : prevActive
    );
  };

  // View Document / Saved PDF directly from Customer Files
  const handleViewDocFile = (file: { name: string; data: string; tag?: string }) => {
    if (file.data.startsWith('data:application/pdf') || file.name.toLowerCase().endsWith('.pdf')) {
      const pdfResult = dataUrlToPdfResult(file.data, file.name, 0, 0);
      openPdfDirectly(pdfResult);
    } else {
      setViewerImageUrl(file.data);
    }
  };

  // Schedule Estimate Quick Action
  const handleScheduleEstimate = async (cust: Customer) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const dateInput = prompt('Enter on-site estimate date (YYYY-MM-DD):', todayStr);
    if (!dateInput) return;
    const timeInput = prompt('Enter estimate appointment time (e.g. 9:00 AM):', '9:00 AM') || '9:00 AM';

    const estJob: JobProject = {
      id: Date.now(),
      title: `On-Site Estimate (${timeInput})`,
      date: new Date().toLocaleDateString(),
      status: 'SCHEDULED',
      showLaborTotal: true,
      showOverallTotal: false,
      matsIncluded: false,
      paintRate: '1.00',
      repairRate: constants.repairRate,
      disc: 0,
      discType: 'PCT',
      discLabel: '',
      matVal: 0,
      sunVal: 0,
      depo: 0,
      payments: [],
      prepScope: '',
      scope: `ON-SITE ESTIMATE APPOINTMENT @ ${timeInput}\nPhone: ${cust.phone || 'N/A'}\nAddress: ${cust.address || 'N/A'}`,
      rooms: [],
      repairs: [],
      rtMiles: 0,
      workDays: 1,
      schedDate: dateInput,
      schedEndDate: dateInput,
      clientSig: '',
    };

    const nextSeq = (cust.calendarSequence ?? 0) + 1;
    const updated: Customer = {
      ...cust,
      jobs: [...(cust.jobs || []), estJob],
      calendarSequence: nextSeq,
      calendarUpdatedAt: Date.now(),
      lastActive: Date.now(),
    };
    handleUpdateCustomer(updated);
    showToast('✔ Estimate Scheduled!');

    if (confirm('Estimate scheduled! Open directly in Google Calendar app now?')) {
      window.open(buildGoogleCalendarTemplateUrl(updated, estJob), '_blank', 'noopener,noreferrer');
      handleMarkCustomersCalendarSynced([updated.id], Date.now());
      showToast('✔ Opened in Google Calendar');
    }
  };

  // Before & After Collage
  const handleGenerateBeforeAfterCollage = (cust: Customer) => {
    const beforeFiles = (cust.files || []).filter((f) => f.tag === 'BEFORE' && f.isImg);
    const afterFiles = (cust.files || []).filter((f) => f.tag === 'AFTER' && f.isImg);

    if (beforeFiles.length === 0 || afterFiles.length === 0) {
      alert('Please upload at least one BEFORE photo and one AFTER photo in the file cabinet first.');
      return;
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = 1600;
    canvas.height = 1000;

    const bImg = new Image();
    const aImg = new Image();
    bImg.onload = () => {
      aImg.onload = () => {
        ctx.fillStyle = '#07080a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#f1c40f';
        ctx.fillRect(0, 0, canvas.width, 100);
        ctx.fillStyle = '#000';
        ctx.font = '900 42px sans-serif';
        ctx.fillText('KRUEGER PAINTING • SHOWCASE', 40, 65);

        ctx.drawImage(bImg, 30, 125, 740, 750);
        ctx.drawImage(aImg, 830, 125, 740, 750);

        ctx.fillStyle = '#f1c40f';
        ctx.fillRect(785, 125, 30, 750);

        ctx.fillStyle = 'rgba(239, 68, 68, 0.95)';
        ctx.fillRect(50, 150, 160, 50);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText('BEFORE', 80, 183);

        ctx.fillStyle = 'rgba(48, 209, 88, 0.95)';
        ctx.fillRect(850, 150, 160, 50);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText('AFTER', 885, 183);

        ctx.fillStyle = '#121318';
        ctx.fillRect(0, 900, canvas.width, 100);
        ctx.fillStyle = '#f1c40f';
        ctx.font = 'bold 30px sans-serif';
        ctx.fillText(`CLIENT: ${cust.name.toUpperCase()}`, 40, 960);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText('📞 (262) 443-1199', 1250, 960);

        const dataUrl = canvas.toDataURL('image/png', 1.0);
        const link = document.createElement('a');
        link.download = `Krueger_Showcase_${cust.name.replace(/\s+/g, '_')}.png`;
        link.href = dataUrl;
        link.click();
        showToast('✔ Showcase Card Downloaded');
      };
      aImg.src = afterFiles[afterFiles.length - 1].data;
    };
    bImg.src = beforeFiles[beforeFiles.length - 1].data;
  };

  // Calendar .ICS Export & Google Calendar Sync
  const handleExportAllJobsIcs = async () => {
    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Krueger Painting OS//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Krueger Painting Schedule',
    ];

    let count = 0;
    customers.forEach((c) => {
      (c.jobs || []).forEach((j) => {
        if (j.schedDate) {
          const start = j.schedDate.replace(/-/g, '');
          const endDate = j.schedEndDate || j.schedDate;
          let end = start;
          try {
            const d = new Date(endDate + 'T00:00:00');
            d.setDate(d.getDate() + 1);
            end = d.toISOString().split('T')[0].replace(/-/g, '');
          } catch {
            end = endDate.replace(/-/g, '');
          }

          icsContent.push('BEGIN:VEVENT');
          icsContent.push(`UID:krueger-${j.id}-${start}@kruegerpainting.com`);
          icsContent.push(`DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`);
          icsContent.push(`SUMMARY:🎨 Krueger Painting - ${c.name} (${j.status})`);
          icsContent.push(
            `DESCRIPTION:Client: ${c.name}\\nPhone: ${c.phone || 'N/A'}\\nStatus: ${j.status}\\nScope: ${
              j.scope ? j.scope.replace(/\n/g, ' ') : 'Painting Project'
            }\\nKrueger Painting OS`
          );
          if (c.address) icsContent.push(`LOCATION:${c.address}`);
          icsContent.push(`DTSTART;VALUE=DATE:${start}`);
          icsContent.push(`DTEND;VALUE=DATE:${end}`);
          icsContent.push('STATUS:CONFIRMED');
          icsContent.push('END:VEVENT');
          count++;
        }
      });
    });
    icsContent.push('END:VCALENDAR');

    if (count === 0) {
      alert('No scheduled jobs found with start dates to export.');
      return;
    }

    const icsString = icsContent.join('\r\n');

    // On mobile devices, attempt native share to Google Calendar
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        const file = new File([icsString], 'Krueger_Schedule_Sync.ics', { type: 'text/calendar' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'Krueger Painting Schedule',
            text: `Import ${count} scheduled jobs into Google Calendar`,
            files: [file],
          });
          showToast('✔ Opened Calendar Import on Device');
          return;
        }
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.warn('Native calendar share error:', err);
        }
      }
    }

    // Direct download fallback
    const blob = new Blob([icsString], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'Krueger_Schedule_Sync.ics';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('✔ Calendar Sync (.ICS) Downloaded');
  };

  // Full-State Portable Backup & Smart Restore
  const handleBackup = async () => {
    const payload = await buildFullBackupPayload({
      customers,
      notes,
      expenses,
      mileage,
      shoppingList,
      priceBook,
      webPhotos,
      terms: settings,
      constants,
      customLogo,
      baseTheme,
      accent1,
      accent2,
      accent3,
      weatherLocation: currentLocation,
    });
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const filename = getFullBackupFilename();
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    const backupNow = Date.now();
    localStorage.setItem('KMaster_LastBackupTS', backupNow.toString());
    setLastBackupTs(backupNow);
    setIsBackupDue(false);
    showToast(`✔ Full Backup Downloaded (${filename})`);
  };

  const handleRestore = (file: File) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const parsed = JSON.parse(e.target?.result as string);
        const normalized = parseBackupJson(parsed);
        if (!normalized) {
          alert('Invalid backup file.');
          return;
        }
        const summary = await handleApplyBackup(normalized);
        const totalSettings = summary.settingsGroupsRestored + summary.rawKeysRestored;
        showToast(
          `✔ Restored ${summary.customersCount} customers & ${totalSettings} settings/data groups!`
        );
      } catch {
        alert('Invalid backup file.');
      }
    };
    reader.readAsText(file);
  };

  // Field Notes, Folders & Reminder Helpers
  const handleSaveNote = (noteData: Partial<FieldNote>) => {
    const dateStr = `${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const chosenFolderId =
      noteData.folderId ||
      editingNote?.folderId ||
      noteModalDefaultFolderId ||
      noteFolders[0]?.id ||
      'job-estimate';
    const chosenFolder = noteFolders.find((f) => f.id === chosenFolderId);
    const cleanDueAt =
      typeof noteData.dueAt === 'string' && noteData.dueAt.trim()
        ? noteData.dueAt.trim()
        : undefined;

    const cleanLinkedCustId =
      typeof noteData.linkedCustomerId === 'number' && Number.isFinite(noteData.linkedCustomerId)
        ? noteData.linkedCustomerId
        : undefined;

    let updated: FieldNote[];
    let savedNoteObj: FieldNote;
    if (editingNote) {
      const dueChanged = (editingNote.dueAt || undefined) !== cleanDueAt;
      savedNoteObj = {
        ...editingNote,
        ...noteData,
        folderId: chosenFolderId,
        category: chosenFolder?.name || noteData.category || editingNote.category || 'Notes',
        dueAt: cleanDueAt,
        pinned:
          noteData.pinned !== undefined ? Boolean(noteData.pinned) : Boolean(editingNote.pinned),
        completed:
          noteData.completed !== undefined
            ? Boolean(noteData.completed)
            : Boolean(editingNote.completed),
        isChecklist:
          noteData.isChecklist !== undefined
            ? Boolean(noteData.isChecklist)
            : Boolean(editingNote.isChecklist),
        linkedCustomerId: cleanLinkedCustId,
        ...(dueChanged ? { snoozedUntil: undefined, alertedAt: undefined } : {}),
        date: dateStr,
      };
      updated = notes.map((n) => (n.id === editingNote.id ? savedNoteObj : n));
    } else {
      savedNoteObj = {
        id: Date.now(),
        title: noteData.title || 'Untitled Note',
        category: chosenFolder?.name || noteData.category || 'Notes',
        folderId: chosenFolderId,
        body: noteData.body || '',
        pinned: Boolean(noteData.pinned),
        dueAt: cleanDueAt,
        completed: Boolean(noteData.completed),
        isChecklist: Boolean(noteData.isChecklist),
        linkedCustomerId: cleanLinkedCustId,
        date: dateStr,
      };
      updated = [savedNoteObj, ...notes];
    }
    stopNoteDictation();
    setNotes(updated);
    saveRecord('KMaster_Notes', updated);
    setNoteModalOpen(false);
    setEditingNote(null);
    setNoteFormDueAt('');
    setNoteFormBody('');
    setNoteFormIsChecklist(false);
    setNoteFormLinkedCustomerId('');
    showToast('✔ Note Saved');
  };

  const stopNoteDictation = () => {
    if (noteSpeechRecRef.current) {
      try {
        noteSpeechRecRef.current.onresult = null;
        noteSpeechRecRef.current.onerror = null;
        noteSpeechRecRef.current.onend = null;
        noteSpeechRecRef.current.stop();
      } catch {
        // Ignore already-stopped recognition
      }
      noteSpeechRecRef.current = null;
    }
    setIsDictatingNote(false);
    setNoteDictationInterim('');
  };

  const startNoteDictation = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice dictation is not supported in this browser');
      return;
    }
    stopNoteDictation();
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (event: any) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i]?.[0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalChunk += transcript;
          } else {
            interimChunk += transcript;
          }
        }
        setNoteDictationInterim(interimChunk.trim());
        const cleanedFinal = finalChunk.trim();
        if (cleanedFinal) {
          setNoteFormBody((prev) => {
            const trimmedPrev = prev.trimEnd();
            if (!trimmedPrev) return cleanedFinal;
            return `${trimmedPrev}\n${cleanedFinal}`;
          });
        }
      };

      rec.onerror = (err: any) => {
        setIsDictatingNote(false);
        setNoteDictationInterim('');
        if (err?.error === 'not-allowed') {
          showToast('Microphone permission denied — allow mic access to dictate');
        }
      };

      rec.onend = () => {
        setIsDictatingNote(false);
        setNoteDictationInterim('');
        noteSpeechRecRef.current = null;
      };

      noteSpeechRecRef.current = rec;
      setIsDictatingNote(true);
      rec.start();
    } catch {
      setIsDictatingNote(false);
      showToast('Could not start microphone dictation');
    }
  };

  const handleToggleChecklistMode = (id: number) => {
    const updated = notes.map((n) => (n.id === id ? { ...n, isChecklist: !n.isChecklist } : n));
    setNotes(updated);
    saveRecord('KMaster_Notes', updated);
  };

  const handleToggleChecklistItem = (noteId: number, lineIndex: number) => {
    const updated = notes.map((n) =>
      n.id === noteId
        ? {
            ...n,
            isChecklist: true,
            body: toggleChecklistLine(n.body || '', lineIndex),
          }
        : n
    );
    setNotes(updated);
    saveRecord('KMaster_Notes', updated);
  };

  const handleLinkNoteToCustomer = (note: FieldNote, customerId: number) => {
    const target = customers.find((c) => c.id === customerId);
    if (!target) return;

    // Strictly internal filing into the Customer Folder's SAVED NOTES section (never emails/texts customer)
    const updatedNotes = notes.map((n) =>
      n.id === note.id ? { ...n, linkedCustomerId: target.id } : n
    );
    setNotes(updatedNotes);
    saveRecord('KMaster_Notes', updatedNotes);

    showToast(`📁 Filed note in ${target.name}'s folder`);
  };

  const handleUnlinkNoteFromCustomer = (noteId: number) => {
    const updatedNotes = notes.map((n) =>
      n.id === noteId ? { ...n, linkedCustomerId: undefined } : n
    );
    setNotes(updatedNotes);
    saveRecord('KMaster_Notes', updatedNotes);
    showToast('Removed note from Customer Folder');
  };

  const handleConvertNoteToNewCustomer = (note: FieldNote) => {
    const extracted = extractLeadContactFromNote(note);
    const newCustId = Date.now();
    const newCust: Customer = {
      id: newCustId,
      name: extracted.name,
      phone: extracted.phone,
      email: extracted.email,
      address: extracted.address,
      notes: '',
      statusOverride: 'AUTO',
      files: [],
      jobs: [],
      lastActive: Date.now(),
    };

    const updatedCustomers = [newCust, ...customers];
    setCustomers(updatedCustomers);
    saveRecord('KMaster_C', updatedCustomers);

    if (newCust.address.trim().length >= 5) {
      scheduleCustomerAddressGeocode(newCust.id, newCust.address, true);
    }

    const updatedNotes = notes.map((n) =>
      n.id === note.id ? { ...n, linkedCustomerId: newCust.id } : n
    );
    setNotes(updatedNotes);
    saveRecord('KMaster_Notes', updatedNotes);

    setActiveFolderCustomer(newCust);
    showToast(`📁 Created Customer Folder & filed note: ${newCust.name}`);
  };

  const handleTogglePinNote = (id: number) => {
    const updated = notes.map((n) => (n.id === id ? { ...n, pinned: !n.pinned } : n));
    setNotes(updated);
    saveRecord('KMaster_Notes', updated);
  };

  const handleToggleCompleteNote = (id: number) => {
    const updated = notes.map((n) =>
      n.id === id
        ? {
            ...n,
            completed: !n.completed,
            snoozedUntil: undefined,
            alertedAt: !n.completed ? Date.now() : n.alertedAt,
          }
        : n
    );
    setNotes(updated);
    saveRecord('KMaster_Notes', updated);
    if (activeReminderNoteId === id) {
      setActiveReminderNoteId(null);
    }
  };

  const handleSnoozeReminder = (id: number, minutes: number) => {
    const snoozeUntil = Date.now() + minutes * 60 * 1000;
    const updated = notes.map((n) =>
      n.id === id
        ? {
            ...n,
            snoozedUntil: snoozeUntil,
            alertedAt: Date.now(),
          }
        : n
    );
    setNotes(updated);
    saveRecord('KMaster_Notes', updated);
    setActiveReminderNoteId(null);
    lastChimedKeyRef.current = null;
    showToast(`⏰ Reminder snoozed +${minutes >= 60 ? '1 hr' : `${minutes} min`}`);
  };

  const handleDismissReminder = (id: number) => {
    const updated = notes.map((n) =>
      n.id === id ? { ...n, alertedAt: Date.now(), snoozedUntil: undefined } : n
    );
    setNotes(updated);
    saveRecord('KMaster_Notes', updated);
    setActiveReminderNoteId(null);
  };

  const handleCreateNoteFolder = (name: string): NoteFolder | null => {
    const clean = name.trim();
    if (!clean) return null;
    const exists = noteFolders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
    if (exists) {
      showToast(`Folder "${exists.name}" already exists`);
      return exists;
    }
    const slug = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const created: NoteFolder = {
      id: `folder-${slug || 'custom'}-${Date.now().toString(36)}`,
      name: clean,
      icon: '📂',
      isBuiltIn: false,
    };
    const updated = [...noteFolders, created];
    setNoteFolders(updated);
    saveRecord('KMaster_NoteFolders', updated);
    showToast(`✔ Created folder "${clean}"`);
    return created;
  };

  const handleRenameNoteFolder = (folderId: string, newName: string) => {
    const clean = newName.trim();
    if (!clean) return;
    const updatedFolders = noteFolders.map((f) =>
      f.id === folderId ? { ...f, name: clean } : f
    );
    setNoteFolders(updatedFolders);
    saveRecord('KMaster_NoteFolders', updatedFolders);

    const updatedNotes = notes.map((n) =>
      n.folderId === folderId ? { ...n, category: clean } : n
    );
    setNotes(updatedNotes);
    saveRecord('KMaster_Notes', updatedNotes);
    showToast(`✔ Renamed folder to "${clean}"`);
  };

  const handleDeleteNoteFolder = (folderId: string) => {
    if (BUILT_IN_FOLDER_IDS.has(folderId)) {
      showToast('Built-in starter folders cannot be deleted');
      return;
    }
    const target = noteFolders.find((f) => f.id === folderId);
    if (!target) return;
    if (!confirm(`Delete folder "${target.name}"? Notes inside will be moved to Business / Admin.`)) {
      return;
    }
    const updatedFolders = noteFolders.filter((f) => f.id !== folderId);
    setNoteFolders(updatedFolders);
    saveRecord('KMaster_NoteFolders', updatedFolders);

    const fallbackFolderId = 'business-admin';
    const fallbackName =
      updatedFolders.find((f) => f.id === fallbackFolderId)?.name || 'Business / Admin';
    const updatedNotes = notes.map((n) =>
      n.folderId === folderId ? { ...n, folderId: fallbackFolderId, category: fallbackName } : n
    );
    setNotes(updatedNotes);
    saveRecord('KMaster_Notes', updatedNotes);
    showToast(`Deleted folder "${target.name}"`);
  };

  // Global 30-second Due-Date Reminder Checker (fires audible Web Audio chime & alert banner)
  useEffect(() => {
    const checkDueReminders = () => {
      const now = Date.now();
      setReminderNowMs(now);
      const dueNote = notes.find((n) => isNoteAlertDueNow(n, now));
      if (dueNote) {
        const chimeKey = `${dueNote.id}:${dueNote.dueAt || ''}:${dueNote.snoozedUntil || 0}`;
        setActiveReminderNoteId(dueNote.id);
        if (lastChimedKeyRef.current !== chimeKey) {
          lastChimedKeyRef.current = chimeKey;
          playReminderChime();
        }
      } else {
        setActiveReminderNoteId((prev) => {
          if (prev === null) return null;
          const stillDue = notes.some((n) => n.id === prev && isNoteAlertDueNow(n, now));
          return stillDue ? prev : null;
        });
      }
    };

    checkDueReminders();
    const interval = window.setInterval(checkDueReminders, 30000);
    return () => window.clearInterval(interval);
  }, [notes]);

  const activeReminderNote = useMemo(() => {
    if (activeReminderNoteId === null) return null;
    return notes.find((n) => n.id === activeReminderNoteId && !n.completed) || null;
  }, [activeReminderNoteId, notes]);

  const dueNotesBadgeCount = useMemo(() => {
    return notes.filter((n) => isNoteActionNeeded(n, reminderNowMs)).length;
  }, [notes, reminderNowMs]);

  const handleDeleteNote = (id: number) => {
    if (confirm('Delete this note?')) {
      const updated = notes.filter((n) => n.id !== id);
      setNotes(updated);
      saveRecord('KMaster_Notes', updated);
      if (activeReminderNoteId === id) {
        setActiveReminderNoteId(null);
      }
      showToast('Note Deleted');
    }
  };

  const handleShareNote = async (note: FieldNote) => {
    const folderName =
      noteFolders.find((f) => f.id === inferDefaultFolderId(note))?.name || note.category;
    const dueLine = note.dueAt ? `\nDue: ${formatNoteDueLabel(note.dueAt)}` : '';
    const text = `[${folderName}] ${note.title}${dueLine}\n\n${note.body}\n\n- Krueger Painting Field Notes`;
    if (navigator.share) {
      try {
        await navigator.share({ title: note.title, text });
      } catch {
        // Cancelled
      }
    } else {
      navigator.clipboard.writeText(text);
      showToast('✔ Note Copied to Clipboard');
    }
  };

  const handleSendNoteToEstimator = (note: FieldNote) => {
    // Parse rooms from note text (e.g. 14x16, 12 by 15)
    const proposedRooms: RoomArea[] = [];
    const dimRegex = /(?:(\w+)\s+)?(\d+)\s*(?:x|by|\*)\s*(\d+)/gi;
    let match: RegExpExecArray | null;
    while ((match = dimRegex.exec(note.body)) !== null) {
      const roomLabel = match[1] ? match[1].charAt(0).toUpperCase() + match[1].slice(1) : 'Area';
      const w = parseInt(match[2], 10);
      const l = parseInt(match[3], 10);
      const sqft = w * l;
      const gals = Math.max(1, Math.ceil((sqft * 2) / (constants.spreadRate || 350)));
      const labor = Math.round(sqft * 1.05);
      proposedRooms.push({
        n: `${roomLabel} ${w}x${l}`,
        r: labor,
        len: w,
        wid: l,
        og: String(gals),
        prod: '',
        sheen: '',
        sp: true,
      });
    }

    const proposedRepairs: RepairItem[] = [];
    const repMatch = note.body.toLowerCase().match(/(\d+)\s*(?:hours?|hrs?)/);
    if (repMatch) {
      proposedRepairs.push({
        d: 'Surface prep & repairs from notes',
        h: parseInt(repMatch[1], 10),
      });
    }

    const custName = prompt(
      'Enter client name to create estimate for:',
      note.title.replace(/walkthrough|note|estimate/gi, '').trim() || 'Client Estimate'
    );
    if (!custName || !custName.trim()) return;

    const newCustId = Date.now();
    const newJob: JobProject = {
      id: newCustId + 1,
      title: note.title || 'Estimate from Field Notes',
      date: new Date().toLocaleDateString(),
      status: 'PENDING',
      showLaborTotal: true,
      showOverallTotal: false,
      matsIncluded: false,
      paintRate: '1.00',
      repairRate: constants.repairRate,
      disc: 0,
      discType: 'PCT',
      discLabel: '',
      matVal: 0,
      sunVal: 0,
      depo: 0,
      payments: [],
      prepScope: '',
      scope: note.body,
      rooms: proposedRooms,
      repairs: proposedRepairs,
      rtMiles: 0,
      workDays: 1,
      schedDate: '',
      schedEndDate: '',
      clientSig: '',
    };

    const newCust: Customer = {
      id: newCustId,
      name: custName.trim(),
      phone: '',
      email: '',
      address: '',
      jobs: [newJob],
      files: [],
      notes: note.body,
      statusOverride: 'AUTO',
      lastActive: Date.now(),
    };

    handleSaveCustomer(newCust);
    setJobModalCustomer(newCust);
    setActiveEditingJob(newJob);
    showToast('✔ Opened in Estimator Tool with your notes!');
  };

  const handleSaveCustomPin = (pin: SupplyStopPin) => {
    setCustomSupplyPins((prev) => {
      const updated = [pin, ...prev.filter((p) => p.id !== pin.id)];
      saveRecord('KMaster_MapPins', updated);
      return updated;
    });
  };

  const handleDeleteCustomPin = (pinId: string) => {
    setCustomSupplyPins((prev) => {
      const updated = prev.filter((p) => p.id !== pinId);
      saveRecord('KMaster_MapPins', updated);
      return updated;
    });
  };

  return (
    <div
      className={`${
        activeTab === 'map' ? 'h-[100dvh] flex flex-col overflow-hidden' : 'min-h-screen'
      } bg-[var(--bg)] text-[var(--text)] transition-colors duration-200`}
    >
      {/* Toast Banner */}
      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-[var(--surface)] border border-[var(--accent)] text-[var(--text)] px-4 py-2 rounded-full text-xs font-bold shadow-2xl animate-in fade-in slide-in-from-bottom-2">
          {toastMsg}
        </div>
      )}

      {/* Top Header */}
      <Header
        settings={settings}
        isBackupDue={isBackupDue}
        currentUser={cloudUser}
        isAuthorizedCloudAdmin={isAuthorizedCloudAdmin}
        cloudSyncState={cloudSyncState}
        hasUnsyncedChanges={hasUnsyncedChanges}
        lastSyncLabel={lastCloudSyncLabel}
        onManualSync={handleCloudForceSync}
        onBackup={handleBackup}
        onRestore={handleRestore}
        onOpenNewCustomer={() => setCustomerModalOpen(true)}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onOpenCalc={() => setCalcOpen(true)}
        onOpenCloudSync={() => setCloudSyncOpen(true)}
      />

      {/* Global In-App Due Reminder Alert Banner (30s checker + Web Audio chime) */}
      {activeReminderNote && (
        <div
          data-reminder-alert-banner="true"
          className="sticky top-14 z-40 mx-auto max-w-4xl px-2 sm:px-4 pt-2"
        >
          <div className="bg-[#1b1218] border-2 border-rose-500 rounded-2xl px-3.5 py-2.5 shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-base">🔔</span>
                <span className="text-[10px] font-black uppercase tracking-wider text-rose-300">
                  Reminder Due Now
                </span>
                {activeReminderNote.dueAt && (
                  <span className="text-[10px] font-bold text-amber-300">
                    • {formatNoteDueLabel(activeReminderNote.dueAt, reminderNowMs)}
                  </span>
                )}
              </div>
              <div className="text-xs sm:text-sm font-black text-white truncate mt-0.5">
                {activeReminderNote.title}
              </div>
              {activeReminderNote.body && (
                <p className="text-[11px] text-slate-300 line-clamp-1">
                  {activeReminderNote.body}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleSnoozeReminder(activeReminderNote.id, 15)}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 text-[10.5px] font-black cursor-pointer"
              >
                +15 min
              </button>
              <button
                type="button"
                onClick={() => handleSnoozeReminder(activeReminderNote.id, 60)}
                className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/60 text-sky-200 text-[10.5px] font-black cursor-pointer"
              >
                +1 hr
              </button>
              <button
                type="button"
                onClick={() => handleToggleCompleteNote(activeReminderNote.id)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10.5px] font-black cursor-pointer"
              >
                ✓ Done
              </button>
              <button
                type="button"
                onClick={() => handleDismissReminder(activeReminderNote.id)}
                aria-label="Dismiss reminder"
                className="px-2 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[10.5px] font-bold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Tab Content */}
      <main
        className={
          activeTab === 'map'
            ? 'flex-1 min-h-0 w-full max-w-none p-0 pb-[60px] sm:pb-[64px] overflow-hidden relative flex flex-col'
            : 'p-2 sm:p-4 max-w-4xl mx-auto w-full overflow-x-hidden'
        }
      >
        {activeTab === 'dash' && (
          <DashboardView
            customers={customers}
            currentLocation={currentLocation}
            currentWeather={currentWeather}
            isFollowingGps={isFollowingGps}
            onToggleFollowMe={handleToggleFollowMe}
            onOpenWeatherHub={() => setActiveTab('weather')}
            onOpenNewCustomer={() => setCustomerModalOpen(true)}
            onOpenFolder={(cId) => {
              const c = customers.find((x) => x.id === cId);
              if (c) setActiveFolderCustomer(c);
            }}
            onTogglePin={handleTogglePin}
          />
        )}

        {activeTab === 'map' && (
          <JobsiteMapView
            customers={customers}
            constants={constants}
            customSupplyPins={customSupplyPins}
            onSaveCustomPin={handleSaveCustomPin}
            onDeleteCustomPin={handleDeleteCustomPin}
            onOpenFolder={(cId) => {
              const c = customers.find((x) => x.id === cId);
              if (c) setActiveFolderCustomer(c);
            }}
            onUpdateCustomer={handleUpdateCustomer}
            onSilentLogDispatchMileage={handleSilentDispatchMileage}
            onToast={showToast}
          />
        )}

        {activeTab === 'weather' && (
          <WeatherView
            currentLocation={currentLocation}
            isFollowingGps={isFollowingGps}
            onToggleFollowMe={handleToggleFollowMe}
            onLocationChange={(loc) => {
              setCurrentLocation(loc);
              showToast(`Weather location: ${loc.name}`);
            }}
          />
        )}

        {activeTab === 'notes' && (
          <NotesView
            notes={notes}
            noteFolders={noteFolders}
            customers={customers}
            constants={constants}
            onOpenNoteModal={(note, defaultFolderId, autoDictate) => {
              stopNoteDictation();
              setEditingNote(note || null);
              setNoteModalDefaultFolderId(
                note?.folderId || defaultFolderId || noteFolders[0]?.id || 'job-estimate'
              );
              setNoteFormDueAt(note?.dueAt || '');
              setNoteFormBody(note?.body || '');
              setNoteFormIsChecklist(Boolean(note?.isChecklist));
              setNoteFormLinkedCustomerId(
                typeof note?.linkedCustomerId === 'number' ? String(note.linkedCustomerId) : ''
              );
              setNoteModalOpen(true);
              if (autoDictate) {
                setTimeout(() => {
                  startNoteDictation();
                }, 60);
              }
            }}
            onTogglePinNote={handleTogglePinNote}
            onToggleCompleteNote={handleToggleCompleteNote}
            onToggleChecklistMode={handleToggleChecklistMode}
            onToggleChecklistItem={handleToggleChecklistItem}
            onLinkNoteToCustomer={handleLinkNoteToCustomer}
            onUnlinkNoteFromCustomer={handleUnlinkNoteFromCustomer}
            onConvertNoteToNewCustomer={handleConvertNoteToNewCustomer}
            onOpenCustomerFolder={(customerId) => {
              const target = customers.find((c) => c.id === customerId);
              if (target) {
                setActiveFolderCustomer(target);
              } else {
                showToast('Customer folder not found');
              }
            }}
            onDeleteNote={handleDeleteNote}
            onShareNote={handleShareNote}
            onSendNoteToEstimator={handleSendNoteToEstimator}
            onCreateFolder={handleCreateNoteFolder}
            onRenameFolder={handleRenameNoteFolder}
            onDeleteFolder={handleDeleteNoteFolder}
            onToast={showToast}
          />
        )}

        {activeTab === 'tools' && (
          <ToolsView
            onOpenBusinessCard={() => setShareBusinessCardOpen(true)}
            onOpenLetterhead={() => setLetterheadOpen(true)}
            onOpenTaxReport={() => setTaxReportOpen(true)}
            onOpenCalc={() => setCalcOpen(true)}
            onOpenPriceBook={() => setPriceBookOpen(true)}
            onOpenColorDb={() => setColorDbOpen(true)}
            onOpenExpenses={() => {
              setExpenseInitialCustomerId(null);
              setExpenseOpen(true);
            }}
            onOpenShoppingList={() => setShoppingListOpen(true)}
            onSyncCalendar={() => setCalendarSyncOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenCloudSync={() => setCloudSyncOpen(true)}
            cloudSync={cloudSyncAccountProps}
            lastBackupTs={lastBackupTs}
          />
        )}
      </main>

      {/* Bottom Navigation */}
      <Navigation
        activeTab={activeTab}
        onTabChange={setActiveTab}
        notesDueBadgeCount={dueNotesBadgeCount}
      />

      {/* MODALS */}

      {/* Customer Modal */}
      {customerModalOpen && (
        <CustomerModal
          key="new-customer-modal"
          onClose={() => setCustomerModalOpen(false)}
          onSaveCustomer={handleSaveCustomer}
        />
      )}

      {/* Customer Folder View Modal (Base Cabinet Drawer) */}
      {activeFolderCustomer && (
        <FolderViewModal
          key={activeFolderCustomer.id}
          customer={activeFolderCustomer}
          filedNotes={notes.filter((n) => n.linkedCustomerId === activeFolderCustomer.id)}
          noteFolders={noteFolders}
          expenses={expenses}
          mileage={mileage}
          irsRate={constants.irsRate || 0.67}
          onClose={() => setActiveFolderCustomer(null)}
          onUpdateCustomer={handleUpdateCustomer}
          onDeleteCustomer={handleDeleteCustomer}
          onOpenJobModal={(job, mode) => {
            setJobModalCustomer(activeFolderCustomer);
            setActiveEditingJob(job || null);
            setJobModalInitialMode(mode || 'ESTIMATE');
          }}
          onDuplicateJob={handleDuplicateJob}
          onDeleteJob={handleDeleteJob}
          onGenerateDoc={handleGenerateDoc}
          onGenerateCustomerRecord={handleGenerateCustomerRecord}
          onViewImage={setViewerImageUrl}
          onViewDocFile={handleViewDocFile}
          onGenerateCollage={() => handleGenerateBeforeAfterCollage(activeFolderCustomer)}
          onScheduleEstimate={() => handleScheduleEstimate(activeFolderCustomer)}
          onShareBusinessCard={() => setShareBusinessCardOpen(true)}
          onMarkCalendarSynced={(cId, ts) => handleMarkCustomersCalendarSynced([cId], ts)}
          onLogRoundTripMileage={handleLogCustomerRoundTripMileage}
          onLogCustomerExpense={(cust) => {
            setExpenseInitialCustomerId(cust.id);
            setExpenseOpen(true);
          }}
          onSendJobToShoppingList={handleSendJobToShoppingList}
          onAddCustomerNote={(cust) => {
            stopNoteDictation();
            setEditingNote(null);
            setNoteModalDefaultFolderId(noteFolders[0]?.id || 'job-estimate');
            setNoteFormDueAt('');
            setNoteFormBody('');
            setNoteFormIsChecklist(false);
            setNoteFormLinkedCustomerId(String(cust.id));
            setNoteModalOpen(true);
          }}
          onEditFiledNote={(note) => {
            stopNoteDictation();
            setEditingNote(note);
            setNoteModalDefaultFolderId(
              note.folderId || noteFolders[0]?.id || 'job-estimate'
            );
            setNoteFormDueAt(note.dueAt || '');
            setNoteFormBody(note.body || '');
            setNoteFormIsChecklist(Boolean(note.isChecklist));
            setNoteFormLinkedCustomerId(
              typeof note.linkedCustomerId === 'number'
                ? String(note.linkedCustomerId)
                : String(activeFolderCustomer.id)
            );
            setNoteModalOpen(true);
          }}
          onToggleFiledNoteChecklistItem={handleToggleChecklistItem}
          onToggleFiledNoteComplete={handleToggleCompleteNote}
          onUnfileNoteFromCustomer={handleUnlinkNoteFromCustomer}
          onDeleteFiledNote={handleDeleteNote}
          onToast={showToast}
        />
      )}

      {/* Job / Estimate Editor Modal (Overlay Stack Layer 2) */}
      {jobModalCustomer && (
        <JobModal
          key={`${jobModalCustomer.id}-${activeEditingJob?.id ?? 'new'}-${jobModalInitialMode}`}
          customer={jobModalCustomer}
          customers={customers}
          job={activeEditingJob}
          initialDocMode={jobModalInitialMode}
          constants={constants}
          onClose={() => {
            setJobModalCustomer(null);
            setActiveEditingJob(null);
            setJobModalInitialMode('ESTIMATE');
          }}
          onSelectCustomer={(nextCustomer) => {
            setJobModalCustomer(nextCustomer);
            setActiveFolderCustomer(nextCustomer);
          }}
          onUpdateCustomer={handleUpdateCustomer}
          onSaveJob={handleSaveJob}
          onSaveAndPreviewPdf={handleSaveJobAndPreviewPdf}
          onSaveAndCloudSync={handleSaveJobAndCloudSync}
          cloudSyncState={cloudSyncState}
          onDuplicateJob={handleDuplicateJob}
          onDeleteJob={handleDeleteJob}
          onSendToShoppingList={handleSendJobToShoppingList}
          onShareBusinessCard={() => setShareBusinessCardOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onToast={showToast}
        />
      )}

      {/* Note Editor Modal (Overlay Stack Layer 2 — renders cleanly above FolderViewModal) */}
      {noteModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-3.5 sm:p-5 shadow-2xl space-y-3 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
              <h3 className="font-extrabold text-sm text-[var(--accent)]">
                {editingNote ? 'Edit Field Note' : 'New Field Note'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  stopNoteDictation();
                  setNoteModalOpen(false);
                  setEditingNote(null);
                  setNoteFormDueAt('');
                  setNoteFormBody('');
                  setNoteFormIsChecklist(false);
                  setNoteFormLinkedCustomerId('');
                }}
                className="text-xs font-bold text-[var(--text-muted)] cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              key={editingNote ? `edit-note-${editingNote.id}` : `new-note-${noteModalDefaultFolderId}-${noteFormLinkedCustomerId}`}
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.target as HTMLFormElement;
                const titleVal = (form.elements.namedItem('noteTitle') as HTMLInputElement).value;
                const folderIdVal = (form.elements.namedItem('noteFolderId') as HTMLSelectElement)
                  .value;
                const pinnedVal = (form.elements.namedItem('notePinned') as HTMLInputElement)
                  .checked;
                const completedVal = (form.elements.namedItem('noteCompleted') as HTMLInputElement)
                  .checked;
                const parsedLinkedId = noteFormLinkedCustomerId
                  ? Number(noteFormLinkedCustomerId)
                  : undefined;
                handleSaveNote({
                  title: titleVal,
                  folderId: folderIdVal,
                  body: noteFormBody,
                  dueAt: noteFormDueAt.trim() || undefined,
                  pinned: pinnedVal,
                  completed: completedVal,
                  isChecklist: noteFormIsChecklist,
                  linkedCustomerId:
                    typeof parsedLinkedId === 'number' && Number.isFinite(parsedLinkedId)
                      ? parsedLinkedId
                      : undefined,
                });
              }}
              className="space-y-2.5"
            >
              <div>
                <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] block mb-1">
                  Title / Subject
                </label>
                <input
                  name="noteTitle"
                  defaultValue={editingNote?.title || ''}
                  placeholder="e.g. Paint Run for Sherwin-Williams"
                  required
                  className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl p-2.5 text-xs outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] block mb-1">
                    Folder
                  </label>
                  <select
                    name="noteFolderId"
                    defaultValue={
                      editingNote ? inferDefaultFolderId(editingNote) : noteModalDefaultFolderId
                    }
                    className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl p-2.5 text-xs outline-none"
                  >
                    {noteFolders.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.icon || '📂'} {folder.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] block mb-1">
                    📁 File to Customer Folder (Internal)
                  </label>
                  <select
                    name="noteLinkedCustomerId"
                    data-modal-link-customer-select="true"
                    value={noteFormLinkedCustomerId}
                    onChange={(e) => setNoteFormLinkedCustomerId(e.target.value)}
                    className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl p-2.5 text-xs outline-none"
                  >
                    <option value="">None (General Note)</option>
                    {[...customers]
                      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                      .map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          📁 {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Optional Due Date & Time Reminder Picker */}
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="note-due-at-input"
                    className="text-[9px] uppercase font-extrabold text-amber-300"
                  >
                    ⏰ Needs to be taken care of by... (Optional)
                  </label>
                  {noteFormDueAt && (
                    <button
                      type="button"
                      onClick={() => setNoteFormDueAt('')}
                      className="text-[10px] font-bold text-slate-400 hover:text-white cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  id="note-due-at-input"
                  name="noteDueAt"
                  type="datetime-local"
                  value={noteFormDueAt}
                  onChange={(e) => setNoteFormDueAt(e.target.value)}
                  className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-amber-400 text-[var(--text)] rounded-lg p-2 text-xs outline-none"
                />
                {noteFormDueAt && (
                  <button
                    type="button"
                    onClick={(e) => {
                      const form = e.currentTarget.form;
                      const titleVal =
                        (form?.elements.namedItem('noteTitle') as HTMLInputElement | null)?.value ||
                        editingNote?.title ||
                        'Krueger Painting Reminder';
                      const bodyVal = noteFormBody || editingNote?.body || '';
                      const folderIdVal =
                        (form?.elements.namedItem('noteFolderId') as HTMLSelectElement | null)
                          ?.value || noteModalDefaultFolderId;
                      const folderName = noteFolders.find((f) => f.id === folderIdVal)?.name;
                      const ok = downloadNoteReminderIcs(
                        {
                          id: editingNote?.id || Date.now(),
                          title: titleVal,
                          category: folderName || 'Notes',
                          body: bodyVal,
                          date: '',
                          dueAt: noteFormDueAt,
                        },
                        folderName
                      );
                      if (ok) {
                        showToast('🔔 Downloaded .ics alert for Phone Calendar / Alarm');
                      }
                    }}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[11px] font-black cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <span>🔔</span>
                    <span>Add to Phone Calendar / Alarm (.ics)</span>
                  </button>
                )}
              </div>

              {/* Pin, Checklist Mode & Completed Toggles */}
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex items-center gap-1.5 bg-[var(--bg)] border border-[var(--border)] rounded-xl px-2.5 py-2 text-[11px] font-bold text-[var(--text)] cursor-pointer">
                  <input
                    type="checkbox"
                    name="notePinned"
                    defaultChecked={Boolean(editingNote?.pinned)}
                    className="w-3.5 h-3.5 accent-amber-400 cursor-pointer"
                  />
                  <span>📌 Pin</span>
                </label>
                <label className="flex items-center gap-1.5 bg-[var(--bg)] border border-[var(--border)] rounded-xl px-2.5 py-2 text-[11px] font-bold text-[var(--text)] cursor-pointer">
                  <input
                    type="checkbox"
                    name="noteIsChecklist"
                    data-modal-checklist-toggle="true"
                    checked={noteFormIsChecklist}
                    onChange={(e) => setNoteFormIsChecklist(e.target.checked)}
                    className="w-3.5 h-3.5 accent-sky-400 cursor-pointer"
                  />
                  <span>☑️ Checklist</span>
                </label>
                <label className="flex items-center gap-1.5 bg-[var(--bg)] border border-[var(--border)] rounded-xl px-2.5 py-2 text-[11px] font-bold text-[var(--text)] cursor-pointer">
                  <input
                    type="checkbox"
                    name="noteCompleted"
                    defaultChecked={Boolean(editingNote?.completed)}
                    className="w-3.5 h-3.5 accent-emerald-500 cursor-pointer"
                  />
                  <span>✓ Done</span>
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)]">
                    {noteFormIsChecklist ? 'Checklist Items (1 item per line)' : 'Note Body'}
                  </label>
                  <button
                    type="button"
                    data-voice-dictate-btn="true"
                    onClick={() => {
                      if (isDictatingNote) {
                        stopNoteDictation();
                      } else {
                        startNoteDictation();
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border transition-all cursor-pointer flex items-center gap-1 ${
                      isDictatingNote
                        ? 'bg-red-500/25 border-red-400 text-red-200 animate-pulse'
                        : 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-400/40 text-sky-200'
                    }`}
                  >
                    <span>{isDictatingNote ? '⏹' : '🎤'}</span>
                    <span>{isDictatingNote ? 'Stop Dictating' : 'Voice Dictate'}</span>
                  </button>
                </div>
                {isDictatingNote && (
                  <div
                    data-voice-dictate-status="true"
                    className="mb-1.5 px-2.5 py-1.5 rounded-lg bg-red-950/50 border border-red-500/40 text-[11px] text-red-200 flex items-center gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-red-400 animate-ping shrink-0" />
                    <span className="truncate">
                      {noteDictationInterim
                        ? `Hearing: "${noteDictationInterim}"`
                        : 'Listening... speak your note hands-free'}
                    </span>
                  </div>
                )}
                <textarea
                  name="noteBody"
                  rows={5}
                  value={noteFormBody}
                  onChange={(e) => setNoteFormBody(e.target.value)}
                  placeholder={
                    noteFormIsChecklist
                      ? '2 gal Sherwin-Williams Cashmere Eggshell\n3 rolls FrogTape 1.5"\nMasking paper & drop cloths'
                      : 'Write details or tap 🎤 Voice Dictate...'
                  }
                  className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--text)] rounded-xl p-2.5 text-xs outline-none"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    stopNoteDictation();
                    setNoteModalOpen(false);
                    setEditingNote(null);
                    setNoteFormDueAt('');
                    setNoteFormBody('');
                    setNoteFormIsChecklist(false);
                    setNoteFormLinkedCustomerId('');
                  }}
                  className="flex-1 py-2 bg-[var(--surface-subtle)] text-[var(--text)] rounded-xl text-xs font-bold border border-[var(--border)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-[var(--accent-tertiary)] text-white rounded-xl text-xs font-extrabold shadow cursor-pointer"
                >
                  Save Note
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tax Report Modal */}
      {taxReportOpen && (
        <TaxReportModal
          customers={customers}
          expenses={expenses}
          mileage={mileage}
          constants={constants}
          onClose={() => setTaxReportOpen(false)}
        />
      )}

      {/* Paint Calculator Modal */}
      {calcOpen && (
        <PaintCalcModal
          constants={constants}
          customers={customers}
          onSendToEstimate={handleSendCalcToEstimate}
          onClose={() => setCalcOpen(false)}
        />
      )}

      {/* Expenses Modal */}
      {expenseOpen && (
        <ExpenseModal
          expenses={expenses}
          customers={customers}
          initialCustomerId={expenseInitialCustomerId}
          onSaveExpense={(entry) => {
            const updated = [entry, ...expenses];
            setExpenses(updated);
            saveRecord('KMaster_Exp', updated);
          }}
          onDeleteExpense={(id) => {
            const updated = expenses.filter((e) => e.id !== id);
            setExpenses(updated);
            saveRecord('KMaster_Exp', updated);
          }}
          onClose={() => {
            setExpenseOpen(false);
            setExpenseInitialCustomerId(null);
          }}
          onToast={showToast}
        />
      )}

      {/* Shopping List Modal */}
      {shoppingListOpen && (
        <ShoppingListModal
          items={shoppingList}
          customers={customers}
          onGenerateFromProject={(cust, job) => handleSendJobToShoppingList(cust, job, false)}
          onAddItem={(item) => {
            const updated = [
              {
                id: Date.now(),
                name: item.name,
                qty: item.qty,
                checked: false,
                store: item.store,
              },
              ...shoppingList,
            ];
            setShoppingList(updated);
            saveRecord('KMaster_Shopping', updated);
          }}
          onToggleItem={(id) => {
            const updated = shoppingList.map((i) => (i.id === id ? { ...i, checked: !i.checked } : i));
            setShoppingList(updated);
            saveRecord('KMaster_Shopping', updated);
          }}
          onDeleteItem={(id) => {
            const updated = shoppingList.filter((i) => i.id !== id);
            setShoppingList(updated);
            saveRecord('KMaster_Shopping', updated);
          }}
          onClearChecked={() => {
            const updated = shoppingList.filter((i) => !i.checked);
            setShoppingList(updated);
            saveRecord('KMaster_Shopping', updated);
            showToast('Cleared checked shopping items');
          }}
          onClose={() => setShoppingListOpen(false)}
          onToast={showToast}
        />
      )}

      {/* Price Book Modal */}
      {priceBookOpen && (
        <PriceBookModal
          priceBook={priceBook}
          onSaveItem={(item) => {
            const updated = [item, ...priceBook];
            setPriceBook(updated);
            saveRecord('KMaster_PriceBook', updated);
          }}
          onDeleteItem={(id) => {
            const updated = priceBook.filter((i) => i.id !== id);
            setPriceBook(updated);
            saveRecord('KMaster_PriceBook', updated);
          }}
          onClose={() => setPriceBookOpen(false)}
          onToast={showToast}
        />
      )}

      {/* Color DB Modal */}
      {colorDbOpen && (
        <ColorDbModal
          customers={customers}
          colorArchive={colorArchive}
          onDeleteArchiveEntry={(id) => {
            const updated = colorArchive.filter((c) => c.id !== id);
            setColorArchive(updated);
            saveRecord('KMaster_ColorDb', updated);
          }}
          onClose={() => setColorDbOpen(false)}
        />
      )}

      {/* Regional Map Modal */}
      {regionalMapOpen && (
        <RegionalMapModal
          customers={customers}
          onOpenFolder={(cId) => {
            const c = customers.find((x) => x.id === cId);
            if (c) setActiveFolderCustomer(c);
          }}
          onClose={() => setRegionalMapOpen(false)}
        />
      )}

      {/* Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          constants={constants}
          baseTheme={baseTheme}
          accentColor={accent1}
          accentStyle={accentStyle}
          customLogo={customLogo}
          onUpdateSettings={(newSettings) => {
            setSettings(newSettings);
            saveRecord('KMaster_Settings', newSettings);
          }}
          onUpdateConstants={(newConstants) => {
            const normalized = normalizeSystemConstants(newConstants);
            setConstants(normalized);
            saveRecord('KMaster_Constants', normalized);
          }}
          onUpdateTheme={handleUpdateTheme}
          onPickAccent={handlePickAccent}
          onUpdateAccentStyle={handleUpdateAccentStyle}
          onUploadLogo={(file) => {
            const reader = new FileReader();
            reader.onload = () => {
              const rawData = reader.result as string;
              // Clip uploaded logo onto a high-DPI transparent circular PNG (zero white bounding box on black PDF headers)
              const img = new Image();
              img.onload = () => {
                const size = 600;
                const canvas = document.createElement('canvas');
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.clearRect(0, 0, size, size);
                  ctx.imageSmoothingEnabled = true;
                  ctx.imageSmoothingQuality = 'high';
                  ctx.save();
                  ctx.beginPath();
                  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
                  ctx.closePath();
                  ctx.clip();
                  const minDim = Math.min(img.width, img.height);
                  const sx = (img.width - minDim) / 2;
                  const sy = (img.height - minDim) / 2;
                  ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
                  ctx.restore();
                }
                const pngDataUrl = canvas.toDataURL('image/png');

                setCustomLogo(pngDataUrl);
                saveRecord('KMaster_Logo', pngDataUrl);
                showToast('✔ Circular Transparent Logo Saved & Applied to PDFs');
              };
              img.onerror = () => {
                setCustomLogo(rawData);
                saveRecord('KMaster_Logo', rawData);
                showToast('✔ Custom Logo Saved');
              };
              img.src = rawData;
            };
            reader.readAsDataURL(file);
          }}
          onRemoveLogo={() => {
            setCustomLogo(null);
            saveRecord('KMaster_Logo', null);
            showToast('Logo reset to official Krueger seal');
          }}
          onClose={() => setSettingsOpen(false)}
          onToast={showToast}
          onOpenDataBackup={() => setCloudSyncOpen(true)}
          cloudSync={cloudSyncAccountProps}
        />
      )}

      {/* Day Agenda Popup Modal */}
      {dayPopupDate && (
        <DayPopupModal
          dateStr={dayPopupDate}
          jobs={dayPopupJobs}
          googleEvents={dayPopupGoogleEvents}
          onOpenFolder={(cId) => {
            setDayPopupDate(null);
            const c = customers.find((x) => x.id === cId);
            if (c) setActiveFolderCustomer(c);
          }}
          onDeleteGoogleEvent={async (eventId, summary) => {
            try {
              await deleteGoogleCalendarEvent(eventId);
              setDayPopupGoogleEvents((prev) => prev.filter((e) => e.id !== eventId));
              showToast(`✔ Deleted "${summary}" from Google Calendar`);
            } catch (err: any) {
              showToast(`Failed to delete event: ${err.message}`);
            }
          }}
          onClose={() => {
            setDayPopupDate(null);
            setDayPopupGoogleEvents([]);
          }}
        />
      )}

      {/* Image Viewer Modal */}
      {viewerImageUrl && (
        <ImageViewerModal
          imageUrl={viewerImageUrl}
          onClose={() => setViewerImageUrl(null)}
          onToast={showToast}
        />
      )}

      {/* Database Backup & Restore Modal (Full-State Portable JSON) */}
      <DataBackupModal
        isOpen={cloudSyncOpen}
        onClose={() => {
          setCloudSyncOpen(false);
          try {
            const raw = localStorage.getItem('KMaster_LastBackupTS');
            const parsed = raw ? Number(raw) : NaN;
            if (Number.isFinite(parsed) && parsed > 0) {
              setLastBackupTs(parsed);
              setIsBackupDue(false);
            }
          } catch {
            // Ignore storage read errors
          }
        }}
        workspaceData={{
          customers,
          notes,
          expenses,
          mileage,
          shoppingList,
          priceBook,
          webPhotos,
          terms: settings,
          constants,
          customLogo,
          baseTheme,
          accent1,
          accent2,
          accent3,
          weatherLocation: currentLocation,
        }}
        onApplyBackup={handleApplyBackup}
        onToast={showToast}
      />

      {/* Blank Business Letterhead PDF Modal */}
      {letterheadOpen && (
        <LetterheadModal
          settings={settings}
          customLogo={customLogo}
          onClose={() => setLetterheadOpen(false)}
          onToast={showToast}
        />
      )}

      {/* Zero-Auth Weekly .ICS Calendar Sync Modal */}
      {calendarSyncOpen && (
        <CalendarSyncModal
          customers={customers}
          onMarkCustomersCalendarSynced={handleMarkCustomersCalendarSynced}
          onClose={() => setCalendarSyncOpen(false)}
          onToast={showToast}
        />
      )}

      {/* On-Demand Digital Business Card & Owner .vcf Share Modal */}
      {shareBusinessCardOpen && (
        <ShareBusinessCardModal
          onClose={() => setShareBusinessCardOpen(false)}
          onToast={showToast}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
