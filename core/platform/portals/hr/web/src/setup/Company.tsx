/** What the company is set up with: departments, positions, teams, grades, shifts, locations and employment types; and leave by country. */
import { SectionHeader, UrlTabs, useApi, useChoices } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import type { ReactNode } from 'react';
import { hrApi } from '../api.ts';
import { Loaded, NoAccess, useHr } from '../common.tsx';
import { useEmployees } from '../people/fields.tsx';
import { ListTable } from './ListTable.tsx';
import { LISTS, sources, TERMS, type List, type Setup } from './lists.ts';

/** A page over the setup lists; `children` gets what draws one of them. */
function SetupPage({ title, description, children }: Readonly<{ title: string; description: string; children: (table: (list: List) => ReactNode, setup: Setup) => ReactNode }>) {
  const { org, canAct } = useHr();
  const state = useApi<Setup>(canAct ? hrApi(org, 'setup') : null);
  const people = useEmployees(org, canAct);
  const employment = useChoices('employees', 'employmentType');
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={canAct ? description : undefined} />
      {canAct ? (
        <Loaded state={state}>
          {(setup) => children((list) => <ListTable key={list.kind} org={org} list={list} entries={setup.lists[list.kind]} choices={sources(setup, people, employment)} reload={state.reload} />, setup)}
        </Loaded>
      ) : <NoAccess />}
    </Stack>
  );
}

export function Company({ title }: Readonly<{ title: string }>) {
  return (
    <SetupPage title={title} description="The lists that employee records, payroll and leave choose from.">
      {(table, setup) => <UrlTabs label={title} items={LISTS.map((list) => ({ value: list.kind, label: list.title, count: setup.lists[list.kind].length, content: table(list) }))} />}
    </SetupPage>
  );
}

export function CountryLeave({ title }: Readonly<{ title: string }>) {
  return <SetupPage title={title} description="Days of leave that a country decides.">{(table) => table(TERMS)}</SetupPage>;
}
