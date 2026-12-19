/** Usage: how many questions were asked and how they went, with a log of who asked (never the words of a question). */
import { canManage, ChartGrid, formatValue, Loading, ModuleSection, orgApi, Problem, SectionHeader, StatTile, useApi, usePortal, type Summary } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useState } from 'react';

const pad = (n: number) => String(n).padStart(2, '0');

/** The figures of this portal's definition, counted for the viewer's day. */
function figuresPath(org: string): string {
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${orgApi(org)}/summary?${new URLSearchParams({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, today }).toString()}`;
}

export function Usage({ title }: Readonly<{ title: string }>) {
  const { org, session, definition } = usePortal();
  const [path] = useState(() => figuresPath(org.slug));
  const { data, error, loading, reload } = useApi<Summary>(path);
  const log = definition.modules.find((m) => m.id === 'questions');
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={canManage(session, org) ? 'Every question of your organization: who asked and how it went, never its words.' : 'Your own questions and how they went.'} />
      {error && <Problem error={error} retry={reload} />}
      {!data && loading && <Loading />}
      {data && (
        <>
          <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
            {data.kpis.map((k) => <StatTile key={k.id} label={k.label} value={formatValue(k.value, k.format, k.currency)} hint={k.hint} />)}
          </Box>
          <ChartGrid charts={data.charts} />
        </>
      )}
      {log && <ModuleSection module={log} title="Questions" />}
    </Stack>
  );
}
