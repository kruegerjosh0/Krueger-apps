import React, { useState, useRef, useMemo } from 'react';
import { Customer, JobProject, LocationInfo, WeatherCondition } from '../types';
import {
  PipelineStage,
  PIPELINE_STAGE_META,
  JobSummaryBadgeTone,
  getCustomerPipelineStage,
  getCustomerJobSummaryBadge,
  isJobEligibleForScheduledList,
  isJobCompletedOrPaid,
  isJobArchivedOrDeclined,
  parseLocalDateMs,
  formatScheduledDate,
  getLocalTodayIso,
  resolveJobScheduledDate,
  resolveEarliestCustomerScheduledDate,
} from '../utils/projectHelpers';

interface DashboardViewProps {
  customers: Customer[];
  currentLocation: LocationInfo;
  currentWeather: WeatherCondition | null;
  isFollowingGps?: boolean;
  onToggleFollowMe?: (follow: boolean) => void;
  onOpenWeatherHub: () => void;
  onOpenNewCustomer: () => void;
  onOpenFolder: (customerId: number) => void;
  onTogglePin: (customerId: number, e: React.MouseEvent) => void;
}

interface ScheduledQuickItem {
  key: string;
  customer: Customer;
  job?: JobProject;
  schedDate: string;
  sortMs: number | null;
}

const TOP_CARD_LIMIT = 3;

export const DashboardView: React.FC<DashboardViewProps> = ({
  customers,
  currentLocation,
  currentWeather,
  isFollowingGps = true,
  onToggleFollowMe,
  onOpenWeatherHub,
  onOpenNewCustomer,
  onOpenFolder,
  onTogglePin,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [folderExpanded, setFolderExpanded] = useState<Record<string, boolean>>({});
  const [selectedFilter, setSelectedFilter] = useState<'ALL' | PipelineStage>('ALL');
  const folderListRef = useRef<HTMLDivElement | null>(null);

  // Active & Scheduled open by default; Pending, Complete / Paid, & Archived collapsed by default
  const [folderOpenState, setFolderOpenState] = useState<Record<string, boolean>>({
    pinned: true,
    active: true,
    scheduled: true,
    pending: false,
    completed: false,
    archived: false,
  });

  const todayStr = getLocalTodayIso();
  const todayMs = parseLocalDateMs(todayStr) ?? 0;

  // Filter customers live by client name or street address (plus phone convenience)
  const q = searchQuery.toLowerCase().trim();
  const filtered = useMemo(() => {
    if (!q) return customers;
    return customers.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q)
    );
  }, [customers, q]);

  // Helper: earliest valid scheduled date across customer & all non-completed child projects/estimates
  const getCustomerNextSchedDate = (c: Customer): string => {
    const upcoming = resolveEarliestCustomerScheduledDate(c, {
      todayMs,
      excludePast: true,
    });
    if (upcoming.schedDate) return upcoming.schedDate;
    return resolveEarliestCustomerScheduledDate(c).schedDate;
  };

  // Group filtered customers into clean pipeline stages + independent Pinned list
  const { pinnedCusts, activeCusts, scheduledCusts, pendingCusts, completedCusts, archivedCusts } =
    useMemo(() => {
      const pinned: Customer[] = [];
      const active: Customer[] = [];
      const scheduled: Customer[] = [];
      const pending: Customer[] = [];
      const completed: Customer[] = [];
      const archived: Customer[] = [];

      filtered.forEach((c) => {
        if (c.isPinned) {
          pinned.push(c);
        }

        const stage = getCustomerPipelineStage(c);
        if (stage === 'ACTIVE') active.push(c);
        else if (stage === 'SCHEDULED') scheduled.push(c);
        else if (stage === 'PENDING') pending.push(c);
        else if (stage === 'ARCHIVED') archived.push(c);
        else completed.push(c);
      });

      // Prioritize pinned customers first, then most recently active
      const sortPinnedThenActive = (a: Customer, b: Customer) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
          return a.isPinned ? -1 : 1;
        }
        return (b.lastActive || 0) - (a.lastActive || 0);
      };

      // For Scheduled folder: pinned first, then soonest scheduled date chronologically
      const sortScheduledFolder = (a: Customer, b: Customer) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
          return a.isPinned ? -1 : 1;
        }
        const msA = parseLocalDateMs(getCustomerNextSchedDate(a));
        const msB = parseLocalDateMs(getCustomerNextSchedDate(b));
        if (msA !== null && msB !== null && msA !== msB) return msA - msB;
        if (msA !== null && msB === null) return -1;
        if (msA === null && msB !== null) return 1;
        return (b.lastActive || 0) - (a.lastActive || 0);
      };

      pinned.sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));
      active.sort(sortPinnedThenActive);
      scheduled.sort(sortScheduledFolder);
      pending.sort(sortPinnedThenActive);
      completed.sort(sortPinnedThenActive);
      archived.sort(sortPinnedThenActive);

      return {
        pinnedCusts: pinned,
        activeCusts: active,
        scheduledCusts: scheduled,
        pendingCusts: pending,
        completedCusts: completed,
        archivedCusts: archived,
      };
    }, [filtered]);

  // Overall (unfiltered) stage counts for top KPI tiles
  const stageCounts = useMemo(() => {
    const counts: Record<PipelineStage, number> = {
      ACTIVE: 0,
      SCHEDULED: 0,
      PENDING: 0,
      COMPLETED: 0,
      ARCHIVED: 0,
    };
    customers.forEach((c) => {
      counts[getCustomerPipelineStage(c)] += 1;
    });
    return counts;
  }, [customers]);

  // Strictly chronologically sorted Scheduled Jobs Quick List (soonest upcoming date first)
  // Resolves dates across customer.schedDate/scheduledDate/startDate AND all child jobs/projects/estimates
  const chronologicalScheduledJobs = useMemo<ScheduledQuickItem[]>(() => {
    const items: ScheduledQuickItem[] = [];

    customers.forEach((cust) => {
      if (
        cust.statusOverride &&
        cust.statusOverride !== 'AUTO' &&
        (isJobCompletedOrPaid(cust.statusOverride) || isJobArchivedOrDeclined(cust.statusOverride))
      ) {
        return;
      }

      const custSchedJobs = (cust.jobs || []).filter((j) =>
        isJobEligibleForScheduledList(cust, j)
      );

      if (custSchedJobs.length > 0) {
        const earliestCustomerFallback = resolveEarliestCustomerScheduledDate(cust, {
          todayMs,
          excludePast: true,
        });

        custSchedJobs.forEach((job) => {
          const resolvedDate =
            resolveJobScheduledDate(job, cust) || earliestCustomerFallback.schedDate;
          const startMs = parseLocalDateMs(resolvedDate);
          // Strictly remove any job whose scheduled date has already passed
          if (startMs !== null && startMs < todayMs) {
            return;
          }
          items.push({
            key: `${cust.id}-${job.id}`,
            customer: cust,
            job,
            schedDate: resolvedDate,
            sortMs: startMs,
          });
        });
      } else if (getCustomerPipelineStage(cust) === 'SCHEDULED') {
        const allDone =
          (cust.jobs || []).length > 0 &&
          (cust.jobs || []).every(
            (j) => isJobCompletedOrPaid(j.status) || isJobArchivedOrDeclined(j.status)
          );
        if (!allDone) {
          // Resolve earliest valid scheduled date across ALL fields on customer + child jobs/projects/estimates
          const earliestUpcoming = resolveEarliestCustomerScheduledDate(cust, {
            todayMs,
            excludePast: true,
          });
          const earliestAny = resolveEarliestCustomerScheduledDate(cust);

          // If all dates on this customer have already passed, skip showing stale past items
          if (!earliestUpcoming.schedDate && earliestAny.sortMs !== null && earliestAny.sortMs < todayMs) {
            return;
          }

          items.push({
            key: `${cust.id}-override`,
            customer: cust,
            job:
              earliestUpcoming.job ||
              (cust.jobs || []).find(
                (j) => !isJobCompletedOrPaid(j.status) && !isJobArchivedOrDeclined(j.status)
              ),
            schedDate: earliestUpcoming.schedDate,
            sortMs: earliestUpcoming.sortMs,
          });
        }
      }
    });

    items.sort((a, b) => {
      if (a.sortMs !== null && b.sortMs !== null) {
        if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
        return a.customer.name.localeCompare(b.customer.name);
      }
      if (a.sortMs !== null) return -1;
      if (b.sortMs !== null) return 1;
      return a.customer.name.localeCompare(b.customer.name);
    });

    return items;
  }, [customers, todayMs]);

  const toggleFolderOpen = (key: string) => {
    setFolderOpenState((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleFolderExpanded = (key: string) => {
    setFolderExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleStatTileClick = (stage: PipelineStage) => {
    const folderKey =
      stage === 'ACTIVE'
        ? 'active'
        : stage === 'SCHEDULED'
        ? 'scheduled'
        : stage === 'PENDING'
        ? 'pending'
        : stage === 'ARCHIVED'
        ? 'archived'
        : 'completed';

    setSelectedFilter((prev) => (prev === stage ? 'ALL' : stage));
    setFolderOpenState((prev) => ({ ...prev, [folderKey]: true }));
    setTimeout(() => {
      folderListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const JOB_SUMMARY_DOT_COLOR: Record<JobSummaryBadgeTone, string> = {
    active: '#30d158',
    scheduled: '#0a84ff',
    pending: '#f1c40f',
    completed: '#38bdf8',
    archived: '#64748b',
    muted: '#94a3b8',
  };

  const renderCustomerCard = (c: Customer, keyPrefix: string) => {
    const stage = getCustomerPipelineStage(c);
    const meta = PIPELINE_STAGE_META[stage];
    const jobSummary = getCustomerJobSummaryBadge(c);
    const nextSchedDate = getCustomerNextSchedDate(c);
    const isTodayWork = Boolean(nextSchedDate && nextSchedDate === todayStr);
    const mapUrl = `http://maps.google.com/?q=${encodeURIComponent(c.address || '')}`;

    return (
      <div
        key={`${keyPrefix}-${c.id}`}
        data-customer-card-id={c.id}
        data-customer-stage={stage}
        data-pinned-customer-card={c.isPinned ? 'true' : 'false'}
        className={`bg-[var(--bg)] border rounded-lg p-3 hover:border-[var(--accent)] transition-all ${
          c.isPinned ? 'krueger-pinned-card' : 'border-[var(--border)]'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
          <div
            onClick={() => onOpenFolder(c.id)}
            className="flex-1 cursor-pointer hover:opacity-85 transition-opacity min-w-0"
          >
            <div className="font-extrabold text-xs text-[var(--text)] flex items-center gap-1.5">
              {c.isPinned && <span className="text-[var(--accent)]" title="Pinned Priority">★</span>}
              <span className="truncate">{c.name}</span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] line-clamp-1">
              {c.address || 'No address logged'}
            </div>
            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
              <span
                data-job-summary-badge="true"
                className="inline-flex items-center gap-1.5 bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text)] text-[9.5px] font-bold px-2 py-0.5 rounded-md"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: JOB_SUMMARY_DOT_COLOR[jobSummary.tone] }}
                />
                <span>{jobSummary.text}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={(e) => onTogglePin(c.id, e)}
              aria-label={c.isPinned ? 'Unpin customer' : 'Pin customer to top'}
              className={`text-[9.5px] font-extrabold px-2 py-0.5 rounded border transition-all cursor-pointer active:scale-95 ${
                c.isPinned
                  ? 'krueger-chip-active shadow-xs'
                  : 'bg-transparent text-[var(--text-muted)] border-[var(--border)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
              }`}
            >
              {c.isPinned ? '★ Pinned' : '☆ Pin'}
            </button>

            {isTodayWork && (
              <span className="bg-red-500 text-white text-[8px] font-black uppercase px-1.5 py-0.5 rounded">
                TODAY
              </span>
            )}

            {nextSchedDate && (
              <span className="bg-[#0a84ff]/15 text-[#60a5fa] border border-[#0a84ff]/35 text-[8.5px] font-bold px-1.5 py-0.5 rounded">
                📅 {formatScheduledDate(nextSchedDate)}
              </span>
            )}

            <span
              style={{ backgroundColor: meta.color, color: meta.textColor }}
              className="text-[8px] font-black uppercase px-2 py-0.5 rounded"
            >
              {meta.label}
            </span>
          </div>
        </div>

        {/* Quick Call, Text, Map Bar */}
        <div className="flex gap-1.5 mt-2.5 pt-2 border-t border-dashed border-[var(--border)]">
          <a
            href={`tel:${c.phone || ''}`}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 text-center py-1 bg-[var(--surface-subtle)] hover:bg-[var(--accent)] hover:text-white rounded border border-[var(--border)] text-[10px] font-bold text-[var(--text)] transition-colors"
          >
            📞 Call
          </a>
          <a
            href={`sms:${c.phone || ''}`}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 text-center py-1 bg-[var(--surface-subtle)] hover:bg-[var(--accent)] hover:text-white rounded border border-[var(--border)] text-[10px] font-bold text-[var(--text)] transition-colors"
          >
            💬 Text
          </a>
          <a
            href={mapUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="flex-1 text-center py-1 bg-[var(--surface-subtle)] hover:bg-[var(--accent)] hover:text-white rounded border border-[var(--border)] text-[10px] font-bold text-[var(--text)] transition-colors"
          >
            🗺️ Map
          </a>
        </div>
      </div>
    );
  };

  const renderFolderGroup = (
    key: 'pinned' | 'active' | 'scheduled' | 'pending' | 'completed' | 'archived',
    title: string,
    colorBorder: string,
    list: Customer[],
    emptyDesc: string,
    stageFilterMatch?: PipelineStage
  ) => {
    if (selectedFilter !== 'ALL') {
      if (key === 'pinned') return null;
      if (stageFilterMatch && selectedFilter !== stageFilterMatch) return null;
    }

    // Hide Pinned folder when empty; always show the 4 core pipeline stages (unless filtered out by search)
    if (list.length === 0 && (key === 'pinned' || q.length > 0)) {
      if (q.length === 0 && selectedFilter !== 'ALL' && stageFilterMatch === selectedFilter) {
        return (
          <div
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 text-center mb-3 shadow-sm"
            style={{ borderLeft: `4px solid ${colorBorder}` }}
          >
            <div className="font-extrabold text-xs text-[var(--text)] mb-1">{title}</div>
            <p className="text-[11px] text-[var(--text-muted)] max-w-sm mx-auto">{emptyDesc}</p>
          </div>
        );
      }
      return null;
    }

    const isOpen = q.length > 0 || selectedFilter !== 'ALL' || !!folderOpenState[key];
    const isExpanded = q.length > 0 || !!folderExpanded[key];
    const shouldCapAtThree = key !== 'pinned' && !isExpanded && list.length > TOP_CARD_LIMIT;
    const visibleItems = shouldCapAtThree ? list.slice(0, TOP_CARD_LIMIT) : list;

    return (
      <div
        className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden shadow-sm transition-all mb-3"
        style={{ borderLeft: `4px solid ${colorBorder}` }}
      >
        <button
          type="button"
          onClick={() => toggleFolderOpen(key)}
          className="w-full bg-[var(--surface-subtle)] px-4 py-3 font-bold text-xs text-[var(--text)] flex justify-between items-center cursor-pointer select-none text-left hover:bg-[var(--border)] transition-colors"
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span>{title}</span>
            <span className="bg-[#2c2317] text-[#f1c40f] text-[10px] font-black px-2 py-0.5 rounded-full border border-[#f1c40f]/30">
              {list.length}
            </span>
            {isOpen && shouldCapAtThree && (
              <span className="text-[10px] text-[var(--text-muted)] font-normal">
                (showing top {TOP_CARD_LIMIT} of {list.length})
              </span>
            )}
          </div>
          <span className="text-[11px] font-bold text-[var(--text-muted)]">
            {isOpen ? '▲' : '▼'}
          </span>
        </button>

        {isOpen && (
          <div className="p-3 space-y-2">
            {list.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-[var(--text-muted)]">
                {emptyDesc}
              </div>
            ) : (
              <>
                {visibleItems.map((c) => renderCustomerCard(c, key))}

                {/* Show All (X) / Show Top 3 Toggle */}
                {key !== 'pinned' && list.length > TOP_CARD_LIMIT && q.length === 0 && (
                  <button
                    type="button"
                    onClick={() => toggleFolderExpanded(key)}
                    className="w-full py-2.5 bg-[#1c1d25] hover:bg-[#252733] border border-dashed border-[#f1c40f]/60 hover:border-[#f1c40f] rounded-lg text-xs font-black uppercase tracking-wider text-[#f1c40f] cursor-pointer transition-all flex items-center justify-center gap-1.5 shadow-sm mt-1"
                  >
                    <span>{isExpanded ? '▲' : '▼'}</span>
                    <span>
                      {isExpanded ? `Show Top ${TOP_CARD_LIMIT}` : `Show All (${list.length})`}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3.5 max-w-2xl mx-auto pb-20">
      {/* Weather Header Bar */}
      <div
        onClick={onOpenWeatherHub}
        className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 sm:p-3.5 shadow-sm border-l-4 border-l-[#f1c40f] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer hover:border-[#f1c40f] transition-all active:scale-[0.99]"
        title="Tap for Jobsite Weather"
      >
        <div className="flex-1 min-w-0">
          <div className="text-xs font-bold text-[var(--text)] flex items-center gap-1.5 flex-wrap">
            {isFollowingGps ? (
              <span className="flex items-center gap-1 bg-[#1c2e1f] text-[#30d158] border border-[#30d158]/40 px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-black uppercase shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#30d158] animate-pulse"></span>
                🛰️ Live GPS
              </span>
            ) : (
              <span className="bg-[#2c2317] text-[#f1c40f] border border-[#f1c40f]/40 px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-bold shrink-0">
                📍 Fixed Loc
              </span>
            )}

            <span className="font-extrabold truncate">
              {currentWeather
                ? `${currentLocation.name}: ${currentWeather.temp}°F (Feels ${currentWeather.feelsLike}°) • 💨 ${currentWeather.windGusts} mph`
                : `${currentLocation.name} Jobsite Weather`}
            </span>
          </div>

          <div className="text-[10px] sm:text-[11px] text-[var(--text-muted)] mt-1 flex items-center gap-2 flex-wrap">
            <span className="truncate">
              {currentWeather ? currentWeather.conditionText : 'Tap for hourly, 7-day & exterior guard'}
            </span>
            {onToggleFollowMe && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFollowMe(!isFollowingGps);
                }}
                className={`text-[8.5px] sm:text-[9px] font-bold px-1.5 py-0.5 rounded border transition-colors shrink-0 ${
                  isFollowingGps
                    ? 'bg-[#121318] text-gray-400 hover:text-white border-[var(--border)]'
                    : 'bg-[#30d158] text-white border-[#30d158] font-black'
                }`}
              >
                {isFollowingGps ? 'Pause GPS' : '🛰️ Resume GPS'}
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 pt-1 sm:pt-0 border-t sm:border-t-0 border-[var(--border)]">
          {currentWeather && (
            <span
              style={{ backgroundColor: currentWeather.badgeBg }}
              className="text-[8.5px] sm:text-[9px] font-extrabold uppercase px-2 py-0.5 rounded text-white shadow-xs"
            >
              {currentWeather.badgeText}
            </span>
          )}
          <span className="text-xs text-[#f1c40f] font-bold">➔</span>
        </div>
      </div>

      {/* 4 Clean Pipeline Stage Stat Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
        {/* Active */}
        <button
          type="button"
          onClick={() => handleStatTileClick('ACTIVE')}
          className={`bg-[var(--surface)] hover:bg-[var(--surface-subtle)] border p-2.5 sm:p-3 rounded-xl border-l-4 border-l-[#30d158] shadow-xs text-left transition-all active:scale-95 cursor-pointer ${
            selectedFilter === 'ACTIVE' ? 'ring-2 ring-[#30d158] border-[#30d158]' : 'border-[var(--border)]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-lg sm:text-2xl font-black text-[#30d158] block leading-none">
              {stageCounts.ACTIVE}
            </span>
            <span className="text-xs">🎨</span>
          </div>
          <span className="text-[9.5px] sm:text-[10px] uppercase font-extrabold text-[var(--text)] tracking-wider mt-1 block truncate">
            Active
          </span>
          <span className="text-[8.5px] sm:text-[9px] text-[var(--text-muted)] truncate block">
            In progress
          </span>
        </button>

        {/* Scheduled */}
        <button
          type="button"
          onClick={() => handleStatTileClick('SCHEDULED')}
          className={`bg-[var(--surface)] hover:bg-[var(--surface-subtle)] border p-2.5 sm:p-3 rounded-xl border-l-4 border-l-[#0a84ff] shadow-xs text-left transition-all active:scale-95 cursor-pointer ${
            selectedFilter === 'SCHEDULED' ? 'ring-2 ring-[#0a84ff] border-[#0a84ff]' : 'border-[var(--border)]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-lg sm:text-2xl font-black text-[#0a84ff] block leading-none">
              {stageCounts.SCHEDULED}
            </span>
            <span className="text-xs">📅</span>
          </div>
          <span className="text-[9.5px] sm:text-[10px] uppercase font-extrabold text-[var(--text)] tracking-wider mt-1 block truncate">
            Scheduled
          </span>
          <span className="text-[8.5px] sm:text-[9px] text-[var(--text-muted)] truncate block">
            Upcoming jobs
          </span>
        </button>

        {/* Pending */}
        <button
          type="button"
          onClick={() => handleStatTileClick('PENDING')}
          className={`bg-[var(--surface)] hover:bg-[var(--surface-subtle)] border p-2.5 sm:p-3 rounded-xl border-l-4 border-l-[#f1c40f] shadow-xs text-left transition-all active:scale-95 cursor-pointer ${
            selectedFilter === 'PENDING' ? 'ring-2 ring-[#f1c40f] border-[#f1c40f]' : 'border-[var(--border)]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-lg sm:text-2xl font-black text-[#f1c40f] block leading-none">
              {stageCounts.PENDING}
            </span>
            <span className="text-xs">⏳</span>
          </div>
          <span className="text-[9.5px] sm:text-[10px] uppercase font-extrabold text-[var(--text)] tracking-wider mt-1 block truncate">
            Pending
          </span>
          <span className="text-[8.5px] sm:text-[9px] text-[var(--text-muted)] truncate block">
            Estimates &amp; leads
          </span>
        </button>

        {/* Complete / Paid */}
        <button
          type="button"
          onClick={() => handleStatTileClick('COMPLETED')}
          className={`bg-[var(--surface)] hover:bg-[var(--surface-subtle)] border p-2.5 sm:p-3 rounded-xl border-l-4 border-l-[#38bdf8] shadow-xs text-left transition-all active:scale-95 cursor-pointer ${
            selectedFilter === 'COMPLETED' ? 'ring-2 ring-[#38bdf8] border-[#38bdf8]' : 'border-[var(--border)]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-lg sm:text-2xl font-black text-[#38bdf8] block leading-none">
              {stageCounts.COMPLETED}
            </span>
            <span className="text-xs">✅</span>
          </div>
          <span className="text-[9.5px] sm:text-[10px] uppercase font-extrabold text-[var(--text)] tracking-wider mt-1 block truncate">
            Complete / Paid
          </span>
          <span className="text-[8.5px] sm:text-[9px] text-[var(--text-muted)] truncate block">
            Finished jobs
          </span>
        </button>
      </div>

      {/* Quick Action Bar (+ Add New Customer) */}
      <button
        type="button"
        onClick={onOpenNewCustomer}
        className="w-full py-3 bg-[#f1c40f] hover:bg-[#d4ac0d] text-[#231709] font-black text-xs rounded-xl shadow-md cursor-pointer transition-transform active:scale-95 flex items-center justify-center gap-2"
      >
        <span>➕</span>
        <span>Add New Customer</span>
      </button>

      {/* Customer Section Header + Fast Live Search Bar */}
      <div ref={folderListRef} className="space-y-2.5 pt-1">
        <div className="relative">
          <input
            type="text"
            autoComplete="off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="🔍 Search clients by name or street address..."
            className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[#f1c40f] text-[var(--text)] rounded-xl pl-4 pr-10 py-3 text-sm outline-none shadow-sm transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black text-[var(--text-muted)] hover:text-[var(--text)] px-1.5 py-0.5 rounded cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>

        {/* Pipeline Stage Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
          <button
            type="button"
            onClick={() => setSelectedFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex-shrink-0 ${
              selectedFilter === 'ALL'
                ? 'bg-[#f1c40f] text-[#231709] font-black'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            All Clients ({filtered.length})
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('ACTIVE')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex-shrink-0 flex items-center gap-1.5 ${
              selectedFilter === 'ACTIVE'
                ? 'bg-[#30d158] text-white'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            <span>🎨</span>
            <span>Active ({activeCusts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('SCHEDULED')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex-shrink-0 flex items-center gap-1.5 ${
              selectedFilter === 'SCHEDULED'
                ? 'bg-[#0a84ff] text-white'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            <span>📅</span>
            <span>Scheduled ({scheduledCusts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('PENDING')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex-shrink-0 flex items-center gap-1.5 ${
              selectedFilter === 'PENDING'
                ? 'bg-[#f1c40f] text-[#231709] font-black'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            <span>⏳</span>
            <span>Pending ({pendingCusts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedFilter('COMPLETED')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex-shrink-0 flex items-center gap-1.5 ${
              selectedFilter === 'COMPLETED'
                ? 'bg-[#38bdf8] text-[#0c1926] font-black'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            <span>✅</span>
            <span>Complete / Paid ({completedCusts.length})</span>
          </button>

          <button
            type="button"
            data-filter-archived="true"
            onClick={() => setSelectedFilter('ARCHIVED')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex-shrink-0 flex items-center gap-1.5 ${
              selectedFilter === 'ARCHIVED'
                ? 'bg-[#64748b] text-white font-black'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            <span>🗄️</span>
            <span>Archived / Not Paid ({archivedCusts.length})</span>
          </button>
        </div>

        {/* Customer Folders: Pinned at top, then clean pipeline stages */}
        <div className="space-y-1">
          {renderFolderGroup(
            'pinned',
            '★ Pinned Priority Customers',
            '#f1c40f',
            pinnedCusts,
            'No pinned priority customers.'
          )}
          {renderFolderGroup(
            'active',
            '🎨 Active Jobs',
            '#30d158',
            activeCusts,
            'No active jobs.',
            'ACTIVE'
          )}
          {renderFolderGroup(
            'scheduled',
            '📅 Scheduled Jobs',
            '#0a84ff',
            scheduledCusts,
            'No scheduled jobs.',
            'SCHEDULED'
          )}
          {renderFolderGroup(
            'pending',
            '⏳ Pending Estimates & Leads',
            '#f1c40f',
            pendingCusts,
            'No pending estimates or leads.',
            'PENDING'
          )}
          {renderFolderGroup(
            'completed',
            '✅ Complete / Paid',
            '#38bdf8',
            completedCusts,
            'No completed or paid jobs.',
            'COMPLETED'
          )}
          {renderFolderGroup(
            'archived',
            '🗄️ Archived / Not Paid',
            '#64748b',
            archivedCusts,
            'No archived or unaccepted estimates.',
            'ARCHIVED'
          )}

          {q.length > 0 && filtered.length === 0 && (
            <div className="text-center py-10 bg-[var(--surface)] border border-[var(--border)] rounded-xl text-xs text-[var(--text-muted)]">
              No customers match &ldquo;{searchQuery}&rdquo;.
            </div>
          )}
        </div>
      </div>

      {/* Scheduled Jobs Quick List — Strictly Chronological with Exact Dates */}
      <div
        data-scheduled-quick-list="true"
        className="krueger-section-card mt-4 bg-[var(--surface)] rounded-xl p-3.5 shadow-sm"
      >
        <div className="krueger-section-divider pb-2 mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="krueger-section-icon w-6 h-6 rounded-lg flex items-center justify-center text-xs">
              📅
            </span>
            <h3 className="text-xs font-black text-[var(--accent)] uppercase tracking-wider">
              Scheduled Jobs Quick List
            </h3>
          </div>
          <span className="text-[10px] font-bold text-[var(--text-muted)]">
            Soonest First ({chronologicalScheduledJobs.length})
          </span>
        </div>

        {chronologicalScheduledJobs.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-[var(--text-muted)] bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] rounded-lg">
            No upcoming scheduled jobs.
          </div>
        ) : (
          <div className="space-y-1.5">
            {chronologicalScheduledJobs.map((entry) => {
              const isToday = entry.sortMs !== null && entry.sortMs === todayMs;
              const formattedDate = formatScheduledDate(entry.schedDate);

              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => onOpenFolder(entry.customer.id)}
                  className="w-full text-left p-2.5 rounded-lg bg-[var(--surface-subtle)] hover:border-[var(--accent)] border border-[var(--border)] transition-colors flex items-center justify-between gap-2.5 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded shrink-0 ${
                          isToday
                            ? 'bg-[#f1c40f] text-[#231709]'
                            : 'bg-[#0a84ff]/15 text-[#60a5fa] border border-[#0a84ff]/35'
                        }`}
                      >
                        {isToday ? `TODAY • ${formattedDate}` : formattedDate}
                      </span>
                      <span className="text-xs font-extrabold text-[var(--text)] truncate">
                        {entry.customer.name}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                      {entry.job?.title ? `${entry.job.title} • ` : ''}
                      {entry.customer.address || 'No address logged'}
                    </div>
                  </div>
                  <span className="text-[#0a84ff] text-[10px] font-extrabold shrink-0">
                    Open ➔
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* + New Customer Button */}
      <button
        type="button"
        onClick={onOpenNewCustomer}
        className="w-full py-3.5 bg-[var(--accent-secondary)] hover:opacity-95 text-white font-extrabold uppercase tracking-wider text-xs rounded-xl shadow-lg transition-transform active:scale-95 cursor-pointer mt-2"
      >
        + New Customer
      </button>
    </div>
  );
};
