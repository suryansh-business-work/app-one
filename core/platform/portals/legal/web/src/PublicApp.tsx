/** Legal's pages without sign-in: an emailed link (`/s/<token>`) and an organization's legal pages (`/p/<org>…`). */
import { ColorModeProvider } from '@dashapp/platform-ui';
import { PublicCentre, type CentrePage } from './PublicCentre.tsx';
import { SignPage } from './SignPage.tsx';

export type Visit = { token: string } | CentrePage;

const FORM_NAMES = ['grievance', 'appeal', 'request', 'report'] as const;

const plain = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

/** The public page an address names, or null for the portal itself. */
export function visitOf(pathname: string): Visit | null {
  const [at, first, second, third, ...more] = pathname.split('/').filter(Boolean).map(plain);
  if (!first || more.length > 0) return null;
  if (at === 's' && !second && /^[\w-]+$/.test(first)) return { token: first };
  if (at !== 'p') return null;
  if (!second) return { org: first };
  if (second === 'policies') return third ? { org: first, policy: third } : { org: first };
  const form = FORM_NAMES.find((f) => f === second);
  return form && !third ? { org: first, form } : null;
}

export function PublicApp({ visit }: Readonly<{ visit: Visit }>) {
  return <ColorModeProvider>{'token' in visit ? <SignPage token={visit.token} /> : <PublicCentre page={visit} />}</ColorModeProvider>;
}
