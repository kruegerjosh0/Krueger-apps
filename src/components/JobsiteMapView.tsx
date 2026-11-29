import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Customer,
  JobMapStatus,
  RouteStopItem,
  SupplyPinCategory,
  SupplyStopPin,
  SystemConstants,
} from '../types';
import {
  HOME_BASE,
  JOB_MAP_STATUS_META,
  MAP_DEFAULT_CENTER,
  MAP_DEFAULT_ZOOM,
  NEAREST_STORE_PRESETS,
  PRESET_SUPPLY_STOPS,
  SUPPLY_CATEGORY_META,
  CustomerMapSummary,
  DriveFromBaseEstimate,
  NearbyStoreResult,
  PinWeatherSummary,
  PlaceSearchResult,
  RouteMileageEstimate,
  RouteOriginPoint,
  buildGoogleMapsMultiStopUrl,
  buildSingleStopMapsUrl,
  estimateDriveBetween,
  estimateDriveFromBase,
  estimateFallbackRoute,
  fetchDriveBetween,
  fetchDriveFromBase,
  fetchOsrmRoadRoute,
  fetchPinWeatherSummary,
  geocodeAddressWithNominatim,
  getCustomerMapSummary,
  haversineMiles,
  resolveApproxWisconsinCoords,
  sanitizeSmsHref,
  sanitizeTelHref,
  searchNearestStoresOverpass,
  searchPlacesWithNominatim,
} from '../utils/mapHelpers';
import { formatScheduledDate } from '../utils/projectHelpers';

const NEARBY_RADIUS_MILES = 3;
const NEARBY_RADIUS_METERS = NEARBY_RADIUS_MILES * 1609.344;
const STORE_SEARCH_RADIUS_MILES = 25;

function getWeatherDotColor(tone: PinWeatherSummary['paintTone']): string {
  if (tone === 'ok') return '#22c55e';
  if (tone === 'warn') return '#facc15';
  return '#ef4444';
}

interface JobsiteMapViewProps {
  customers: Customer[];
  constants: SystemConstants;
  customSupplyPins: SupplyStopPin[];
  onSaveCustomPin: (pin: SupplyStopPin) => void;
  onDeleteCustomPin: (pinId: string) => void;
  onOpenFolder: (customerId: number) => void;
  onUpdateCustomer: (updated: Customer) => void;
  onSilentLogDispatchMileage: (payload: {
    destKey: string;
    destName: string;
    roundTripMiles: number;
  }) => void;
  onToast: (msg: string) => void;
}

interface SearchedPin {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  subtitle?: string;
}

interface UserGpsLocation {
  lat: number;
  lng: number;
  accuracyMeters: number;
  updatedAt: number;
}

type SelectedPin =
  | { kind: 'CUSTOMER'; customerId: number }
  | { kind: 'SUPPLY'; pinId: string }
  | { kind: 'NEARBY_STORE'; storeId: string }
  | { kind: 'SEARCH'; pin: SearchedPin }
  | { kind: 'HOME' };

type MapStatusFilter = 'EVERYONE' | 'ACTIVE_SCHEDULED' | 'LEADS' | 'COMPLETED';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getShortCustomerLabel(name: string): string {
  const trimmed = (name || 'Client').trim();
  if (trimmed.length <= 14) return trimmed;
  const parts = trimmed.split(/\s+/);
  const last = parts[parts.length - 1];
  return last.length <= 14 ? last : `${trimmed.slice(0, 12)}…`;
}

export const JobsiteMapView: React.FC<JobsiteMapViewProps> = ({
  customers,
  constants,
  customSupplyPins,
  onSaveCustomPin,
  onDeleteCustomPin,
  onOpenFolder,
  onUpdateCustomer,
  onSilentLogDispatchMileage,
  onToast,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const radiusLayerRef = useRef<L.LayerGroup | null>(null);
  const gpsLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const geocodedAttemptedRef = useRef<Set<string>>(new Set());
  const geocodeQueueRunningRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const customersRef = useRef<Customer[]>(customers);
  const onUpdateCustomerRef = useRef(onUpdateCustomer);
  const hasAutoCenteredRef = useRef<boolean>(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const storeSearchAbortRef = useRef<AbortController | null>(null);
  const gpsWatchIdRef = useRef<number | null>(null);
  const followMeRef = useRef<boolean>(false);
  const userGpsRef = useRef<UserGpsLocation | null>(null);
  const hasGpsLockedOnceRef = useRef<boolean>(false);

  // Map UI Controls — default EVERYONE so every past, current & pending customer is plotted immediately
  const [moneyView, setMoneyView] = useState<boolean>(false);
  const [showSupplyLayer, setShowSupplyLayer] = useState<boolean>(false);
  const [mapStyle, setMapStyle] = useState<'dark' | 'street'>('dark');
  const [statusFilter, setStatusFilter] = useState<MapStatusFilter>('EVERYONE');
  const [selectedPin, setSelectedPin] = useState<SelectedPin | null>(null);
  const [callTextMenuOpen, setCallTextMenuOpen] = useState<boolean>(false);
  const [searchPanelOpen, setSearchPanelOpen] = useState<boolean>(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState<boolean>(false);
  const [gpsBannerDismissed, setGpsBannerDismissed] = useState<boolean>(false);

  // Continuous Live GPS Tracking ("Follow Me" / "You Are Here") state
  // Starts live GPS watch immediately in background without hijacking the initial bird's-eye Fit All view
  const [userGps, setUserGps] = useState<UserGpsLocation | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'REQUESTING' | 'ACTIVE' | 'DENIED' | 'UNAVAILABLE'>(
    'REQUESTING'
  );
  const [followMe, setFollowMe] = useState<boolean>(false);
  const [isLocatingGps, setIsLocatingGps] = useState<boolean>(false);

  // Nearest Store Finder (Overpass API + Nominatim fallback, 25-mile radius)
  const [nearbyStores, setNearbyStores] = useState<NearbyStoreResult[]>([]);
  const [activeStorePreset, setActiveStorePreset] = useState<string | null>(null);
  const [storeSearchSummary, setStoreSearchSummary] = useState<string>('');
  const [isFindingStores, setIsFindingStores] = useState<boolean>(false);

  // Multi-Stop "Plan Day Route" Mode state (defaults to starting from My Current GPS Location)
  const [planRouteMode, setPlanRouteMode] = useState<boolean>(false);
  const [plannedStops, setPlannedStops] = useState<RouteStopItem[]>([]);
  const [routeStartMode, setRouteStartMode] = useState<'GPS' | 'HOME'>('GPS');
  const [routeEstimate, setRouteEstimate] = useState<RouteMileageEstimate | null>(null);
  const [isRouting, setIsRouting] = useState<boolean>(false);

  // Nearest Store & Address Search Bar state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [nominatimResults, setNominatimResults] = useState<PlaceSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState<boolean>(false);
  const [droppedSearchPin, setDroppedSearchPin] = useState<SearchedPin | null>(null);

  // Live Drive Distance & ETA from Home Base AND from Live GPS for active pin
  const [activeDriveEstimate, setActiveDriveEstimate] = useState<DriveFromBaseEstimate | null>(null);
  const [activeGpsDriveEstimate, setActiveGpsDriveEstimate] =
    useState<DriveFromBaseEstimate | null>(null);

  // Live Open-Meteo weather for currently tapped customer pin & exterior/deck map pins
  const [pinWeather, setPinWeather] = useState<PinWeatherSummary | null>(null);
  const [loadingWeather, setLoadingWeather] = useState<boolean>(false);
  const [exteriorWeatherByCustId, setExteriorWeatherByCustId] = useState<
    Record<number, PinWeatherSummary>
  >({});

  // Runtime geocode map for customers whose addresses are geocoded on the fly
  const [resolvedCoords, setResolvedCoords] = useState<
    Record<number, { lat: number; lng: number; isApprox: boolean }>
  >({});
  const [isGeocodingCount, setIsGeocodingCount] = useState<number>(0);

  // "+ Add Custom Pin" modal state
  const [addPinModalOpen, setAddPinModalOpen] = useState<boolean>(false);
  const [newPinName, setNewPinName] = useState<string>('');
  const [newPinCategory, setNewPinCategory] = useState<SupplyPinCategory>('GAS_STOP');
  const [newPinAddress, setNewPinAddress] = useState<string>('');
  const [newPinPhone, setNewPinPhone] = useState<string>('');
  const [newPinNotes, setNewPinNotes] = useState<string>('');
  const [useMapCenterCoords, setUseMapCenterCoords] = useState<boolean>(false);
  const [savingPin, setSavingPin] = useState<boolean>(false);

  // Reset inline Call/Text tray when switching selected pins
  useEffect(() => {
    setCallTextMenuOpen(false);
  }, [selectedPin]);

  // Combine preset paint/hardware stores + user-saved custom pins
  const allSupplyPins = useMemo<SupplyStopPin[]>(() => {
    return [...PRESET_SUPPLY_STOPS, ...customSupplyPins];
  }, [customSupplyPins]);

  // Summarize every customer with status, financials, scope, and coordinates
  const customerSummaries = useMemo<
    Array<CustomerMapSummary & { lat: number; lng: number; isApprox: boolean }>
  >(() => {
    return customers.map((c) => {
      const summary = getCustomerMapSummary(c, constants);
      if (
        typeof c.lat === 'number' &&
        typeof c.lng === 'number' &&
        Number.isFinite(c.lat) &&
        Number.isFinite(c.lng)
      ) {
        return { ...summary, lat: c.lat, lng: c.lng, isApprox: false };
      }
      const runtime = resolvedCoords[c.id];
      if (runtime) {
        return { ...summary, lat: runtime.lat, lng: runtime.lng, isApprox: runtime.isApprox };
      }
      const approx = resolveApproxWisconsinCoords(c.address || '', c.id);
      return { ...summary, lat: approx.lat, lng: approx.lng, isApprox: true };
    });
  }, [customers, constants, resolvedCoords]);

  // Grouped filter counts (Everyone = Active & Scheduled + Leads + Completed)
  const filterCounts = useMemo(() => {
    let activeScheduled = 0;
    let leads = 0;
    let completed = 0;
    customerSummaries.forEach((s) => {
      if (s.mapStatus === 'SCHEDULED' || s.isActiveInProgress) {
        activeScheduled += 1;
      } else if (s.mapStatus === 'COMPLETED') {
        completed += 1;
      } else {
        leads += 1;
      }
    });
    return {
      everyone: customerSummaries.length,
      activeScheduled,
      leads,
      completed,
    };
  }, [customerSummaries]);

  // Filtered customers currently plotted on the map (EVERYONE shows every customer by default)
  const visibleCustomerPins = useMemo(() => {
    if (statusFilter === 'EVERYONE') {
      return customerSummaries;
    }
    if (statusFilter === 'ACTIVE_SCHEDULED') {
      return customerSummaries.filter(
        (s) => s.mapStatus === 'SCHEDULED' || s.isActiveInProgress
      );
    }
    if (statusFilter === 'LEADS') {
      return customerSummaries.filter(
        (s) =>
          !s.isActiveInProgress &&
          (s.mapStatus === 'UNQUOTED' || s.mapStatus === 'QUOTED')
      );
    }
    return customerSummaries.filter(
      (s) => !s.isActiveInProgress && s.mapStatus === 'COMPLETED'
    );
  }, [customerSummaries, statusFilter]);

  // Keep live GPS distances updated on found nearby stores whenever GPS moves
  const nearbyStoresWithLiveDist = useMemo<NearbyStoreResult[]>(() => {
    const refLat = userGps ? userGps.lat : HOME_BASE.lat;
    const refLng = userGps ? userGps.lng : HOME_BASE.lng;
    return nearbyStores
      .map((st) => ({
        ...st,
        distanceMiles: Math.round(haversineMiles(refLat, refLng, st.lat, st.lng) * 10) / 10,
      }))
      .sort((a, b) => a.distanceMiles - b.distanceMiles);
  }, [nearbyStores, userGps]);

  // Active start origin for Plan Day Route (My Current GPS or 2119 Barton Ave Home Base)
  const activeRouteOrigin = useMemo<RouteOriginPoint>(() => {
    if (routeStartMode === 'GPS' && userGps) {
      return {
        lat: userGps.lat,
        lng: userGps.lng,
        label: 'My Current Location',
        isGps: true,
      };
    }
    return {
      lat: HOME_BASE.lat,
      lng: HOME_BASE.lng,
      label: HOME_BASE.address,
      address: HOME_BASE.address,
      isGps: false,
    };
  }, [routeStartMode, userGps]);

  // Whether route loops back to origin (Home Base loops round-trip; GPS runs point-to-point)
  const routeReturnToOrigin = !activeRouteOrigin.isGps;

  // Lookup map of stop ID -> 1-based stop order badge (#1, #2, ...)
  const plannedStopIndexById = useMemo(() => {
    const map = new Map<string, number>();
    plannedStops.forEach((s, idx) => map.set(s.id, idx + 1));
    return map;
  }, [plannedStops]);

  const toggleRouteStop = (stop: RouteStopItem) => {
    setPlannedStops((prev) =>
      prev.some((s) => s.id === stop.id)
        ? prev.filter((s) => s.id !== stop.id)
        : [...prev, stop]
    );
  };

  const addStopAndOpenPlanner = (stop: RouteStopItem) => {
    setPlannedStops((prev) => (prev.some((s) => s.id === stop.id) ? prev : [...prev, stop]));
    setPlanRouteMode(true);
    setSelectedPin(null);
    onToast(`Added ${stop.name} to Plan Route`);
  };

  // Money View aggregate metrics across visible pins
  const moneyRollup = useMemo(() => {
    let totalQuoted = 0;
    let totalDepositsOwed = 0;
    let totalBalancesOwed = 0;
    visibleCustomerPins.forEach((p) => {
      totalQuoted += p.financials.grossTotal;
      if (p.financials.moneyState === 'DEPOSIT_OWED') {
        totalDepositsOwed += p.financials.depositOwed;
      } else if (p.financials.moneyState === 'BALANCE_OWED') {
        totalBalancesOwed += p.financials.balanceDue;
      }
    });
    return { totalQuoted, totalDepositsOwed, totalBalancesOwed };
  }, [visibleCustomerPins]);

  // Instant local search matches (customers + supply stores)
  const localSearchMatches = useMemo<PlaceSearchResult[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const matchesAll = (haystack: string) =>
      tokens.every((tok) => haystack.toLowerCase().includes(tok));

    const out: PlaceSearchResult[] = [];

    for (const s of allSupplyPins) {
      if (matchesAll(`${s.name} ${s.address} ${s.notes || ''}`)) {
        out.push({
          id: `supply-${s.id}`,
          name: s.name,
          address: s.address,
          lat: s.lat,
          lng: s.lng,
          source: 'SUPPLY',
          refId: s.id,
          subtitle: SUPPLY_CATEGORY_META[s.category].label,
        });
      }
    }

    for (const c of customerSummaries) {
      if (matchesAll(`${c.customer.name} ${c.customer.address || ''}`)) {
        out.push({
          id: `cust-${c.customer.id}`,
          name: c.customer.name,
          address: c.customer.address || 'Wisconsin Jobsite',
          lat: c.lat,
          lng: c.lng,
          source: 'CUSTOMER',
          refId: c.customer.id,
          subtitle: JOB_MAP_STATUS_META[c.mapStatus].label,
        });
      }
    }

    return out.slice(0, 3);
  }, [searchQuery, allSupplyPins, customerSummaries]);

  // Debounced Nominatim Wisconsin-biased search
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setNominatimResults([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const timer = setTimeout(async () => {
      const results = await searchPlacesWithNominatim(q, controller.signal);
      if (!controller.signal.aborted) {
        setNominatimResults(results);
        setIsSearching(false);
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  // Combined top 4 deduplicated dropdown results
  const combinedSearchResults = useMemo<PlaceSearchResult[]>(() => {
    const merged: PlaceSearchResult[] = [...localSearchMatches];
    for (const nr of nominatimResults) {
      const isDup = merged.some(
        (m) => haversineMiles(m.lat, m.lng, nr.lat, nr.lng) < 0.08
      );
      if (!isDup) merged.push(nr);
      if (merged.length >= 4) break;
    }
    return merged.slice(0, 4);
  }, [localSearchMatches, nominatimResults]);

  // Close search dropdown on outside tap
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Keep latest customers & updater callback in refs for paced background geocoding
  useEffect(() => {
    customersRef.current = customers;
  }, [customers]);

  useEffect(() => {
    onUpdateCustomerRef.current = onUpdateCustomer;
  }, [onUpdateCustomer]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Background geocode customers that have a street address but no saved lat/lng yet (strict 1 req/sec Nominatim pacing)
  useEffect(() => {
    const getPendingCustomers = () =>
      customersRef.current.filter((c) => {
        const hasCoords =
          typeof c.lat === 'number' &&
          typeof c.lng === 'number' &&
          Number.isFinite(c.lat) &&
          Number.isFinite(c.lng);
        const addr = (c.address || '').trim();
        const attemptKey = `${c.id}:${addr.toLowerCase()}`;
        return !hasCoords && addr.length >= 5 && !geocodedAttemptedRef.current.has(attemptKey);
      });

    if (geocodeQueueRunningRef.current) return;
    if (getPendingCustomers().length === 0) return;

    geocodeQueueRunningRef.current = true;

    const runQueue = async () => {
      try {
        while (isMountedRef.current) {
          const pending = getPendingCustomers();
          if (pending.length === 0) break;

          setIsGeocodingCount(pending.length);
          const cust = pending[0];
          const attemptKey = `${cust.id}:${(cust.address || '').trim().toLowerCase()}`;
          geocodedAttemptedRef.current.add(attemptKey);

          const geo = await geocodeAddressWithNominatim(cust.address);
          if (!isMountedRef.current) break;

          if (geo) {
            setResolvedCoords((prev) => ({
              ...prev,
              [cust.id]: { lat: geo.lat, lng: geo.lng, isApprox: false },
            }));
            const latestCust =
              customersRef.current.find((c) => c.id === cust.id) || cust;
            onUpdateCustomerRef.current({ ...latestCust, lat: geo.lat, lng: geo.lng });
          }

          const remaining = getPendingCustomers().length;
          setIsGeocodingCount(remaining);
          if (remaining > 0 && isMountedRef.current) {
            await new Promise((r) => setTimeout(r, 1100));
          }
        }
      } finally {
        geocodeQueueRunningRef.current = false;
        if (isMountedRef.current) {
          setIsGeocodingCount(0);
        }
      }
    };

    runQueue();
  }, [customers]);

  // Keep refs synced for geolocation callbacks & map event listeners
  useEffect(() => {
    followMeRef.current = followMe;
  }, [followMe]);

  useEffect(() => {
    userGpsRef.current = userGps;
  }, [userGps]);

  // Apply an incoming live GPS fix, update pulsing blue dot, and follow user ONLY when Follow Me or forceCenter is active
  const applyGpsPosition = (pos: GeolocationPosition, forceCenter = false) => {
    const nextGps: UserGpsLocation = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracyMeters: pos.coords.accuracy || 35,
      updatedAt: Date.now(),
    };
    hasGpsLockedOnceRef.current = true;
    userGpsRef.current = nextGps;
    setUserGps(nextGps);
    setGpsStatus('ACTIVE');
    setGpsBannerDismissed(false);
    setIsLocatingGps(false);

    const map = mapInstanceRef.current;
    if (map && (forceCenter || followMeRef.current)) {
      const targetZoom = Math.max(map.getZoom(), 13);
      map.flyTo([nextGps.lat, nextGps.lng], targetZoom, { duration: 0.65 });
    }
  };

  // Start (or restart) continuous high-accuracy live GPS tracking (getCurrentPosition + watchPosition)
  const startLiveGpsTracking = (opts?: {
    forceCenter?: boolean;
    enableFollow?: boolean;
    switchRouteStartToGps?: boolean;
    showToast?: boolean;
  }) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('UNAVAILABLE');
      setFollowMe(false);
      followMeRef.current = false;
      setIsLocatingGps(false);
      if (opts?.showToast) {
        onToast('Device GPS is unavailable in this browser — showing Home Base');
      }
      return;
    }

    if (gpsWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      gpsWatchIdRef.current = null;
    }

    setIsLocatingGps(true);
    if (!userGpsRef.current) {
      setGpsStatus('REQUESTING');
    }
    const shouldFollow = opts?.enableFollow ?? Boolean(opts?.forceCenter);
    if (shouldFollow) {
      setFollowMe(true);
      followMeRef.current = true;
    }
    if (opts?.switchRouteStartToGps) {
      setRouteStartMode('GPS');
    }

    const handleGpsError = (err: GeolocationPositionError, fromWatch: boolean) => {
      setIsLocatingGps(false);
      if (err.code === err.PERMISSION_DENIED) {
        setGpsStatus('DENIED');
        setFollowMe(false);
        followMeRef.current = false;
        if (gpsWatchIdRef.current !== null) {
          navigator.geolocation.clearWatch(gpsWatchIdRef.current);
          gpsWatchIdRef.current = null;
        }
        if (opts?.showToast && !fromWatch) {
          onToast('GPS permission denied — showing Home Base. Tap Enable GPS to retry.');
        }
      } else if (!userGpsRef.current) {
        setGpsStatus('UNAVAILABLE');
        setFollowMe(false);
        followMeRef.current = false;
        if (opts?.showToast && !fromWatch) {
          onToast('GPS unavailable right now — showing Home Base');
        }
      }
    };

    // 1. Immediate high-accuracy fix on open / tap
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyGpsPosition(pos, Boolean(opts?.forceCenter));
        if (opts?.showToast) {
          onToast('📍 Live GPS active — Following your location');
        }
      },
      (err) => handleGpsError(err, false),
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 5000,
      }
    );

    // 2. Continuous real-time tracking as user drives or walks
    gpsWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        applyGpsPosition(pos, false);
      },
      (err) => handleGpsError(err, true),
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 5000,
      }
    );
  };

  // Initialize Leaflet Map once, lock touch gestures, auto-invalidateSize on resize/unfold, & start background GPS
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [HOME_BASE.lat, HOME_BASE.lng],
      zoom: 10,
      minZoom: 6,
      maxZoom: 19,
      zoomControl: false,
      attributionControl: true,
      tapHold: false,
    });

    const routeLayer = L.layerGroup().addTo(map);
    const radiusLayer = L.layerGroup().addTo(map);
    const gpsLayer = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    routeLayerRef.current = routeLayer;
    radiusLayerRef.current = radiusLayer;
    gpsLayerRef.current = gpsLayer;
    markersLayerRef.current = markersLayer;

    // Pause Follow Me when the user manually pans/zooms the map so it never fights their finger
    map.on('dragstart', () => {
      if (followMeRef.current) {
        followMeRef.current = false;
        setFollowMe(false);
      }
      setSearchDropdownOpen(false);
      setToolsMenuOpen(false);
    });

    map.on('click', () => {
      setSearchDropdownOpen(false);
      setToolsMenuOpen(false);
    });

    // Automatically recalculate Leaflet viewport on tab open, screen rotation, or Galaxy Z Fold unfold
    const safeInvalidate = () => {
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // Ignore if unmounted mid-frame
      }
    };

    window.addEventListener('resize', safeInvalidate);
    window.addEventListener('orientationchange', safeInvalidate);
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        requestAnimationFrame(safeInvalidate);
      });
      resizeObserver.observe(container);
    }

    const t1 = setTimeout(safeInvalidate, 80);
    const t2 = setTimeout(safeInvalidate, 280);
    const t3 = setTimeout(safeInvalidate, 650);

    // Start live GPS watch in the background so pulsing blue dot + GPS distances/store searches are ready
    // without overriding the initial bird's-eye overview of all customers
    startLiveGpsTracking({ forceCenter: false, enableFollow: false, showToast: false });

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      window.removeEventListener('resize', safeInvalidate);
      window.removeEventListener('orientationchange', safeInvalidate);
      resizeObserver?.disconnect();
      storeSearchAbortRef.current?.abort();
      if (gpsWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      routeLayerRef.current = null;
      radiusLayerRef.current = null;
      gpsLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Render pulsing blue "You Are Here" live GPS marker + accuracy ring
  useEffect(() => {
    const gpsLayer = gpsLayerRef.current;
    if (!gpsLayer) return;
    gpsLayer.clearLayers();

    if (!userGps) return;

    const ringRadiusMeters = Math.min(Math.max(userGps.accuracyMeters || 45, 25), 900);
    L.circle([userGps.lat, userGps.lng], {
      radius: ringRadiusMeters,
      color: '#38bdf8',
      weight: 1.5,
      opacity: 0.75,
      fillColor: '#0ea5e9',
      fillOpacity: 0.16,
      interactive: false,
    }).addTo(gpsLayer);

    const gpsIcon = L.divIcon({
      className: 'krueger-map-divicon',
      html: `
        <div data-gps-you-are-here="true" style="position:relative;width:0;height:0;" title="You Are Here (Live GPS)">
          <span class="krueger-gps-pulse-ring"></span>
          <span style="
            position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);
            width:16px;height:16px;border-radius:9999px;
            background:#0a84ff;border:3px solid #ffffff;
            box-shadow:0 0 12px rgba(10,132,255,0.95), 0 2px 6px rgba(0,0,0,0.8);
            display:block;
          "></span>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    L.marker([userGps.lat, userGps.lng], {
      icon: gpsIcon,
      zIndexOffset: 1100,
      interactive: false,
    }).addTo(gpsLayer);
  }, [userGps]);

  // Automatic Bird's-Eye "Fit Everyone" Overview on Load (shows all past, current & pending jobs + Home Base)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || hasAutoCenteredRef.current) return;

    if (customerSummaries.length === 0) {
      map.setView([HOME_BASE.lat, HOME_BASE.lng], 11, { animate: false });
      return;
    }

    hasAutoCenteredRef.current = true;
    const pts: [number, number][] = [
      [HOME_BASE.lat, HOME_BASE.lng],
      ...customerSummaries.map((p): [number, number] => [p.lat, p.lng]),
    ];

    requestAnimationFrame(() => {
      try {
        map.invalidateSize({ animate: false });
        map.fitBounds(L.latLngBounds(pts), {
          paddingTopLeft: [24, 118],
          paddingBottomRight: [68, 36],
          maxZoom: 13,
          animate: false,
        });
      } catch {
        // Ignore if map unmounted
      }
    });
  }, [customerSummaries]);

  // Compute live OSRM road route & draw polyline when in Plan Route mode (supports Jobs & Stores from GPS or Home Base)
  useEffect(() => {
    const routeLayer = routeLayerRef.current;
    if (!planRouteMode || plannedStops.length === 0) {
      setRouteEstimate(null);
      setIsRouting(false);
      routeLayer?.clearLayers();
      return;
    }

    let cancelled = false;
    const immediate = estimateFallbackRoute(plannedStops, routeReturnToOrigin, activeRouteOrigin);
    setRouteEstimate(immediate);
    setIsRouting(true);

    fetchOsrmRoadRoute(plannedStops, routeReturnToOrigin, activeRouteOrigin).then((osrm) => {
      if (cancelled) return;
      setIsRouting(false);
      if (osrm) {
        setRouteEstimate(osrm);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [planRouteMode, plannedStops, routeReturnToOrigin, activeRouteOrigin]);

  useEffect(() => {
    const routeLayer = routeLayerRef.current;
    if (!routeLayer) return;
    routeLayer.clearLayers();

    if (!planRouteMode || !routeEstimate || routeEstimate.geometryLatLngs.length < 2) {
      return;
    }

    L.polyline(routeEstimate.geometryLatLngs, {
      color: '#38bdf8',
      weight: 4,
      opacity: 0.92,
      dashArray: routeEstimate.isRoadGeometry ? undefined : '8 6',
      lineJoin: 'round',
      interactive: false,
    }).addTo(routeLayer);
  }, [planRouteMode, routeEstimate]);

  // Switch between Dark OSM (CSS-filtered OSM) and Street OSM tiles (zero API keys)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    tileLayerRef.current = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      className: mapStyle === 'dark' ? 'dark-osm-tiles' : '',
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
  }, [mapStyle]);

  // Selected pin lookups
  const selectedCustomerItem = useMemo(() => {
    if (selectedPin?.kind !== 'CUSTOMER') return null;
    return customerSummaries.find((s) => s.customer.id === selectedPin.customerId) || null;
  }, [selectedPin, customerSummaries]);

  const selectedSupplyPin = useMemo(() => {
    if (selectedPin?.kind !== 'SUPPLY') return null;
    return allSupplyPins.find((p) => p.id === selectedPin.pinId) || null;
  }, [selectedPin, allSupplyPins]);

  const selectedNearbyStore = useMemo(() => {
    if (selectedPin?.kind !== 'NEARBY_STORE') return null;
    return nearbyStoresWithLiveDist.find((s) => s.id === selectedPin.storeId) || null;
  }, [selectedPin, nearbyStoresWithLiveDist]);

  const selectedSearchPin = useMemo(() => {
    if (selectedPin?.kind !== 'SEARCH') return null;
    return selectedPin.pin;
  }, [selectedPin]);

  // Coordinates of the currently selected destination (for Drive Distance / ETA from Home Base & GPS)
  const activeDestinationCoords = useMemo<{ lat: number; lng: number } | null>(() => {
    if (selectedCustomerItem) {
      return { lat: selectedCustomerItem.lat, lng: selectedCustomerItem.lng };
    }
    if (selectedNearbyStore) {
      return { lat: selectedNearbyStore.lat, lng: selectedNearbyStore.lng };
    }
    if (selectedSupplyPin) {
      return { lat: selectedSupplyPin.lat, lng: selectedSupplyPin.lng };
    }
    if (selectedSearchPin) {
      return { lat: selectedSearchPin.lat, lng: selectedSearchPin.lng };
    }
    if (selectedPin?.kind === 'HOME') {
      return { lat: HOME_BASE.lat, lng: HOME_BASE.lng };
    }
    return null;
  }, [selectedCustomerItem, selectedNearbyStore, selectedSupplyPin, selectedSearchPin, selectedPin]);

  // Immediately estimate + silently upgrade live driving distance & ETA from 2119 Barton Ave
  useEffect(() => {
    if (!activeDestinationCoords || selectedPin?.kind === 'HOME') {
      setActiveDriveEstimate(null);
      return;
    }
    let cancelled = false;
    const immediate = estimateDriveFromBase(
      activeDestinationCoords.lat,
      activeDestinationCoords.lng
    );
    setActiveDriveEstimate(immediate);

    fetchDriveFromBase(activeDestinationCoords.lat, activeDestinationCoords.lng).then((res) => {
      if (!cancelled) setActiveDriveEstimate(res);
    });

    return () => {
      cancelled = true;
    };
  }, [activeDestinationCoords?.lat, activeDestinationCoords?.lng, selectedPin?.kind]);

  // Immediately estimate + silently upgrade live driving distance & ETA from My Current GPS Location
  useEffect(() => {
    if (!activeDestinationCoords || !userGps) {
      setActiveGpsDriveEstimate(null);
      return;
    }
    let cancelled = false;
    const immediate = estimateDriveBetween(
      userGps.lat,
      userGps.lng,
      activeDestinationCoords.lat,
      activeDestinationCoords.lng
    );
    setActiveGpsDriveEstimate(immediate);

    fetchDriveBetween(
      userGps.lat,
      userGps.lng,
      activeDestinationCoords.lat,
      activeDestinationCoords.lng
    ).then((res) => {
      if (!cancelled) setActiveGpsDriveEstimate(res);
    });

    return () => {
      cancelled = true;
    };
  }, [userGps?.lat, userGps?.lng, activeDestinationCoords?.lat, activeDestinationCoords?.lng]);

  // Nearby leads & past clients within 3 miles of the selected customer pin
  const nearbyCustomers = useMemo(() => {
    if (!selectedCustomerItem) return [];
    return customerSummaries
      .filter((other) => other.customer.id !== selectedCustomerItem.customer.id)
      .map((other) => ({
        ...other,
        distanceMiles: haversineMiles(
          selectedCustomerItem.lat,
          selectedCustomerItem.lng,
          other.lat,
          other.lng
        ),
      }))
      .filter((other) => other.distanceMiles <= NEARBY_RADIUS_MILES)
      .sort((a, b) => a.distanceMiles - b.distanceMiles);
  }, [selectedCustomerItem, customerSummaries]);

  const nearbyCustomerIdSet = useMemo(() => {
    return new Set(nearbyCustomers.map((n) => n.customer.id));
  }, [nearbyCustomers]);

  // Draw subtle 3-mile neighbor radius circle around tapped customer pin
  useEffect(() => {
    const radiusLayer = radiusLayerRef.current;
    if (!radiusLayer) return;
    radiusLayer.clearLayers();

    if (!selectedCustomerItem) return;

    L.circle([selectedCustomerItem.lat, selectedCustomerItem.lng], {
      radius: NEARBY_RADIUS_METERS,
      color: '#38bdf8',
      weight: 1.75,
      opacity: 0.78,
      dashArray: '6 5',
      fillColor: '#38bdf8',
      fillOpacity: 0.09,
      interactive: false,
    }).addTo(radiusLayer);
  }, [selectedCustomerItem?.customer.id, selectedCustomerItem?.lat, selectedCustomerItem?.lng]);

  // Fetch Open-Meteo suitability dot data for visible exterior/deck pins (grid-cached 15 min)
  const exteriorPinKey = useMemo(() => {
    return visibleCustomerPins
      .filter((p) => p.isExteriorJob)
      .map((p) => `${p.customer.id}:${p.lat.toFixed(2)},${p.lng.toFixed(2)}`)
      .join('|');
  }, [visibleCustomerPins]);

  useEffect(() => {
    const extPins = visibleCustomerPins.filter((p) => p.isExteriorJob);
    if (extPins.length === 0) return;

    let cancelled = false;
    const run = async () => {
      const updates: Record<number, PinWeatherSummary> = {};
      await Promise.all(
        extPins.map(async (p) => {
          const summary = await fetchPinWeatherSummary(p.lat, p.lng);
          if (summary) {
            updates[p.customer.id] = summary;
          }
        })
      );
      if (!cancelled && Object.keys(updates).length > 0) {
        setExteriorWeatherByCustId((prev) => ({ ...prev, ...updates }));
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [exteriorPinKey]);

  // Render map markers whenever pins, stores, mode, selection, or search pin changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();

    // 1. Home Base Pin at 2119 Barton Ave, West Bend, WI 53090
    const isHomeSelected = selectedPin?.kind === 'HOME';
    const homeIcon = L.divIcon({
      className: 'krueger-map-divicon',
      html: `
        <div style="
          display:inline-flex;align-items:center;gap:4px;
          background:#18181b;color:#facc15;
          border:2px solid ${isHomeSelected ? '#ffffff' : '#facc15'};
          border-radius:9999px;padding:3px 8px;
          font-size:11px;font-weight:900;white-space:nowrap;
          box-shadow:0 3px 12px rgba(0,0,0,0.75);
          transform:translate(-50%,-50%);
        ">
          <span>🏠</span><span>BASE</span>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
    const homeMarker = L.marker([HOME_BASE.lat, HOME_BASE.lng], {
      icon: homeIcon,
      zIndexOffset: 900,
    }).addTo(markersLayer);
    homeMarker.on('click', () => setSelectedPin({ kind: 'HOME' }));

    // 2. Nearest Store Finder Orange Pins (Overpass API / Nominatim results within 25 mi)
    nearbyStoresWithLiveDist.forEach((store) => {
      const stopId = `store-${store.id}`;
      const isSelected = selectedPin?.kind === 'NEARBY_STORE' && selectedPin.storeId === store.id;
      const routeStopOrder = planRouteMode ? plannedStopIndexById.get(stopId) : undefined;
      const routeBadgeHtml =
        routeStopOrder !== undefined
          ? `<span style="min-width:17px;height:17px;padding:0 4px;border-radius:9999px;background:#38bdf8;color:#09090b;font-size:10px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">#${routeStopOrder}</span>`
          : '';
      const shortStoreName =
        store.name.length <= 16 ? store.name : `${store.name.slice(0, 15)}…`;

      const storeIcon = L.divIcon({
        className: 'krueger-map-divicon',
        html: `
          <div data-orange-store-pin="true" style="
            display:inline-flex;align-items:center;gap:4px;
            background:#431407;color:#ffedd5;
            border:2px solid ${routeStopOrder !== undefined ? '#38bdf8' : isSelected ? '#ffffff' : '#f97316'};
            border-radius:10px;padding:3px 7px;
            font-size:10px;font-weight:900;white-space:nowrap;
            box-shadow:${
              routeStopOrder !== undefined
                ? '0 0 0 3px rgba(56,189,248,0.55), 0 4px 14px rgba(0,0,0,0.9)'
                : '0 2px 10px rgba(0,0,0,0.78)'
            };
            transform:translate(-50%,-50%);
          ">
            ${routeBadgeHtml}
            <span style="width:8px;height:8px;border-radius:50%;background:#f97316;border:1.5px solid #ffffff;display:inline-block;flex-shrink:0;"></span>
            <span>${escapeHtml(shortStoreName)}</span>
            <span style="color:#fdba74;font-size:9px;">${store.distanceMiles.toFixed(1)} mi</span>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([store.lat, store.lng], {
        icon: storeIcon,
        zIndexOffset: routeStopOrder !== undefined ? 970 : isSelected ? 940 : 680,
      }).addTo(markersLayer);

      marker.on('click', () => {
        if (planRouteMode) {
          toggleRouteStop({
            id: stopId,
            kind: 'SUPPLY',
            refId: store.id,
            name: store.name,
            address: store.address,
            lat: store.lat,
            lng: store.lng,
            subtitle: store.categoryLabel,
          });
          return;
        }
        setSelectedPin({ kind: 'NEARBY_STORE', storeId: store.id });
      });
    });

    // 3. Saved / Preset Supply & Hardware Stop Overlay Pins (optional toggle)
    if (showSupplyLayer) {
      allSupplyPins.forEach((pin) => {
        const stopId = `supply-${pin.id}`;
        const cat = SUPPLY_CATEGORY_META[pin.category];
        const isSelected = selectedPin?.kind === 'SUPPLY' && selectedPin.pinId === pin.id;
        const routeStopOrder = planRouteMode ? plannedStopIndexById.get(stopId) : undefined;
        const routeBadgeHtml =
          routeStopOrder !== undefined
            ? `<span style="min-width:17px;height:17px;padding:0 4px;border-radius:9999px;background:#38bdf8;color:#09090b;font-size:10px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">#${routeStopOrder}</span>`
            : '';

        const supplyIcon = L.divIcon({
          className: 'krueger-map-divicon',
          html: `
            <div style="
              display:inline-flex;align-items:center;gap:3px;
              background:${cat.bg};color:${cat.color};
              border:2px solid ${routeStopOrder !== undefined ? '#38bdf8' : isSelected ? '#ffffff' : cat.color};
              border-radius:8px;padding:3px 6px;
              font-size:10px;font-weight:800;white-space:nowrap;
              box-shadow:0 2px 10px rgba(0,0,0,0.72);
              transform:translate(-50%,-50%);
            ">
              ${routeBadgeHtml}
              <span>${cat.icon}</span>
              <span>${escapeHtml(pin.name.split('—')[0].trim().slice(0, 14))}</span>
            </div>
          `,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });

        const marker = L.marker([pin.lat, pin.lng], {
          icon: supplyIcon,
          zIndexOffset: routeStopOrder !== undefined ? 965 : isSelected ? 850 : 350,
        }).addTo(markersLayer);

        marker.on('click', () => {
          if (planRouteMode) {
            toggleRouteStop({
              id: stopId,
              kind: 'SUPPLY',
              refId: pin.id,
              name: pin.name,
              address: pin.address,
              lat: pin.lat,
              lng: pin.lng,
              subtitle: cat.label,
            });
            return;
          }
          setSelectedPin({ kind: 'SUPPLY', pinId: pin.id });
        });
      });
    }

    // 4. Dropped Search Result Pin (if user picked an address from search dropdown)
    if (droppedSearchPin) {
      const isSearchSelected = selectedPin?.kind === 'SEARCH';
      const searchIcon = L.divIcon({
        className: 'krueger-map-divicon',
        html: `
          <div style="
            display:inline-flex;align-items:center;gap:4px;
            background:#0c4a6e;color:#f0f9ff;
            border:2px solid ${isSearchSelected ? '#ffffff' : '#38bdf8'};
            border-radius:9999px;padding:4px 9px;
            font-size:10.5px;font-weight:900;white-space:nowrap;
            box-shadow:0 0 0 3px rgba(56,189,248,0.35), 0 4px 14px rgba(0,0,0,0.85);
            transform:translate(-50%,-50%);
          ">
            <span>🔎</span>
            <span>${escapeHtml(droppedSearchPin.name.slice(0, 18))}</span>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const searchMarker = L.marker([droppedSearchPin.lat, droppedSearchPin.lng], {
        icon: searchIcon,
        zIndexOffset: 980,
      }).addTo(markersLayer);

      searchMarker.on('click', () => {
        setSelectedPin({ kind: 'SEARCH', pin: droppedSearchPin });
      });
    }

    // 5. Customer & Jobsite Pins (Status Mode vs Money View + Spiderfy offset for overlapping addresses + Plan Route badges)
    const coordBucketCounts = new Map<string, number>();
    const coordBucketCursor = new Map<string, number>();
    visibleCustomerPins.forEach((item) => {
      const key = `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`;
      coordBucketCounts.set(key, (coordBucketCounts.get(key) || 0) + 1);
    });

    visibleCustomerPins.forEach((item) => {
      const { customer, mapStatus, isActiveInProgress, isExteriorJob, financials, lat, lng } = item;
      const stopId = `cust-${customer.id}`;
      const meta = JOB_MAP_STATUS_META[mapStatus];
      const pinColor = isActiveInProgress ? '#22c55e' : meta.color;
      const isSelected = selectedPin?.kind === 'CUSTOMER' && selectedPin.customerId === customer.id;
      const isNearbyNeighbor = nearbyCustomerIdSet.has(customer.id);
      const routeStopOrder = planRouteMode ? plannedStopIndexById.get(stopId) : undefined;
      const extWx = isExteriorJob ? exteriorWeatherByCustId[customer.id] : undefined;

      // Pixel-space spiderfy offset when 2+ pins share the exact same street/complex coordinates
      // Keeps every pin cleanly separated & individually tappable at BOTH county bird's-eye and street zoom!
      const bucketKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
      const bucketTotal = coordBucketCounts.get(bucketKey) || 1;
      const bucketIdx = coordBucketCursor.get(bucketKey) || 0;
      coordBucketCursor.set(bucketKey, bucketIdx + 1);

      let offsetX = 0;
      let offsetY = 0;
      if (bucketTotal === 2) {
        offsetY = bucketIdx === 0 ? -16 : 16;
      } else if (bucketTotal > 2) {
        const angle = -Math.PI / 2 + (2 * Math.PI * bucketIdx) / bucketTotal;
        const ringScale = 1 + Math.floor(bucketIdx / 8) * 0.55;
        offsetX = Math.round(Math.cos(angle) * 30 * ringScale);
        offsetY = Math.round(Math.sin(angle) * 24 * ringScale);
      }
      const pinTransform =
        offsetX === 0 && offsetY === 0
          ? 'translate(-50%,-50%)'
          : `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`;

      const weatherDotHtml = extWx
        ? (() => {
            const dotColor = getWeatherDotColor(extWx.paintTone);
            const tip = `Exterior Weather: ${extWx.paintBadge} (${extWx.tempF}°F, ${extWx.windMph} mph, ${extWx.rainChancePct}% rain)`;
            return `<span data-weather-dot="${extWx.paintTone}" title="${escapeHtml(tip)}" style="width:8px;height:8px;border-radius:50%;background:${dotColor};border:1.5px solid #09090b;box-shadow:0 0 6px ${dotColor};display:inline-block;flex-shrink:0;"></span>`;
          })()
        : '';

      const routeBadgeHtml =
        routeStopOrder !== undefined
          ? `<span style="min-width:17px;height:17px;padding:0 4px;border-radius:9999px;background:#38bdf8;color:#09090b;font-size:10px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">#${routeStopOrder}</span>`
          : '';

      const pinShadow =
        routeStopOrder !== undefined
          ? '0 0 0 3px rgba(56,189,248,0.55), 0 4px 14px rgba(0,0,0,0.9)'
          : isNearbyNeighbor
          ? '0 0 0 2.5px #38bdf8, 0 3px 12px rgba(0,0,0,0.85)'
          : '0 3px 12px rgba(0,0,0,0.8)';

      let html = '';

      if (moneyView) {
        let moneyColor = '#94a3b8';
        let pillText = 'Unquoted';
        if (financials.moneyState === 'PAID') {
          moneyColor = '#30d158';
          pillText = `$${financials.grossTotal.toLocaleString()} · Paid`;
        } else if (financials.moneyState === 'DEPOSIT_OWED') {
          moneyColor = '#f59e0b';
          pillText = `$${financials.grossTotal.toLocaleString()} · 50% Dep`;
        } else if (financials.moneyState === 'BALANCE_OWED') {
          moneyColor = '#fb7185';
          pillText = `$${financials.grossTotal.toLocaleString()} · Bal $${financials.balanceDue.toLocaleString()}`;
        }

        html = `
          <div data-customer-map-pin="${customer.id}" data-pin-status="${mapStatus}" data-pin-color="${moneyColor}" style="
            display:inline-flex;align-items:center;gap:4px;
            background:#0f172a;color:#f8fafc;
            border:2px solid ${routeStopOrder !== undefined ? '#38bdf8' : isSelected ? '#ffffff' : isNearbyNeighbor ? '#38bdf8' : moneyColor};
            border-radius:9999px;padding:3px 8px;
            font-size:10px;font-weight:900;white-space:nowrap;
            box-shadow:${pinShadow};
            transform:${pinTransform};
          ">
            ${routeBadgeHtml}
            <span style="width:7px;height:7px;border-radius:50%;background:${moneyColor};display:inline-block;flex-shrink:0;"></span>
            <span>${escapeHtml(pillText)}</span>
            ${weatherDotHtml}
          </div>
        `;
      } else {
        const shortName = getShortCustomerLabel(customer.name);
        const activeDot = isActiveInProgress
          ? `<span style="width:6px;height:6px;border-radius:50%;background:#22c55e;box-shadow:0 0 6px #22c55e;display:inline-block;"></span>`
          : '';
        html = `
          <div data-customer-map-pin="${customer.id}" data-pin-status="${mapStatus}" data-pin-color="${pinColor}" style="
            display:inline-flex;align-items:center;gap:4px;
            background:#111319;color:#f8fafc;
            border:2px solid ${routeStopOrder !== undefined ? '#38bdf8' : isSelected ? '#ffffff' : isNearbyNeighbor ? '#38bdf8' : pinColor};
            border-radius:9999px;padding:3px 8px;
            font-size:10.5px;font-weight:800;white-space:nowrap;
            box-shadow:${pinShadow};
            transform:${pinTransform};
          ">
            ${routeBadgeHtml}
            <span style="width:9px;height:9px;border-radius:50%;background:${pinColor};border:1.5px solid #ffffff;display:inline-block;flex-shrink:0;"></span>
            <span>${escapeHtml(shortName)}</span>
            ${weatherDotHtml}
            ${activeDot}
          </div>
        `;
      }

      const icon = L.divIcon({
        className: 'krueger-map-divicon',
        html,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([lat, lng], {
        icon,
        zIndexOffset:
          routeStopOrder !== undefined
            ? 960
            : isSelected
            ? 950
            : isNearbyNeighbor
            ? 820
            : 500 + bucketIdx,
      }).addTo(markersLayer);

      marker.on('click', () => {
        if (planRouteMode) {
          toggleRouteStop({
            id: stopId,
            kind: 'CUSTOMER',
            refId: customer.id,
            name: customer.name,
            address: customer.address || '',
            lat,
            lng,
            subtitle: meta.label,
          });
          return;
        }
        setSearchPanelOpen(false);
        setToolsMenuOpen(false);
        setSelectedPin({ kind: 'CUSTOMER', customerId: customer.id });
      });
    });
  }, [
    visibleCustomerPins,
    nearbyStoresWithLiveDist,
    allSupplyPins,
    showSupplyLayer,
    moneyView,
    selectedPin,
    nearbyCustomerIdSet,
    exteriorWeatherByCustId,
    droppedSearchPin,
    planRouteMode,
    plannedStopIndexById,
  ]);

  // Fetch live Open-Meteo weather when a customer pin is tapped
  useEffect(() => {
    if (!selectedCustomerItem) {
      setPinWeather(null);
      setLoadingWeather(false);
      return;
    }

    let cancelled = false;
    setLoadingWeather(true);
    setPinWeather(null);

    fetchPinWeatherSummary(selectedCustomerItem.lat, selectedCustomerItem.lng).then((w) => {
      if (cancelled) return;
      setLoadingWeather(false);
      setPinWeather(w);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedCustomerItem?.customer.id, selectedCustomerItem?.lat, selectedCustomerItem?.lng]);

  // Grab a fresh live GPS fix on demand (e.g., right when tapping a Nearest Store chip or Search)
  const requestFreshLiveGps = (): Promise<UserGpsLocation | null> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('UNAVAILABLE');
      setFollowMe(false);
      followMeRef.current = false;
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const fresh: UserGpsLocation = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy || 35,
            updatedAt: Date.now(),
          };
          hasGpsLockedOnceRef.current = true;
          userGpsRef.current = fresh;
          setUserGps(fresh);
          setGpsStatus('ACTIVE');
          setIsLocatingGps(false);
          resolve(fresh);
        },
        (err) => {
          setIsLocatingGps(false);
          if (err.code === err.PERMISSION_DENIED) {
            setGpsStatus('DENIED');
            setFollowMe(false);
            followMeRef.current = false;
            resolve(null);
            return;
          }
          // Transient timeout while watchPosition already has a live fix -> reuse live GPS
          if (userGpsRef.current) {
            resolve(userGpsRef.current);
            return;
          }
          setGpsStatus('UNAVAILABLE');
          setFollowMe(false);
          followMeRef.current = false;
          resolve(null);
        },
        {
          enableHighAccuracy: true,
          timeout: 7000,
          maximumAge: 5000,
        }
      );
    });
  };

  // Toggle Follow Me / Locate Me floating GPS button
  const handleToggleFollowMe = () => {
    if (userGpsRef.current && gpsStatus === 'ACTIVE') {
      if (followMe) {
        followMeRef.current = false;
        setFollowMe(false);
        return;
      }
      followMeRef.current = true;
      setFollowMe(true);
      const map = mapInstanceRef.current;
      if (map) {
        map.flyTo([userGpsRef.current.lat, userGpsRef.current.lng], Math.max(map.getZoom(), 13), {
          duration: 0.65,
        });
      }
      // Also pull a fresh high-accuracy fix in the background
      requestFreshLiveGps();
      return;
    }

    // GPS not active yet or previously denied -> request live GPS + start continuous watch
    startLiveGpsTracking({ forceCenter: true, showToast: true });
  };

  // Query free OpenStreetMap Overpass API (+ Nominatim fallback) strictly around fresh live GPS
  const handleFindNearestStores = async (queryText: string, presetId?: string | null) => {
    const q = queryText.trim();
    if (q.length < 2) {
      onToast('Enter a store name (e.g. Sherwin-Williams, Menards, Ace)');
      return;
    }

    storeSearchAbortRef.current?.abort();
    const controller = new AbortController();
    storeSearchAbortRef.current = controller;

    setSearchDropdownOpen(false);
    setDroppedSearchPin(null);
    setActiveStorePreset(presetId ?? null);
    setIsFindingStores(true);

    // Always grab a fresh live GPS fix at the moment the user taps a store chip or Search
    const freshGps = await requestFreshLiveGps();
    if (controller.signal.aborted) return;

    const usingLiveGps = Boolean(freshGps);
    const centerLat = freshGps ? freshGps.lat : HOME_BASE.lat;
    const centerLng = freshGps ? freshGps.lng : HOME_BASE.lng;
    const originLabel = usingLiveGps ? 'My Current Location' : 'Home Base (GPS Off)';

    const results = await searchNearestStoresOverpass(
      q,
      centerLat,
      centerLng,
      STORE_SEARCH_RADIUS_MILES,
      controller.signal
    );

    if (controller.signal.aborted) return;
    setIsFindingStores(false);

    if (results.length === 0) {
      setNearbyStores([]);
      setStoreSearchSummary(
        usingLiveGps
          ? `No "${q}" stores found within ${STORE_SEARCH_RADIUS_MILES} mi of My Current Location`
          : `GPS Off — no "${q}" stores found within ${STORE_SEARCH_RADIUS_MILES} mi of Home Base`
      );
      onToast(`No "${q}" stores found within ${STORE_SEARCH_RADIUS_MILES} mi`);
      return;
    }

    setNearbyStores(results);
    setStoreSearchSummary(
      usingLiveGps
        ? `${results.length} nearest "${q}" from My Current Location (closest: ${results[0].distanceMiles.toFixed(1)} mi)`
        : `GPS Off — ${results.length} nearest "${q}" from ${originLabel}`
    );

    // Pause Follow Me momentarily so the map frames both your position and the closest store pins cleanly
    followMeRef.current = false;
    setFollowMe(false);
    const map = mapInstanceRef.current;
    if (map) {
      const topStores = results.slice(0, 6);
      const pts: [number, number][] = [
        [centerLat, centerLng],
        ...topStores.map((s): [number, number] => [s.lat, s.lng]),
      ];
      map.fitBounds(L.latLngBounds(pts), { padding: [42, 42], maxZoom: 13 });
    }
  };

  const handleClearStores = () => {
    storeSearchAbortRef.current?.abort();
    setNearbyStores([]);
    setActiveStorePreset(null);
    setStoreSearchSummary('');
    setIsFindingStores(false);
    if (selectedPin?.kind === 'NEARBY_STORE') {
      setSelectedPin(null);
    }
  };

  // Search dropdown selection handler
  const handleSelectSearchResult = (res: PlaceSearchResult) => {
    setSearchDropdownOpen(false);
    setSearchPanelOpen(false);
    setSearchQuery(res.name);
    followMeRef.current = false;
    setFollowMe(false);

    if (res.source === 'CUSTOMER' && typeof res.refId === 'number') {
      setDroppedSearchPin(null);
      setSelectedPin({ kind: 'CUSTOMER', customerId: res.refId });
      mapInstanceRef.current?.setView([res.lat, res.lng], 13, { animate: true });
      return;
    }

    if (res.source === 'SUPPLY' && typeof res.refId === 'string') {
      setDroppedSearchPin(null);
      setShowSupplyLayer(true);
      setSelectedPin({ kind: 'SUPPLY', pinId: res.refId });
      mapInstanceRef.current?.setView([res.lat, res.lng], 13, { animate: true });
      return;
    }

    const pin: SearchedPin = {
      id: res.id,
      name: res.name,
      address: res.address,
      lat: res.lat,
      lng: res.lng,
      subtitle: res.subtitle,
    };
    setDroppedSearchPin(pin);
    setSelectedPin({ kind: 'SEARCH', pin });
    mapInstanceRef.current?.setView([pin.lat, pin.lng], 13, { animate: true });
  };

  // Handle Enter / Find button in "Find Nearest Store" bar
  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;
    await handleFindNearestStores(q, null);
    setSearchPanelOpen(false);
  };

  // Silent background mileage trigger when opening Google Maps (zero popups/toasts)
  const handleOpenGoogleMapsClick = (destKey: string, destName: string, lat: number, lng: number) => {
    const drive = activeDriveEstimate || estimateDriveFromBase(lat, lng);
    onSilentLogDispatchMileage({
      destKey,
      destName,
      roundTripMiles: drive.roundTripMiles,
    });
  };

  // Map navigation & thumb-friendly zoom actions
  const handleZoomIn = () => {
    mapInstanceRef.current?.zoomIn();
  };

  const handleZoomOut = () => {
    mapInstanceRef.current?.zoomOut();
  };

  const handleCenterHomeBase = () => {
    followMeRef.current = false;
    setFollowMe(false);
    setSearchPanelOpen(false);
    setToolsMenuOpen(false);
    mapInstanceRef.current?.setView([HOME_BASE.lat, HOME_BASE.lng], 12, { animate: true });
    setSelectedPin({ kind: 'HOME' });
  };

  const handleFitAllPins = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    followMeRef.current = false;
    setFollowMe(false);
    setSearchPanelOpen(false);
    setToolsMenuOpen(false);
    map.invalidateSize({ animate: false });
    const pts: [number, number][] = [[HOME_BASE.lat, HOME_BASE.lng]];
    if (userGps) {
      pts.push([userGps.lat, userGps.lng]);
    }
    visibleCustomerPins.forEach((c) => pts.push([c.lat, c.lng]));
    nearbyStoresWithLiveDist.forEach((s) => pts.push([s.lat, s.lng]));
    if (showSupplyLayer) {
      allSupplyPins.forEach((s) => pts.push([s.lat, s.lng]));
    }
    if (droppedSearchPin) {
      pts.push([droppedSearchPin.lat, droppedSearchPin.lng]);
    }
    if (pts.length <= 1) {
      map.setView(MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM, { animate: true });
      return;
    }
    map.fitBounds(L.latLngBounds(pts), {
      paddingTopLeft: [24, 118],
      paddingBottomRight: [68, 36],
      maxZoom: 13,
      animate: true,
    });
  };

  // Re-geocode a specific customer manually
  const handleReGeocodeCustomer = async (cust: Customer) => {
    if (!cust.address?.trim()) {
      onToast('Add a street address in the customer folder first');
      return;
    }
    onToast('Looking up exact street coordinates...');
    const geo = await geocodeAddressWithNominatim(cust.address);
    if (geo) {
      setResolvedCoords((prev) => ({
        ...prev,
        [cust.id]: { lat: geo.lat, lng: geo.lng, isApprox: false },
      }));
      onUpdateCustomer({ ...cust, lat: geo.lat, lng: geo.lng });
      mapInstanceRef.current?.setView([geo.lat, geo.lng], 13, { animate: true });
      onToast('✔ Pin snapped to exact street address');
    } else {
      onToast('Could not locate street address—check city/zip');
    }
  };

  // Save a new Custom Supply / Gas / Hardware / Storage Pin
  const handleCreateCustomPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newPinName.trim();
    const trimmedAddr = newPinAddress.trim();
    if (!trimmedName) {
      onToast('Enter a stop name first');
      return;
    }

    setSavingPin(true);
    let lat: number;
    let lng: number;

    if (useMapCenterCoords || !trimmedAddr) {
      const center = mapInstanceRef.current?.getCenter();
      lat = center ? center.lat : HOME_BASE.lat;
      lng = center ? center.lng : HOME_BASE.lng;
    } else {
      const geo = await geocodeAddressWithNominatim(trimmedAddr);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
      } else {
        const approx = resolveApproxWisconsinCoords(trimmedAddr, Date.now());
        lat = approx.lat;
        lng = approx.lng;
      }
    }

    const newPin: SupplyStopPin = {
      id: `custom-${Date.now()}`,
      name: trimmedName,
      category: newPinCategory,
      address: trimmedAddr || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      lat,
      lng,
      phone: newPinPhone.trim() || undefined,
      notes: newPinNotes.trim() || undefined,
      isPreset: false,
    };

    onSaveCustomPin(newPin);
    setShowSupplyLayer(true);
    setSelectedPin({ kind: 'SUPPLY', pinId: newPin.id });
    mapInstanceRef.current?.setView([lat, lng], 13, { animate: true });

    setNewPinName('');
    setNewPinCategory('GAS_STOP');
    setNewPinAddress('');
    setNewPinPhone('');
    setNewPinNotes('');
    setUseMapCenterCoords(false);
    setSavingPin(false);
    setAddPinModalOpen(false);
    onToast(`✔ Saved custom pin: ${newPin.name}`);
  };

  return (
    <div
      data-fullscreen-map="true"
      className="relative flex-1 w-full h-full min-h-0 overflow-hidden bg-[#0b0d12]"
      style={{ overscrollBehavior: 'none', touchAction: 'none' }}
    >
      {/* Full-Screen Interactive OpenStreetMap Canvas (touch-action: none locks pan/pinch-zoom to map) */}
      <div
        ref={mapContainerRef}
        data-map-canvas="true"
        className="absolute inset-0 w-full h-full z-0"
        style={{ touchAction: 'none' }}
      />

      {/* Compact Floating Top Bar: Collapsible Search Pill + Live Counter + Quick Filter Pills */}
      <div className="absolute top-2 left-2 right-2 z-[460] pointer-events-none flex flex-col gap-1.5">
        {/* Row 1: Collapsible Search Toggle + Live Customer Counter + Tools Menu */}
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            data-search-toggle-btn="true"
            aria-expanded={searchPanelOpen}
            onClick={() => {
              setToolsMenuOpen(false);
              setSearchPanelOpen((prev) => {
                const next = !prev;
                if (next) {
                  setTimeout(() => searchInputRef.current?.focus(), 40);
                } else {
                  setSearchDropdownOpen(false);
                }
                return next;
              });
            }}
            className={`h-9 px-3 rounded-full border backdrop-blur-md shadow-lg text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 shrink-0 ${
              searchPanelOpen
                ? 'bg-orange-500 text-slate-950 border-orange-300'
                : nearbyStores.length > 0
                ? 'bg-[#101218]/92 text-orange-300 border-orange-400/70 hover:border-orange-300'
                : 'bg-[#101218]/90 text-slate-100 border-slate-700/90 hover:border-[var(--accent)]'
            }`}
          >
            <span>{searchPanelOpen ? '✕' : '🔍'}</span>
            <span className="truncate max-w-[130px] sm:max-w-[200px]">
              {searchPanelOpen
                ? 'Close Search'
                : nearbyStores.length > 0
                ? `${nearbyStores.length} Stores Found`
                : 'Find Store / Client'}
            </span>
          </button>

          {/* Live Customer Counter Pill */}
          <div
            data-map-customer-counter="true"
            className="h-9 px-3 rounded-full bg-[#101218]/88 backdrop-blur-md border border-slate-700/80 shadow-lg flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                gpsStatus === 'ACTIVE' && userGps
                  ? 'bg-sky-400 shadow-[0_0_6px_#38bdf8]'
                  : gpsStatus === 'REQUESTING'
                  ? 'bg-sky-300 animate-pulse'
                  : 'bg-amber-400'
              }`}
              title={
                gpsStatus === 'ACTIVE' && userGps
                  ? 'Live GPS Active'
                  : gpsStatus === 'REQUESTING'
                  ? 'Acquiring Live GPS…'
                  : 'GPS Off — Home Base Reference'
              }
            />
            <span className="text-[10.5px] sm:text-[11px] font-extrabold text-slate-100 truncate tabular-nums">
              Showing {visibleCustomerPins.length} of {filterCounts.everyone} Customers
            </span>
            {isGeocodingCount > 0 && (
              <span className="text-[9.5px] font-bold text-amber-300 shrink-0 hidden sm:inline">
                • Locating {isGeocodingCount}…
              </span>
            )}
          </div>

          {/* Compact Map Tools & Layers Drawer Toggle */}
          <button
            type="button"
            data-map-tools-toggle="true"
            aria-label="Map Layers & Tools"
            aria-expanded={toolsMenuOpen}
            onClick={() => {
              setSearchPanelOpen(false);
              setSearchDropdownOpen(false);
              setToolsMenuOpen((prev) => !prev);
            }}
            className={`relative h-9 px-2.5 sm:px-3 rounded-full border backdrop-blur-md shadow-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer transition-all active:scale-95 shrink-0 ${
              toolsMenuOpen || planRouteMode || moneyView
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-white/60'
                : 'bg-[#101218]/90 text-slate-100 border-slate-700/90 hover:border-[var(--accent)]'
            }`}
          >
            <span>⚙️</span>
            <span className="hidden sm:inline">Tools</span>
            {(planRouteMode || moneyView || showSupplyLayer) && !toolsMenuOpen && (
              <span className="w-2 h-2 rounded-full bg-sky-400 border border-slate-950" />
            )}
          </button>
        </div>

        {/* Row 2: Quick Filter Toggle Pills (Everyone default + Active & Scheduled + Leads + Completed) */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto krueger-no-scrollbar pointer-events-auto pb-0.5"
          data-status-filters="true"
        >
          <button
            type="button"
            data-filter-pill="EVERYONE"
            onClick={() => setStatusFilter('EVERYONE')}
            className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-extrabold border whitespace-nowrap cursor-pointer shadow-md backdrop-blur-md transition-all active:scale-95 shrink-0 ${
              statusFilter === 'EVERYONE'
                ? 'bg-white text-slate-950 border-white'
                : 'bg-[#101218]/88 text-slate-200 border-slate-700/90 hover:border-slate-500'
            }`}
          >
            Everyone ({filterCounts.everyone})
          </button>

          <button
            type="button"
            data-filter-pill="ACTIVE_SCHEDULED"
            onClick={() =>
              setStatusFilter((prev) =>
                prev === 'ACTIVE_SCHEDULED' ? 'EVERYONE' : 'ACTIVE_SCHEDULED'
              )
            }
            className="px-2.5 py-1.5 rounded-full text-[10.5px] font-extrabold border whitespace-nowrap cursor-pointer shadow-md backdrop-blur-md flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
            style={{
              backgroundColor:
                statusFilter === 'ACTIVE_SCHEDULED' ? '#22c55e' : 'rgba(16, 18, 24, 0.88)',
              color: statusFilter === 'ACTIVE_SCHEDULED' ? '#052e16' : '#e2e8f0',
              borderColor:
                statusFilter === 'ACTIVE_SCHEDULED' ? '#4ade80' : 'rgba(51, 65, 85, 0.9)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full inline-block shrink-0"
              style={{
                backgroundColor: statusFilter === 'ACTIVE_SCHEDULED' ? '#052e16' : '#22c55e',
              }}
            />
            <span>Active &amp; Scheduled ({filterCounts.activeScheduled})</span>
          </button>

          <button
            type="button"
            data-filter-pill="LEADS"
            onClick={() => setStatusFilter((prev) => (prev === 'LEADS' ? 'EVERYONE' : 'LEADS'))}
            className="px-2.5 py-1.5 rounded-full text-[10.5px] font-extrabold border whitespace-nowrap cursor-pointer shadow-md backdrop-blur-md flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
            style={{
              backgroundColor: statusFilter === 'LEADS' ? '#facc15' : 'rgba(16, 18, 24, 0.88)',
              color: statusFilter === 'LEADS' ? '#1c1917' : '#e2e8f0',
              borderColor: statusFilter === 'LEADS' ? '#fde047' : 'rgba(51, 65, 85, 0.9)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full inline-block shrink-0"
              style={{ backgroundColor: statusFilter === 'LEADS' ? '#1c1917' : '#facc15' }}
            />
            <span>Leads ({filterCounts.leads})</span>
          </button>

          <button
            type="button"
            data-filter-pill="COMPLETED"
            onClick={() =>
              setStatusFilter((prev) => (prev === 'COMPLETED' ? 'EVERYONE' : 'COMPLETED'))
            }
            className="px-2.5 py-1.5 rounded-full text-[10.5px] font-extrabold border whitespace-nowrap cursor-pointer shadow-md backdrop-blur-md flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
            style={{
              backgroundColor: statusFilter === 'COMPLETED' ? '#818cf8' : 'rgba(16, 18, 24, 0.88)',
              color: statusFilter === 'COMPLETED' ? '#0f172a' : '#e2e8f0',
              borderColor: statusFilter === 'COMPLETED' ? '#a5b4fc' : 'rgba(51, 65, 85, 0.9)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full inline-block shrink-0"
              style={{ backgroundColor: statusFilter === 'COMPLETED' ? '#0f172a' : '#818cf8' }}
            />
            <span>Completed ({filterCounts.completed})</span>
          </button>
        </div>

        {/* Collapsible Store & Client Search Panel (expands on tap, stays tucked away while panning) */}
        {searchPanelOpen && (
          <div
            ref={searchBoxRef}
            data-store-finder="true"
            className="pointer-events-auto bg-[#101218]/96 backdrop-blur-md border border-orange-500/45 rounded-2xl p-2.5 shadow-2xl space-y-2 max-w-xl"
          >
            <div className="relative">
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
                <div className="relative flex-1 flex items-center">
                  <span className="pointer-events-none absolute left-3 text-sm text-orange-400">
                    🏪
                  </span>
                  <input
                    ref={searchInputRef}
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    value={searchQuery}
                    onFocus={() => setSearchDropdownOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSearchDropdownOpen(true);
                    }}
                    placeholder="Find nearest store (Sherwin-Williams, Menards) or client…"
                    aria-label="Find nearest store"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-orange-400 text-slate-100 rounded-xl pl-9 pr-8 py-2 text-xs font-semibold outline-none shadow-inner"
                  />
                  {searchQuery.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setNominatimResults([]);
                        setSearchDropdownOpen(false);
                      }}
                      aria-label="Clear search"
                      className="absolute right-2 px-1.5 py-0.5 rounded-md text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={isFindingStores || searchQuery.trim().length < 2}
                  className="px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-slate-950 text-xs font-black whitespace-nowrap shadow cursor-pointer transition-all active:scale-95"
                >
                  {isFindingStores ? 'Finding…' : 'Find'}
                </button>
              </form>

              {/* Instant Search Dropdown for Clients / Addresses */}
              {searchDropdownOpen && searchQuery.trim().length >= 2 && (
                <div
                  data-search-dropdown="true"
                  className="absolute left-0 right-0 top-full mt-1.5 z-[600] bg-[#101218] border border-sky-500/40 rounded-xl shadow-2xl overflow-hidden divide-y divide-slate-800/80 max-h-60 overflow-y-auto"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      await handleFindNearestStores(searchQuery, null);
                      setSearchPanelOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left bg-orange-500/10 hover:bg-orange-500/20 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="text-[11px] font-extrabold text-orange-300 truncate">
                      🏪 Find nearest &ldquo;{searchQuery.trim()}&rdquo; within 25 mi of{' '}
                      {userGps ? 'my GPS' : 'Home Base'}
                    </span>
                    <span className="text-[10px] font-black text-orange-400 shrink-0">Go →</span>
                  </button>
                  {combinedSearchResults.length > 0 ? (
                    combinedSearchResults.map((res) => {
                      const est = userGps
                        ? estimateDriveBetween(userGps.lat, userGps.lng, res.lat, res.lng)
                        : estimateDriveFromBase(res.lat, res.lng);
                      const badgeIcon =
                        res.source === 'CUSTOMER' ? '📍' : res.source === 'SUPPLY' ? '🎨' : '🔎';
                      return (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() => handleSelectSearchResult(res)}
                          className="w-full px-3 py-2 text-left hover:bg-slate-800/90 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="text-sm mt-0.5 shrink-0">{badgeIcon}</span>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-white truncate">
                                {res.name}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {res.address}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[10.5px] font-extrabold text-sky-300">
                              {est.oneWayMiles.toFixed(1)} mi
                            </div>
                            <div className="text-[9px] text-slate-400">~{est.etaMinutes} min</div>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    isSearching && (
                      <div className="px-3 py-2 text-[11px] text-slate-400">
                        Searching local matches…
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {/* One-Tap Nearest Store Preset Chips + Clear Stores */}
            <div
              className="flex items-center gap-1.5 overflow-x-auto krueger-no-scrollbar pb-0.5"
              data-store-chips="true"
            >
              {NEAREST_STORE_PRESETS.map((preset) => {
                const active = activeStorePreset === preset.id && nearbyStores.length > 0;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isFindingStores}
                    onClick={async () => {
                      setSearchQuery(preset.query);
                      await handleFindNearestStores(preset.query, preset.id);
                      setSearchPanelOpen(false);
                    }}
                    className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-extrabold border whitespace-nowrap cursor-pointer transition-all active:scale-95 flex items-center gap-1 shrink-0 ${
                      active
                        ? 'bg-orange-500 text-slate-950 border-orange-400 shadow'
                        : 'bg-slate-950 text-slate-100 border-orange-500/35 hover:border-orange-400'
                    }`}
                  >
                    <span>{preset.icon}</span>
                    <span>{preset.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={handleClearStores}
                disabled={nearbyStores.length === 0 && !storeSearchSummary && !isFindingStores}
                className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-extrabold border whitespace-nowrap transition-all shrink-0 ${
                  nearbyStores.length > 0 || storeSearchSummary
                    ? 'bg-rose-500/15 border-rose-500/50 text-rose-300 hover:bg-rose-500/25 cursor-pointer active:scale-95'
                    : 'bg-slate-950 border-slate-800 text-slate-500 opacity-50 cursor-not-allowed'
                }`}
              >
                ✕ Clear Stores
              </button>
            </div>
          </div>
        )}

        {/* Compact Map Tools Popover Drawer */}
        {toolsMenuOpen && (
          <div
            data-map-tools-panel="true"
            className="pointer-events-auto bg-[#101218]/96 backdrop-blur-md border border-slate-700 rounded-2xl p-2.5 shadow-2xl space-y-2 max-w-md self-end w-full sm:w-auto"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Status vs Money View */}
              <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-0.5">
                <button
                  type="button"
                  onClick={() => setMoneyView(false)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-extrabold transition-all cursor-pointer ${
                    !moneyView
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  📍 Status Pins
                </button>
                <button
                  type="button"
                  onClick={() => setMoneyView(true)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-extrabold transition-all cursor-pointer ${
                    moneyView
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  💵 Money View
                </button>
              </div>

              {/* Dark / Street OSM */}
              <button
                type="button"
                onClick={() => setMapStyle((prev) => (prev === 'dark' ? 'street' : 'dark'))}
                className="px-2.5 py-1.5 rounded-xl text-[10.5px] font-extrabold bg-slate-950 border border-slate-700 text-slate-100 hover:border-[var(--accent)] cursor-pointer"
              >
                {mapStyle === 'dark' ? '🌙 Dark OSM' : '☀️ Street OSM'}
              </button>

              {/* Plan Day Route */}
              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  setPlanRouteMode((prev) => {
                    const next = !prev;
                    if (next) {
                      setSelectedPin(null);
                      if (userGps) {
                        setRouteStartMode('GPS');
                      }
                    }
                    return next;
                  });
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-extrabold border transition-all cursor-pointer flex items-center gap-1 active:scale-95 ${
                  planRouteMode
                    ? 'bg-sky-500 text-slate-950 border-sky-400 shadow'
                    : 'bg-slate-950 border-sky-500/45 text-sky-300 hover:border-sky-400'
                }`}
              >
                <span>🛣️</span>
                <span>
                  Plan Route{plannedStops.length > 0 ? ` (${plannedStops.length})` : ''}
                </span>
              </button>

              {/* Saved Supply Pins Layer */}
              <button
                type="button"
                onClick={() => setShowSupplyLayer((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-extrabold border transition-all cursor-pointer flex items-center gap-1 ${
                  showSupplyLayer
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'bg-slate-950 border-slate-700 text-slate-300'
                }`}
              >
                <span>🎨</span>
                <span>Saved Stops ({allSupplyPins.length})</span>
              </button>

              {/* + Add Custom Pin */}
              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  setAddPinModalOpen(true);
                }}
                className="px-2.5 py-1.5 rounded-xl text-[10.5px] font-extrabold bg-[var(--accent-secondary)] text-white shadow hover:opacity-95 active:scale-95 transition-all cursor-pointer"
              >
                + Add Custom Pin
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-[9.5px] font-bold text-slate-400 pt-0.5 border-t border-slate-800/90">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#22c55e] inline-block" /> Active/Scheduled
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#facc15] inline-block" /> Pending/Lead
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#818cf8] inline-block" /> Completed
              </span>
              <span>🏠 2119 Barton Ave</span>
            </div>
          </div>
        )}

        {/* Compact Active Store Result Pill (when search bar is collapsed) */}
        {!searchPanelOpen && (isFindingStores || storeSearchSummary) && (
          <div className="pointer-events-auto self-start max-w-full bg-[#101218]/92 backdrop-blur-md border border-orange-500/50 rounded-full px-3 py-1 shadow-lg flex items-center gap-2 text-[10px] font-bold text-orange-300">
            <span className="truncate">
              {isFindingStores
                ? `🔎 Finding stores within ${STORE_SEARCH_RADIUS_MILES} mi of ${
                    userGps ? 'your GPS' : 'Home Base'
                  }…`
                : `🟠 ${storeSearchSummary}`}
            </span>
            {!isFindingStores && (
              <button
                type="button"
                onClick={handleClearStores}
                className="text-rose-300 hover:text-white font-black shrink-0 cursor-pointer"
                aria-label="Clear store pins"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {/* Compact Money View Rollup Strip (when Money View is toggled on) */}
        {moneyView && !searchPanelOpen && !toolsMenuOpen && (
          <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto krueger-no-scrollbar">
            <div className="bg-[#101218]/90 backdrop-blur-md border border-slate-700 rounded-full px-2.5 py-1 text-[10px] font-extrabold text-slate-200 whitespace-nowrap">
              Quoted: ${moneyRollup.totalQuoted.toLocaleString()}
            </div>
            <div className="bg-[#101218]/90 backdrop-blur-md border border-amber-500/45 rounded-full px-2.5 py-1 text-[10px] font-extrabold text-amber-300 whitespace-nowrap">
              Deposits: ${moneyRollup.totalDepositsOwed.toLocaleString()}
            </div>
            <div className="bg-[#101218]/90 backdrop-blur-md border border-rose-500/45 rounded-full px-2.5 py-1 text-[10px] font-extrabold text-rose-300 whitespace-nowrap">
              Balances: ${moneyRollup.totalBalancesOwed.toLocaleString()}
            </div>
          </div>
        )}

        {/* Compact GPS-Off Notice Pill with One-Tap Enable GPS Retry */}
        {(gpsStatus === 'DENIED' || gpsStatus === 'UNAVAILABLE') &&
          !gpsBannerDismissed &&
          !searchPanelOpen &&
          !toolsMenuOpen && (
            <div
              data-gps-off-banner="true"
              className="pointer-events-auto self-start bg-[#1b1509]/92 backdrop-blur-md border border-amber-400/60 rounded-full pl-3 pr-1.5 py-1 flex items-center gap-2 shadow-lg max-w-full"
            >
              <span className="text-[10px] font-extrabold text-amber-200 truncate">
                ⚠️ GPS Off — Using Home Base
              </span>
              <button
                type="button"
                data-enable-gps-btn="true"
                onClick={() => startLiveGpsTracking({ forceCenter: true, showToast: true })}
                className="px-2.5 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-black whitespace-nowrap cursor-pointer active:scale-95 shrink-0"
              >
                📍 Enable GPS
              </button>
              <button
                type="button"
                onClick={() => setGpsBannerDismissed(true)}
                aria-label="Dismiss GPS notice"
                className="px-1.5 py-0.5 text-amber-200/75 hover:text-amber-100 text-[10px] font-bold cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
          )}

        {/* Plan Route Mode Instruction Pill */}
        {planRouteMode && (
          <div className="pointer-events-none self-start bg-slate-950/92 border border-sky-400/60 text-sky-200 px-3 py-1 rounded-full text-[10px] font-extrabold shadow-lg whitespace-nowrap">
            🛣️ Tap jobs or stores in order ({plannedStops.length} selected)
          </div>
        )}
      </div>

      {/* Large Thumb-Friendly Right-Side Map Controls (+, -, Fit All Pins, Home Base, Locate Me) */}
      <div
        data-map-right-controls="true"
        className="absolute right-2.5 bottom-6 z-[455] flex flex-col items-end gap-2 pointer-events-auto"
      >
        {/* Zoom In (+) */}
        <button
          type="button"
          data-map-zoom-in="true"
          onClick={handleZoomIn}
          aria-label="Zoom In"
          title="Zoom In"
          className="w-11 h-11 rounded-2xl bg-[#101218]/92 hover:bg-slate-900 backdrop-blur-md border border-slate-700/90 hover:border-[var(--accent)] text-white text-xl font-black flex items-center justify-center shadow-2xl cursor-pointer transition-all active:scale-95"
        >
          +
        </button>

        {/* Zoom Out (-) */}
        <button
          type="button"
          data-map-zoom-out="true"
          onClick={handleZoomOut}
          aria-label="Zoom Out"
          title="Zoom Out"
          className="w-11 h-11 rounded-2xl bg-[#101218]/92 hover:bg-slate-900 backdrop-blur-md border border-slate-700/90 hover:border-[var(--accent)] text-white text-xl font-black flex items-center justify-center shadow-2xl cursor-pointer transition-all active:scale-95"
        >
          −
        </button>

        {/* Fit All Pins (Bird's-Eye Overview) */}
        <button
          type="button"
          data-map-fit-all="true"
          onClick={handleFitAllPins}
          aria-label="Fit All Pins"
          title="Fit All Customer Pins"
          className="h-11 px-3 rounded-2xl bg-[#101218]/92 hover:bg-slate-900 backdrop-blur-md border border-slate-700/90 hover:border-[var(--accent)] text-[var(--accent)] text-[11px] font-black flex items-center justify-center gap-1 shadow-2xl cursor-pointer transition-all active:scale-95"
        >
          <span className="text-sm leading-none">⤢</span>
          <span className="hidden sm:inline">Fit All</span>
        </button>

        {/* Home Base Shortcut */}
        <button
          type="button"
          data-map-home-btn="true"
          onClick={handleCenterHomeBase}
          aria-label="Center on Home Base"
          title={`Home Base (${HOME_BASE.address})`}
          className="w-11 h-11 rounded-2xl bg-[#101218]/92 hover:bg-slate-900 backdrop-blur-md border border-amber-500/50 hover:border-amber-400 text-amber-300 text-base flex items-center justify-center shadow-2xl cursor-pointer transition-all active:scale-95"
        >
          🏠
        </button>

        {/* Locate Me / Follow Me Live GPS Toggle */}
        <button
          type="button"
          data-locate-me-btn="true"
          data-follow-me={followMe && gpsStatus === 'ACTIVE' ? 'true' : 'false'}
          onClick={handleToggleFollowMe}
          disabled={isLocatingGps && gpsStatus === 'REQUESTING'}
          title={
            gpsStatus === 'ACTIVE' && followMe
              ? 'Follow Me Active (tap to unlock map pan)'
              : 'Center on My Live GPS & Follow Me'
          }
          aria-label={gpsStatus === 'ACTIVE' && followMe ? 'Follow Me' : 'Locate Me'}
          className={`h-11 px-3 rounded-2xl border backdrop-blur-md text-[11px] font-black shadow-2xl cursor-pointer transition-all active:scale-95 flex items-center gap-1.5 ${
            gpsStatus === 'ACTIVE' && followMe
              ? 'bg-sky-500 text-slate-950 border-white shadow-sky-500/50'
              : gpsStatus === 'ACTIVE'
              ? 'bg-[#101218]/92 text-sky-300 border-sky-400 hover:bg-slate-900'
              : 'bg-[#101218]/92 text-amber-300 border-amber-400/70 hover:bg-slate-900'
          }`}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`w-4 h-4 ${isLocatingGps ? 'animate-spin' : ''}`}
          >
            <circle cx="12" cy="12" r="4" />
            <line x1="12" y1="2" x2="12" y2="6" />
            <line x1="12" y1="18" x2="12" y2="22" />
            <line x1="2" y1="12" x2="6" y2="12" />
            <line x1="18" y1="12" x2="22" y2="12" />
          </svg>
          <span className="hidden sm:inline">
            {isLocatingGps && !userGps
              ? 'Locating…'
              : gpsStatus === 'ACTIVE' && followMe
              ? 'Follow Me'
              : 'Locate Me'}
          </span>
        </button>
      </div>

      {/* Floating Bottom Sheet: Multi-Stop "Plan Day Route" Card */}
      {planRouteMode && (
        <div
          data-plan-route-card="true"
          className="absolute bottom-2 left-2 right-16 sm:right-auto sm:w-[420px] max-h-[54%] overflow-y-auto z-[500] bg-[#101218]/96 backdrop-blur-md border border-sky-500/50 rounded-2xl p-3.5 shadow-2xl space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-black uppercase tracking-wide text-sky-300 flex items-center gap-1.5">
                <span>🛣️</span>
                <span>Plan Day Route</span>
              </h3>
              <p className="text-[10px] text-slate-400 truncate">
                {activeRouteOrigin.isGps
                  ? 'Starts from My Current GPS Location'
                  : `Starts & ends at ${HOME_BASE.address}`}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {plannedStops.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPlannedStops([])}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-300 hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setPlanRouteMode(false)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-300 hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>

          {/* Start Origin Switcher: My Current GPS (Default) vs 2119 Barton Ave Home Base */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-bold uppercase text-slate-400">Start from:</span>
            <button
              type="button"
              onClick={() => {
                if (userGps) {
                  setRouteStartMode('GPS');
                } else {
                  startLiveGpsTracking({
                    forceCenter: false,
                    enableFollow: false,
                    switchRouteStartToGps: true,
                    showToast: true,
                  });
                }
              }}
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border cursor-pointer transition-all ${
                activeRouteOrigin.isGps
                  ? 'bg-sky-500 text-slate-950 border-sky-400 shadow'
                  : 'bg-slate-900 text-sky-300 border-sky-500/40 hover:border-sky-400'
              }`}
            >
              📍 My GPS {userGps ? '' : '(Enable)'}
            </button>
            <button
              type="button"
              onClick={() => setRouteStartMode('HOME')}
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border cursor-pointer transition-all ${
                !activeRouteOrigin.isGps
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                  : 'bg-slate-900 text-amber-300 border-amber-500/40 hover:border-amber-400'
              }`}
            >
              🏠 2119 Barton Ave
            </button>
          </div>

          {plannedStops.length === 0 ? (
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2.5 text-[11px] text-slate-300">
              Tap customer job pins or orange store pins on the map in visit order. Total mileage and drive time calculate automatically via OSRM.
            </div>
          ) : (
            <>
              {/* Ordered Stops Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-extrabold border ${
                    activeRouteOrigin.isGps
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                      : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                  }`}
                >
                  {activeRouteOrigin.isGps ? '📍 My GPS' : '🏠 Base'}
                </span>
                {plannedStops.map((stop, idx) => (
                  <span
                    key={stop.id}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-[10.5px] font-bold text-white ${
                      stop.kind === 'SUPPLY'
                        ? 'bg-orange-500/20 border-orange-400/55'
                        : 'bg-sky-500/15 border-sky-400/50'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-sky-400 text-slate-950 text-[9.5px] font-black inline-flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="truncate max-w-[130px]">
                      {stop.kind === 'SUPPLY' ? '🏪 ' : ''}
                      {stop.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPlannedStops((prev) => prev.filter((s) => s.id !== stop.id))
                      }
                      aria-label={`Remove ${stop.name} from route`}
                      className="text-slate-300 hover:text-white text-[10px] font-black cursor-pointer"
                    >
                      ✕
                    </button>
                  </span>
                ))}
                {routeReturnToOrigin && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300">
                    ↩ Base
                  </span>
                )}
              </div>

              {/* OSRM Total Mileage & Drive Time Summary */}
              {routeEstimate && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2">
                    <div className="text-[9px] uppercase font-bold text-slate-400">
                      {routeReturnToOrigin ? 'Est. Round-Trip Miles' : 'Est. Total Route Miles'}
                    </div>
                    <div className="text-sm font-black text-sky-300 tabular-nums">
                      {(routeReturnToOrigin
                        ? routeEstimate.roundTripMiles
                        : routeEstimate.oneWayMiles
                      ).toFixed(1)}{' '}
                      mi
                    </div>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2">
                    <div className="text-[9px] uppercase font-bold text-slate-400">
                      Est. Drive Time {isRouting ? '(routing…)' : routeEstimate.isRoadGeometry ? '(OSRM)' : ''}
                    </div>
                    <div className="text-sm font-black text-emerald-300 tabular-nums">
                      ~{routeEstimate.estDriveMinutes} min
                    </div>
                  </div>
                </div>
              )}

              {/* Primary Multi-Stop Google Maps Launch CTA */}
              <a
                href={buildGoogleMapsMultiStopUrl(
                  plannedStops,
                  routeReturnToOrigin,
                  activeRouteOrigin
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  const milesToLog = routeEstimate
                    ? routeReturnToOrigin
                      ? routeEstimate.roundTripMiles
                      : routeEstimate.oneWayMiles
                    : 0;
                  if (milesToLog > 0) {
                    const stopNames = plannedStops.map((s) => s.name).join(' → ');
                    onSilentLogDispatchMileage({
                      destKey: `route:${plannedStops.map((s) => s.id).join('-')}`,
                      destName: `Day Route (${plannedStops.length} stops: ${stopNames})`,
                      roundTripMiles: milesToLog,
                    });
                  }
                }}
                className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:opacity-95 text-white text-xs font-black uppercase tracking-wide text-center shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1.5"
              >
                <span>🧭</span>
                <span>Open Multi-Stop Route in Maps</span>
              </a>
            </>
          )}
        </div>
      )}

      {/* Floating Bottom Action Sheet (rendered over bottom edge of map when a pin is tapped) */}
      {!planRouteMode && selectedPin && (
        <div
          data-selected-pin-card="true"
          className="absolute bottom-2 left-2 right-16 sm:right-auto sm:w-[420px] max-h-[56%] overflow-y-auto z-[500] bg-[#101218]/96 backdrop-blur-md border border-[var(--border)] rounded-2xl p-3.5 shadow-2xl"
        >
          {/* CUSTOMER PIN CARD */}
          {selectedCustomerItem && (() => {
            const {
              customer,
              primaryJob,
              mapStatus,
              isActiveInProgress,
              isExteriorJob,
              financials,
              scopeSummary,
              schedDate,
              lat,
              lng,
              isApprox,
            } = selectedCustomerItem;
            const meta = JOB_MAP_STATUS_META[mapStatus];
            const telHref = sanitizeTelHref(customer.phone);
            const smsHref = sanitizeSmsHref(customer.phone);
            const activeWeather = pinWeather || exteriorWeatherByCustId[customer.id] || null;
            const drive = activeDriveEstimate || estimateDriveFromBase(lat, lng);
            const projectTitle = primaryJob?.title?.trim() || scopeSummary;

            return (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-black text-white truncate">
                        {customer.name}
                      </h3>
                      <span
                        className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: meta.bgTint,
                          color: meta.textColor,
                          border: `1px solid ${meta.color}`,
                        }}
                      >
                        {meta.label}
                      </span>
                      {isExteriorJob && (
                        <span
                          className="inline-flex items-center gap-1 text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-900 text-slate-200 border border-slate-700"
                          title={
                            activeWeather
                              ? `Exterior Weather: ${activeWeather.paintBadge}`
                              : 'Exterior / Deck job'
                          }
                        >
                          {activeWeather && (
                            <span
                              className="w-2 h-2 rounded-full inline-block shrink-0"
                              style={{
                                backgroundColor: getWeatherDotColor(activeWeather.paintTone),
                                boxShadow: `0 0 6px ${getWeatherDotColor(activeWeather.paintTone)}`,
                              }}
                            />
                          )}
                          <span>Exterior / Deck</span>
                        </span>
                      )}
                      {isActiveInProgress && (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/50">
                          In Progress
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-300 truncate mt-0.5">
                      📍 {customer.address || 'No street address entered'}
                      {isApprox && customer.address?.trim() && (
                        <button
                          type="button"
                          onClick={() => handleReGeocodeCustomer(customer)}
                          className="ml-1.5 text-amber-400 underline font-bold cursor-pointer"
                        >
                          (~approx · retry pin)
                        </button>
                      )}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {userGps && (() => {
                        const gpsDrive =
                          activeGpsDriveEstimate ||
                          estimateDriveBetween(userGps.lat, userGps.lng, lat, lng);
                        return (
                          <span
                            data-gps-distance-badge="true"
                            className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 rounded-lg px-2 py-0.5"
                          >
                            <span>📍</span>
                            <span>
                              {gpsDrive.oneWayMiles.toFixed(1)} mi • ~{gpsDrive.etaMinutes} min from Me
                            </span>
                          </span>
                        );
                      })()}
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2 py-0.5">
                        <span>🏠</span>
                        <span>
                          {drive.oneWayMiles.toFixed(1)} mi • ~{drive.etaMinutes} min from 2119 Barton Ave
                        </span>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPin(null)}
                    className="text-xs font-bold text-slate-400 hover:text-white px-1.5 py-0.5 cursor-pointer"
                    aria-label="Close pin card"
                  >
                    ✕
                  </button>
                </div>

                {/* Project Title & Scheduled Date */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-2 text-[11px] text-slate-200 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
                      Project &amp; Schedule
                    </span>
                    <span className="text-[9.5px] font-bold text-sky-300">
                      {schedDate ? `📅 ${formatScheduledDate(schedDate)}` : 'Not scheduled'}
                    </span>
                  </div>
                  <p className="font-bold text-white leading-snug line-clamp-1">{projectTitle}</p>
                </div>

                {/* Estimate / Bill Total + Live Open-Meteo Weather Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[9px] uppercase font-bold text-slate-400">
                        Estimate / Bill Total
                      </div>
                      <div className="text-xs font-black text-white">
                        {financials.grossTotal > 0
                          ? `$${financials.grossTotal.toLocaleString()}`
                          : 'Unquoted'}
                      </div>
                    </div>
                    <span
                      className={`text-[9.5px] font-extrabold px-2 py-0.5 rounded-lg text-right ${
                        financials.moneyState === 'PAID'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : financials.moneyState === 'DEPOSIT_OWED'
                          ? 'bg-amber-500/20 text-amber-300'
                          : financials.moneyState === 'BALANCE_OWED'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {financials.moneyDetailLabel}
                    </span>
                  </div>

                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[9px] uppercase font-bold text-slate-400">
                        Live Jobsite Weather
                      </span>
                      {activeWeather && (
                        <span
                          className={`inline-flex items-center gap-1 text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                            activeWeather.paintTone === 'ok'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : activeWeather.paintTone === 'warn'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full inline-block shrink-0"
                            style={{ backgroundColor: getWeatherDotColor(activeWeather.paintTone) }}
                          />
                          <span>{activeWeather.paintBadge}</span>
                        </span>
                      )}
                    </div>
                    {loadingWeather && !activeWeather ? (
                      <div className="text-[10.5px] text-slate-400 mt-0.5">
                        Fetching Open-Meteo…
                      </div>
                    ) : activeWeather ? (
                      <div className="text-[11px] font-bold text-slate-100 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span>🌡️ {activeWeather.tempF}°F</span>
                        <span>💨 {activeWeather.windMph} mph</span>
                        <span>🌧️ {activeWeather.rainChancePct}% rain</span>
                      </div>
                    ) : (
                      <div className="text-[10.5px] text-slate-400 mt-0.5">
                        Weather unavailable offline
                      </div>
                    )}
                  </div>
                </div>

                {/* 3 Quick Action Buttons: Navigate | Call / Text | Open Folder */}
                <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                  <a
                    href={buildSingleStopMapsUrl(customer.address, lat, lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      handleOpenGoogleMapsClick(
                        `cust-${customer.id}`,
                        customer.name,
                        lat,
                        lng
                      )
                    }
                    className="py-2.5 px-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:opacity-95 text-white text-[11px] font-black text-center shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1"
                  >
                    <span>🧭</span>
                    <span>Navigate</span>
                  </a>

                  <button
                    type="button"
                    disabled={!telHref}
                    onClick={() => setCallTextMenuOpen((prev) => !prev)}
                    className={`py-2.5 px-2 rounded-xl border text-[11px] font-extrabold transition-all active:scale-95 flex items-center justify-center gap-1 ${
                      telHref
                        ? callTextMenuOpen
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 cursor-pointer'
                          : 'bg-slate-800 border-slate-700 text-emerald-300 hover:border-emerald-400 cursor-pointer'
                        : 'bg-slate-900 border-slate-800 text-slate-500 opacity-60 cursor-not-allowed'
                    }`}
                    title={telHref ? `Call or text ${customer.phone}` : 'No phone number saved'}
                  >
                    <span>📞</span>
                    <span>Call / Text</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenFolder(customer.id)}
                    className="py-2.5 px-2 rounded-xl bg-[var(--accent)] text-white text-[11px] font-extrabold shadow hover:opacity-95 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1"
                  >
                    <span>📁</span>
                    <span>Open Folder</span>
                  </button>
                </div>

                {/* Expandable 1-Tap Native Call & Text Actions */}
                {callTextMenuOpen && telHref && (
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-900/90 border border-emerald-500/35 rounded-xl p-2">
                    <a
                      href={telHref}
                      className="py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-extrabold text-center flex items-center justify-center gap-1.5"
                    >
                      <span>📞</span>
                      <span>Call {customer.phone}</span>
                    </a>
                    <a
                      href={smsHref}
                      className="py-2 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-extrabold text-center flex items-center justify-center gap-1.5"
                    >
                      <span>💬</span>
                      <span>Text Message</span>
                    </a>
                  </div>
                )}
              </div>
            );
          })()}

          {/* NEAREST STORE FINDER (ORANGE PIN) CARD */}
          {selectedNearbyStore && (() => {
            const driveBase =
              activeDriveEstimate ||
              estimateDriveFromBase(selectedNearbyStore.lat, selectedNearbyStore.lng);
            const gpsDrive = userGps
              ? activeGpsDriveEstimate ||
                estimateDriveBetween(
                  userGps.lat,
                  userGps.lng,
                  selectedNearbyStore.lat,
                  selectedNearbyStore.lng
                )
              : null;
            const telHref = sanitizeTelHref(selectedNearbyStore.phone);
            const stopId = `store-${selectedNearbyStore.id}`;
            const alreadyInRoute = plannedStopIndexById.has(stopId);

            return (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-base">🏪</span>
                      <h3 className="text-sm font-black text-white truncate">
                        {selectedNearbyStore.name}
                      </h3>
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-400/60">
                        {selectedNearbyStore.categoryLabel}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-300 mt-0.5">
                      📍 {selectedNearbyStore.address}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {gpsDrive && (
                        <span
                          data-gps-distance-badge="true"
                          className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 rounded-lg px-2 py-0.5"
                        >
                          <span>📍</span>
                          <span>
                            {gpsDrive.oneWayMiles.toFixed(1)} mi • ~{gpsDrive.etaMinutes} min from Me
                          </span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2 py-0.5">
                        <span>🏠</span>
                        <span>
                          {driveBase.oneWayMiles.toFixed(1)} mi • ~{driveBase.etaMinutes} min from 2119 Barton Ave
                        </span>
                      </span>
                    </div>
                    {selectedNearbyStore.phone && (
                      <p className="text-[10.5px] text-emerald-300 font-bold mt-1">
                        📞 {selectedNearbyStore.phone}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPin(null)}
                    className="text-xs font-bold text-slate-400 hover:text-white px-1.5 py-0.5 cursor-pointer"
                    aria-label="Close store card"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <a
                    href={buildSingleStopMapsUrl(
                      selectedNearbyStore.address,
                      selectedNearbyStore.lat,
                      selectedNearbyStore.lng
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      handleOpenGoogleMapsClick(
                        stopId,
                        selectedNearbyStore.name,
                        selectedNearbyStore.lat,
                        selectedNearbyStore.lng
                      )
                    }
                    className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:opacity-95 text-white text-xs font-black text-center shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <span>🧭</span>
                    <span>Navigate</span>
                  </a>

                  <button
                    type="button"
                    onClick={() =>
                      addStopAndOpenPlanner({
                        id: stopId,
                        kind: 'SUPPLY',
                        refId: selectedNearbyStore.id,
                        name: selectedNearbyStore.name,
                        address: selectedNearbyStore.address,
                        lat: selectedNearbyStore.lat,
                        lng: selectedNearbyStore.lng,
                        subtitle: selectedNearbyStore.categoryLabel,
                      })
                    }
                    className={`py-2.5 px-3 rounded-xl border text-xs font-black transition-all active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 ${
                      alreadyInRoute
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-orange-500/20 border-orange-400 text-orange-200 hover:bg-orange-500/30'
                    }`}
                  >
                    <span>🛣️</span>
                    <span>{alreadyInRoute ? 'In Route ✓' : 'Add to Route'}</span>
                  </button>
                </div>

                {telHref && (
                  <a
                    href={telHref}
                    className="w-full py-2 px-3 rounded-xl bg-emerald-600/25 border border-emerald-500/40 hover:bg-emerald-600/35 text-emerald-200 text-xs font-extrabold text-center flex items-center justify-center gap-1.5"
                  >
                    <span>📞</span>
                    <span>Call {selectedNearbyStore.phone}</span>
                  </a>
                )}
              </div>
            );
          })()}

          {/* SUPPLY / HARDWARE STOP PIN CARD */}
          {selectedSupplyPin && (() => {
            const cat = SUPPLY_CATEGORY_META[selectedSupplyPin.category];
            const telHref = sanitizeTelHref(selectedSupplyPin.phone);
            const drive =
              activeDriveEstimate ||
              estimateDriveFromBase(selectedSupplyPin.lat, selectedSupplyPin.lng);
            const gpsDrive = userGps
              ? activeGpsDriveEstimate ||
                estimateDriveBetween(
                  userGps.lat,
                  userGps.lng,
                  selectedSupplyPin.lat,
                  selectedSupplyPin.lng
                )
              : null;
            const stopId = `supply-${selectedSupplyPin.id}`;
            const alreadyInRoute = plannedStopIndexById.has(stopId);

            return (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-base">{cat.icon}</span>
                      <h3 className="text-sm font-black text-white truncate">
                        {selectedSupplyPin.name}
                      </h3>
                      <span
                        className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: cat.bg,
                          color: cat.color,
                          border: `1px solid ${cat.color}`,
                        }}
                      >
                        {cat.label}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-300 mt-0.5">
                      📍 {selectedSupplyPin.address}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {gpsDrive && (
                        <span
                          data-gps-distance-badge="true"
                          className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 rounded-lg px-2 py-0.5"
                        >
                          <span>📍</span>
                          <span>
                            {gpsDrive.oneWayMiles.toFixed(1)} mi • ~{gpsDrive.etaMinutes} min from Me
                          </span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2 py-0.5">
                        <span>🏠</span>
                        <span>
                          {drive.oneWayMiles.toFixed(1)} mi • ~{drive.etaMinutes} min from 2119 Barton Ave
                        </span>
                      </span>
                    </div>
                    {selectedSupplyPin.phone && (
                      <p className="text-[10.5px] text-emerald-300 font-bold mt-1">
                        📞 {selectedSupplyPin.phone}
                      </p>
                    )}
                    {selectedSupplyPin.notes && (
                      <p className="text-[10px] text-slate-400 mt-0.5 italic">
                        {selectedSupplyPin.notes}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPin(null)}
                    className="text-xs font-bold text-slate-400 hover:text-white px-1.5 py-0.5 cursor-pointer"
                    aria-label="Close supply card"
                  >
                    ✕
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <a
                    href={buildSingleStopMapsUrl(
                      selectedSupplyPin.address,
                      selectedSupplyPin.lat,
                      selectedSupplyPin.lng
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      handleOpenGoogleMapsClick(
                        stopId,
                        selectedSupplyPin.name,
                        selectedSupplyPin.lat,
                        selectedSupplyPin.lng
                      )
                    }
                    className="flex-1 min-w-[125px] py-2.5 px-3 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:opacity-95 text-white text-xs font-black text-center shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <span>🧭</span>
                    <span>Navigate</span>
                  </a>

                  <button
                    type="button"
                    onClick={() =>
                      addStopAndOpenPlanner({
                        id: stopId,
                        kind: 'SUPPLY',
                        refId: selectedSupplyPin.id,
                        name: selectedSupplyPin.name,
                        address: selectedSupplyPin.address,
                        lat: selectedSupplyPin.lat,
                        lng: selectedSupplyPin.lng,
                        subtitle: cat.label,
                      })
                    }
                    className="py-2.5 px-3 rounded-xl bg-orange-500/20 border border-orange-400 text-orange-200 text-xs font-extrabold hover:bg-orange-500/30 cursor-pointer transition-all active:scale-95"
                  >
                    🛣️ {alreadyInRoute ? 'In Route ✓' : 'Add to Route'}
                  </button>

                  {telHref && (
                    <a
                      href={telHref}
                      className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold text-center shadow transition-all"
                    >
                      📞 Call
                    </a>
                  )}

                  {!selectedSupplyPin.isPreset && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteCustomPin(selectedSupplyPin.id);
                        setSelectedPin(null);
                        onToast(`Deleted custom pin: ${selectedSupplyPin.name}`);
                      }}
                      className="py-2.5 px-2.5 rounded-xl bg-rose-950/80 border border-rose-500/50 text-rose-300 text-[11px] font-extrabold hover:bg-rose-600 hover:text-white cursor-pointer"
                      title="Delete custom pin"
                    >
                      🗑️
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* SEARCHED ADDRESS / STORE PIN CARD */}
          {selectedSearchPin && (() => {
            const drive =
              activeDriveEstimate ||
              estimateDriveFromBase(selectedSearchPin.lat, selectedSearchPin.lng);
            const gpsDrive = userGps
              ? activeGpsDriveEstimate ||
                estimateDriveBetween(
                  userGps.lat,
                  userGps.lng,
                  selectedSearchPin.lat,
                  selectedSearchPin.lng
                )
              : null;
            return (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-base">🔎</span>
                      <h3 className="text-sm font-black text-white truncate">
                        {selectedSearchPin.name}
                      </h3>
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/50">
                        Search Pin
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-300 mt-0.5">
                      📍 {selectedSearchPin.address}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {gpsDrive && (
                        <span
                          data-gps-distance-badge="true"
                          className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 rounded-lg px-2 py-0.5"
                        >
                          <span>📍</span>
                          <span>
                            {gpsDrive.oneWayMiles.toFixed(1)} mi • ~{gpsDrive.etaMinutes} min from Me
                          </span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2 py-0.5">
                        <span>🏠</span>
                        <span>
                          {drive.oneWayMiles.toFixed(1)} mi • ~{drive.etaMinutes} min from 2119 Barton Ave
                        </span>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPin(null);
                      setDroppedSearchPin(null);
                    }}
                    className="text-xs font-bold text-slate-400 hover:text-white px-1.5 py-0.5 cursor-pointer"
                    aria-label="Close search pin card"
                  >
                    ✕
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <a
                    href={buildSingleStopMapsUrl(
                      selectedSearchPin.address,
                      selectedSearchPin.lat,
                      selectedSearchPin.lng
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      handleOpenGoogleMapsClick(
                        `search-${selectedSearchPin.address || selectedSearchPin.name}`,
                        selectedSearchPin.name,
                        selectedSearchPin.lat,
                        selectedSearchPin.lng
                      )
                    }
                    className="flex-1 min-w-[140px] py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:opacity-95 text-white text-xs font-black text-center shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <span>🧭</span>
                    <span>Navigate</span>
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      addStopAndOpenPlanner({
                        id: `search-${selectedSearchPin.id}`,
                        kind: 'SUPPLY',
                        refId: selectedSearchPin.id,
                        name: selectedSearchPin.name,
                        address: selectedSearchPin.address,
                        lat: selectedSearchPin.lat,
                        lng: selectedSearchPin.lng,
                        subtitle: 'Searched Stop',
                      })
                    }
                    className="py-2.5 px-3 rounded-xl bg-orange-500/20 border border-orange-400 text-orange-200 text-xs font-extrabold hover:bg-orange-500/30 cursor-pointer"
                  >
                    🛣️ Add to Route
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewPinName(selectedSearchPin.name);
                      setNewPinAddress(selectedSearchPin.address);
                      setNewPinCategory('HARDWARE');
                      setUseMapCenterCoords(false);
                      setAddPinModalOpen(true);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-slate-800 border border-slate-700 text-amber-300 text-[11px] font-extrabold hover:border-amber-400 cursor-pointer"
                  >
                    + Save Pin
                  </button>
                </div>
              </div>
            );
          })()}

          {/* HOME BASE PIN CARD */}
          {selectedPin.kind === 'HOME' && (() => {
            const gpsDriveHome = userGps
              ? activeGpsDriveEstimate ||
                estimateDriveBetween(userGps.lat, userGps.lng, HOME_BASE.lat, HOME_BASE.lng)
              : null;
            return (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                      <span>🏠</span>
                      <span>{HOME_BASE.name}</span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">{HOME_BASE.address}</p>
                    {gpsDriveHome ? (
                      <div
                        data-gps-distance-badge="true"
                        className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-extrabold text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 rounded-lg px-2 py-0.5"
                      >
                        <span>📍</span>
                        <span>
                          {gpsDriveHome.oneWayMiles.toFixed(1)} mi • ~{gpsDriveHome.etaMinutes} min from Me
                        </span>
                      </div>
                    ) : (
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Home dispatch origin for distance, drive-time ETAs, and background tax mileage.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPin(null)}
                    className="text-xs font-bold text-slate-400 hover:text-white px-2 py-1 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                {gpsDriveHome && (
                  <a
                    href={buildSingleStopMapsUrl(HOME_BASE.address, HOME_BASE.lat, HOME_BASE.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-95 text-slate-950 text-xs font-black text-center shadow flex items-center justify-center gap-1.5"
                  >
                    <span>🧭</span>
                    <span>Navigate to Home Base</span>
                  </a>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* "+ ADD CUSTOM PIN" MODAL */}
      {addPinModalOpen && (
        <div className="fixed inset-0 z-[1000] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 animate-in fade-in">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
              <div>
                <h3 className="font-black text-sm text-[var(--accent)]">
                  + Add Custom Supply / Gas Pin
                </h3>
                <p className="text-[10px] text-[var(--text-muted)]">
                  Save hardware stores, Kwik Trip / gas stops, or storage yards
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddPinModalOpen(false)}
                className="text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)] px-2 py-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateCustomPin} className="space-y-2.5">
              <div>
                <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] block mb-1">
                  Stop Name *
                </label>
                <input
                  type="text"
                  required
                  value={newPinName}
                  onChange={(e) => setNewPinName(e.target.value)}
                  placeholder="e.g. Kwik Trip Barton Ave, Menards West Bend"
                  className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] block mb-1">
                  Category
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(SUPPLY_CATEGORY_META) as SupplyPinCategory[]).map((catKey) => {
                    const meta = SUPPLY_CATEGORY_META[catKey];
                    const active = newPinCategory === catKey;
                    return (
                      <button
                        key={catKey}
                        type="button"
                        onClick={() => setNewPinCategory(catKey)}
                        className="px-2.5 py-2 rounded-xl text-[11px] font-extrabold border text-left flex items-center gap-1.5 cursor-pointer transition-all"
                        style={{
                          backgroundColor: active ? meta.bg : 'var(--bg)',
                          color: active ? meta.color : 'var(--text-muted)',
                          borderColor: active ? meta.color : 'var(--border)',
                        }}
                      >
                        <span>{meta.icon}</span>
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)]">
                    Street Address
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useMapCenterCoords}
                      onChange={(e) => setUseMapCenterCoords(e.target.checked)}
                      className="accent-sky-400"
                    />
                    <span>Drop at map center</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={newPinAddress}
                  onChange={(e) => setNewPinAddress(e.target.value)}
                  placeholder="e.g. 1700 N Main St, West Bend, WI 53090"
                  required={!useMapCenterCoords}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] block mb-1">
                  Phone Number (Optional)
                </label>
                <input
                  type="tel"
                  value={newPinPhone}
                  onChange={(e) => setNewPinPhone(e.target.value)}
                  placeholder="e.g. (262) 555-0199"
                  className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] block mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={newPinNotes}
                  onChange={(e) => setNewPinNotes(e.target.value)}
                  placeholder="e.g. Best diesel prices, pro desk contact, gate code…"
                  className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAddPinModalOpen(false)}
                  className="flex-1 py-2 bg-[var(--surface-subtle)] text-[var(--text)] rounded-xl text-xs font-bold border border-[var(--border)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPin}
                  className="flex-1 py-2 bg-[var(--accent-tertiary)] text-white rounded-xl text-xs font-extrabold shadow cursor-pointer disabled:opacity-60"
                >
                  {savingPin ? 'Locating Pin…' : 'Save Pin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
