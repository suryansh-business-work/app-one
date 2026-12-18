/** What a seat pays and how it is measured, as kept on the seat (JSON, in rupees), and the steps Undo takes back. */
import { recordApi, request } from '@dashapp/platform-ui';
import { hrApi, hrPost, num, parseJson, restoreRecord, text, updateRecord, type Rec } from '../api.ts';
import type { Step } from './history.ts';

export type SeatPay = {
  label: string; kind: 'fixed' | 'variable'; every: 'month' | 'year' | 'unit'; amount: number; min?: number | null; max?: number | null; note?: string | null;
};
export type Kpi = { name: string; unit?: string | null; target?: number | null; every: 'month' | 'quarter' | 'year'; weight: number };
export type Kra = { title: string; description?: string | null; weight: number; kpis: Kpi[] };

export const payOf = (seat: Rec): SeatPay[] => parseJson<SeatPay[]>(seat.values.payLines, []);
export const krasOf = (seat: Rec): Kra[] => parseJson<Kra[]>(seat.values.kras, []);

/** What pay lines cost a month: a yearly amount counts as a twelfth, pay per unit is not budgeted. Worked out in paise. */
export const seatCost = (lines: ReadonlyArray<Pick<SeatPay, 'every' | 'amount'>>): number =>
  lines.reduce((paise, l) => paise + (l.every === 'unit' ? 0 : Math.round((l.amount * 100) / (l.every === 'year' ? 12 : 1))), 0) / 100;

export const costOf = (seats: readonly Rec[]): number => seats.reduce((sum, s) => sum + (num(s, 'monthlyCost') ?? 0), 0);

// ---- Steps ----

const SEATS = 'team-seats';

/** Writes these values onto the seat as it is now, so nothing changed since is lost. */
const write = async (org: string, id: string, values: Record<string, unknown>) => {
  const now = await request<Rec>(recordApi(org, SEATS, id));
  await updateRecord(org, SEATS, now, values);
};

/** Brings a removed seat back. One that is back already stays, so a step that stopped half way can run again. */
const bringBack = async (org: string, id: string) => {
  const seat = await request<Rec>(recordApi(org, SEATS, id));
  if (seat.deletedAt) await restoreRecord(org, SEATS, id);
};

export type Removed = { removed: string[]; moved: string[] };
export const removeSeat = (org: string, id: string, withTeam: boolean) => hrPost<Removed>(org, `org/seats/${encodeURIComponent(id)}/remove`, { withTeam });

/** A seat that was changed: only what differs is put back. */
export function changed(org: string, label: string, before: Rec, after: Rec): Step {
  const keys = [...new Set([...Object.keys(before.values), ...Object.keys(after.values)])]
    .filter((k) => JSON.stringify(before.values[k] ?? null) !== JSON.stringify(after.values[k] ?? null));
  const only = (seat: Rec) => Object.fromEntries(keys.map((k) => [k, seat.values[k] ?? null]));
  return { label, undo: () => write(org, after.id, only(before)), redo: () => write(org, after.id, only(after)) };
}

export function added(org: string, seat: Rec): Step {
  return { label: `Add ${text(seat, 'title')}`, undo: () => removeSeat(org, seat.id, false), redo: () => bringBack(org, seat.id) };
}

export function gone(org: string, seat: Rec, withTeam: boolean, { removed, moved }: Removed): Step {
  return {
    label: `Remove ${text(seat, 'title')}`,
    undo: async () => {
      for (const id of removed) await bringBack(org, id);
      for (const id of moved) await write(org, id, { parent: seat.id });
    },
    redo: () => removeSeat(org, seat.id, withTeam),
  };
}

export const teamPath = (org: string, id: string) => hrApi(org, `org/teams/${encodeURIComponent(id)}`);
