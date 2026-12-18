/** A site's components (headers, footers and sections, built once and placed on many pages) and where each is used. */
import { FormDialog, ScrollBox, useApi } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { createRecord, siteApi, txt, updateRecord, type ComponentUse, type Rec } from '../api.ts';
import { Choice, DesignStatus, Field, Loaded, Nothing, RowMenu, useRecords, useSite } from '../common.tsx';
import { SLUG, slugify } from '../schemas.ts';
import { CodeDialog } from './CodeDialog.tsx';
import { PreviewLinksDialog, VersionsDialog } from './History.tsx';
import { useDesignActions } from './PagesTab.tsx';

const FRAGMENT_KINDS = [['section', 'Section'], ['header', 'Header'], ['footer', 'Footer']] as const;
const PLACES = { header: 'Header of the site', footer: 'Footer of the site' } as const;
type Open = { what: 'new' } | { what: 'edit' | 'code' | 'versions' | 'share'; component: Rec };

/** "Header of the site, About, Pricing and 2 more". */
export function usesText(uses: readonly ComponentUse[]): string {
  const names = uses.map((u) => (u.kind === 'header' || u.kind === 'footer' ? PLACES[u.kind] : u.title));
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ') || 'Nowhere yet';
}

export function ComponentsTab({ site, onOpen }: Readonly<{ site: Rec; onOpen: (id: string) => void }>) {
  const { org } = useSite();
  const state = useRecords('fragments', { site: site.id });
  const uses = useApi<{ uses: Record<string, ComponentUse[]> }>(siteApi(org, `sites/${encodeURIComponent(site.id)}/component-uses`));
  const actions = useDesignActions('fragments', state.reload);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const done = () => { close(); state.reload(); };
  return (
    <Stack spacing={1.5}>
      <Stack direction="row"><Button variant="contained" onClick={() => setOpen({ what: 'new' })}>New component</Button></Stack>
      <Loaded state={state}>
        {(data) => data.length === 0 ? <Nothing>No components yet. Headers, footers and sections are built once and placed on many pages.</Nothing> : (
          <Paper variant="outlined">
            <ScrollBox label="Components">
              <Table size="small" aria-label="Components">
                <TableHead><TableRow><TableCell>Component</TableCell><TableCell>Key</TableCell><TableCell>Kind</TableCell><TableCell>Used on</TableCell><TableCell>Status</TableCell><TableCell align="right">Actions</TableCell></TableRow></TableHead>
                <TableBody>
                  {data.map((f) => {
                    const { first, last } = actions(f, (what) => setOpen({ what, component: f }));
                    return (
                      <TableRow key={f.id}>
                        <TableCell>{txt(f, 'name')}</TableCell>
                        <TableCell><code>{txt(f, 'key')}</code></TableCell>
                        <TableCell>{FRAGMENT_KINDS.find(([k]) => k === txt(f, 'kind'))?.[1] ?? txt(f, 'kind')}</TableCell>
                        <TableCell>{uses.data ? usesText(uses.data.uses[f.id] ?? []) : '…'}</TableCell>
                        <TableCell><DesignStatus status={txt(f, 'status')} /></TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Button size="small" onClick={() => onOpen(f.id)}>Design</Button>
                          <RowMenu name={txt(f, 'name')} actions={[{ label: 'Edit details', onClick: () => setOpen({ what: 'edit', component: f }) }, { label: 'Edit code', onClick: () => setOpen({ what: 'code', component: f }) }, ...first, last]} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </ScrollBox>
          </Paper>
        )}
      </Loaded>
      {open?.what === 'new' && <ComponentDialog site={site} component={null} onClose={close} onSaved={(f) => { done(); onOpen(f.id); }} />}
      {open?.what === 'edit' && <ComponentDialog site={site} component={open.component} onClose={close} onSaved={done} />}
      {open?.what === 'code' && <CodeDialog component={open.component} onClose={close} onSaved={done} />}
      {open?.what === 'versions' && <VersionsDialog kind="fragments" id={open.component.id} onClose={close} onRestored={done} />}
      {open?.what === 'share' && <PreviewLinksDialog kind="fragments" id={open.component.id} name={txt(open.component, 'name')} onClose={close} />}
    </Stack>
  );
}

function ComponentDialog({ site, component, onClose, onSaved }: Readonly<{ site: Rec; component: Rec | null; onClose: () => void; onSaved: (f: Rec) => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState(() => ({
    name: txt(component, 'name'), key: txt(component, 'key'), kind: txt(component, 'kind') || 'section', category: txt(component, 'category'), description: txt(component, 'description'),
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const keyFollows = !component && (!form.key || form.key === slugify(form.name));
  return (
    <FormDialog title={component ? `Edit ${txt(component, 'name')}` : 'New component'} submitLabel={component ? 'Save' : 'Create component'} onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const e: Record<string, string> = {};
        if (!form.name.trim()) e.name = 'Name the component';
        if (!SLUG.test(form.key.trim())) e.key = 'A key is lowercase letters, digits and hyphens';
        setErrors(e);
        if (Object.keys(e).length) return { fields: e };
        const values = { name: form.name.trim(), key: form.key.trim(), kind: form.kind, category: form.category.trim() || null, description: form.description.trim() || null };
        onSaved(component ? await updateRecord(org, 'fragments', component, values) : await createRecord(org, 'fragments', { ...values, site: site.id, status: 'draft' }));
      }}>
      <Field label="Name" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v, ...(keyFollows ? { key: slugify(v) } : {}) }))} error={errors.name} required />
      <Field label="Key" value={form.key} onChange={set('key')} error={errors.key} help="Pages place it by this key; it cannot change while they do" required />
      <Choice label="Kind" value={form.kind} onChange={set('kind')} options={FRAGMENT_KINDS} error={errors.kind} />
      <Field label="Group" value={form.category} onChange={set('category')} error={errors.category} help="To find it again, like Heroes or Forms" />
      <Field label="What it is for" value={form.description} onChange={set('description')} error={errors.description} multiline />
    </FormDialog>
  );
}
