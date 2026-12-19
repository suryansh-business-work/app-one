/**
 * What ever changed about the custom roles: their details and what they open, who did it and why. The roles page shows
 * the same for one role, next to the people who hold it.
 */
import { Card, Empty, formatDateTime, Loading, ModuleDataTable, Problem, SectionHeader, sectionPath, useApi, useChoices, usePortal, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import { Link as RouterLink } from 'react-router-dom';
import { drawn, movesOf } from './AccessChanges.tsx';
import { roleAboutPath, type RoleAbout as About } from './api.ts';
import { ReadOnly, useManager } from './common.tsx';
import { Lines, nameOf, PersonChip, RoleMoves, useModule } from './people.tsx';

const columns = (all: DataColumn<PortalRecord>[]) => drawn(all, { changes: (r) => <RoleMoves moves={movesOf(r.values.changes)} /> });

export function RoleHistory({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every change of a custom role: what it opened before and opens now, who did it and why. Nothing here can be changed." />
      {!manager && <ReadOnly />}
      <ModuleDataTable module={useModule('role-history')} tableId="admin-role-history" columns={columns} emptyText="No role changed yet." />
    </Stack>
  );
}

/** Who holds a role, and what ever changed about it. */
export function RoleAbout({ id }: Readonly<{ id: string }>) {
  const { org } = usePortal();
  const actions = useChoices('role-history', 'action');
  const about = useApi<About>(roleAboutPath(org.slug, id));
  if (about.error) return <Problem error={about.error} retry={about.reload} />;
  if (!about.data) return <Loading />;
  const { holders, history } = about.data;
  return (
    <>
      <Card title="Who has it">
        {holders.length === 0 ? <Empty>Nobody has this role yet. Give it to someone on their page under Members.</Empty> : (
          <Stack spacing={0.5}>
            {holders.map((h) => (
              <Stack key={h.email} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Link component={RouterLink} to={`${sectionPath(org.slug, 'members')}/${encodeURIComponent(h.email)}`}>{nameOf(h)}</Link>
                <PersonChip status={h.status} />
              </Stack>
            ))}
          </Stack>
        )}
      </Card>
      <Card title="History">
        {history.length === 0 ? <Empty>Nothing changed yet.</Empty> : (
          <Lines
            label="History of this role"
            heads={['When', 'What', 'Changed', 'Why', 'By']}
            rows={history.map((h) => ({
              id: h.id,
              cells: [formatDateTime(h.at), actions.label(h.action), <RoleMoves key="m" moves={h.changes} />, h.reason, h.by],
            }))}
          />
        )}
      </Card>
    </>
  );
}
