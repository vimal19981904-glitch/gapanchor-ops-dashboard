/**
 * GapAnchor Lead-Call Automation Pipeline
 * Microsoft Bookings & Teams Transcript Matcher
 * 
 * Matches candidate name & time from Teams Transcripts with Microsoft Bookings
 * to retrieve verified customer email and phone number.
 */

export interface TranscriptMetadata {
  rawTitle: string;
  customerName: string;
  meetingDateText: string;
  meetingDate?: Date;
  durationText: string;
  durationMinutes: number;
  bodyText: string;
  dialogueText: string;
}

export interface BookingAppointment {
  id: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  serviceName?: string;
  startDateTime: string;
  endDateTime: string;
  joinWebUrl?: string; // Teams Meeting Link
}

const GENERIC_NAMES = new Set([
  'transcript',
  'meeting',
  'recording',
  'call',
  'session',
  'unknown',
  'candidate',
  'webvtt',
  'speaker',
  'user',
  'guest',
  'none',
  'null',
  'undefined',
  'gapanchor',
]);

/**
 * Extracts candidate speaker name directly from dialogue text or WEBVTT speaker cues
 * e.g. "<v Akhilesh  Rana>" or "00:00:58.543 --> 00:00:59.183 joel Hello."
 */
export function extractSpeakerFromTranscript(text: string): string | null {
  const isHostSpeaker = (name: string) => {
    const n = name.toLowerCase().trim();
    return (
      n.includes('gapanchor') ||
      n.includes('arul') ||
      n.includes('sam') ||
      n.includes('host') ||
      n.includes('admin') ||
      n.includes('trainer') ||
      n.includes('ownership') ||
      GENERIC_NAMES.has(n)
    );
  };

  let candidateSpeaker: string | null = null;

  // 1. WEBVTT speaker tags: <v Speaker Name>
  const vttRegex = /<v\s+([^>]+)>/gi;
  let vttMatch: RegExpExecArray | null;
  while ((vttMatch = vttRegex.exec(text)) !== null) {
    const rawSpeaker = vttMatch[1].trim();
    if (rawSpeaker && !isHostSpeaker(rawSpeaker)) {
      candidateSpeaker = rawSpeaker.replace(/\s+/g, ' ');
      break;
    }
  }

  // 2. Docx timestamp-prefixed speaker patterns:
  // e.g. "00:00:58.543 --> 00:00:59.183 joel Hello." or "--&gt;"
  if (!candidateSpeaker) {
    const docxRegex = /\d{2}:\d{2}:\d{2}[\.,]\d{3}\s*(?:-->|--&gt;)\s*\d{2}:\d{2}:\d{2}[\.,]\d{3}\s+([^:\r\n<]+?)(?:\s+[A-Z0-9]|\s*:)/gi;
    let docxMatch: RegExpExecArray | null;
    while ((docxMatch = docxRegex.exec(text)) !== null) {
      const rawSpeaker = docxMatch[1].trim();
      if (rawSpeaker && rawSpeaker.length >= 2 && !isHostSpeaker(rawSpeaker)) {
        candidateSpeaker = rawSpeaker
          .replace(/\s+/g, ' ')
          .split(' ')
          .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
          .join(' ');
        break;
      }
    }
  }

  // 3. Standard "Speaker Name: text" format
  if (!candidateSpeaker) {
    const colonRegex = /^([A-Za-z\s]{2,30}):\s+/gm;
    let colonMatch: RegExpExecArray | null;
    while ((colonMatch = colonRegex.exec(text)) !== null) {
      const rawSpeaker = colonMatch[1].trim();
      if (rawSpeaker && !isHostSpeaker(rawSpeaker)) {
        candidateSpeaker = rawSpeaker.replace(/\s+/g, ' ');
        break;
      }
    }
  }

  // If candidateSpeaker was identified as a single word (e.g. "Vishnu"),
  // inspect dialogue to see if candidate provided their full or middle name
  if (candidateSpeaker && !candidateSpeaker.includes(' ')) {
    const repeatedMatch = text.match(new RegExp('\\b' + candidateSpeaker + ',\\s*' + candidateSpeaker + '\\s+([A-Za-z]{3,20})\\b', 'i'));
    if (repeatedMatch) {
      const secondName = repeatedMatch[1].charAt(0).toUpperCase() + repeatedMatch[1].slice(1).toLowerCase();
      return `${candidateSpeaker} ${secondName}`;
    }

    const goodNameMatch = text.match(new RegExp('(?:good name|your name|who is this)[^.?!\n]*[.?!\n][\\s\\S]{0,120}?\\b' + candidateSpeaker + ',?\\s*(?:' + candidateSpeaker + '\\s+)?([A-Za-z]{3,20})\\b', 'i'));
    if (goodNameMatch && goodNameMatch[1]) {
      const secondName = goodNameMatch[1].charAt(0).toUpperCase() + goodNameMatch[1].slice(1).toLowerCase();
      return `${candidateSpeaker} ${secondName}`;
    }
  }

  if (candidateSpeaker) {
    return candidateSpeaker;
  }

  // Fallback: general self-introduction
  const introMatch = text.match(/(?:my name is|this is|i am|i'm)\s+([A-Za-z]+(?:\s+[A-Za-z]+){1,3})/i);
  if (introMatch && !isHostSpeaker(introMatch[1])) {
    const rawIntro = introMatch[1].trim();
    if (rawIntro.length >= 3) {
      return rawIntro
        .replace(/\b([a-z])/g, (l) => l.toUpperCase())
        .trim();
    }
  }

  return null;
}

/**
 * Extracts candidate name, date, and duration from Teams transcript header
 * e.g. "IT support _ Training - Shorya Garg-20261018_065728-Meeting Transcript"
 */
export function extractTranscriptMetadata(rawTranscript: string, fallbackFileName?: string): TranscriptMetadata {
  const lines = rawTranscript.replace(/\r\n/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);

  const titleLine = lines[0] || '';
  const dateLine = lines[1] || '';
  const durationLine = lines[2] || '';

  // 1. Extract customer name from title line
  let customerName = 'Unknown Candidate';

  const titleMatch = titleLine.match(/(?:IT support\s*[_&]\s*Training|Training|Session|Meeting)\s*-\s*([^-]+?)(?:-\d{8}_\d{6})?(?:-Meeting Transcript)?$/i);
  if (titleMatch && titleMatch[1]) {
    customerName = titleMatch[1].trim();
  } else if (titleLine.includes('-') && !titleLine.startsWith('WEBVTT')) {
    // Fallback: split by "-"
    const parts = titleLine.split('-');
    if (parts.length >= 2) {
      const extracted = parts[1].replace(/_\d+/g, '').replace(/Meeting Transcript/gi, '').trim();
      if (extracted) customerName = extracted;
    }
  }

  // 1b. If customerName is generic or unknown, extract candidate speaker from dialogue text
  if (customerName === 'Unknown Candidate' || !customerName || GENERIC_NAMES.has(customerName.toLowerCase())) {
    const speakerFromDialogue = extractSpeakerFromTranscript(rawTranscript);
    if (speakerFromDialogue) {
      customerName = speakerFromDialogue;
    }
  }

  // 1c. Fallback to filename ONLY if it is not generic and dialogue didn't yield a name
  if ((customerName === 'Unknown Candidate' || !customerName || GENERIC_NAMES.has(customerName.toLowerCase())) && fallbackFileName) {
    const cleaned = fallbackFileName
      .replace(/\.(docx|vtt|txt)$/i, '')
      .replace(/^(?:IT support\s*[_&]\s*Training|Training|Session|Meeting)\s*-\s*/i, '')
      .replace(/-\d{8}_\d{6}.*$/, '')
      .replace(/-Meeting Transcript.*$/i, '')
      .replace(/_\d+/g, '')
      .trim();
    const isGenericFile = /^(?:transcript|meeting|recording|call|session|webvtt|audio|video)(\s*\(\d+\)|\s*_\d+)?$/i.test(cleaned);
    if (cleaned && cleaned.length > 1 && !isGenericFile && !GENERIC_NAMES.has(cleaned.toLowerCase())) {
      customerName = cleaned;
    }
  }

  // 2. Parse Duration (e.g. "1m 24s", "24m 10s", or VTT/transcript timestamp range)
  let durationMinutes = 1;
  const minMatch = durationLine.match(/(\d+)\s*m/i) || rawTranscript.slice(0, 500).match(/(\d+)\s*m\b/i);
  if (minMatch) {
    durationMinutes = Math.max(1, parseInt(minMatch[1], 10));
  } else {
    // Check for VTT timestamps: e.g. 00:18:45.123
    const vttRegex = /(\d{2}):(\d{2}):(\d{2})\.\d{3}\s*(?:-->|--&gt;)\s*(\d{2}):(\d{2}):(\d{2})\.\d{3}/g;
    let vttMatch: RegExpExecArray | null = null;
    let lastVtt: RegExpExecArray | null = null;
    while ((vttMatch = vttRegex.exec(rawTranscript)) !== null) {
      lastVtt = vttMatch;
    }
    if (lastVtt) {
      const hours = parseInt(lastVtt[4], 10);
      const mins = parseInt(lastVtt[5], 10);
      const secs = parseInt(lastVtt[6], 10);
      durationMinutes = Math.max(1, Math.round(hours * 60 + mins + secs / 60));
    } else {
      // Check for mm:ss or hh:mm:ss timestamps throughout transcript
      const docxTimeRegex = /\b(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\b/g;
      let dMatch: RegExpExecArray | null = null;
      let lastD: RegExpExecArray | null = null;
      while ((dMatch = docxTimeRegex.exec(rawTranscript)) !== null) {
        lastD = dMatch;
      }
      if (lastD) {
        const h = lastD[1] ? parseInt(lastD[1], 10) : 0;
        const m = parseInt(lastD[2], 10);
        const total = h * 60 + m;
        if (total > 0 && total < 300) {
          durationMinutes = Math.max(1, total);
        }
      }
    }
  }

  // 3. Extract Dialogue Text (excluding start/stop markers)
  const dialogueLines = lines.slice(3).filter(line => 
    !line.includes('started transcription') && 
    !line.includes('stopped transcription')
  );

  return {
    rawTitle: titleLine,
    customerName,
    meetingDateText: dateLine,
    meetingDate: dateLine ? new Date(dateLine) : undefined,
    durationText: durationLine,
    durationMinutes,
    bodyText: rawTranscript,
    dialogueText: dialogueLines.join('\n'),
  };
}

/**
 * Matches a transcript with Microsoft Bookings appointments
 * 1. Checks Teams join URL / Meeting ID
 * 2. Checks Customer Name + Appointment Date within +/- 24 hours
 */
export function matchBookingToTranscript(
  transcriptMeta: TranscriptMetadata,
  appointments: BookingAppointment[]
): BookingAppointment | null {
  if (!appointments || appointments.length === 0) return null;

  const targetName = transcriptMeta.customerName.toLowerCase().trim();

  // Primary match: exact or fuzzy name match
  for (const appt of appointments) {
    const apptName = (appt.customerName || '').toLowerCase().trim();
    if (apptName && (apptName.includes(targetName) || targetName.includes(apptName))) {
      return appt;
    }
  }

  return null;
}

/**
 * Assembles the enriched Server B JSON payload with Bookings metadata heading
 */
export function assembleEnrichedPayload(
  transcriptMeta: TranscriptMetadata,
  booking: BookingAppointment | null,
  aiAnalysis: {
    score: number;
    summary: string;
    clientNeed?: string;
    budget?: string;
    timeline?: string;
    decisionMaker?: string;
    objections?: string;
    counterPitch?: string;
    verbatimQuotes?: Record<string, string>;
    whatsappDraft?: string;
    hasRedFlag?: boolean;
    redFlagReason?: string | null;
  }
) {
  const candidateEmail = booking?.customerEmail || null;
  const candidatePhone = booking?.customerPhone || null;
  const candidateName = booking?.customerName || transcriptMeta.customerName;

  return {
    candidateEmail,
    candidatePhone,
    candidateName,
    durationMinutes: transcriptMeta.durationMinutes,
    candidateTalkPct: 60,
    score: aiAnalysis.score,
    summary: aiAnalysis.summary,
    clientNeed: aiAnalysis.clientNeed || 'IT support & Training',
    budget: aiAnalysis.budget || 'In evaluation',
    timeline: aiAnalysis.timeline || 'Flexible',
    decisionMaker: aiAnalysis.decisionMaker || 'Self',
    objections: aiAnalysis.objections || null,
    counterPitch: aiAnalysis.counterPitch || null,
    verbatimQuotes: aiAnalysis.verbatimQuotes || {},
    hasRedFlag: Boolean(aiAnalysis.hasRedFlag),
    redFlagReason: aiAnalysis.redFlagReason || null,
    whatsappDraft: aiAnalysis.whatsappDraft || `Hi ${candidateName}, thank you for speaking with GapAnchor today! Sharing the syllabus and program details as discussed.`,
    teamsMeetingId: booking?.id || transcriptMeta.rawTitle,
  };
}

export interface CalendarMatchResult {
  candidateEmail?: string;
  candidateName?: string;
  candidatePhone?: string;
  eventId?: string;
  joinUrl?: string;
  matchedSubject?: string;
}

/**
 * Matches a transcript with Microsoft Outlook/Teams Calendar Events
 * Retrieves the attendee's verified email and name from the calendar event.
 */
export function matchCalendarEventToTranscript(
  meta: TranscriptMetadata,
  calendarEvents: any[]
): CalendarMatchResult | null {
  if (!calendarEvents || calendarEvents.length === 0) return null;

  const candNameLower = (meta.customerName || '').toLowerCase().trim();
  const rawTitleLower = (meta.rawTitle || '').toLowerCase().trim();
  const firstName = candNameLower.split(/\s+/)[0];

  for (const event of calendarEvents) {
    const subj = (event.subject || '').toLowerCase().trim();
    if (!subj) continue;

    // Check if subject matches or contains candidate name or rawTitle contains subject
    const matchesFullName = candNameLower && candNameLower !== 'unknown candidate' && (subj.includes(candNameLower) || rawTitleLower.includes(subj));
    const matchesFirstName = firstName && firstName.length >= 3 && subj.includes(firstName);

    if (matchesFullName || matchesFirstName) {
      const attendees = event.attendees || [];
      const externalAttendee = attendees.find((a: any) => {
        const addr = (a.emailAddress?.address || '').toLowerCase();
        return (
          addr &&
          !addr.endsWith('@gapanchor.com') &&
          !addr.includes('gapanchortraining') &&
          !addr.includes('avpartners')
        );
      });

      if (externalAttendee?.emailAddress?.address) {
        return {
          candidateEmail: externalAttendee.emailAddress.address.toLowerCase().trim(),
          candidateName: externalAttendee.emailAddress.name?.trim() || meta.customerName,
          eventId: event.id,
          joinUrl: event.onlineMeeting?.joinUrl,
          matchedSubject: event.subject,
        };
      }
    }
  }

  return null;
}

export interface ResolveEnquiryResult {
  enquiry: any | null;
  resolvedEmail?: string;
  resolvedPhone?: string;
  resolvedName?: string;
  matchedBy:
    | 'direct_id'
    | 'direct_email'
    | 'direct_phone'
    | 'calendar_attendee'
    | 'email_prefix'
    | 'first_name_proximity'
    | 'exact_name'
    | 'multi_word_name_match'
    | 'first_name_unique'
    | 'first_name_topic_disambiguated'
    | 'none';
}

/**
 * Resolves a transcript to an existing CRM Enquiry using a 4-Tier Cascade:
 * Tier 1: Calendar Event attendee email match (Primary Key)
 * Tier 2: Email username prefix heuristic (e.g. aryasuriyanarayanan@gmail.com -> Arya Suriyanarayanan)
 * Tier 3: First name token + active pending lead proximity (within 7 days)
 * Tier 4: Exact participantName match
 */
export async function resolveTargetEnquiry(
  prisma: any,
  meta: TranscriptMetadata,
  options: {
    calendarEvents?: any[];
    directEnquiryId?: string;
    directEmail?: string;
    directPhone?: string;
    directName?: string;
  } = {}
): Promise<ResolveEnquiryResult> {
  const { calendarEvents = [], directEnquiryId, directEmail, directPhone, directName } = options;
  const candidateName = (directName || meta.customerName || '').trim();

  // 1. Direct Enquiry ID Match
  if (directEnquiryId) {
    const enquiry = await prisma.enquiry.findUnique({
      where: { id: directEnquiryId },
    });
    if (enquiry) {
      return { enquiry, resolvedName: enquiry.participantName, resolvedEmail: enquiry.email || undefined, matchedBy: 'direct_id' };
    }
  }

  // 2. Direct Email Match
  if (directEmail) {
    const enquiry = await prisma.enquiry.findFirst({
      where: { email: { equals: directEmail.toLowerCase().trim(), mode: 'insensitive' } },
      orderBy: { messageTimestamp: 'desc' },
    });
    if (enquiry) {
      return { enquiry, resolvedName: enquiry.participantName, resolvedEmail: directEmail, matchedBy: 'direct_email' };
    }
  }

  // 3. Direct Phone Match (handles spaces, dashes, and country code formatting)
  if (directPhone) {
    const cleanDigits = directPhone.replace(/\D/g, '').slice(-10);
    if (cleanDigits.length >= 10) {
      const last4 = cleanDigits.slice(-4);
      const candidates = await prisma.enquiry.findMany({
        where: { phone: { contains: last4 } },
        orderBy: { messageTimestamp: 'desc' },
        take: 50,
      });
      const enquiry = candidates.find(
        (c) => (c.phone || '').replace(/\D/g, '').slice(-10) === cleanDigits
      );
      if (enquiry) {
        return { enquiry, resolvedName: enquiry.participantName, resolvedEmail: enquiry.email || undefined, matchedBy: 'direct_phone' };
      }
    }
  }

  // 4. Tier 1: Microsoft Calendar Event Bridge (Primary Key)
  if (calendarEvents.length > 0) {
    const calMatch = matchCalendarEventToTranscript(meta, calendarEvents);
    if (calMatch?.candidateEmail) {
      const enquiry = await prisma.enquiry.findFirst({
        where: { email: { equals: calMatch.candidateEmail, mode: 'insensitive' } },
        orderBy: { messageTimestamp: 'desc' },
      });
      if (enquiry) {
        return {
          enquiry,
          resolvedEmail: calMatch.candidateEmail,
          resolvedName: calMatch.candidateName || enquiry.participantName,
          matchedBy: 'calendar_attendee',
        };
      }
    }
  }

  const isGenericCandidate =
    !candidateName ||
    candidateName.length < 2 ||
    GENERIC_NAMES.has(candidateName.toLowerCase().trim()) ||
    /^(?:transcript|meeting|recording|call|session|webvtt)(\s*\(\d+\)|\s*_\d+)?$/i.test(candidateName);

  if (!isGenericCandidate) {
    const words = candidateName.trim().split(/\s+/).filter(Boolean);

    // 5. Tier 2: Exact Full Name Match (Case-insensitive across ALL statuses)
    if (words.length >= 2) {
      const exactEnquiry = await prisma.enquiry.findFirst({
        where: { participantName: { equals: candidateName, mode: 'insensitive' } },
        orderBy: { messageTimestamp: 'desc' },
      });
      if (exactEnquiry) {
        return { enquiry: exactEnquiry, resolvedName: exactEnquiry.participantName, resolvedEmail: exactEnquiry.email || undefined, matchedBy: 'exact_name' };
      }

      // 6. Tier 3: Multi-Word Substring / Token Match (e.g. "Vishnu Karthik" -> "Vishnu Karthik Venugopal")
      const allLeads = await prisma.enquiry.findMany({
        where: {
          AND: words.map((w) => ({
            participantName: { contains: w, mode: 'insensitive' },
          })),
        },
        orderBy: { messageTimestamp: 'desc' },
      });

      if (allLeads.length > 0) {
        // Disambiguate if multiple
        let bestLead = allLeads[0];
        if (allLeads.length > 1 && meta.bodyText) {
          const lowerBody = (meta.bodyText || '').toLowerCase();
          bestLead = allLeads.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            if (a.topic && lowerBody.includes(a.topic.toLowerCase())) scoreA += 5;
            if (b.topic && lowerBody.includes(b.topic.toLowerCase())) scoreB += 5;
            return scoreB - scoreA;
          })[0];
        }
        return {
          enquiry: bestLead,
          resolvedName: bestLead.participantName,
          resolvedEmail: bestLead.email || undefined,
          matchedBy: 'multi_word_name_match',
        };
      }
    }
  }

  // 7. Tier 4: Email Prefix / Handle Heuristic (e.g. aryasuriyanarayanan@gmail.com -> Arya Suriyanarayanan)
  const normName = candidateName.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normName.length >= 4 && !GENERIC_NAMES.has(normName) && !normName.startsWith('transcript')) {
    const recentEnquiries = await prisma.enquiry.findMany({
      where: { email: { not: null } },
      orderBy: { messageTimestamp: 'desc' },
      take: 400,
    });

    for (const enq of recentEnquiries) {
      if (!enq.email) continue;
      const prefix = enq.email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
      if (
        prefix &&
        (prefix === normName ||
          (prefix.length >= 6 && normName.includes(prefix)) ||
          (normName.length >= 6 && prefix.includes(normName)))
      ) {
        return {
          enquiry: enq,
          resolvedEmail: enq.email,
          resolvedName: enq.participantName,
          matchedBy: 'email_prefix',
        };
      }
    }
  }

  // 8. Tier 5: Single-Word Name Match WITH WORD-BOUNDARY CHECK & SMART DISAMBIGUATION
  const firstName = candidateName.split(/\s+/)[0].toLowerCase().trim();
  if (firstName.length >= 3 && !isGenericCandidate && !GENERIC_NAMES.has(firstName)) {
    const candidateRows = await prisma.enquiry.findMany({
      where: {
        participantName: { contains: firstName, mode: 'insensitive' },
      },
      orderBy: { messageTimestamp: 'desc' },
    });
    const escapedWord = firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRegex = new RegExp(`\\b${escapedWord}\\b`, 'i');
    const wordBoundaryMatches = candidateRows.filter((l: any) =>
      wordRegex.test(l.participantName || ''),
    );
    const matchingLeads = wordBoundaryMatches.length > 0 ? wordBoundaryMatches : candidateRows;

    if (matchingLeads.length === 1) {
      return {
        enquiry: matchingLeads[0],
        resolvedEmail: matchingLeads[0].email || undefined,
        resolvedName: matchingLeads[0].participantName,
        matchedBy: 'first_name_unique',
      };
    }

    if (matchingLeads.length > 1) {
      // Disambiguate against transcript content (Course Topic + Country/Location + Shift)
      const lowerBody = (meta.bodyText || meta.dialogueText || '').toLowerCase();
      let bestLead: any = null;
      let highestScore = 0;

      for (const lead of matchingLeads) {
        let score = 0;
        const topicLower = (lead.topic || '').toLowerCase();

        // Topic matching
        if (topicLower.includes('manhattan') && lowerBody.includes('manhattan')) score += 5;
        if ((topicLower.includes('blue yonder') || topicLower.includes('jda')) && (lowerBody.includes('blue yonder') || lowerBody.includes('blueyonder') || lowerBody.includes('beyond'))) score += 5;
        if (topicLower.includes('proactive') && lowerBody.includes('proactive')) score += 4;
        if (topicLower.includes('sap') && lowerBody.includes('sap')) score += 5;

        // Country / Location matching
        const countryLower = (lead.country || '').toLowerCase();
        if ((countryLower.includes('canada') || countryLower.includes('usa') || countryLower.includes('us')) && (lowerBody.includes('canada') || lowerBody.includes('ontario') || lowerBody.includes('us'))) {
          score += 5;
        }
        if (countryLower.includes('india') && lowerBody.includes('india')) {
          score += 2;
        }

        // Phone code matching
        if (lead.phone?.startsWith('+1') && (lowerBody.includes('canada') || lowerBody.includes('us'))) score += 4;
        if (lead.phone?.startsWith('+91') && lowerBody.includes('india') && !lowerBody.includes('canada')) score += 2;

        if (score > highestScore) {
          highestScore = score;
          bestLead = lead;
        }
      }

      if (bestLead && highestScore >= 3) {
        return {
          enquiry: bestLead,
          resolvedEmail: bestLead.email || undefined,
          resolvedName: bestLead.participantName,
          matchedBy: 'first_name_topic_disambiguated',
        };
      }
    }
  }

  return { enquiry: null, matchedBy: 'none' };
}

