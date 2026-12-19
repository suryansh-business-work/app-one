/** Sessions, the Legal definition and sample records for the page tests. */
import { record, sessionAs } from '@dashapp/platform-ui/testing';
import type { PortalDefinition, PortalRecord, RecordPage } from '@dashapp/platform-ui';
import type { Standing } from './api.ts';
import portal from '../../portal.json';

export const definition = portal as PortalDefinition;
export const member = sessionAs('legal', 'member', 'nisha@acme.com');
export const owner = sessionAs('legal', 'owner', 'boss@acme.com');
export const LEGAL = '/api/o/acme/legal';
export const M = '/api/o/acme/m';

export const page = (items: PortalRecord[]): RecordPage => ({ items, total: items.length, page: 1, pageSize: 25 });

/** Nobody was asked to sign. */
export const unasked: Standing = { signatories: [], requests: [], signed: false, fingerprint: 'f1', methods: ['draw', 'type', 'upload'], expiryDays: 30 };

export const nda: PortalRecord = record(
  { title: 'Vendor NDA', documentNo: 'DOC-000001', documentType: 'Non-Disclosure Agreement (NDA)', category: 'business', content: 'Both sides keep secrets.', active: true, signingStatus: 'unsigned', versionCount: 1 },
  { id: 'd1', version: 4 },
);
export const signedNda: PortalRecord = record(
  {
    ...nda.values, signingStatus: 'signed', signedAt: '2026-11-02T10:00:00Z',
    signatories: JSON.stringify([{ fullName: 'Nisha Rao', designation: 'Counsel', initials: 'NR', email: 'nisha@acme.com', signedAt: '2026-11-02T10:00:00Z' }]),
  },
  { id: 'd1', version: 5 },
);
export const lease: PortalRecord = record(
  { title: 'Office lease', contractNo: 'CTR-000001', counterparty: 'Landlord LLP', type: 'lease', status: 'draft', signingStatus: 'unsigned', value: 120000, startDate: '2026-01-01', endDate: '2026-12-31' },
  { id: 'c1', version: 2 },
);
export const privacy: PortalRecord = record(
  { title: 'Privacy Policy', policyNo: 'POL-000001', slug: 'privacy-policy', category: 'privacy', status: 'published', requiresAcceptance: true, sortOrder: 0, content: 'We keep little.', versionCount: 1, editedBy: 'nisha@acme.com' },
  { id: 'p1', version: 3 },
);
export const acceptance: PortalRecord = record(
  { email: 'a@x.com', name: 'Asha', policy: 'p1', policyNo: 'POL-000001', policyTitle: 'Privacy Policy', contentHash: 'abc123', method: 'account', surface: 'app', acceptedAt: '2026-10-01T09:00:00Z' },
  { id: 'a1' },
);
export const grievance: PortalRecord = record(
  { subject: 'Refund', grievanceNo: 'GRV-000001', name: 'Ravi', email: 'ravi@x.com', phone: '9876543210', description: 'No refund yet', raisedVia: 'email', status: 'received' },
  { id: 'g1', version: 1 },
);
export const appeal: PortalRecord = record(
  { subject: 'Late cancellation', appealNo: 'APL-000001', appellantEmail: 'c@x.com', action: 'deduction', points: -5, reason: 'incorrect', message: 'I cancelled in time', status: 'pending' },
  { id: 'ap1', version: 1 },
);
