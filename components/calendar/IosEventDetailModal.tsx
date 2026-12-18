'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Video,
  Copy,
  Check,
  Bell,
  Calendar as CalendarIcon,
  Mail,
  Phone,
  User,
  Users,
  Briefcase,
  Key,
  FileText,
  ExternalLink,
  Share2,
} from 'lucide-react';
import { toast } from 'sonner';
import { cleanTeamsMeetingUrl } from '@/lib/teams-utils';
import {
  extractStructuredEventDetails,
  formatFullCalTime,
  formatIosLongDate,
  getIosEventPalette,
  getIstDateKey,
  getIstParts,
  type CalendarEvent,
} from './calendar-utils';

interface IosEventDetailModalProps {
  event: CalendarEvent | null;
  dayEvents: CalendarEvent[]; // Already permission-filtered for user role!
  isOpen: boolean;
  onClose: () => void;
  onSelectEvent?: (event: CalendarEvent) => void;
}

export default function IosEventDetailModal({
  event,
  dayEvents,
  isOpen,
  onClose,
  onSelectEvent,
}: IosEventDetailModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const details = useMemo(() => (event ? extractStructuredEventDetails(event) : null), [event]);

  // Mini 3-hour day timeline window matching Screenshot 2
  const timelineWindow = useMemo(() => {
    if (!event) return { hours: [7, 8, 9], minHour: 7, maxHour: 10, items: [] as CalendarEvent[] };
    const startParts = getIstParts(event.start);
    const baseHour = Math.max(0, Math.min(21, startParts.hour));
    const hours = [baseHour, baseHour + 1, baseHour + 2];
    const minHour = baseHour;
    const maxHour = baseHour + 3;

    const targetKey = getIstDateKey(event.start);
    const sameDay = dayEvents.filter((ev) => getIstDateKey(ev.start) === targetKey && !ev.isAllDay);

    const nearby = sameDay.filter((ev) => {
      const p = getIstParts(ev.start);
      const frac = p.hour + p.minute / 60;
      return frac >= minHour - 0.5 && frac <= maxHour;
    });

    return { hours, minHour, maxHour, items: nearby.length > 0 ? nearby : [event] };
  }, [event, dayEvents]);

  if (!isOpen || !event || !details) return null;

  const palette = getIosEventPalette(event);
  const joinHref = event.joinUrl
    ? event.platform === 'teams'
      ? cleanTeamsMeetingUrl(event.joinUrl) || event.joinUrl
      : event.joinUrl
    : null;

  const handleCopy = () => {
    const link = joinHref || event.webLink || event.title;
    navigator.clipboard.writeText(link);
    setCopied(true);
    toast.success(joinHref ? 'Meeting join link copied' : 'Event details copied');
    setTimeout(() => setCopied(false), 1800);
  };

  const formatHourLabel = (h: number) => {
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${h12} ${ampm}`;
  };

  const organizerDisplay =
    event.organizer?.name && event.organizer?.email
      ? `${event.organizer.name} (${event.organizer.email})`
      : event.organizer?.email || 'contact@gapanchor.com';

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-0 sm:p-5 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={event.title}
    >
      {/* Apple iOS Grouped Inset Event Sheet matching Screenshot 2 */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#F2F2F7] dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl border border-white/60 dark:border-slate-700 animate-ios-sheet-up"
      >
        {/* Top Action Bar */}
        <div className="sticky top-0 z-20 flex items-center justify-between px-4 sm:px-5 pt-4 pb-2 bg-[#F2F2F7]/95 dark:bg-slate-900/95 backdrop-blur-md">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event details"
            className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 font-mono truncate px-2">
            {event.sourceCalendar || 'contact@gapanchor.com'}
          </span>

          <button
            type="button"
            onClick={handleCopy}
            title="Copy meeting link"
            className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Share2 className="w-4 h-4" />}
          </button>
        </div>

        <div className="px-4 sm:px-5 pb-6 space-y-5">
          {/* Title with Thick Vertical Accent Bar (Screenshot 2) */}
          <div className="flex items-stretch gap-3.5 pt-1">
            <div
              className="w-1.5 rounded-full shrink-0"
              style={{ backgroundColor: palette.accent }}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-snug">
                {event.title}
              </h2>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {formatIosLongDate(event.start)}
              </p>
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                {event.isAllDay
                  ? 'All Day'
                  : `${formatFullCalTime(event.start)} – ${formatFullCalTime(event.end)}`}
                <span className="ml-2 text-xs text-slate-500">({event.durationText} IST)</span>
              </p>
            </div>
          </div>

          {/* Location & Teams Section (Screenshot 2) */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-1">
              Location
            </h3>

            {joinHref ? (
              <div className="rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 px-4 py-3 flex items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: '#EEF2FF', color: '#4F46E5' }}
                  >
                    <Video className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {event.platformName || 'Teams'}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={joinHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full text-xs font-bold bg-[#F1F5F9] hover:bg-[#E2E8F0] text-slate-900 transition-colors no-underline"
                  >
                    <span>Join</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="w-8 h-8 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-slate-700 flex items-center justify-center cursor-pointer"
                    title="Copy Join Link"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 px-4 py-3 text-sm font-medium text-slate-800 dark:text-slate-200 shadow-xs">
              {event.location || (joinHref ? 'Microsoft Teams Meeting' : 'Scheduled Session')}
            </div>
          </div>

          {/* Mini Day Timeline Preview (Screenshot 2) */}
          <div className="rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 p-3.5 shadow-xs space-y-2">
            {timelineWindow.hours.map((h) => {
              const hourEvents = timelineWindow.items.filter(
                (item) => getIstParts(item.start).hour === h,
              );
              return (
                <div key={h} className="flex items-start gap-3 min-h-[28px]">
                  <span className="w-11 text-[11px] font-medium text-slate-400 tabular-nums shrink-0 pt-0.5 text-right">
                    {formatHourLabel(h)}
                  </span>
                  <div className="flex-1 border-t border-slate-100 dark:border-slate-700/70 pt-1 space-y-1">
                    {hourEvents.map((evItem) => {
                      const isCurrent = evItem.id === event.id;
                      return (
                        <button
                          key={evItem.id}
                          type="button"
                          onClick={() => onSelectEvent?.(evItem)}
                          className={`w-full text-left px-2.5 py-1 rounded-md text-[11px] font-semibold truncate transition-all cursor-pointer ${
                            isCurrent
                              ? 'shadow-xs'
                              : 'opacity-85 hover:opacity-100'
                          }`}
                          style={
                            isCurrent
                              ? { backgroundColor: '#007AFF', color: '#FFFFFF' }
                              : { backgroundColor: '#D6ECFF', color: '#0369A1', borderLeft: '3px solid #007AFF' }
                          }
                        >
                          {evItem.title} ({formatFullCalTime(evItem.start)})
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Options Section (Screenshot 2) */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-1">
              Options
            </h3>
            <div className="rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 divide-y divide-slate-100 dark:divide-slate-700/60 shadow-xs overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                <span className="inline-flex items-center gap-2.5 font-medium text-slate-800 dark:text-slate-200">
                  <CalendarIcon className="w-4 h-4 text-slate-500" />
                  Calendar
                </span>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: palette.accent }}
                  />
                  <span>{palette.label}</span>
                </span>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                <span className="inline-flex items-center gap-2.5 font-medium text-slate-800 dark:text-slate-200">
                  <Bell className="w-4 h-4 text-slate-500" />
                  Owner
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[230px]">
                  {organizerDisplay}
                </span>
              </div>
            </div>
          </div>

          {/* Structured Details & Metadata Section */}
          {(details.customerName ||
            details.customerEmail ||
            details.customerPhone ||
            details.scmProgram ||
            details.assignedStaff ||
            details.meetingId ||
            details.notes ||
            (event.attendees && event.attendees.length > 0)) && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-1">
                Details
              </h3>
              <div className="rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 divide-y divide-slate-100 dark:divide-slate-700/60 shadow-xs overflow-hidden text-xs">
                {details.customerName && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium">
                      <User className="w-3.5 h-3.5" /> Customer
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white text-right">
                      {details.customerName}
                    </span>
                  </div>
                )}

                {details.customerEmail && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium shrink-0">
                      <Mail className="w-3.5 h-3.5" /> Email
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200 truncate text-right">
                      {details.customerEmail}
                    </span>
                  </div>
                )}

                {details.customerPhone && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium shrink-0">
                      <Phone className="w-3.5 h-3.5" /> Phone
                    </span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200 text-right">
                      {details.customerPhone}
                    </span>
                  </div>
                )}

                {details.scmProgram && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium shrink-0">
                      <Briefcase className="w-3.5 h-3.5" /> Program
                    </span>
                    <span className="font-semibold text-indigo-700 dark:text-indigo-300 text-right">
                      {details.scmProgram}
                    </span>
                  </div>
                )}

                {details.assignedStaff && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium shrink-0">
                      <Users className="w-3.5 h-3.5" /> Assigned Staff
                    </span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 text-right">
                      {details.assignedStaff}
                    </span>
                  </div>
                )}

                {details.meetingId && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium shrink-0">
                      <Key className="w-3.5 h-3.5" /> Meeting ID
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200 text-right">
                      {details.meetingId}
                      {details.passcode ? ` · Passcode: ${details.passcode}` : ''}
                    </span>
                  </div>
                )}

                {event.attendees && event.attendees.length > 0 && (
                  <div className="px-4 py-2.5 space-y-1.5">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium">
                      <Users className="w-3.5 h-3.5" /> Attendees ({event.attendees.length})
                    </span>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {event.attendees.map((att, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700/60 text-slate-700 dark:text-slate-200 text-[11px] font-medium"
                        >
                          {att.name || att.email}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {details.notes && (
                  <div className="px-4 py-2.5 space-y-1">
                    <span className="inline-flex items-center gap-2 text-slate-500 font-medium">
                      <FileText className="w-3.5 h-3.5" /> Notes
                    </span>
                    <p className="whitespace-pre-line text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {details.notes}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
