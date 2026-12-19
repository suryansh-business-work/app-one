/** What a code scanner such as SonarQube found in a project, as the CI sent it. */
import {
  ActionButton, Card, DataTable, Empty, formatDateTime, Loading, orgApi, Problem, SectionHeader, StatTile, StatusChip, TrendChart, useApi, usePortal, withQuery, type Tone,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { duration, percent, textOf, type CodeAnswer, type CodeIssue, type CodeReport } from './api.ts';
import { SelectField, To, useLink, WithProject } from './common.tsx';

const SEVERITY: Record<string, Tone> = { blocker: 'bad', critical: 'bad', high: 'bad', major: 'warn', medium: 'warn' };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const place = (issue: CodeIssue) => [issue.file, issue.line].filter(Boolean).join(':');

/** Whether the code passed the scanner's own rule. */
export function Gate({ gate }: Readonly<{ gate: string }>) {
  if (!gate) return <StatusChip label="No gate" />;
  return gate === 'passed' ? <StatusChip label="Gate passed" tone="good" /> : <StatusChip label="Gate failed" tone="bad" />;
}

function Report({ report }: Readonly<{ report: CodeReport }>) {
  const tile = (label: string, value: ReactNode) => <StatTile label={label} value={value ?? '—'} />;
  return (
    <Card title={report.tool} action={<><Gate gate={report.gate} />{report.link && <ActionButton label="Open in CI" href={report.link} />}</>}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {[report.branch, report.commit.slice(0, 10), formatDateTime(report.at)].filter(Boolean).join(' · ')}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 1, mb: 1.5 }}>
        {tile('Bugs', report.bugs)}
        {tile('Security problems', report.vulnerabilities)}
        {tile('To check for security', report.hotspots)}
        {tile('Hard to maintain', report.smells)}
        {tile('Duplicated code', percent(report.duplicationPercent))}
        {tile('Lines covered', percent(report.coveragePercent))}
        {tile('Lines of code', report.lines)}
        {tile('Time to clean up', duration(report.debtMinutes === null ? null : report.debtMinutes * 60_000))}
      </Box>
      <DataTable
        tableId="tests.code-issues" ariaLabel={`Findings of ${report.tool}`} savedViews={false} rows={report.issues} emptyText="The report named no single findings."
        getRowId={(i) => [i.rule, place(i), i.message].join('|')}
        columns={[
          { field: 'severity', header: 'Severity', render: (i) => i.severity && <StatusChip label={capital(i.severity)} tone={SEVERITY[i.severity]} /> },
          { field: 'type', header: 'Kind', value: (i) => capital(i.type) },
          { field: 'message', header: 'What is wrong' },
          { field: 'file', header: 'Where', value: place, render: (i) => (i.link ? <Link href={i.link} target="_blank" rel="noreferrer">{place(i) || 'Open'}</Link> : place(i)) },
          { field: 'rule', header: 'Rule' },
        ]}
      />
    </Card>
  );
}

const LINES: Array<['bugs' | 'vulnerabilities' | 'smells' | 'duplicationPercent', string]> = [
  ['bugs', 'Bugs'], ['vulnerabilities', 'Security problems'], ['smells', 'Hard to maintain'], ['duplicationPercent', 'Duplicated code'],
];

/** The counts of one tool over its reports. */
function History({ reports, tool }: Readonly<{ reports: readonly CodeReport[]; tool: string }>) {
  const mine = reports.filter((r) => r.tool === tool);
  return (
    <Box component="section" aria-label={`${tool} over time`} sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
      {LINES.map(([key, label]) => {
        const known = mine.filter((r) => r[key] !== null);
        const share = key === 'duplicationPercent';
        return (
          <TrendChart
            key={key} title={label} description={tool} height={180} format={share ? 'percent' : 'number'} labels={known.map((r) => r.at.slice(0, 10))}
            series={[{ key, label, data: known.map((r) => Number(r[key]) / (share ? 100 : 1)) }]}
          />
        );
      })}
    </Box>
  );
}

function Filled({ project, main, picker }: Readonly<{ project: string; main: string; picker: ReactNode }>) {
  const { org } = usePortal();
  const link = useLink();
  const [branch, setBranch] = useState(main);
  const { data, error, reload } = useApi<CodeAnswer>(withQuery(`${orgApi(org.slug)}/code-quality`, new URLSearchParams({ project, branch }).toString()));
  const branches = [...new Set([main, ...(data?.branches ?? [])])].filter(Boolean);
  return (
    <>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        {picker}
        <SelectField label="Branch" width={200} all="All branches" options={branches.map((value) => ({ value, label: value }))} value={branch} onChange={setBranch} />
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.newest.length === 0 && (
        <Empty>No code report of this branch yet. Let your CI send what SonarQube or another scanner found: see <To inText href={link('ci', { selectedtab: 'format' })}>Connect your CI</To>.</Empty>
      )}
      {data?.newest.map((report) => (
        <Stack key={report.id} spacing={1.5}>
          <Report report={report} />
          <History reports={data.history} tool={report.tool} />
        </Stack>
      ))}
    </>
  );
}

export function Code({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Bugs, security problems and duplicated code your scanner found. Its address and token stay in your CI." />
      <WithProject>{(project, picker) => <Filled key={project.id} project={project.id} main={textOf(project, 'defaultBranch')} picker={picker} />}</WithProject>
    </Stack>
  );
}
