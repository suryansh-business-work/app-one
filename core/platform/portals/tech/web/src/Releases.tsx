/** Releases: whether the errors rose after each one, which errors began with it, and the records themselves. */
import { Card, SectionHeader, StatusChip, usePortal } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { comparePath, type ReleaseRow } from './api.ts';
import { EmbeddedModule, Loaded, Rows, Status } from './common.tsx';
import { ENVIRONMENT_LABELS } from './schemas.ts';

const LIVE = ['releases', 'error-groups'];

export function Releases({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What shipped, and what it did to the errors. A build server can add releases itself with an API key." />
      <Loaded<{ items: ReleaseRow[]; days: number }> path={comparePath(org.slug)} live={LIVE}>
        {({ items, days }) => (
          <Card title="Before and after">
            <Rows
              label="Before and after" empty="No release to compare yet."
              head={['Release', 'Environment', 'State', 'Released', `${days} days before`, `${days} days after`, 'Errors', 'Began with it']}
              rows={items.map((r) => ({
                key: r.id,
                cells: [
                  r.name ? `${r.release} (${r.name})` : r.release, ENVIRONMENT_LABELS[r.environment], <Status key="s" value={r.status} />, r.releaseDate, r.before, r.after,
                  r.worse ? <StatusChip key="w" label="Rose" tone="bad" /> : <StatusChip key="w" label="Did not rise" tone="good" />,
                  r.began.map((e) => e.title).join(', ') || '—',
                ],
              }))}
            />
          </Card>
        )}
      </Loaded>
      <EmbeddedModule module="releases" title="All releases" />
    </Stack>
  );
}
