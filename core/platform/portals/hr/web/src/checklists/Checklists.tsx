/** Onboarding and exits: the checklists that run, those that are done, and the templates they start from. */
import { Card, dates, errorMessage, Empty, formatDate, notifyError, notifySuccess, SectionHeader, StatusChip, UrlTabs, useApi, useConfirm } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrApi } from '../api.ts';
import { Loaded, NoAccess, useHr } from '../common.tsx';
import { useEmployees } from '../people/fields.tsx';
import { OWNER, PURPOSE, removeTemplate, whenText, type Checklist, type Lists, type Template } from './api.ts';
import { StartDialog, TemplateDialog } from './Dialogs.tsx';
import { ListDrawer } from './ListDrawer.tsx';

function ListCards({ lists, empty, onOpen }: Readonly<{ lists: Checklist[]; empty: string; onOpen: (c: Checklist) => void }>) {
  if (lists.length === 0) return <Empty>{empty}</Empty>;
  return (
    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}>
      {lists.map((c) => (
        <Card key={c.id} title={c.employeeName} action={c.late > 0 && <StatusChip tone="bad" label={`${c.late} late`} />}>
          <Stack spacing={1}>
            <Typography variant="body2">{c.title}</Typography>
            <LinearProgress variant="determinate" color="inherit" value={(c.done / c.total) * 100} aria-label={`Steps done for ${c.employeeName}`} />
            <Typography variant="caption" color="text.secondary">
              {`${c.done} of ${c.total} steps · ${c.purpose === 'leaving' ? 'last day' : 'joins'} ${formatDate(c.baseDate)}`}
            </Typography>
            <div><Button size="small" color="inherit" variant="outlined" onClick={() => onOpen(c)}>Open steps</Button></div>
          </Stack>
        </Card>
      ))}
    </Box>
  );
}

function Templates({ org, templates, onChanged }: Readonly<{ org: string; templates: Template[]; onChanged: () => void }>) {
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const remove = async (t: Template) => {
    if (!(await confirm({ title: `Remove “${t.name}”?`, message: 'Checklists that started from it stay.', confirmLabel: 'Remove', destructive: true }))) return;
    try {
      await removeTemplate(org, t.id);
      onChanged();
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };
  return (
    <Stack spacing={1.5}>
      <div><Button variant="outlined" color="inherit" onClick={() => setEditing('new')}>New template</Button></div>
      {templates.length === 0 && <Empty>No templates. Make one to start checklists from it.</Empty>}
      {templates.map((t) => (
        <Card key={t.id} title={t.name} action={<StatusChip label={PURPOSE[t.purpose]!} tone="info" />}>
          <Stack spacing={1}>
            <Typography variant="body2" color="text.secondary">
              {t.auto ? `Starts by itself when ${t.purpose === 'leaving' ? 'an exit is recorded' : 'someone is hired'}.` : 'Starts only when HR starts it.'}
            </Typography>
            <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
              {t.steps.map((s, i) => (
                <Typography component="li" variant="body2" key={`${i}-${s.label}`}>
                  {s.label} <Typography component="span" variant="caption" color="text.secondary">{`${OWNER[s.owner]}, ${whenText(t.purpose, s.days)}`}</Typography>
                </Typography>
              ))}
            </Box>
            <Stack direction="row" spacing={1}>
              <Button size="small" color="inherit" variant="outlined" onClick={() => setEditing(t)}>Edit</Button>
              <Button size="small" color="error" onClick={() => void remove(t)}>Remove</Button>
            </Stack>
          </Stack>
        </Card>
      ))}
      {editing && (
        <TemplateDialog org={org} template={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onDone={() => { setEditing(null); notifySuccess('The template is saved.'); onChanged(); }} />
      )}
    </Stack>
  );
}

export function Checklists({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const state = useApi<Lists>(canAct ? hrApi(org, 'checklists') : null);
  const people = useEmployees(org, canAct);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState<Checklist | null>(null);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Who joins and who leaves, and what is still to do for them. Employees and managers tick their own steps in the Employee portal."
        actions={<Button variant="contained" color="inherit" disabled={!state.data?.templates.length} onClick={() => setStarting(true)}>Start a checklist</Button>}
      />
      <Loaded state={state}>
        {({ checklists, templates }) => {
          const running = checklists.filter((c) => c.status === 'open');
          const done = checklists.filter((c) => c.status === 'done');
          return (
            <UrlTabs
              label="Checklists"
              items={[
                { value: 'open', label: 'Open', count: running.length, content: <ListCards lists={running} empty="No checklist is open. Hire someone, record an exit or start one." onOpen={setOpen} /> },
                { value: 'done', label: 'Done', count: done.length, content: <ListCards lists={done} empty="No checklist is finished yet." onOpen={setOpen} /> },
                { value: 'templates', label: 'Templates', count: templates.length, content: <Templates org={org} templates={templates} onChanged={state.reload} /> },
              ]}
            />
          );
        }}
      </Loaded>
      {starting && (
        <StartDialog
          org={org} people={people.filter((p) => p.values.status !== 'exited')} templates={state.data!.templates} onClose={() => setStarting(false)}
          onDone={(made) => { setStarting(false); state.reload(); setOpen(made); }}
        />
      )}
      {open && <ListDrawer key={open.id} org={org} list={open} today={dates.todayKey()} onClose={() => setOpen(null)} onChanged={state.reload} />}
    </Stack>
  );
}
