/** A loaded list with what this page changed itself on top, so a save or delete shows without loading again. */
import type { PortalRecord } from '@dashapp/platform-ui';
import { useState } from 'react';
import { str } from './api.ts';

export type Records = { all: PortalRecord[]; keep: (r: PortalRecord) => void; drop: (id: string) => void };

export function useRecords(loaded: PortalRecord[] | undefined): Records {
  // `null`: deleted here just now.
  const [local, setLocal] = useState<Record<string, PortalRecord | null>>({});
  const mine = Object.values(local).filter((r) => r !== null);
  const all = [...(loaded ?? []).filter((r) => !(r.id in local)), ...mine];
  all.sort((a, b) => str(a.values.name).localeCompare(str(b.values.name)));
  return {
    all,
    keep: (r) => setLocal((l) => ({ ...l, [r.id]: r })),
    drop: (id) => setLocal((l) => ({ ...l, [id]: null })),
  };
}
