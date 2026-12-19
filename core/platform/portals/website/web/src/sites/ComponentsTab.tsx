/** A site's components (headers, footers and sections, built once and placed on many pages) and where each is used. */
import { FormDialog, FormSelect, FormText, ScrollBox, useApi, useSchemaForm } from '@dashapp/platform-ui';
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
import { choices, DesignStatus, Loaded, Nothing, RowMenu, useRecords, useSite } from '../common.tsx';
import { componentSchema, slugify } from '../schemas.ts';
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
  const form = useSchemaForm(componentSchema, {
    defaultValues: { name: txt(component, 'name'), key: txt(component, 'key'), kind: txt(component, 'kind') || 'section', category: txt(component, 'category'), description: txt(component, 'description') },
    onSubmit: async (values) => {
      onSaved(component ? await updateRecord(org, 'fragments', component, values) : await createRecord(org, 'fragments', { ...values, site: site.id, status: 'draft' }));
    },
  });
  const [name, key] = form.watch(['name', 'key']);
  return (
    <FormDialog title={component ? `Edit ${txt(component, 'name')}` : 'New component'} submitLabel={component ? 'Save' : 'Create component'} onClose={onClose} form={form}>
      <FormText name="name" label="Name" required onChange={(v) => {
        if (!component && (!key || key === slugify(name))) form.setValue('key', slugify(v), { shouldValidate: !!form.errors.key });
      }} />
      <FormText name="key" label="Key" hint="Pages place it by this key; it cannot change while they do" required />
      <FormSelect name="kind" label="Kind" options={choices(FRAGMENT_KINDS)} />
      <FormText name="category" label="Group" hint="To find it again, like Heroes or Forms" />
      <FormText name="description" label="What it is for" multiline minRows={2} />
    </FormDialog>
  );
}
