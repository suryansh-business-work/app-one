import { describe, expect, it } from 'vitest';
import { Approvals } from './Approvals.tsx';
import { custom } from './custom.tsx';
import { Benefits, Plans } from './Membership.tsx';

describe('custom sections', () => {
  it('maps every custom section of portal.json to its page', () => {
    expect(Object.keys(custom).sort()).toEqual([
      'access-changes', 'app-settings', 'approvals', 'badges', 'benefits', 'branding', 'categories', 'email-validations', 'member-history', 'members', 'plans', 'roles',
      'upload-settings', 'users-dashboard',
    ]);
    expect(custom.approvals).toBe(Approvals);
    expect(custom.plans).toBe(Plans);
    expect(custom.benefits).toBe(Benefits);
  });
});
