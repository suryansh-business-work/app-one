/** The Legal portal's own API (`/api/o/:org/legal/...`) and the shapes it answers with. */
import { orgApi, request, type PortalRecord } from '@dashapp/platform-ui';

export const legalPath = (org: string) => `${orgApi(org)}/legal`;

/** One wording of a policy, oldest numbered 1; the live one is `isCurrent`. */
export type Wording = {
  id: string;
  versionNo: number;
  title: string;
  slug: string;
  content: string;
  contentHash: string;
  editedBy: string;
  createdAt: string;
  isCurrent: boolean;
};

export type Items = { items: PortalRecord[] };
export type PolicyHistory = { items: Wording[] };
export type Reach = { count: number; alreadyNotified: boolean; lastNotifiedAt: string | null; lastNotifiedCount: number | null };
export type Notified = { policy: PortalRecord; notified: number };
export type AcceptanceDetail = {
  acceptance: PortalRecord;
  policy: PortalRecord | null;
  acceptedVersion: Wording | null;
  isCurrent: boolean;
  policyHistory: Wording[];
  personAcceptances: PortalRecord[];
  outstanding: PortalRecord[];
};
export type Officer = { officer: PortalRecord | null };

/** Who signs, as the signing step collects it; `signature` is the uploaded image. */
export type SignatureInput = { fullName: string; designation: string; initials: string; method: 'draw' | 'type' | 'upload'; signature: { id: string } };

const post = <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'POST', body });
const put = <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body });
const id = encodeURIComponent;

export const api = {
  createDocument: (org: string, body: unknown) => post<PortalRecord>(`${legalPath(org)}/documents`, body),
  editDocument: (org: string, doc: string, body: unknown) => put<PortalRecord>(`${legalPath(org)}/documents/${id(doc)}`, body),
  setActive: (org: string, doc: string, active: boolean, version: number) =>
    post<PortalRecord>(`${legalPath(org)}/documents/${id(doc)}/active`, { active, version }),
  deleteDocument: (org: string, doc: string, version: number) =>
    request<null>(`${legalPath(org)}/documents/${id(doc)}?version=${version}`, { method: 'DELETE' }),
  cloneDocument: (org: string, doc: string) => post<PortalRecord>(`${legalPath(org)}/documents/${id(doc)}/clone`),
  documentVersions: (org: string, doc: string) => `${legalPath(org)}/documents/${id(doc)}/versions`,
  createContract: (org: string, body: unknown) => post<PortalRecord>(`${legalPath(org)}/contracts`, body),
  editContract: (org: string, contract: string, body: unknown) => put<PortalRecord>(`${legalPath(org)}/contracts/${id(contract)}`, body),
  archiveContract: (org: string, contract: string, version: number) =>
    post<PortalRecord>(`${legalPath(org)}/contracts/${id(contract)}/archive`, { version }),
  sign: (org: string, module: 'documents' | 'contracts', record: string, body: SignatureInput) =>
    post<PortalRecord>(`${legalPath(org)}/sign/${module}/${id(record)}`, body),
  createPolicy: (org: string, body: unknown) => post<PortalRecord>(`${legalPath(org)}/policies`, body),
  editPolicy: (org: string, policy: string, body: unknown) => put<Notified>(`${legalPath(org)}/policies/${id(policy)}`, body),
  policyVersions: (org: string, policy: string) => `${legalPath(org)}/policies/${id(policy)}/versions`,
  reach: (org: string, policy: string) => `${legalPath(org)}/policies/${id(policy)}/reach`,
  notify: (org: string, policy: string, summary: string) => post<Notified>(`${legalPath(org)}/policies/${id(policy)}/notify`, { summary }),
  accept: (org: string, body: unknown) => post<Items>(`${legalPath(org)}/acceptances`, body),
  acceptanceDetail: (org: string, acceptance: string) => `${legalPath(org)}/acceptances/${id(acceptance)}/detail`,
  officer: (org: string) => `${legalPath(org)}/grievance-officer`,
  saveOfficer: (org: string, body: unknown) => put<Officer>(`${legalPath(org)}/grievance-officer`, body),
  createGrievance: (org: string, body: unknown) => post<PortalRecord>(`${legalPath(org)}/grievances`, body),
  grievanceStatus: (org: string, grievance: string, body: unknown) => post<PortalRecord>(`${legalPath(org)}/grievances/${id(grievance)}/status`, body),
  createAppeal: (org: string, body: unknown) => post<PortalRecord>(`${legalPath(org)}/appeals`, body),
  decide: (org: string, appeal: string, decision: 'accept' | 'deny', note: string) =>
    post<PortalRecord>(`${legalPath(org)}/appeals/${id(appeal)}/decide`, { decision, note }),
};

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A record's JSON text field (the signatory list): parsed, or an empty list when absent or broken. */
export function jsonList<T>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export type Signatory = { fullName: string; designation: string; initials: string; email: string; method?: string; signature?: string; signedAt?: string };

export const isSigned = (r: PortalRecord): boolean => r.values.signingStatus === 'signed';
