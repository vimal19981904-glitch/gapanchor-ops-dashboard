'use client';

import React, { useMemo } from 'react';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isToday, isSameMonth, isSameDay } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getIstDateKey, type CalendarEvent } from './calendar-utils';

interface IosYearViewProps {
  year: number;
  currentDate: Date;
  selectedDate: Date;
  events: CalendarEvent[];
  animClass?: string;
  onSelectMonth: (monthIndex: number) => void;
  onChangeYear: (delta: number) => void;
}

const MONTH_SHORT_LABELS = [
  'Jan', 'Feb', 'Mar',
  'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep',
  'Oct', 'Nov', 'Dec',
];

export default function IosYearView({
  year,
  currentDate,
  selectedDate,
  events,
  animClass = 'animate-ios-zoom-out',
  onSelectMonth,
  onChangeYear,
}: IosYearViewProps) {
  // Build lookup set of YYYY-MM-DD strings (already permission-filtered by server)
  const eventDaysSet = useMemo(() => {
    const set = new Set<string>();
    for (const ev of events) {
      const k = getIstDateKey(ev.start);
      if (k) set.add(k);
    }
    return set;
  }, [events]);

  const now = new Date();
  const activeMonth = currentDate.getFullYear() === year ? currentDate.getMonth() : -1;

  return (
    <div className={`w-full ${animClass}`}>
      <div className="bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-8 shadow-sm">
        {/* Centered Red Year Heading matching Screenshot 3 */}
        <div className="flex items-center justify-center gap-4 mb-6 sm:mb-8">
          <button
            type="button"
            onClick={() => onChangeYear(-1)}
            aria-label="Previous year"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight select-none tabular-nums">
            <span style={{ color: '#FF3B30' }}>{year}</span>
          </h2>

          <button
            type="button"
            onClick={() => onChangeYear(1)}
            aria-label="Next year"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* 12 Months in Clean 3-Column Layout (Screenshots 2 & 3 reference) */}
        <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:gap-x-8 sm:gap-y-8">
          {MONTH_SHORT_LABELS.map((label, monthIdx) => {
            const monthStart = new Date(year, monthIdx, 1);
            const monthEnd = endOfMonth(monthStart);
            const leadingBlanks = monthStart.getDay(); // 0=Sun..6=Sat
            const days = eachDayOfInterval({ start: monthStart, end: monthEnd });

            const isCurrentRealMonth = now.getFullYear() === year && now.getMonth() === monthIdx;
            const isSelectedMonth = activeMonth === monthIdx;

            return (
              <button
                key={label}
                type="button"
                onClick={() => onSelectMonth(monthIdx)}
                className={`group text-left rounded-2xl p-1.5 sm:p-3 transition-all duration-200 cursor-pointer border ${
                  isSelectedMonth
                    ? 'border-[#FF3B30]/25 bg-rose-50/30 dark:bg-rose-500/10'
                    : 'border-transparent hover:bg-slate-50/90 dark:hover:bg-slate-800/50 hover:border-slate-200/70 dark:hover:border-slate-700/60'
                } active:scale-[0.98]`}
              >
                {/* Month Name (Red if current/selected month) */}
                <div
                  className="text-sm sm:text-base font-bold mb-1.5 sm:mb-2 tracking-tight transition-colors"
                  style={{
                    color: isCurrentRealMonth || isSelectedMonth ? '#FF3B30' : undefined,
                  }}
                >
                  <span
                    className={
                      isCurrentRealMonth || isSelectedMonth
                        ? ''
                        : 'text-slate-900 dark:text-slate-100 group-hover:text-[#FF3B30]'
                    }
                  >
                    {label}
                  </span>
                </div>

                {/* Compact 7-Column Calendar Numbers */}
                <div className="grid grid-cols-7 gap-y-1 text-center">
                  {Array.from({ length: leadingBlanks }).map((_, bIdx) => (
                    <span key={`b-${bIdx}`} className="h-4 sm:h-5" />
                  ))}

                  {days.map((d) => {
                    const isTodayDate = isToday(d);
                    const isSel = isSameDay(d, selectedDate) && isSameMonth(d, monthStart);
                    const key = format(d, 'yyyy-MM-dd');
                    const hasEvents = eventDaysSet.has(key);

                    return (
                      <div key={key} className="flex flex-col items-center justify-center">
                        <span
                          className={`inline-flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 text-[9.5px] sm:text-[11px] leading-none font-semibold rounded-full tabular-nums ${
                            isTodayDate
                              ? 'text-white font-bold shadow-xs'
                              : isSel
                              ? 'font-bold ring-1 ring-[#FF3B30]'
                              : 'text-slate-800 dark:text-slate-300'
                          }`}
                          style={
                            isTodayDate
                              ? { backgroundColor: '#FF3B30', color: '#FFFFFF' }
                              : isSel
                              ? { color: '#FF3B30', backgroundColor: 'rgba(255,59,48,0.08)' }
                              : undefined
                          }
                        >
                          {d.getDate()}
                        </span>
                        {/* Tiny unobtrusive event dot */}
                        <span
                          className={`w-1 h-1 rounded-full mt-[1px] ${
                            hasEvents
                              ? isTodayDate
                                ? 'bg-[#FF3B30]'
                                : 'bg-sky-500/70 dark:bg-sky-400/70'
                              : 'bg-transparent'
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
