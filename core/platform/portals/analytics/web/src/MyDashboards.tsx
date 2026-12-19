import { Card, errorMessage, notifyError, notifySuccess, request, SectionHeader, useApi, useConfirm, useParam, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { analyticsApi, type DashboardDraft, type DashboardsAnswer, type SavedDashboard, type Template } from './api.ts';
import { DashboardForm, draftOf, EMPTY } from './DashboardForm.tsx';
import { DashboardPage } from './DashboardPage.tsx';
import { when } from './format.ts';
import { Loaded } from './Shared.tsx';

const cards = { display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } } as const;
const EVERY = { '': '', daily: 'mailed every day', weekly: 'mailed every week', monthly: 'mailed every month' } as const;

const figures = (n: number) => (n === 1 ? '1 figure' : `${n} figures`);

/** "5 figures · everyone · mailed every week". */
export function aboutDashboard(d: SavedDashboard, me: string): string {
  const people = d.sharing === 'people' ? `shared with ${d.people.length}` : d.sharing === 'team' ? 'open to everyone' : 'only you';
  return [figures(d.widgets.length), d.owner === me ? people : `by ${d.owner}`, EVERY[d.mail.every]].filter(Boolean).join(' · ');
}

function Item({ title, text, about, children }: Readonly<{ title: string; text: string; about: string; children: ReactNode }>) {
  return (
    <Paper variant="outlined" component="article" aria-label={title} sx={{ p: 2, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 650, overflowWrap: 'anywhere' }}>{title}</Typography>
      {text && <Typography variant="body2" color="text.secondary">{text}</Typography>}
      <Typography variant="caption" color="text.secondary">{about}</Typography>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 'auto', pt: 1 }}>{children}</Stack>
    </Paper>
  );
}

/** Every dashboard this person may open, and ready-made ones to start from. */
function DashboardList({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { org, session } = usePortal();
  const confirm = useConfirm();
  const path = analyticsApi(org.slug, 'dashboards');
  const state = useApi<DashboardsAnswer>(path);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const create = async (draft: DashboardDraft) => onOpen((await request<SavedDashboard>(path, { method: 'POST', body: draft })).id);
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      notifyError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const use = (t: Template) => attempt(() => create({ ...EMPTY, name: t.name, description: t.description, widgets: t.widgets }));
  // A copy is the person's own: not shared, and mailed to nobody.
  const copy = (d: SavedDashboard) => attempt(() => create({ ...draftOf(d), name: `Copy of ${d.name}`.slice(0, 120), sharing: 'private', people: [], mail: EMPTY.mail }));
  const remove = async (d: SavedDashboard) => {
    if (!(await confirm({ title: `Delete ${d.name}?`, message: 'It is gone for everyone it is shared with, and its mails stop. Alerts on its figures can no longer be checked.', confirmLabel: 'Delete', destructive: true }))) return;
    await attempt(async () => {
      await request(`${path}/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
      notifySuccess(`${d.name} is deleted.`);
      state.reload();
    });
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Put the figures you look at together: records of any portal you may open, events of your apps, and the ready figures. Keep it to yourself or share it."
        actions={<Button variant="contained" color="inherit" onClick={() => setCreating(true)}>New dashboard</Button>}
      />
      <Loaded state={state}>
        {(d) => (
          <Stack spacing={3}>
            {d.dashboards.length === 0 ? (
              <Card><Typography variant="body2" color="text.secondary">No dashboards yet. Start from a ready-made one below, or make an empty one and add figures to it.</Typography></Card>
            ) : (
              <Box sx={cards}>
                {d.dashboards.map((x) => (
                  <Item key={x.id} title={x.name} text={x.description} about={`${aboutDashboard(x, session.user.email)} · changed ${when(x.updatedAt)}`}>
                    <Button size="small" variant="outlined" color="inherit" aria-label={`Open ${x.name}`} onClick={() => onOpen(x.id)}>Open</Button>
                    <Button size="small" color="inherit" aria-label={`Copy ${x.name}`} disabled={busy} onClick={() => void copy(x)}>Make a copy</Button>
                    {x.mayEdit && <Button size="small" color="inherit" aria-label={`Delete ${x.name}`} disabled={busy} onClick={() => void remove(x)}>Delete</Button>}
                  </Item>
                ))}
              </Box>
            )}
            {d.templates.length > 0 && (
              <Stack spacing={1.5}>
                <SectionHeader level={2} title="Ready-made" description="Each becomes a dashboard of your own, to change as you like." />
                <Box sx={cards}>
                  {d.templates.map((t) => (
                    <Item key={t.key} title={t.name} text={t.description} about={figures(t.widgets.length)}>
                      <Button size="small" variant="outlined" color="inherit" aria-label={`Use it: ${t.name}`} disabled={busy} onClick={() => void use(t)}>Use it</Button>
                    </Item>
                  ))}
                </Box>
              </Stack>
            )}
          </Stack>
        )}
      </Loaded>
      {creating && <DashboardForm title="New dashboard" draft={EMPTY} onSave={create} onClose={() => setCreating(false)} />}
    </Stack>
  );
}

/** Dashboards people make themselves. The open one is in the address (`?id=`), so a mail or a colleague can link to it. */
export function MyDashboards({ title }: Readonly<{ title: string }>) {
  const [id, setId] = useParam('id');
  return id ? <DashboardPage key={id} id={id} onBack={() => setId(null)} /> : <DashboardList title={title} onOpen={setId} />;
}
