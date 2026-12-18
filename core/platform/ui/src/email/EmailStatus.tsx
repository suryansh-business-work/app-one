import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { msg, t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';

export type EmailStatus = 'verified' | 'risky' | 'invalid' | 'unknown' | 'not-checked';
/** What the store knows about an address: a status, still looking it up, or the lookup failed. */
export type EmailState = { status: EmailStatus } | { status: null; loading: true } | { status: null; failed: true };

/** At most this many addresses per lookup call. */
export const EMAIL_BATCH = 200;

export type EmailStatusStore = {
  /** What is known now (undefined: never asked). */
  get: (email: string) => EmailState | undefined;
  /** Ask for an address; requests in the same tick go out together, in batches of 200. */
  request: (email: string) => void;
  /** Check one address now (a "Check" click); resolves to its new status. */
  verify: (email: string) => Promise<EmailStatus>;
  subscribe: (listener: () => void) => () => void;
  /** Forget everything (after a bulk verification). */
  reset: () => void;
  canVerify: boolean;
};

const keyOf = (email: string) => email.trim().toLowerCase();

/**
 * A shared cache of email verification statuses for a page: every badge asks the store, and the store looks the
 * addresses up in batches (one call for a whole table page).
 */
export function createEmailStatusStore(lookup: (emails: string[]) => Promise<Record<string, EmailStatus>>, verifyOne?: (email: string) => Promise<EmailStatus>): EmailStatusStore {
  let states = new Map<string, EmailState>();
  let queue = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const set = (key: string, state: EmailState) => { states = new Map(states).set(key, state); };

  const flush = () => {
    const keys = [...queue];
    queue = new Set();
    for (let i = 0; i < keys.length; i += EMAIL_BATCH) {
      const batch = keys.slice(i, i + EMAIL_BATCH);
      lookup(batch)
        .then((found) => {
          const lower = new Map(Object.entries(found).map(([k, v]) => [keyOf(k), v]));
          for (const key of batch) set(key, { status: lower.get(key) ?? 'not-checked' });
        })
        .catch(() => { for (const key of batch) set(key, { status: null, failed: true }); })
        .finally(emit);
    }
  };

  return {
    canVerify: Boolean(verifyOne),
    get: (email) => states.get(keyOf(email)),
    request: (email) => {
      const key = keyOf(email);
      if (!key || states.has(key)) return;
      set(key, { status: null, loading: true });
      if (queue.size === 0) queueMicrotask(flush);
      queue.add(key);
    },
    verify: async (email) => {
      const key = keyOf(email);
      set(key, { status: null, loading: true });
      emit();
      try {
        const status = await verifyOne!(email);
        set(key, { status });
        return status;
      } catch (err) {
        set(key, { status: null, failed: true });
        throw err;
      } finally {
        emit();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    reset: () => {
      states = new Map();
      emit();
    },
  };
}

const StoreContext = createContext<EmailStatusStore | null>(null);

/** Shares one email status store with every badge below it. */
export function EmailStatusProvider({ store, children }: Readonly<{ store: EmailStatusStore; children: ReactNode }>) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

/** An address's status from the nearest store (asked for on first use); undefined outside a provider. */
export function useEmailStatus(email: string | null | undefined): EmailState | undefined {
  const store = useContext(StoreContext);
  const key = email ? keyOf(email) : '';
  const state = useSyncExternalStore(
    (listener) => (store ? store.subscribe(listener) : () => undefined),
    () => (store && key ? store.get(key) : undefined),
  );
  // Ask again when the store forgets the address (reset after a bulk verification).
  const missing = state === undefined;
  useEffect(() => { if (store && key && missing) store.request(key); }, [store, key, missing]);
  return state;
}

export const EMAIL_STATUS_LABEL: Readonly<Record<EmailStatus, string>> = { verified: msg('Verified'), risky: msg('Risky'), invalid: msg('Invalid'), unknown: msg('Unknown'), 'not-checked': msg('Not checked') };
const COLOR: Readonly<Record<EmailStatus, string>> = { verified: tokens.success, risky: tokens.warning, invalid: tokens.error, unknown: tokens.textMuted, 'not-checked': tokens.textMuted };
const HINT: Readonly<Record<EmailStatus, string>> = {
  verified: msg('The mailbox exists and accepts mail.'),
  risky: msg('The address may bounce (catch-all or full mailbox).'),
  invalid: msg('Mail to this address will bounce.'),
  unknown: msg('The mail server did not say whether the address exists.'),
  'not-checked': msg('Not checked yet.'),
};

/**
 * A small chip with an address's verification status. "Not checked" can be clicked to check it when the store can
 * verify. Shows nothing while loading, when the lookup failed, or outside an `EmailStatusProvider`.
 */
export function EmailStatusBadge({ email }: Readonly<{ email: string | null | undefined }>) {
  const store = useContext(StoreContext);
  const state = useEmailStatus(email);
  if (!state?.status) return null;
  const status = state.status;
  const checkable = status === 'not-checked' && store!.canVerify;
  return (
    <Tooltip title={checkable ? t('Click to check this address') : t(HINT[status])}>
      <Chip
        size="small"
        variant="outlined"
        label={checkable ? t('Check') : t(EMAIL_STATUS_LABEL[status])}
        aria-label={checkable ? t('Check {{email}}', { email: email! }) : t('Email {{status}}', { status: t(EMAIL_STATUS_LABEL[status]) })}
        onClick={checkable ? (e) => { e.stopPropagation(); void store!.verify(email!).catch(() => undefined); } : undefined}
        sx={{ height: 24, fontSize: '0.8125rem', borderColor: COLOR[status], color: COLOR[status] }}
      />
    </Tooltip>
  );
}
