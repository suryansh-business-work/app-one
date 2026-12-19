/**
 * The organization's plain lists (departments, locations, policies, partners, people who want to hear about a plan):
 * the shared list page, which only owners and admins may write to. The server refuses everyone else as well.
 */
import { Card, ModuleSection, Problem, Stat, UrlTabs, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useMemo } from 'react';
import { interestPath, type Interest } from './api.ts';
import { ReadOnly, useManager } from './common.tsx';
import { PartnerPeople } from './PartnerPeople.tsx';
import { Lines, useModule } from './people.tsx';

type Page = Readonly<{ title: string }>;

/** A module's list page; `without` are fields that have a page of their own. */
function ManagedList({ id, title, without = '' }: Page & Readonly<{ id: string; without?: string }>) {
  const manager = useManager();
  const module = useModule(id);
  const shown = useMemo(() => ({
    ...module,
    fields: module.fields.filter((f) => f.key !== without),
    writes: manager ? module.writes : ('extension' as const),
  }), [module, manager, without]);
  return (
    <Stack spacing={2}>
      {!manager && <ReadOnly />}
      <ModuleSection module={shown} title={title} level={1} />
    </Stack>
  );
}

export const Departments = ({ title }: Page) => <ManagedList id="departments" title={title} />;
/** The zones are text for machines here: they are edited under Service areas, and stay as they are in this form. */
export const Locations = ({ title }: Page) => <ManagedList id="locations" title={title} without="zones" />;
export const Policies = ({ title }: Page) => <ManagedList id="policies" title={title} />;
/** The companies, and who works for them. */
export const Partners = ({ title }: Page) => (
  <UrlTabs
    label="Partners"
    items={[
      { value: 'companies', label: 'Companies', content: <ManagedList id="partners" title={title} without="people" /> },
      { value: 'people', label: 'People', content: <PartnerPeople /> },
    ]}
  />
);

/** Who asked to hear about membership. A plain member only finds their own address. */
export function Subscribers({ title }: Page) {
  const manager = useManager();
  return (
    <Stack spacing={2}>
      {manager && <PlanInterest />}
      <ManagedList id="membership-subscribers" title={title} />
    </Stack>
  );
}

function PlanInterest() {
  const { org } = usePortal();
  const answer = useApi<{ total: Interest; plans: Interest[] }>(interestPath(org.slug));
  if (answer.error) return <Problem error={answer.error} retry={answer.reload} />;
  if (!answer.data) return null;
  const { total, plans } = answer.data;
  const asked = plans.filter((p) => p.subscribed + p.members + p.unsubscribed > 0);
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
        <Stat label="Waiting to hear" value={total.subscribed} />
        <Stat label="Became members" value={total.members} />
        <Stat label="Unsubscribed" value={total.unsubscribed} />
      </Box>
      {asked.length > 0 && (
        <Card title="Interest by plan">
          <Lines
            label="Interest by plan"
            heads={['Plan', 'Waiting', 'Members', 'Unsubscribed']}
            rows={asked.map((p) => ({ id: p.plan ?? '', cells: [p.plan ?? 'No plan named', p.subscribed, p.members, p.unsubscribed] }))}
          />
        </Card>
      )}
    </Stack>
  );
}
