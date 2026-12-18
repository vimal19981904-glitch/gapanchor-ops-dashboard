'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { SkeletonCalendarMonth } from '@/components/ui/Skeleton';
import { TabPillGlide } from '@/components/ui/TabPillGlide';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  isToday,
  parseISO,
} from 'date-fns';
import {
  Calendar as CalendarIcon,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Video,
  ExternalLink,
  Clock,
  RefreshCw,
  CalendarDays,
  CalendarRange,
  ListFilter,
  Grid,
  X,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
  SlidersHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import CreateEventModal from '@/components/CreateEventModal';
import ConnectCalendarModal from '@/components/ConnectCalendarModal';
import { NavDrawerButton } from '@/components/NavigationContext';
import { cleanTeamsMeetingUrl } from '@/lib/teams-utils';
import IosYearView from '@/components/calendar/IosYearView';
import IosEventDetailModal from '@/components/calendar/IosEventDetailModal';
import {
  type CalendarEvent,
  formatCompactCalTime,
  formatFullCalTime,
  getIosEventPalette,
  getIstDateKey,
} from '@/components/calendar/calendar-utils';

interface CalendarStatusData {
  connected: boolean;
  configured: boolean;
  email?: string | null;
  error?: string | null;
}

interface RoleScope {
  isAdmin: boolean;
  canCreate: boolean;
  viewOnly: boolean;
  calendarEmail: string;
}

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [viewMode, setViewMode] = useState<'year' | 'month' | 'week' | 'list'>('month');
  const [animClass, setAnimClass] = useState<string>('animate-ios-zoom-in');
  const [animNonce, setAnimNonce] = useState<number>(0);

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [status, setStatus] = useState<CalendarStatusData>({
    connected: false,
    configured: false,
    email: 'contact@gapanchor.com',
  });
  const [roleScope, setRoleScope] = useState<RoleScope>({
    isAdmin: false,
    canCreate: false,
    viewOnly: true,
    calendarEmail: 'contact@gapanchor.com',
  });

  // Search & Platform Filtering
  const [showSearch, setShowSearch] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showPlatformFilter, setShowPlatformFilter] = useState<boolean>(false);
  const [platformFilter, setPlatformFilter] = useState<'all' | 'teams' | 'google_meet' | 'zoom' | 'in_person'>('all');

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState<boolean>(false);
  const [createInitialDate, setCreateInitialDate] = useState<Date>(() => new Date());

  const activeYear = currentDate.getFullYear();
  const activeMonth = currentDate.getMonth();

  const triggerTransition = (cls: string) => {
    setAnimClass(cls);
    setAnimNonce((n) => n + 1);
  };

  // Month-first progressive fetch: render visible month immediately, then hydrate full year (lite=1) in background
  const fetchCalendarData = useCallback(
    async (isSilent = false, forceRefresh = false, yearOverride?: number) => {
      if (!isSilent) setLoading(true);
      else setRefreshing(true);

      const targetYear = yearOverride ?? activeYear;
      const targetMonth = activeMonth;
      const monthStart = new Date(targetYear, targetMonth, 1, 0, 0, 0);
      monthStart.setDate(monthStart.getDate() - 10);
      const monthEnd = new Date(targetYear, targetMonth + 1, 0, 23, 59, 59);
      monthEnd.setDate(monthEnd.getDate() + 10);

      const yearMin = new Date(targetYear, 0, 1, 0, 0, 0).toISOString();
      const yearMax = new Date(targetYear, 11, 31, 23, 59, 59).toISOString();

      const applyEventsPayload = (eventsJson: any, mergeWithExisting: boolean) => {
        setStatus({
          connected: Boolean(eventsJson.connected),
          configured: Boolean(eventsJson.connected),
          email: eventsJson.calendarEmail || 'contact@gapanchor.com',
          error: eventsJson.error || null,
        });
        if (eventsJson.roleScope) {
          setRoleScope(eventsJson.roleScope);
        }
        if (eventsJson.success && Array.isArray(eventsJson.events)) {
          setSyncError(eventsJson.error || null);
          setEvents((prev) => {
            if (!mergeWithExisting || prev.length === 0) {
              return eventsJson.events;
            }
            const byId = new Map<string, CalendarEvent>();
            for (const e of eventsJson.events as CalendarEvent[]) {
              byId.set(e.id, e);
            }
            // Preserve richer month-loaded events (with full body) over lite year entries
            for (const existing of prev) {
              const curr = byId.get(existing.id);
              if (!curr || (existing.cleanDescription && existing.cleanDescription.length >= (curr.cleanDescription?.length || 0))) {
                byId.set(existing.id, existing);
              }
            }
            return Array.from(byId.values()).sort(
              (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime(),
            );
          });
          setSelectedEvent((prev) => {
            if (prev && eventsJson.events.some((e: CalendarEvent) => e.id === prev.id)) return prev;
            return eventsJson.events[0] || null;
          });
        } else {
          setSyncError(eventsJson.error || 'Unable to synchronize events');
        }
      };

      try {
        const monthRes = await fetch(
          `/api/calendar/events?timeMin=${encodeURIComponent(monthStart.toISOString())}&timeMax=${encodeURIComponent(
            monthEnd.toISOString(),
          )}&maxResults=400${forceRefresh ? '&refresh=1' : ''}`,
          { cache: 'no-store' },
        );
        const monthJson = await monthRes.json();
        applyEventsPayload(monthJson, false);
        setLoading(false);

        // Background full-year lite hydration for Year View & instant month switching
        void fetch(
          `/api/calendar/events?timeMin=${encodeURIComponent(yearMin)}&timeMax=${encodeURIComponent(
            yearMax,
          )}&maxResults=2500&lite=1${forceRefresh ? '&refresh=1' : ''}`,
          { cache: 'no-store' },
        )
          .then((r) => r.json())
          .then((yearJson) => {
            if (yearJson?.success && Array.isArray(yearJson.events)) {
              applyEventsPayload(yearJson, true);
            }
          })
          .catch(() => {});
      } catch (err: any) {
        console.error('Failed to load calendar events:', err);
        setSyncError(err?.message || 'Could not fetch calendar events');
        toast.error('Could not fetch calendar events');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeYear, activeMonth],
  );

  useEffect(() => {
    fetchCalendarData(false, false, activeYear);
  }, [activeYear, fetchCalendarData]);

  // Smooth Month / Week / Year navigation handlers
  const handlePrev = () => {
    triggerTransition('animate-ios-slide-prev');
    if (viewMode === 'year') {
      setCurrentDate((prev) => new Date(prev.getFullYear() - 1, prev.getMonth(), 1));
    } else if (viewMode === 'month') {
      setCurrentDate((prev) => subMonths(prev, 1));
    } else {
      setCurrentDate((prev) => subWeeks(prev, 1));
    }
  };

  const handleNext = () => {
    triggerTransition('animate-ios-slide-next');
    if (viewMode === 'year') {
      setCurrentDate((prev) => new Date(prev.getFullYear() + 1, prev.getMonth(), 1));
    } else if (viewMode === 'month') {
      setCurrentDate((prev) => addMonths(prev, 1));
    } else {
      setCurrentDate((prev) => addWeeks(prev, 1));
    }
  };

  const handleOpenYearView = () => {
    triggerTransition('animate-ios-zoom-out');
    setViewMode('year');
  };

  const handleSelectMonthFromYear = (monthIndex: number) => {
    const nextMonthDate = new Date(activeYear, monthIndex, 1);
    setCurrentDate(nextMonthDate);
    if (selectedDate.getFullYear() !== activeYear || selectedDate.getMonth() !== monthIndex) {
      setSelectedDate(nextMonthDate);
    }
    triggerTransition('animate-ios-zoom-in');
    setViewMode('month');
  };

  const handleToday = () => {
    const today = new Date();
    triggerTransition(viewMode === 'year' ? 'animate-ios-zoom-in' : 'animate-ios-slide-next');
    setCurrentDate(today);
    setSelectedDate(today);
    if (viewMode === 'year') {
      setViewMode('month');
    }
  };

  const handleOpenCreateForDate = (date: Date) => {
    if (!roleScope.canCreate) {
      toast.info('Employees have view-only access to IT Support calendar schedules.');
      return;
    }
    setCreateInitialDate(date);
    setIsCreateModalOpen(true);
  };

  const handleEventCreated = (newEvent: CalendarEvent) => {
    setEvents((prev) => {
      if (prev.some((e) => e.id === newEvent.id)) return prev;
      return [...prev, newEvent].sort(
        (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime(),
      );
    });
    setSelectedEvent(newEvent);
  };

  const handleExpandEvent = (ev: CalendarEvent, day?: Date) => {
    setSelectedEvent(ev);
    if (day) setSelectedDate(day);
    setIsDetailModalOpen(true);

    // If this event came from a lite=1 year fetch without full body details, lazily hydrate it
    if (!ev.meetingId && !ev.passcode && !ev.scmProgram) {
      void fetch(`/api/calendar/events/${encodeURIComponent(ev.id)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.success && data.event) {
            setSelectedEvent((curr) => (curr?.id === ev.id ? { ...curr, ...data.event } : curr));
            setEvents((prev) => prev.map((item) => (item.id === ev.id ? { ...item, ...data.event } : item)));
          }
        })
        .catch(() => {});
    }
  };

  // Filtered Events (operates strictly on already role-filtered events from server)
  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (platformFilter !== 'all') {
        if (platformFilter === 'in_person') {
          if (e.platform !== 'in_person') return false;
        } else if (e.platform !== platformFilter) {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = e.title.toLowerCase().includes(q);
        const matchesDesc = (e.cleanDescription || e.description || '').toLowerCase().includes(q);
        const matchesLoc = (e.location || '').toLowerCase().includes(q);
        const matchesCust =
          (e.customerName || '').toLowerCase().includes(q) ||
          (e.customerEmail || '').toLowerCase().includes(q);
        const matchesAtt = (e.attendees || []).some(
          (a) => a.email.toLowerCase().includes(q) || (a.name && a.name.toLowerCase().includes(q)),
        );
        if (!matchesTitle && !matchesDesc && !matchesLoc && !matchesCust && !matchesAtt) {
          return false;
        }
      }

      return true;
    });
  }, [events, platformFilter, searchQuery]);

  // Index events by IST date key (YYYY-MM-DD) for instant O(1) Month & Day lookups
  const eventsByDayMap = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of filteredEvents) {
      const k = getIstDateKey(ev.start);
      if (!k) continue;
      const arr = map.get(k) || [];
      arr.push(ev);
      map.set(k, arr);
    }
    return map;
  }, [filteredEvents]);

  const getEventsForDay = useCallback(
    (day: Date): CalendarEvent[] => {
      const k = format(day, 'yyyy-MM-dd');
      return eventsByDayMap.get(k) || [];
    },
    [eventsByDayMap],
  );

  // Platform Counts (computed from permitted events only)
  const platformCounts = useMemo(() => {
    const counts = { all: events.length, teams: 0, google_meet: 0, zoom: 0, in_person: 0 };
    events.forEach((e) => {
      if (e.platform === 'teams') counts.teams++;
      else if (e.platform === 'google_meet') counts.google_meet++;
      else if (e.platform === 'zoom') counts.zoom++;
      else counts.in_person++;
    });
    return counts;
  }, [events]);

  // Month & Week Grids
  const monthWeeks = useMemo(() => {
    const startMonth = startOfMonth(currentDate);
    const endMonth = endOfMonth(startMonth);
    const startGrid = startOfWeek(startMonth, { weekStartsOn: 0 });
    const endGrid = endOfWeek(endMonth, { weekStartsOn: 0 });
    const allDays = eachDayOfInterval({ start: startGrid, end: endGrid });
    const weeks: Date[][] = [];
    for (let i = 0; i < allDays.length; i += 7) {
      weeks.push(allDays.slice(i, i + 7));
    }
    return weeks;
  }, [currentDate]);

  const weekDays = useMemo(() => {
    const startW = startOfWeek(currentDate, { weekStartsOn: 0 });
    const endW = endOfWeek(currentDate, { weekStartsOn: 0 });
    return eachDayOfInterval({ start: startW, end: endW });
  }, [currentDate]);

  const selectedDayEvents = getEventsForDay(selectedDate);

  return (
    <div className="min-h-screen w-full bg-[#FAFAFA] dark:bg-[#080c14] text-slate-900 dark:text-slate-100 pb-20 sm:pb-8 overflow-x-hidden">
      <div className="w-full max-w-full px-2 sm:px-6 md:px-8 pt-2.5 sm:pt-6 space-y-3 sm:space-y-4">
        {/* ──── TOP iOS CALENDAR HEADER BAR ─────────────────────────────── */}
        <header className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            {/* Left: Dashboard Back + "< 2026" Year Switch Pill */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
              <Link
                href="/"
                className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-colors shrink-0"
                title="Back to Dashboard"
              >
                <ArrowLeft className="w-4 h-4" />
              </Link>

              {viewMode !== 'year' ? (
                <button
                  type="button"
                  onClick={handleOpenYearView}
                  className="inline-flex items-center gap-1 h-9 px-3 sm:px-3.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs text-sm font-semibold text-slate-900 dark:text-white hover:bg-slate-50 transition-all cursor-pointer active:scale-95"
                  title="Switch to Year View"
                >
                  <ChevronLeft className="w-4 h-4 text-slate-600 dark:text-slate-300 -ml-0.5" />
                  <span className="tabular-nums">{activeYear}</span>
                </button>
              ) : (
                <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <CalendarIcon className="w-3.5 h-3.5" style={{ color: '#FF3B30' }} />
                  Year Overview
                </span>
              )}

              {/* Mailbox & Permission Indicator */}
              <div className="hidden md:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                <span
                  className={`w-2 h-2 rounded-full ${
                    status.connected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  contact@gapanchor.com
                </span>
                {roleScope.viewOnly && (
                  <span className="text-slate-500">· IT Support Bookings</span>
                )}
              </div>
            </div>

            {/* Right: iOS Frosted Action Pill (View / Search / Refresh / + / NavDrawer) */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Desktop View Segmented Pills */}
              <div className="hidden sm:inline-flex">
                <TabPillGlide
                  value={viewMode}
                  onChange={(id) => {
                    if (id === 'year') handleOpenYearView();
                    else {
                      triggerTransition('animate-ios-zoom-in');
                      setViewMode(id as any);
                    }
                  }}
                  size="xs"
                  items={[
                    { id: 'year', label: 'Year' },
                    { id: 'month', label: 'Month' },
                    { id: 'week', label: 'Week' },
                    { id: 'list', label: 'Agenda' },
                  ]}
                />
              </div>

              {/* Glass Action Cluster (Search + Refresh + Add Event matching Screenshot 1) */}
              <div className="inline-flex items-center rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs p-0.5">
                <button
                  type="button"
                  onClick={() => setShowSearch((s) => !s)}
                  aria-label="Search events"
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    showSearch || searchQuery
                      ? 'bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => fetchCalendarData(true, true, activeYear)}
                  disabled={refreshing}
                  aria-label="Refresh calendar"
                  title="Sync latest meetings from contact@gapanchor.com"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>

                {roleScope.canCreate && (
                  <button
                    type="button"
                    onClick={() => handleOpenCreateForDate(selectedDate)}
                    aria-label="Add Event"
                    title="Create event on contact@gapanchor.com"
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4 stroke-[2.2]" />
                  </button>
                )}
              </div>

              <NavDrawerButton className="!w-9 !h-9 !rounded-full" />
            </div>
          </div>

          {/* Mobile Status Tag */}
          <div className="flex md:hidden items-center justify-between px-1 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  status.connected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="font-mono">{status.email || 'contact@gapanchor.com'}</span>
              {roleScope.viewOnly && <span>· IT Support</span>}
            </span>
            {roleScope.viewOnly && (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-600">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                View Only
              </span>
            )}
          </div>

          {/* Expandable Search Input */}
          {(showSearch || searchQuery) && (
            <div className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-3 py-1.5 shadow-xs animate-ios-zoom-in">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  roleScope.viewOnly
                    ? 'Search IT Support bookings, attendees...'
                    : 'Search events, leads, attendees...'
                }
                className="compact-mobile-input flex-1 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Month / Week / Agenda Big iOS Title + Prev/Next Chevrons */}
          {viewMode !== 'year' && (
            <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
              <div className="flex items-center gap-2 sm:gap-3">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white leading-none">
                  {viewMode === 'list' ? 'Upcoming' : format(currentDate, 'MMMM')}
                </h1>
                <div className="inline-flex items-center gap-1 ml-1">
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label="Previous"
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label="Next"
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {platformFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setPlatformFilter('all')}
                  className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-full cursor-pointer hover:bg-slate-50"
                >
                  Filter: {platformFilter.replace('_', ' ')} ×
                </button>
              )}
            </div>
          )}

          {/* Sync Warning / Reconnect Banner if contact@gapanchor.com needs attention */}
          {syncError && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <span className="flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{syncError}</span>
              </span>
              {roleScope.isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsConnectModalOpen(true)}
                  className="px-3 py-1 rounded-lg bg-amber-900 text-white font-semibold cursor-pointer"
                >
                  Reconnect contact@gapanchor.com
                </button>
              )}
            </div>
          )}
        </header>

        {/* ──── MAIN VIEW AREA ────────────────────────────────────────── */}
        {loading && events.length === 0 ? (
          <SkeletonCalendarMonth />
        ) : viewMode === 'year' ? (
          <div key={`year-${activeYear}-${animNonce}`}>
            <IosYearView
              year={activeYear}
              currentDate={currentDate}
              selectedDate={selectedDate}
              events={filteredEvents}
              animClass={animClass}
              onSelectMonth={handleSelectMonthFromYear}
              onChangeYear={(delta) => {
                triggerTransition(delta > 0 ? 'animate-ios-slide-next' : 'animate-ios-slide-prev');
                setCurrentDate((prev) => new Date(prev.getFullYear() + delta, prev.getMonth(), 1));
              }}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Primary Calendar View */}
            <main
              key={`${viewMode}-${format(currentDate, 'yyyy-MM')}-${animNonce}`}
              className={`xl:col-span-9 w-full ${animClass}`}
            >
              {/* ── 1. iOS MONTH VIEW (Screenshot 1 Reference) ── */}
              {viewMode === 'month' && (
                <div className="bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl sm:rounded-3xl overflow-hidden shadow-xs">
                  {/* Weekday Row (S M T W T F S) */}
                  <div className="grid grid-cols-7 border-b border-slate-200/70 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95">
                    {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((letter, idx) => (
                      <div
                        key={idx}
                        className="py-2 text-center text-[11px] sm:text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider"
                      >
                        <span className="sm:hidden">{letter}</span>
                        <span className="hidden sm:inline">
                          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][idx]}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Calendar Weeks with Crisp Inter-Week Spacing & Stacked Event Cards */}
                  <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {monthWeeks.map((week, wIdx) => (
                      <div key={wIdx} className="grid grid-cols-7 min-h-[108px] sm:min-h-[146px]">
                        {week.map((day) => {
                          const dayEvents = getEventsForDay(day);
                          const isCurrentMonth = isSameMonth(day, currentDate);
                          const isTodayDate = isToday(day);
                          const isSelected = isSameDay(day, selectedDate);
                          const detailedLimit = 2; // Keep cells uncrowded while showing stacked events cleanly
                          const maxMobileTotal = 5;

                          return (
                            <div
                              key={day.toISOString()}
                              onClick={() => setSelectedDate(day)}
                              onDoubleClick={() => handleOpenCreateForDate(day)}
                              className={`px-0.5 sm:px-1.5 pt-1.5 pb-2.5 sm:min-h-[118px] xl:min-h-[132px] flex flex-col gap-1 transition-colors cursor-pointer border-r last:border-r-0 border-slate-100/80 dark:border-slate-800/50 min-w-0 ${
                                isSelected && !isTodayDate
                                  ? 'bg-slate-50/90 dark:bg-slate-800/40'
                                  : isCurrentMonth
                                  ? 'bg-white dark:bg-transparent hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                                  : 'bg-slate-50/40 dark:bg-slate-950/30 opacity-45'
                              }`}
                            >
                              {/* Centered Day Number Header */}
                              <div className="flex items-center justify-center mb-0.5">
                                <span
                                  className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full inline-flex items-center justify-center text-xs sm:text-sm font-semibold tabular-nums transition-all ${
                                    isTodayDate
                                      ? 'font-bold shadow-xs'
                                      : isSelected
                                      ? 'font-bold ring-1 ring-slate-300 dark:ring-slate-600'
                                      : 'text-slate-900 dark:text-slate-200'
                                  }`}
                                  style={
                                    isTodayDate
                                      ? { backgroundColor: '#FF3B30', color: '#FFFFFF' }
                                      : isSelected
                                      ? { backgroundColor: '#F1F5F9', color: '#0F172A' }
                                      : undefined
                                  }
                                >
                                  {format(day, 'd')}
                                </span>
                              </div>

                              {/* Vertical Event Cards Stack (BOTH Mobile & Desktop matching Screenshot 1) */}
                              <div className="flex flex-col gap-1 min-w-0">
                                {dayEvents.slice(0, maxMobileTotal).map((ev, eIdx) => {
                                  const palette = getIosEventPalette(ev);
                                  const compactTime = formatCompactCalTime(ev.start, ev.isAllDay);
                                  const isCompactChip = eIdx >= detailedLimit && dayEvents.length > 3;

                                  return (
                                    <button
                                      key={ev.id}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleExpandEvent(ev, day);
                                      }}
                                      title={`${ev.title} (${compactTime})`}
                                      style={{
                                        backgroundColor: palette.bg,
                                        color: palette.text,
                                        borderLeft: `2.5px solid ${palette.accent}`,
                                      }}
                                      className={`w-full text-left rounded-[5px] sm:rounded-md transition-transform active:scale-[0.98] cursor-pointer hover:brightness-95 min-w-0 overflow-hidden ${
                                        isCompactChip
                                          ? 'px-1 py-[2px] sm:px-1.5 sm:py-1'
                                          : 'px-1 py-[3px] sm:px-1.5 sm:py-1'
                                      }`}
                                    >
                                      <div
                                        className={`text-[9.5px] sm:text-[11px] font-semibold leading-[1.15] overflow-hidden ${
                                          isCompactChip ? 'truncate' : 'line-clamp-2 break-words'
                                        }`}
                                      >
                                        {ev.title}
                                      </div>
                                      {!isCompactChip && (
                                        <div
                                          className="text-[8.5px] sm:text-[10px] font-medium truncate mt-[1px] leading-tight"
                                          style={{ color: palette.subText }}
                                        >
                                          {compactTime}
                                        </div>
                                      )}
                                    </button>
                                  );
                                })}

                                {dayEvents.length > maxMobileTotal && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedDate(day);
                                      handleExpandEvent(dayEvents[maxMobileTotal], day);
                                    }}
                                    className="w-full text-center py-0.5 rounded text-[9px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer"
                                  >
                                    +{dayEvents.length - maxMobileTotal} more
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── 2. WEEK VIEW ── */}
              {viewMode === 'week' && (
                <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-3 sm:p-5 overflow-x-auto shadow-xs">
                  <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5 md:min-w-[680px]">
                    {weekDays.map((day) => {
                      const dayEvents = getEventsForDay(day);
                      const isTodayDate = isToday(day);
                      const isSelected = isSameDay(day, selectedDate);
                      return (
                        <div
                          key={day.toISOString()}
                          onClick={() => setSelectedDate(day)}
                          className={`min-h-[110px] md:min-h-[380px] p-2.5 rounded-2xl border flex flex-col justify-between transition-colors ${
                            isSelected
                              ? 'border-slate-400 bg-slate-50/70 dark:bg-slate-800/40'
                              : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/50'
                          }`}
                        >
                          <div className="text-center pb-2 border-b border-slate-100 dark:border-slate-800">
                            <p className="text-[11px] font-semibold text-slate-500 uppercase">
                              {format(day, 'EEE')}
                            </p>
                            <p
                              className="text-sm font-bold mx-auto w-7 h-7 rounded-full flex items-center justify-center mt-1 tabular-nums"
                              style={
                                isTodayDate
                                  ? { backgroundColor: '#FF3B30', color: '#FFFFFF' }
                                  : undefined
                              }
                            >
                              {format(day, 'd')}
                            </p>
                          </div>

                          <div className="space-y-1.5 my-2 flex-1 overflow-y-auto">
                            {dayEvents.map((ev) => {
                              const palette = getIosEventPalette(ev);
                              return (
                                <button
                                  key={ev.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleExpandEvent(ev, day);
                                  }}
                                  style={{
                                    backgroundColor: palette.bg,
                                    color: palette.text,
                                    borderLeft: `3px solid ${palette.accent}`,
                                  }}
                                  className="w-full text-left p-2 rounded-lg text-xs cursor-pointer hover:brightness-95 transition-all"
                                >
                                  <p className="font-semibold line-clamp-2 leading-snug">{ev.title}</p>
                                  <p
                                    className="text-[10px] font-medium mt-0.5"
                                    style={{ color: palette.subText }}
                                  >
                                    {formatCompactCalTime(ev.start, ev.isAllDay)} · {ev.durationText}
                                  </p>
                                </button>
                              );
                            })}
                          </div>

                          {roleScope.canCreate && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenCreateForDate(day);
                              }}
                              className="w-full py-1 text-[11px] font-semibold rounded-lg border border-dashed border-slate-300 text-slate-500 hover:text-slate-900 hover:border-slate-400 cursor-pointer"
                            >
                              + Add
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── 3. AGENDA / LIST VIEW ── */}
              {viewMode === 'list' && (
                <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <h3 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-white">
                      Scheduled Sessions ({filteredEvents.length})
                    </h3>
                    <span className="text-[11px] font-mono text-slate-500">
                      contact@gapanchor.com
                    </span>
                  </div>

                  {filteredEvents.length === 0 ? (
                    <div className="text-center py-12 text-slate-500">
                      <CalendarIcon className="w-8 h-8 mx-auto mb-2 opacity-40" />
                      <p className="text-sm font-semibold">No meetings found</p>
                      <p className="text-xs mt-1 text-slate-400">
                        Try adjusting your search or selected year.
                      </p>
                    </div>
                  ) : (
                    filteredEvents.map((ev) => {
                      const palette = getIosEventPalette(ev);
                      const d = parseISO(ev.start);
                      const joinHref = ev.joinUrl
                        ? ev.platform === 'teams'
                          ? cleanTeamsMeetingUrl(ev.joinUrl) || ev.joinUrl
                          : ev.joinUrl
                        : null;

                      return (
                        <div
                          key={ev.id}
                          onClick={() => handleExpandEvent(ev, d)}
                          className="p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all cursor-pointer flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-1.5 self-stretch rounded-full shrink-0"
                              style={{ backgroundColor: palette.accent }}
                            />
                            <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex flex-col items-center justify-center shrink-0">
                              <span className="text-[10px] font-bold uppercase text-[#FF3B30]">
                                {format(d, 'MMM')}
                              </span>
                              <span className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                                {format(d, 'd')}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                                {ev.title}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500 flex-wrap">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {formatFullCalTime(ev.start)} · {ev.durationText}
                                </span>
                                <span>·</span>
                                <span style={{ color: palette.subText }} className="font-semibold">
                                  {palette.label}
                                </span>
                              </div>
                            </div>
                          </div>

                          {joinHref && (
                            <a
                              href={joinHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#EEF2FF] text-indigo-700 hover:bg-indigo-100 inline-flex items-center gap-1 shrink-0 no-underline"
                            >
                              <span>Join</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* Selected Day Quick Schedule Beneath Month Grid on Mobile/Tablet (< xl) */}
              {viewMode === 'month' && (
                <div className="xl:hidden mt-3 sm:mt-4 bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 tabular-nums"
                        style={
                          isToday(selectedDate)
                            ? { backgroundColor: '#FF3B30', color: '#FFFFFF' }
                            : { backgroundColor: '#F1F5F9', color: '#0F172A' }
                        }
                      >
                        {format(selectedDate, 'd')}
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                          {format(selectedDate, 'EEEE, d MMMM yyyy')}
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {selectedDayEvents.length === 0
                            ? 'No meetings scheduled'
                            : `${selectedDayEvents.length} meeting${
                                selectedDayEvents.length > 1 ? 's' : ''
                              }`}
                        </p>
                      </div>
                    </div>

                    {roleScope.canCreate && (
                      <button
                        type="button"
                        onClick={() => handleOpenCreateForDate(selectedDate)}
                        style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold hover:opacity-90 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Event</span>
                      </button>
                    )}
                  </div>

                  {selectedDayEvents.length > 0 && (
                    <div className="space-y-2">
                      {selectedDayEvents.map((ev) => {
                        const palette = getIosEventPalette(ev);
                        const joinHref = ev.joinUrl
                          ? ev.platform === 'teams'
                            ? cleanTeamsMeetingUrl(ev.joinUrl) || ev.joinUrl
                            : ev.joinUrl
                          : null;
                        const cleanLoc =
                          ev.location && /^https?:\/\//i.test(ev.location.trim())
                            ? ev.platformName || 'Online Meeting'
                            : ev.location;

                        return (
                          <div
                            key={ev.id}
                            onClick={() => handleExpandEvent(ev, selectedDate)}
                            className="p-2.5 sm:p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all cursor-pointer flex items-center justify-between gap-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-1 self-stretch rounded-full shrink-0"
                                style={{ backgroundColor: palette.accent }}
                              />
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                                  {ev.title}
                                </p>
                                <p className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                                  <span>{formatFullCalTime(ev.start)}</span>
                                  <span>·</span>
                                  <span>{ev.durationText}</span>
                                  {cleanLoc && (
                                    <>
                                      <span>·</span>
                                      <span className="truncate max-w-[140px]">{cleanLoc}</span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {joinHref && (
                                <a
                                  href={joinHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#F1F5F9] hover:bg-[#E2E8F0] text-slate-900 no-underline"
                                >
                                  Join
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleExpandEvent(ev, selectedDate);
                                }}
                                className="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                              >
                                Details
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </main>

            {/* Desktop Secondary Sidebar (Day Schedule, Mailbox Status & Platform Filters) */}
            <aside className="xl:col-span-3 space-y-4">
              {/* Desktop Selected Day Schedule (eliminates empty vertical space on xl) */}
              {viewMode === 'month' && (
                <div className="hidden xl:flex flex-col bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 tabular-nums"
                        style={
                          isToday(selectedDate)
                            ? { backgroundColor: '#FF3B30', color: '#FFFFFF' }
                            : { backgroundColor: '#F1F5F9', color: '#0F172A' }
                        }
                      >
                        {format(selectedDate, 'd')}
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {format(selectedDate, 'EEEE, d MMM yyyy')}
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {selectedDayEvents.length === 0
                            ? 'No meetings scheduled'
                            : `${selectedDayEvents.length} meeting${
                                selectedDayEvents.length > 1 ? 's' : ''
                              }`}
                        </p>
                      </div>
                    </div>

                    {roleScope.canCreate && (
                      <button
                        type="button"
                        onClick={() => handleOpenCreateForDate(selectedDate)}
                        style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold hover:opacity-90 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add</span>
                      </button>
                    )}
                  </div>

                  {selectedDayEvents.length > 0 && (
                    <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                      {selectedDayEvents.map((ev) => {
                        const palette = getIosEventPalette(ev);
                        const joinHref = ev.joinUrl
                          ? ev.platform === 'teams'
                            ? cleanTeamsMeetingUrl(ev.joinUrl) || ev.joinUrl
                            : ev.joinUrl
                          : null;
                        const cleanLoc =
                          ev.location && /^https?:\/\//i.test(ev.location.trim())
                            ? ev.platformName || 'Online Meeting'
                            : ev.location;

                        return (
                          <div
                            key={ev.id}
                            onClick={() => handleExpandEvent(ev, selectedDate)}
                            className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-1 self-stretch rounded-full shrink-0"
                                style={{ backgroundColor: palette.accent }}
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                  {ev.title}
                                </p>
                                <p className="text-[10.5px] text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                                  <span>{formatFullCalTime(ev.start)}</span>
                                  <span>·</span>
                                  <span>{ev.durationText}</span>
                                  {cleanLoc && (
                                    <>
                                      <span>·</span>
                                      <span className="truncate">{cleanLoc}</span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            {joinHref && (
                              <a
                                href={joinHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-[#F1F5F9] hover:bg-[#E2E8F0] text-slate-900 no-underline shrink-0"
                              >
                                Join
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Calendar Account & Permission Scope Card */}
              <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Microsoft 365 Calendar
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      status.connected ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {status.connected ? 'Synced' : 'Disconnected'}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 space-y-1">
                  <p className="text-xs font-mono font-semibold text-slate-900 dark:text-white truncate">
                    contact@gapanchor.com
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {roleScope.isAdmin
                      ? 'Administrator access: all bookings & training schedules visible.'
                      : 'Employee view: IT Support appointment schedules only.'}
                  </p>
                </div>

                {roleScope.isAdmin && (
                  <button
                    type="button"
                    onClick={() => setIsConnectModalOpen(true)}
                    className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Manage / Reconnect Mailbox
                  </button>
                )}
              </div>

              {/* Filter by Platform (Counts from Permitted Events Only) */}
              <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Filter By Platform
                  </h3>
                  <Video className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="space-y-1">
                  {[
                    { id: 'all', label: 'All Visible Sessions', count: platformCounts.all, dot: '#007AFF' },
                    { id: 'teams', label: 'Microsoft Teams', count: platformCounts.teams, dot: '#2563EB' },
                    { id: 'google_meet', label: 'Google Meet', count: platformCounts.google_meet, dot: '#10B981' },
                    { id: 'zoom', label: 'Zoom', count: platformCounts.zoom, dot: '#0EA5E9' },
                    { id: 'in_person', label: 'In-Person / Other', count: platformCounts.in_person, dot: '#8B5CF6' },
                  ].map((p) => {
                    const active = platformFilter === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPlatformFilter(p.id as any)}
                        style={active ? { backgroundColor: '#171717', color: '#FFFFFF' } : undefined}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'shadow-xs'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: active ? '#FF3B30' : p.dot }}
                          />
                          <span>{p.label}</span>
                        </span>
                        <span
                          style={active ? { backgroundColor: 'rgba(255,255,255,0.2)', color: '#FFFFFF' } : undefined}
                          className={`text-[10.5px] font-mono px-2 py-0.5 rounded-full ${
                            active
                              ? ''
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {p.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* ──── FLOATING iOS BOTTOM DOCK (Screenshots 1 & 3) ─────────────── */}
      <div className="fixed bottom-3 left-0 right-0 z-30 w-full max-w-full px-2 sm:px-6 md:px-8 pointer-events-none flex items-center justify-between">
        <button
          type="button"
          onClick={handleToday}
          className="pointer-events-auto h-10 px-4 rounded-full bg-white/95 dark:bg-slate-800/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700 shadow-lg text-sm font-semibold text-slate-900 dark:text-white hover:bg-white cursor-pointer active:scale-95 transition-all"
        >
          Today
        </button>

        <div className="pointer-events-auto relative flex items-center gap-1 rounded-full bg-white/95 dark:bg-slate-800/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700 shadow-lg p-1">
          <button
            type="button"
            onClick={() => {
              if (viewMode === 'month') handleOpenYearView();
              else {
                triggerTransition('animate-ios-zoom-in');
                setViewMode('month');
              }
            }}
            title={viewMode === 'month' ? 'Switch to Year View' : 'Switch to Month View'}
            style={
              viewMode === 'month' || viewMode === 'year'
                ? { backgroundColor: '#171717', color: '#FFFFFF' }
                : undefined
            }
            className={`w-9 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              viewMode === 'month' || viewMode === 'year'
                ? 'shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100'
            }`}
          >
            {viewMode === 'year' ? <CalendarDays className="w-4 h-4" /> : <Grid className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerTransition('animate-ios-zoom-in');
              setViewMode(viewMode === 'week' ? 'list' : viewMode === 'list' ? 'month' : 'list');
            }}
            title="Toggle Agenda / Week View"
            style={
              viewMode === 'list' || viewMode === 'week'
                ? { backgroundColor: '#171717', color: '#FFFFFF' }
                : undefined
            }
            className={`w-9 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              viewMode === 'list' || viewMode === 'week'
                ? 'shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100'
            }`}
          >
            {viewMode === 'week' ? (
              <CalendarRange className="w-4 h-4" />
            ) : (
              <ListFilter className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowPlatformFilter((v) => !v)}
            title="Filter by Platform"
            className={`sm:hidden w-9 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              platformFilter !== 'all' || showPlatformFilter
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          {showPlatformFilter && (
            <div className="sm:hidden absolute bottom-12 right-0 w-48 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl p-1.5 space-y-1">
              {[
                { id: 'all', label: `All (${platformCounts.all})` },
                { id: 'teams', label: `Teams (${platformCounts.teams})` },
                { id: 'google_meet', label: `Meet (${platformCounts.google_meet})` },
                { id: 'zoom', label: `Zoom (${platformCounts.zoom})` },
                { id: 'in_person', label: `In-Person (${platformCounts.in_person})` },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPlatformFilter(opt.id as any);
                    setShowPlatformFilter(false);
                  }}
                  style={platformFilter === opt.id ? { backgroundColor: '#171717', color: '#FFFFFF' } : undefined}
                  className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    platformFilter === opt.id
                      ? 'shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Expanded Event Detail Modal (Screenshot 2 Reference) */}
      <IosEventDetailModal
        event={selectedEvent}
        dayEvents={selectedEvent ? getEventsForDay(parseISO(selectedEvent.start)) : []}
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        onSelectEvent={(ev) => setSelectedEvent(ev)}
      />

      {/* Create Event Modal (Admin Only) */}
      {roleScope.canCreate && (
        <CreateEventModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onEventCreated={handleEventCreated}
          initialDate={createInitialDate}
        />
      )}

      {/* Connect contact@gapanchor.com Modal (Admin Only) */}
      {roleScope.isAdmin && (
        <ConnectCalendarModal
          isOpen={isConnectModalOpen}
          onClose={() => setIsConnectModalOpen(false)}
          onConnected={() => fetchCalendarData(true, true, activeYear)}
          defaultEmail="contact@gapanchor.com"
        />
      )}
    </div>
  );
}
