/** Sample answers of the CRM API for the page tests. */
import type { PortalDefinition, PortalRecord } from '@dashapp/platform-ui';
import { record, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import portal from '../../portal.json';
import type { LeadDetail, QualityConfig, Score, Stage } from './api.ts';

export const definition = portal as PortalDefinition;
export const owner = sessionAs('crm', 'owner', 'owner@acme.com');
export const member = sessionAs('crm', 'member', 'sam@acme.com');
export const CRM = '/api/o/acme/crm';
export const M = '/api/o/acme/m';

/** Picks `option` in the MUI select labelled `label` (inside `scope`, the page by default). */
export async function pick(label: string, option: string, scope: HTMLElement = document.body) {
  await userEvent.click(within(scope).getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

const stage = (key: string, name: string, outcome: Stage['outcome'] = 'open', phase: Stage['phase'] = 'sales'): Stage => ({
  key, name, description: '', exitCriteria: key === 'new' ? 'We know who decides.' : '', tone: outcome === 'won' ? 'success' : outcome === 'lost' ? 'error' : 'info',
  phase, outcome, probability: null, targetDays: null,
});

export const stages: Stage[] = [
  stage('new', 'New', 'open', 'marketing'),
  stage('contacted', 'Contacted', 'open', 'marketing'),
  stage('qualified', 'Qualified'),
  stage('converted', 'Won', 'won'),
  stage('lost', 'Lost', 'lost'),
];

export const lead: PortalRecord = record({
  name: 'Blue Cafe', company: 'Blue Cafe Pvt', leadType: 'business', category: 'Cafe', email: 'hello@bluecafe.in', phone: '+91 98765 43210', city: 'Pune',
  pipelineStage: 'new', stage: 'new', priority: 'medium', score: 40, classification: 'Warm', qualification: 'pending-verification',
  customFields: JSON.stringify({ seats: 40 }),
}, { id: 'l1', version: 3 });

export const score: Score = {
  score: 40, maxScore: 100, classification: 'warm', classificationLabel: 'Warm', tone: 'warning', qualification: 'pending-verification',
  verification: 'in-progress', minQualificationScore: 60, potentialScore: 80,
  gates: [{ key: 'uniqueness', name: 'Not already in the CRM', state: 'passed' }],
  verifiedItems: 2, pendingItems: 2, failedItems: 0,
  criteria: [
    { key: 'uniqueness', name: 'Not already in the CRM', max: 20, earned: 20, status: 'verified', mandatory: true, items: [
      { key: 'uniqueness', criterionKey: 'uniqueness', subKey: null, name: 'Not already in the CRM', points: 20, earned: 20, status: 'verified', mandatory: false, autoCheck: 'crm-uniqueness', guidance: '' },
    ] },
    { key: 'contact', name: 'Reachable contact', max: 30, earned: 20, status: 'partial', mandatory: true, items: [
      { key: 'contact.phone', criterionKey: 'contact', subKey: 'phone', name: 'Phone number on record', points: 10, earned: 10, status: 'verified', mandatory: false, autoCheck: 'has-phone', guidance: '' },
      { key: 'contact.decision_maker', criterionKey: 'contact', subKey: 'decision_maker', name: 'Decision maker identified', points: 10, earned: 0, status: 'pending', mandatory: false, autoCheck: 'none', guidance: 'We know who decides.' },
    ] },
  ],
};

export function detail(over: Partial<LeadDetail> = {}): LeadDetail {
  return {
    lead, stages,
    fields: [{ key: 'seats', label: 'Seats', kind: 'number', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true }],
    quality: { score, evidence: { 'contact.phone': { status: 'verified', note: 'On the website', source: '', by: 'automatic check', at: '2026-12-01T10:00:00Z', auto: true } }, version: 1 },
    history: [{ from: '', to: 'new', at: '2026-12-01T10:00:00Z', by: 'owner@acme.com' }],
    reminders: [], calls: [], scripts: [record({ name: 'First call', script: 'Hello, this is Sam.' }, { id: 's1' })],
    templates: [record({ name: 'Intro', subject: 'Hi {{first_name}}', body: 'Hello from us' }, { id: 't1' })],
    duplicates: [], emailStatus: 'valid',
    ...over,
  };
}

export const config: QualityConfig = {
  minQualificationScore: 60,
  bands: [{ key: 'hot', label: 'Hot', min: 75, tone: 'success' }, { key: 'warm', label: 'Warm', min: 50, tone: 'warning' }, { key: 'cold', label: 'Cold', min: 0, tone: 'error' }],
  criteria: [
    { key: 'uniqueness', name: 'Not already in the CRM', weightage: 40, enabled: true, mandatory: true, autoCheck: 'crm-uniqueness', threshold: null, guidance: '', subCriteria: [] },
    { key: 'contact', name: 'Reachable contact', weightage: 60, enabled: true, mandatory: false, autoCheck: 'none', threshold: null, guidance: '', subCriteria: [
      { key: 'phone', name: 'Phone', points: 60, mandatory: false, autoCheck: 'has-phone', threshold: null, guidance: '' },
    ] },
  ],
};
