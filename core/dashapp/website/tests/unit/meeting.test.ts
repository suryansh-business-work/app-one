import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookingMessage, dayParts, localZone, meetingDays, sameAsIst, slotLabel, SLOT_HOURS, whenText } from '../../src/scripts/meeting';

// Friday 11 Dec 2026, 20:00 in India: the rest of Friday is too soon and the weekend is skipped.
const FRIDAY_EVENING = new Date('2026-12-11T14:30:00Z');
const MONDAY_10_IST = new Date('2026-12-14T04:30:00Z');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('meetingDays', () => {
  it('offers the next ten working days in India, starting after the lead time', () => {
    const days = meetingDays(FRIDAY_EVENING);
    expect(days).toHaveLength(10);
    expect(days[0]!.key).toBe('2026-12-14');
    expect(days.at(-1)!.key).toBe('2026-12-25');
    expect(days.map((d) => d.key)).not.toContain('2026-12-19');
    expect(days[0]!.slots).toHaveLength(SLOT_HOURS.length);
    expect(days[0]!.slots[0]).toEqual(MONDAY_10_IST);
  });

  it('drops the slots that start inside the lead time', () => {
    // Monday 05:30 India time, 8 hours ahead is 13:30: only the 14:00 to 17:00 slots are left that day.
    const [today] = meetingDays(new Date('2026-12-14T00:00:00Z'), 1, 8);
    expect(today!.key).toBe('2026-12-14');
    expect(today!.slots.map((s) => s.toISOString())).toEqual([
      '2026-12-14T08:30:00.000Z',
      '2026-12-14T09:30:00.000Z',
      '2026-12-14T10:30:00.000Z',
      '2026-12-14T11:30:00.000Z',
    ]);
  });
});

describe('localZone', () => {
  it('uses the browser time zone, or India when there is none', () => {
    expect(localZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: '' } as Intl.ResolvedDateTimeFormatOptions);
    expect(localZone()).toBe('Asia/Kolkata');
  });
});

describe('labels', () => {
  it('names the day of an IST date key', () => {
    expect(dayParts('2026-12-14')).toEqual(['Mon', '14 Dec']);
  });

  it('shows the time once when the visitor is on India time', () => {
    expect(sameAsIst(MONDAY_10_IST, 'Asia/Calcutta')).toBe(true);
    expect(slotLabel(MONDAY_10_IST, 'Asia/Kolkata')).toEqual({ main: '10:00', sub: '' });
    expect(whenText(MONDAY_10_IST, 'Asia/Kolkata')).toBe('Mon 14 Dec 2026, 10:00 IST');
  });

  it('shows the visitor time with India time beside it, and the weekday when it differs', () => {
    expect(slotLabel(MONDAY_10_IST, 'Europe/London')).toEqual({ main: '04:30', sub: '10:00 IST' });
    expect(slotLabel(MONDAY_10_IST, 'America/New_York')).toEqual({ main: 'Sun 23:30', sub: '10:00 IST' });
    expect(whenText(MONDAY_10_IST, 'America/New_York')).toBe('Mon 14 Dec 2026, 10:00 IST (Sun 13 Dec, 23:30 America/New_York)');
  });
});

describe('bookingMessage', () => {
  const req = { slot: MONDAY_10_IST.toISOString(), timeZone: 'Asia/Kolkata', message: 'A booking app for yoga studios.', estimate: 'DashApp build: ₹1,55,000' };

  it('puts the slot, the message and the estimate in one lead message', () => {
    expect(bookingMessage(req, 'Page: /pricing')).toBe(
      'Consultation request\n\nMeeting: Mon 14 Dec 2026, 10:00 IST, 30 minutes, video call\nTo discuss: A booking app for yoga studios.\nEstimate: DashApp build: ₹1,55,000\n\n--\nPage: /pricing',
    );
  });

  it('leaves the estimate out when there is none', () => {
    expect(bookingMessage({ ...req, estimate: '' }, 'Page: /pricing')).not.toContain('Estimate');
  });

  it('sends a too-short message as typed so the API error reaches the field', () => {
    expect(bookingMessage({ ...req, message: ' hi ' }, 'Page: /pricing')).toBe(' hi ');
  });
});
