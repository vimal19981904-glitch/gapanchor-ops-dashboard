export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  cleanDescription?: string;
  location: string;
  start: string;
  end: string;
  isAllDay: boolean;
  isCancelled?: boolean;
  durationText: string;
  platform: 'google_meet' | 'teams' | 'zoom' | 'in_person' | 'other';
  platformName: string;
  joinUrl: string | null;
  attendees: { email: string; name?: string; responseStatus?: string }[];
  organizer?: { email: string; name?: string };
  assignedStaff?: string;
  serviceName?: string;
  categories?: string[];
  webLink?: string;
  isDemo?: boolean;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  scmProgram?: string;
  meetingId?: string;
  passcode?: string;
  eventCategory?:
    | 'it_support'
    | 'manhattan_active'
    | 'manhattan_proactive'
    | 'blue_yonder'
    | 'restricted_training';
  sourceCalendar?: string;
}

const IST_TZ = 'Asia/Kolkata';

export function getIstDateKey(isoOrDate: string | Date): string {
  try {
    const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-CA', { timeZone: IST_TZ });
  } catch {
    return '';
  }
}

export function getIstParts(iso: string): { year: number; month: number; day: number; hour: number; minute: number } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { year: 2026, month: 0, day: 1, hour: 0, minute: 0 };
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parseInt(parts.find((p) => p.type === t)?.value || '0', 10);
  return {
    year: get('year'),
    month: get('month') - 1,
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

/**
 * Formats compact iOS Calendar time (e.g. "6 PM", "7:30 AM", "9 PM")
 */
export function formatCompactCalTime(iso: string, isAllDay = false): string {
  if (isAllDay) return 'All Day';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const { hour, minute } = getIstParts(iso);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const h12 = hour % 12 || 12;
    return minute === 0 ? `${h12} ${ampm}` : `${h12}:${String(minute).padStart(2, '0')} ${ampm}`;
  } catch {
    return '';
  }
}

/**
 * Formats time with minutes (e.g. "7:30 AM")
 */
export function formatFullCalTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', {
      timeZone: IST_TZ,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

/**
 * Formats iOS detail date header (e.g. "Tuesday, 1 December 2026")
 */
export function formatIosLongDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', {
      timeZone: IST_TZ,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

/**
 * Event color palette matching iOS Calendar reference (pastel sky/blue for IT Support,
 * soft indigo/violet/emerald accents for enterprise sessions, muted slate for canceled).
 */
export function getIosEventPalette(event: CalendarEvent): {
  bg: string;
  bgHover: string;
  text: string;
  subText: string;
  accent: string;
  label: string;
  border: string;
} {
  if (event.isCancelled || /^canceled:/i.test(event.title)) {
    return {
      bg: '#F1F5F9',
      bgHover: '#E2E8F0',
      text: '#475569',
      subText: '#64748B',
      accent: '#94A3B8',
      label: 'Canceled',
      border: '#E2E8F0',
    };
  }

  switch (event.eventCategory) {
    case 'manhattan_active':
      return {
        bg: '#DBEAFE',
        bgHover: '#BFDBFE',
        text: '#0F172A',
        subText: '#1E40AF',
        accent: '#2563EB',
        label: 'Manhattan Active WMS',
        border: '#BFDBFE',
      };
    case 'manhattan_proactive':
      return {
        bg: '#E0E7FF',
        bgHover: '#C7D2FE',
        text: '#1E1B4B',
        subText: '#4338CA',
        accent: '#4F46E5',
        label: 'Manhattan ProActive',
        border: '#C7D2FE',
      };
    case 'blue_yonder':
      return {
        bg: '#D1FAE5',
        bgHover: '#A7F3D0',
        text: '#064E3B',
        subText: '#047857',
        accent: '#059669',
        label: 'Blue Yonder',
        border: '#A7F3D0',
      };
    case 'restricted_training':
      return {
        bg: '#EDE9FE',
        bgHover: '#DDD6FE',
        text: '#2E1065',
        subText: '#6D28D9',
        accent: '#7C3AED',
        label: 'Training / Internal',
        border: '#DDD6FE',
      };
    case 'it_support':
    default:
      return {
        bg: '#D6ECFF',
        bgHover: '#BEE0FF',
        text: '#0F172A',
        subText: '#0369A1',
        accent: '#007AFF',
        label: 'IT Support Booking',
        border: '#BAE0FF',
      };
  }
}

export function extractStructuredEventDetails(event: CalendarEvent) {
  let customerName = event.customerName;
  let customerEmail = event.customerEmail;
  let customerPhone = event.customerPhone;
  let scmProgram = event.scmProgram;
  let assignedStaff = event.assignedStaff;
  let meetingId = event.meetingId;
  let passcode = event.passcode;

  const rawText = event.cleanDescription || event.description || '';

  if (!customerName) {
    const m = rawText.match(/(?:👤\s*Customer|Customer\s*Name|Name):\s*([^\n•\r<]+)/i);
    if (m?.[1]?.trim()) customerName = m[1].trim();
  }
  if (!customerEmail) {
    const m = rawText.match(/(?:✉️|Email):\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
    if (m?.[1]?.trim()) customerEmail = m[1].trim();
    else {
      const mGen = rawText.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
      if (mGen && !mGen[1].includes('microsoft.com') && !mGen[1].includes('gapanchor.com')) {
        customerEmail = mGen[1].trim();
      }
    }
  }
  if (!customerPhone) {
    const m = rawText.match(/(?:📞|Phone(?:\s*Number)?):\s*([\d\s+()-]{7,})/i);
    if (m?.[1]?.trim()) customerPhone = m[1].trim();
  }
  if (!scmProgram) {
    const m = rawText.match(/(?:📦\s*Program|Program|Answer\s*-):\s*([^\n•\r<]+)/i);
    if (m?.[1]?.trim()) scmProgram = m[1].trim();
  }
  if (!assignedStaff) {
    const m = rawText.match(/(?:👥\s*Staff|Assigned\s*Staff(?:\s*Group)?):\s*([^\n•\r<]+)/i);
    if (m?.[1]?.trim()) assignedStaff = m[1].trim();
  }
  if (!meetingId) {
    const m = rawText.match(/(?:🔑\s*Meeting ID|Meeting ID):\s*([0-9\s]+)/i);
    if (m?.[1]?.trim()) meetingId = m[1].trim();
  }
  if (!passcode) {
    const m = rawText.match(/(?:🔒\s*Passcode|Passcode):\s*([A-Za-z0-9]+)/i);
    if (m?.[1]?.trim()) passcode = m[1].trim();
  }

  const notes = rawText
    .split(/[\n•]/)
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      if (
        /^(?:👤\s*Customer|Customer|Name|Email|Phone|Program|Service|🎓\s*Service|👥\s*Staff|Assigned\s*Staff|Meeting ID|Passcode):/i.test(
          l,
        )
      ) {
        return false;
      }
      if (/^(?:✉️|📞|📦|🔑|🔒|🎓|👥)/.test(l)) return false;
      return true;
    })
    .join('\n');

  return { customerName, customerEmail, customerPhone, scmProgram, assignedStaff, meetingId, passcode, notes };
}
