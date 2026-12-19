/** Who signs in, and the two organizations every portal under test has. */
import type { Person } from './server.ts';

export type Org = { slug: string; name: string };

export const A: Org = { slug: 'e2e-north', name: 'North Star Bakery' };
export const B: Org = { slug: 'e2e-south', name: 'South Side Studio' };

export const people = {
  /** Owns organization A. */
  owner: { email: 'asha.owner@north.example', name: 'Asha Rao' },
  /** A platform admin (the DashApp team): the only one who sees sections marked `admin`. */
  platform: { email: 'root@dashapp.example', name: 'Platform Admin', admin: true },
  /** A plain member of organization A who may open this portal. */
  member: { email: 'ravi.member@north.example', name: 'Ravi Iyer' },
  /** A plain member of organization A whose access does not include this portal. */
  outsider: { email: 'noor.outsider@north.example', name: 'Noor Khan' },
  /** Owns organization B and is not in A. */
  stranger: { email: 'omar.owner@south.example', name: 'Omar Diaz' },
} satisfies Record<string, Person>;
