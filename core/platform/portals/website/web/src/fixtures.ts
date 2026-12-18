/** Test data shared by the Website page tests: sessions, API paths and sample records. */
import type { PortalDefinition } from '@dashapp/platform-ui';
import { record, sessionAs } from '@dashapp/platform-ui/testing';
import portal from '../../portal.json';

export const definition = portal as unknown as PortalDefinition;

export const admin = { definition, session: sessionAs('website', 'admin') };
export const member = { definition, session: sessionAs('website', 'member', 'ravi@acme.com') };

export const API = '/api/o/acme';
export const M = (module: string) => `${API}/m/${module}`;
export const R = (module: string, id: string) => `${API}/m/${module}/${id}`;

export const page = <T>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 100 });

export const settings = {
  hrEmail: 'hr@acme.com', hrName: 'Meera', hrPhone: '', countryCode: 'IN', defaultExpiryDays: 30,
  showClosedJobs: false, showApplicantCount: false, requirePhone: false, requireResume: false, notifyHr: true, confirmApplicants: true,
};

export const job = record({
  title: 'Backend Engineer', slug: 'backend-engineer', department: 'Tech', summary: 'Build the platform.', description: 'Rust and Mongo.',
  employmentType: 'full-time', workMode: 'hybrid', location: 'Pune', published: true, applicationsClosed: false, viewCount: 12, uniqueViewCount: 9,
  salaryCurrency: 'INR', responsibilities: 'Ship\nReview',
}, { id: 'j1', version: 3 });

export const site = record({ name: 'Acme', key: 'acme', domains: ['acme.com'], active: true, collections: ['blog', 'careers'], blogPath: '/blog' }, { id: 's1' });
