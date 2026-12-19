import { ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { theme } from '../theme.ts';
import { session } from '../test/fixtures.ts';
import { filterOrgs, OrgSwitcher } from './OrgSwitcher.tsx';
import { appUrl, launcherGroups } from './AppLauncher.tsx';

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderAt(path: string, section?: string) {
  const current = session.orgs[0] ?? null;
  return render(
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={[path]}>
        <OrgSwitcher orgs={session.orgs} current={current} section={section}>Acme Corp</OrgSwitcher>
        <Routes><Route path="*" element={<Where />} /></Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe('OrgSwitcher', () => {
  it('filters organizations by name or slug', () => {
    expect(filterOrgs(session.orgs, 'GLO').map((o) => o.slug)).toEqual(['globex']);
    expect(filterOrgs(session.orgs, 'tech').map((o) => o.slug)).toEqual(['initech']);
    expect(filterOrgs(session.orgs, '')).toHaveLength(3);
  });

  it('searches and keeps the section when switching', async () => {
    const user = userEvent.setup();
    renderAt('/o/acme/deals', 'deals');
    await user.click(screen.getByRole('button', { description: 'Switch organization' }));
    await user.type(screen.getByRole('textbox', { name: 'Search organizations' }), 'glo');
    expect(screen.queryByText('Initech')).not.toBeInTheDocument();
    await user.click(screen.getByText('Globex'));
    expect(screen.getByTestId('where')).toHaveTextContent('/o/globex/deals');
  });

  it('opens the overview of the new organization from the overview', async () => {
    const user = userEvent.setup();
    renderAt('/o/acme', 'overview');
    await user.click(screen.getByRole('button', { description: 'Switch organization' }));
    await user.click(screen.getByText('Initech'));
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/o\/initech$/);
  });
});

describe('app launcher', () => {
  it('lists only the portals the user may open in the organization, grouped', () => {
    const acme = session.orgs[0]!;
    expect(launcherGroups(session.apps, acme).map((g) => [g.group, g.apps.map((a) => a.id)])).toEqual([['growth', ['crm']], ['people', ['hr']]]);
    expect(appUrl(session.apps[1]!, acme)).toBe('https://hr.dashapp.cloud/o/acme');
  });
});
