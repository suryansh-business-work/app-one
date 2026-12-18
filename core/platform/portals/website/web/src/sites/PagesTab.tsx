/** A site's pages: find one, design it, change its settings, share, publish, copy or delete it. */
import { check, FormDialog, ScrollBox } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { createRecord, deleteRecord, documentPath, post, txt, type DesignKind, type Rec } from '../api.ts';
import { Choice, day, DesignStatus, Field, Loaded, Nothing, RowMenu, useAct, useRecords, useSite, type MenuAction } from '../common.tsx';
import { pageSchema, type PageForm } from '../schemas.ts';
import { PreviewLinksDialog, VersionsDialog } from './History.tsx';
import { PageSettings } from './PageSettings.tsx';

const STATUSES = [['published', 'Published'], ['draft', 'Draft'], ['archived', 'Archived']] as const;
type Open = { what: 'new' } | { what: 'copy' | 'settings' | 'versions' | 'share'; page: Rec };

/** What can be done with a page or a component besides designing it; `open` shows one of its dialogs. */
export function useDesignActions(kind: DesignKind, reload: () => void) {
  const { org } = useSite();
  const act = useAct();
  return (rec: Rec, open: (what: 'versions' | 'share') => void): { first: MenuAction[]; last: MenuAction } => {
    const name = txt(rec, kind === 'pages' ? 'title' : 'name');
    const live = txt(rec, 'status') === 'published';
    const run = (work: () => Promise<unknown>, options: Parameters<typeof act>[1]) => void act(work, options).then((ok) => { if (ok) reload(); });
    const publish = () => run(() => post(org, `${documentPath(kind, rec.id)}/publish`), {
      done: `${name} is live`, ask: { title: `Publish ${name}?`, message: 'Visitors see the draft as it is now.', confirmLabel: 'Publish' },
    });
    const unpublish = () => run(() => post(org, `${documentPath(kind, rec.id)}/unpublish`), {
      done: `${name} is off the site`, ask: { title: `Take ${name} off the site?`, message: 'Visitors stop seeing it. The draft stays.', confirmLabel: 'Unpublish' },
    });
    const remove = () => run(() => deleteRecord(org, kind, rec), {
      done: `${name} is deleted`,
      ask: { title: `Delete ${name}?`, message: live ? 'It is live: visitors stop seeing it.' : 'Its design and versions go with it.', confirmLabel: 'Delete', destructive: true },
    });
    return {
      first: [
        live ? { label: 'Unpublish', onClick: unpublish } : { label: 'Publish', onClick: publish },
        { label: 'Versions', onClick: () => open('versions') },
        { label: 'Share a preview', onClick: () => open('share') },
      ],
      last: { label: 'Delete', danger: true, onClick: remove },
    };
  };
}

export function PagesTab({ site, onOpen }: Readonly<{ site: Rec; onOpen: (id: string) => void }>) {
  const state = useRecords('pages', { site: site.id });
  const actions = useDesignActions('pages', state.reload);
  const [open, setOpen] = useState<Open | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const close = () => setOpen(null);
  const done = () => { close(); state.reload(); };
  const word = q.trim().toLowerCase();
  const shown = (pages: Rec[]) => pages
    // The pages of a collection are designed from the Collections tab.
    .filter((p) => !txt(p, 'kind').startsWith('collection-') && (!status || txt(p, 'status') === status) && `${txt(p, 'title')} ${txt(p, 'path')}`.toLowerCase().includes(word))
    .sort((a, b) => txt(a, 'path').localeCompare(txt(b, 'path')));
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ flex: '1 1 200px' }}><Field label="Search pages" value={q} onChange={setQ} type="search" /></div>
        <div style={{ flex: '0 1 160px' }}><Choice label="Status" value={status} onChange={setStatus} options={STATUSES} allowEmpty="All" /></div>
        <Button variant="contained" onClick={() => setOpen({ what: 'new' })}>New page</Button>
      </Stack>
      <Loaded state={state}>
        {(data) => {
          const pages = shown(data);
          if (!pages.length) return <Nothing>{data.length ? 'No page matches.' : 'No pages yet.'}</Nothing>;
          return (
            <Paper variant="outlined">
              <ScrollBox label="Pages">
                <Table size="small" aria-label="Pages">
                  <TableHead><TableRow><TableCell>Page</TableCell><TableCell>Address</TableCell><TableCell>Status</TableCell><TableCell>Changed</TableCell><TableCell align="right">Actions</TableCell></TableRow></TableHead>
                  <TableBody>
                    {pages.map((p) => {
                      const { first, last } = actions(p, (what) => setOpen({ what, page: p }));
                      return (
                        <TableRow key={p.id}>
                          <TableCell>{txt(p, 'title')}</TableCell>
                          <TableCell><code>{txt(p, 'path')}</code></TableCell>
                          <TableCell><DesignStatus status={txt(p, 'status')} /></TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{day(p.updatedAt)}</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                            <Button size="small" onClick={() => onOpen(p.id)}>Design</Button>
                            <RowMenu name={txt(p, 'title')} actions={[
                              { label: 'Settings', onClick: () => setOpen({ what: 'settings', page: p }) }, ...first,
                              { label: 'Duplicate', onClick: () => setOpen({ what: 'copy', page: p }) }, last,
                            ]} />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </ScrollBox>
            </Paper>
          );
        }}
      </Loaded>
      {(open?.what === 'new' || open?.what === 'copy') && <PageDialog site={site} copy={open.what === 'copy' ? open.page : null} onClose={close} onSaved={(p) => { done(); onOpen(p.id); }} />}
      {open?.what === 'settings' && <PageSettings page={open.page} site={site} onClose={close} onSaved={done} />}
      {open?.what === 'versions' && <VersionsDialog kind="pages" id={open.page.id} onClose={close} onRestored={done} />}
      {open?.what === 'share' && <PreviewLinksDialog kind="pages" id={open.page.id} name={txt(open.page, 'title')} onClose={close} />}
    </Stack>
  );
}

function PageDialog({ site, copy, onClose, onSaved }: Readonly<{ site: Rec; copy: Rec | null; onClose: () => void; onSaved: (page: Rec) => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState<PageForm>(() => (copy
    ? { title: `${txt(copy, 'title')} (copy)`, path: txt(copy, 'path') === '/' ? '/home-copy' : `${txt(copy, 'path')}-copy` }
    : { title: '', path: '/' }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog title={copy ? `Duplicate ${txt(copy, 'title')}` : 'New page'} description={copy ? 'The copy keeps the design and starts as a draft.' : undefined} submitLabel={copy ? 'Duplicate' : 'Create page'}
      onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(pageSchema, form);
        setErrors(checked.errors);
        if (!checked.ok) return { fields: checked.errors };
        const made = copy
          ? (await post<{ page: Rec }>(org, `pages/${encodeURIComponent(copy.id)}/duplicate`, checked.value)).page
          : await createRecord(org, 'pages', { ...checked.value, site: site.id, kind: 'page', status: 'draft', showHeader: true, showFooter: true });
        onSaved(made);
      }}>
      <Field label="Title" value={form.title} onChange={(v) => setForm((f) => ({ ...f, title: v }))} error={errors.title} required />
      <Field label="Address" value={form.path} onChange={(v) => setForm((f) => ({ ...f, path: v }))} error={errors.path} help="Like /about or /safety/tools" required />
    </FormDialog>
  );
}
