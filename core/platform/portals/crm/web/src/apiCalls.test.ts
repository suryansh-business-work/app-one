import { mockApi } from '@dashapp/platform-ui/testing';
import { describe, expect, it } from 'vitest';
import {
  discardDraft, emailPath, importLeads, leadPath, modelsPath, moveLeads, promoteCandidate, publishDraft, rejectCandidate, saveDraft, saveFields, validateModel, verifyEmails,
  type QualityConfig,
} from './api.ts';
import { CRM } from './fixtures.ts';
import { emailSchema, moveSchema } from './schemas.ts';

describe('CRM API calls', () => {
  it('builds the settings, quality and lead paths', () => {
    expect(emailPath('acme')).toBe(`${CRM}/settings/email`);
    expect(modelsPath('acme', 'business lead')).toBe(`${CRM}/quality/business%20lead`);
    expect(leadPath('acme', 'l/1')).toBe(`${CRM}/leads/l%2F1`);
  });

  it('sends each write to its route with its method and body', async () => {
    const api = mockApi({
      [`PUT ${CRM}/settings/fields`]: { fields: [], revision: 3 },
      [`PUT ${CRM}/quality/business/draft`]: { draft: {} },
      [`DELETE ${CRM}/quality/business/draft`]: { status: 204 },
      [`POST ${CRM}/quality/business/publish`]: { published: {}, rescored: 4 },
      [`POST ${CRM}/research/c1/promote`]: { lead: {}, candidate: {}, score: {} },
      [`POST ${CRM}/research/c1/reject`]: { candidate: {} },
      [`POST ${CRM}/tools/move`]: { moved: 1 },
      [`POST ${CRM}/tools/import`]: { created: 2 },
      [`POST ${CRM}/tools/verify`]: { results: [] },
      [`POST ${CRM}/quality/validate`]: { ok: true },
    });
    const config = { categories: [] } as unknown as QualityConfig;

    await expect(saveFields('acme', { fields: [], revision: 2 })).resolves.toEqual({ fields: [], revision: 3 });
    await saveDraft('acme', 'business', { config, revision: 1, changeNote: 'Tighter' });
    await expect(discardDraft('acme', 'business')).resolves.toBeNull();
    await expect(publishDraft('acme', 'business', 5)).resolves.toEqual({ published: {}, rescored: 4 });
    await promoteCandidate('acme', 'c1');
    await promoteCandidate('acme', 'c1', true);
    await rejectCandidate('acme', 'c1', 'Closed down');
    await moveLeads('acme', { ids: ['l1'], to: 'partner', reason: 'Resells' });
    await importLeads('acme', [{ name: 'Blue Cafe' }]);
    await verifyEmails('acme', ['a@x.com'], 'bulk');
    await validateModel('acme', config, 'publish');

    expect(api.calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ['PUT', `${CRM}/settings/fields`, { fields: [], revision: 2 }],
      ['PUT', `${CRM}/quality/business/draft`, { config, revision: 1, changeNote: 'Tighter' }],
      ['DELETE', `${CRM}/quality/business/draft`, null],
      ['POST', `${CRM}/quality/business/publish`, { revision: 5 }],
      ['POST', `${CRM}/research/c1/promote`, { force: false }],
      ['POST', `${CRM}/research/c1/promote`, { force: true }],
      ['POST', `${CRM}/research/c1/reject`, { note: 'Closed down' }],
      ['POST', `${CRM}/tools/move`, { ids: ['l1'], to: 'partner', reason: 'Resells' }],
      ['POST', `${CRM}/tools/import`, { rows: [{ name: 'Blue Cafe' }] }],
      ['POST', `${CRM}/tools/verify`, { emails: ['a@x.com'], origin: 'bulk' }],
      ['POST', `${CRM}/quality/validate`, { config, mode: 'publish' }],
    ]);
  });
});

describe('Form schemas', () => {
  it('checks an email address', () => {
    expect(emailSchema.safeParse(' asha@acme.com ').success).toBe(true);
    expect(emailSchema.safeParse('asha@').error?.issues[0]?.message).toBe('Enter a valid email address');
  });

  it('refuses a move to the same lead type', () => {
    expect(moveSchema.safeParse({ ids: ['l1'], from: 'business', to: 'partner', reason: '' }).success).toBe(true);
    const same = moveSchema.safeParse({ ids: ['l1'], from: 'business', to: 'business', reason: '' });
    expect(same.error?.issues[0]).toMatchObject({ message: 'Pick a different lead type to move the leads to.', path: ['to'] });
  });
});
