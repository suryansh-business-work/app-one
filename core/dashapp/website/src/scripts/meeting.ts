// Meeting slots for the consultation form on /pricing: 30-minute calls in DashApp's working hours (Monday to
// Friday, India time), shown in the visitor's own time zone. A request, not a booking: no calendar is connected,
// so we confirm the time by email. The request is a lead like any other (src/scripts/lead.ts).
import { composeMessage, type Section } from './lead';

/** India Standard Time is UTC+5:30 all year (no daylight saving). */
export const IST_OFFSET_MIN = 330;
export const IST_ZONE = 'Asia/Kolkata';
/** Start of each slot, in hours IST. Lunch (13:00) is left free. */
export const SLOT_HOURS = [10, 11, 12, 14, 15, 16, 17] as const;
export const MEETING_MINUTES = 30;
/** The earliest slot offered is at least this far ahead, so we can confirm it first. */
export const LEAD_HOURS = 12;
export const DAYS_SHOWN = 10;

export interface Day {
  /** IST calendar date, YYYY-MM-DD. */
  key: string;
  slots: Date[];
}

/** The next `count` working days (IST) that still have a slot at least `leadHours` ahead of `now`. */
export function meetingDays(now: Date, count = DAYS_SHOWN, leadHours = LEAD_HOURS): Day[] {
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const earliest = now.getTime() + leadHours * 3_600_000;
  const days: Day[] = [];
  for (let i = 0; days.length < count; i++) {
    const date = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + i));
    const weekday = date.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const slots = SLOT_HOURS.map((h) => new Date(date.getTime() + (h * 60 - IST_OFFSET_MIN) * 60_000)).filter((s) => s.getTime() >= earliest);
    if (slots.length) days.push({ key: date.toISOString().slice(0, 10), slots });
  }
  return days;
}

/** The visitor's time zone, or IST when the browser does not say. */
export function localZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || IST_ZONE;
}

const fmt = (timeZone: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone, ...opts });

/** Weekday and date of an IST day key, for its button: ['Tue', '15 Dec']. */
export function dayParts(key: string): [string, string] {
  const d = new Date(`${key}T00:00:00Z`);
  return [fmt('UTC', { weekday: 'short' }).format(d), fmt('UTC', { day: 'numeric', month: 'short' }).format(d)];
}

export function time(slot: Date, timeZone: string): string {
  return fmt(timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(slot);
}

/** True when the visitor's clock reads the same as India's at this moment. */
export function sameAsIst(slot: Date, timeZone: string): boolean {
  const full = { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  return fmt(timeZone, full).format(slot) === fmt(IST_ZONE, full).format(slot);
}

/** The label on a time button, in the visitor's zone; the weekday is added when it differs from the IST day. */
export function slotLabel(slot: Date, timeZone: string): { main: string; sub: string } {
  if (sameAsIst(slot, timeZone)) return { main: time(slot, timeZone), sub: '' };
  const day = fmt(timeZone, { weekday: 'short' }).format(slot);
  const istDay = fmt(IST_ZONE, { weekday: 'short' }).format(slot);
  return { main: `${day === istDay ? '' : `${day} `}${time(slot, timeZone)}`, sub: `${time(slot, IST_ZONE)} IST` };
}

/** 'Mon 14 Dec 2026, 10:00 IST', plus the visitor's own time when it differs. */
export function whenText(slot: Date, timeZone: string): string {
  const ist = `${fmt(IST_ZONE, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(slot).replace(',', '')}, ${time(slot, IST_ZONE)} IST`;
  if (sameAsIst(slot, timeZone)) return ist;
  const local = fmt(timeZone, { weekday: 'short', day: 'numeric', month: 'short' }).format(slot).replace(',', '');
  return `${ist} (${local}, ${time(slot, timeZone)} ${timeZone})`;
}

export interface BookingRequest {
  /** ISO time of the chosen slot. */
  slot: string;
  timeZone: string;
  message: string;
  /** The estimate from the page, or '' when there is none. */
  estimate: string;
}

/**
 * The consultation request as one lead message: the slot, the visitor's message, then the estimate, which is
 * shortened first if the whole would pass the API limit. A message under the API's 10-character minimum is sent
 * as typed, so the server's validation error still reaches the field.
 */
export function bookingMessage(req: BookingRequest, context: string): string {
  if (req.message.trim().length < 10) return req.message;
  const sections: Section[] = [
    ['Meeting', `${whenText(new Date(req.slot), req.timeZone)}, ${MEETING_MINUTES} minutes, video call`],
    ['To discuss', req.message],
    ['Estimate', req.estimate ? `\n${req.estimate}` : ''],
  ];
  return composeMessage('Consultation request', sections, context);
}
