import { mockApi } from '@dashapp/platform-ui/testing';
import { describe, expect, it } from 'vitest';
import { allStagesPath, emailPath, saveStages, shareStages, stagesFor, stagesPath } from './api.ts';
import { CRM, stages, stagesAnswer } from './fixtures.ts';

describe('CRM settings calls', () => {
  it('builds the settings paths, for every lead type or one', () => {
    expect(emailPath('acme')).toBe(`${CRM}/settings/email`);
    expect(stagesPath('acme')).toBe(`${CRM}/settings/stages`);
    expect(stagesPath('acme', 'ngo & trust')).toBe(`${CRM}/settings/stages?type=ngo+%26+trust`);
    expect(allStagesPath('acme')).toBe(`${CRM}/settings/stages/all`);
  });

  it('saves a pipeline and goes back to the shared one', async () => {
    const api = mockApi({ [`PUT ${CRM}/settings/stages`]: { ...stagesAnswer(), moved: 0 }, [`POST ${CRM}/settings/stages/share`]: { ...stagesAnswer(), moved: 2 } });
    const save = { leadType: 'partner', revision: 1, reassign: { demo: 'new' } };
    await saveStages('acme', { ...save, stages });
    expect((await shareStages('acme', save)).moved).toBe(2);
    expect(api.calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ['PUT', `${CRM}/settings/stages`, { ...save, stages }],
      ['POST', `${CRM}/settings/stages/share`, save],
    ]);
  });

  it('reads the stages a lead type moves through', () => {
    const sets = { stages, stagesByType: { partner: stages.slice(0, 2) } };
    expect(stagesFor(sets, 'partner')).toHaveLength(2);
    expect(stagesFor(sets, 'business')).toBe(stages);
  });
});
