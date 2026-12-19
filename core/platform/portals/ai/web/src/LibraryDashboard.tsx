import { Card, DataTable, sectionPath, Stat, StatusChip, usePortal, type DataColumn } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { libraryPath, type KindCount, type Library, type PromptStat } from './api.ts';
import { Columns, count, Figures, Loaded, OpenName, RangePage, Rows, usd, useCategories, when } from './common.tsx';
import { PromptStatus } from './promptParts.tsx';

function KindTable({ rows, label, first, name }: Readonly<{ rows: KindCount[]; label: string; first: string; name: (key: string) => string }>) {
  return (
    <Rows
      label={label} rows={rows} id={(r) => r.key || '—'} empty="No prompts yet."
      cols={[
        { head: first, cell: (r) => name(r.key) || 'Not set' },
        { head: 'Feature prompts', num: true, cell: (r) => r.feature },
        { head: 'Library prompts', num: true, cell: (r) => r.library },
      ]}
    />
  );
}

type Kind = 'all' | 'feature' | 'library';

function Content({ data }: Readonly<{ data: Library }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const categories = useCategories();
  const [kind, setKind] = useState<Kind>('all');
  const open = (p: PromptStat) => navigate(`${sectionPath(org.slug, 'prompts')}?prompt=${encodeURIComponent(p.id)}`);
  const title = { head: 'Prompt', cell: (p: PromptStat) => <OpenName name={p.title} onOpen={() => open(p)} /> };
  const columns: DataColumn<PromptStat>[] = [
    { field: 'title', header: 'Prompt', hideable: false, render: (p) => <>{title.cell(p)}{p.edited && <> <StatusChip label="Edited" tone="info" /></>}</> },
    { field: 'category', header: 'Category', type: 'enum', options: categories.options, render: (p) => categories.label(p.category) },
    { field: 'status', header: 'Status', render: (p) => (p.status ? <PromptStatus value={p.status} /> : '—') },
    { field: 'tokenCount', header: 'About tokens', type: 'number' },
    { field: 'features', header: 'Used by', value: (p) => p.features.join(', ') },
    { field: 'calls', header: 'Calls', type: 'number' },
    { field: 'costUsd', header: 'Cost', type: 'number', render: (p) => usd(p.costUsd) },
    { field: 'updatedAt', header: 'Updated', type: 'datetime' },
  ];
  return (
    <>
      <Figures>
        <Stat label="Feature prompts" value={count(data.featurePrompts)} hint={`${data.systemPrompts} system, ${data.userPrompts} user`} />
        <Stat label="Changed from default" value={count(data.editedFeaturePrompts)} />
        <Stat label="Library prompts" value={count(data.libraryPrompts)} hint={`${data.approvedLibraryPrompts} approved`} />
        <Stat label="Features with a prompt" value={`${data.featuresWithPrompt} of ${data.featuresTotal}`} />
      </Figures>
      <Columns>
        <Card title="Used most">
          <Rows
            label="Prompts used most" empty="No calls in this period." id={(p) => p.id}
            rows={data.prompts.filter((p) => p.calls > 0).sort((a, b) => b.calls - a.calls).slice(0, 5)}
            cols={[title, { head: 'Calls', num: true, cell: (p) => count(p.calls) }, { head: 'Cost', num: true, cell: (p) => usd(p.costUsd) }]}
          />
        </Card>
        <Card title="Changed last">
          <Rows
            label="Prompts changed last" empty="No prompts yet." id={(p) => p.id}
            rows={[...data.prompts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5)}
            cols={[title, { head: 'Updated', cell: (p) => when(p.updatedAt) }]}
          />
        </Card>
      </Columns>
      <Columns>
        <Card title="By category"><KindTable rows={data.byCategory} label="Prompts by category" first="Category" name={categories.label} /></Card>
        <Card title="By model"><KindTable rows={data.byModel} label="Prompts by model" first="Model" name={(m) => m} /></Card>
      </Columns>
      <Card
        title="Prompts"
        action={(
          <ToggleButtonGroup size="small" exclusive value={kind} aria-label="Kind" onChange={(_, v: Kind | null) => v && setKind(v)}>
            <ToggleButton value="all">All</ToggleButton>
            <ToggleButton value="feature">Feature</ToggleButton>
            <ToggleButton value="library">Library</ToggleButton>
          </ToggleButtonGroup>
        )}
      >
        <DataTable<PromptStat>
          tableId="ai.prompt-usage" ariaLabel="Prompts" columns={columns} rows={data.prompts.filter((p) => kind === 'all' || p.kind === kind)} getRowId={(p) => p.id}
          emptyText="No prompts here yet."
        />
      </Card>
    </>
  );
}

/** What the prompt library holds: the prompts features send (and which differ from their default text), the shared library, and the usage behind each prompt. */
export function LibraryDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  return (
    <RangePage
      title={title} description="The prompts features send and the shared library, with the usage behind each one." what="the prompt library dashboard"
      actions={<Button component={Link} color="inherit" to={sectionPath(org.slug, 'prompts')}>Open the library</Button>}
    >
      {(days) => <Loaded<Library> path={libraryPath(org.slug, days)}>{(data) => <Content data={data} />}</Loaded>}
    </RangePage>
  );
}
