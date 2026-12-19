/** Sample answers of the CRM API for the page tests. */
import type { PortalDefinition } from '@dashapp/platform-ui';
import { sessionAs } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import portal from '../../portal.json';
import type { GroupId, QualityConfig, Score, Shown, Stage, StagesAnswer } from './api.ts';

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

/** Every group of the lead form's built-in details on every lead type; and where they show until an admin changes it. */
const every: Shown = { every: true, leadTypes: [] };
export const everyGroup: Record<GroupId, Shown> = { online: every, creator: every, community: every, services: every };
export const usualGroups: Record<GroupId, Shown> = {
  online: { every: false, leadTypes: ['creator', 'community'] }, creator: { every: false, leadTypes: ['creator'] },
  community: { every: false, leadTypes: ['community'] }, services: every,
};

/** The shared pipeline as the stages settings answer it. */
export const stagesAnswer = (over: Partial<StagesAnswer> = {}): StagesAnswer => ({
  leadType: null, own: true, stages, revision: 4, counts: {}, canManage: true,
  leadTypes: [{ value: 'business', label: 'Business', own: false }, { value: 'partner', label: 'Partner', own: false }],
  ...over,
});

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
