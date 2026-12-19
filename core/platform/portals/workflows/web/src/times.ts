/** Schedules in words: the five fields of a cron line as "every day at 09:00" and back. */
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const EVERY = { minutes: 'Every few minutes', hour: 'Every hour', day: 'Every day', week: 'On some weekdays', month: 'Every month', custom: 'Written by hand' };
export type Plain = { every: keyof typeof EVERY; step: number; minute: number; time: string; days: string[]; day: number };

const two = (n: string) => n.padStart(2, '0');

/** `mon-fri,sun` as days, or null when it is written with numbers or names of its own. */
function daysOf(text: string): string[] | null {
  const out: string[] = [];
  for (const part of text.split(',')) {
    const [from, to] = part.split('-').map((d) => DAYS.indexOf(d));
    if (from < 0 || (to !== undefined && to < from)) return null;
    out.push(...DAYS.slice(from, (to ?? from) + 1));
  }
  return out;
}

export function read(cron: string): Plain {
  const plain: Plain = { every: 'custom', step: 15, minute: 0, time: '09:00', days: DAYS.slice(0, 5), day: 1 };
  const [minute, hour, day, month, weekday] = cron.trim().toLowerCase().split(/\s+/);
  const is = (text: string) => /^\d{1,2}$/.test(text);
  if (month !== '*') return plain;
  const step = /^\*\/(\d+)$/.exec(minute);
  if (step && hour === '*' && day === '*' && weekday === '*') return { ...plain, every: 'minutes', step: Number(step[1]) };
  if (!is(minute)) return plain;
  if (hour === '*' && day === '*' && weekday === '*') return { ...plain, every: 'hour', minute: Number(minute) };
  if (!is(hour)) return plain;
  const timed = { ...plain, time: `${two(hour)}:${two(minute)}` };
  if (day === '*' && weekday === '*') return { ...timed, every: 'day' };
  if (is(day) && weekday === '*') return { ...timed, every: 'month', day: Number(day) };
  const days = day === '*' ? daysOf(weekday ?? '') : null;
  return days ? { ...timed, every: 'week', days } : plain;
}

export function written(p: Plain): string {
  const [hour, minute] = (p.time || '00:00').split(':').map(Number);
  switch (p.every) {
    case 'minutes': return `*/${p.step} * * * *`;
    case 'hour': return `${p.minute} * * * *`;
    case 'week': return `${minute} ${hour} * * ${DAYS.filter((d) => p.days.includes(d)).join(',')}`;
    case 'month': return `${minute} ${hour} ${p.day} * *`;
    default: return `${minute} ${hour} * * *`;
  }
}

export function described(cron: string): string {
  const p = read(cron);
  switch (p.every) {
    case 'minutes': return `Every ${p.step} minutes`;
    case 'hour': return `Every hour at minute ${p.minute}`;
    case 'day': return `Every day at ${p.time}`;
    case 'week': return `${p.days.join(', ')} at ${p.time}`;
    case 'month': return `Day ${p.day} of every month at ${p.time}`;
    default: return cron;
  }
}
