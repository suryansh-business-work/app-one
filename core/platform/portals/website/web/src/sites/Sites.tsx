/**
 * Sites: every site of the organization, and one site's workspace — its pages, components, collections, design
 * system and code — with the design screen for a page or component (`?site=<id>&tab=<tab>&doc=<id>`).
 */
import { check, FormDialog, SectionHeader, StatusChip, useApi } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord, listPath, post, txt, updateRecord, type DesignKind, type Page, type Rec } from '../api.ts';
import { Choice, day, Field, Loaded, Row, Toggle, useParam, useSite } from '../common.tsx';
import { pageSchema, siteSchema, SLUG, slugify, type PageForm, type SiteForm } from '../schemas.ts';
import { Designer } from './Designer.tsx';
import { SiteDesign } from './SiteDesign.tsx';

export const COLLECTIONS: ReadonlyArray<readonly [string, string, string]> = [
  ['blog', 'Blog', 'blogPath'], ['careers', 'Careers', 'careersPath'], ['newsletter', 'Newsletter', 'newsletterPath'],
  ['case-studies', 'Case studies', 'caseStudiesPath'], ['newsroom', 'Newsroom', 'newsroomPath'],
];
const TABS = [['pages', 'Pages'], ['components', 'Components'], ['collections', 'Collections'], ['design', 'Design system'], ['code', 'Code']] as const;
type TabId = (typeof TABS)[number][0];
const PAGE_STATUS: Record<string, [string, 'good' | 'neutral' | 'warn']> = { published: ['Published', 'good'], draft: ['Draft', 'neutral'], archived: ['Archived', 'warn'] };
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function Sites({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const state = useApi<Page<Rec>>(listPath(org, 'sites'));
  const [site, setSite] = useParam('site');
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);

  return (
    <Stack spacing={2}>
      <Loaded state={state}>
        {(data) => {
          const chosen = site ? data.items.find((s) => s.id === site) : undefined;
          if (site && !chosen) return <Typography>This site no longer exists. <Button onClick={() => setSite(null)}>Back to sites</Button></Typography>;
          if (chosen) return <Workspace site={chosen} onBack={() => setSite(null)} onEdit={() => setEditing(chosen)} />;
          return (
            <>
              <SectionHeader title={title} description="Your websites. Open one to design its pages and components." actions={<Button variant="contained" onClick={() => setEditing('new')}>New site</Button>} />
              {data.items.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">No sites yet. Add one to start building pages.</Typography></Paper>
              ) : (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, 1fr)' }, gap: 1.5 }}>
                  {data.items.map((s) => (
                    <Paper key={s.id} variant="outlined" sx={{ p: 2 }}>
                      <Stack spacing={1}>
                        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                          <Typography variant="h3">{txt(s, 'name')}</Typography>
                          <StatusChip label={s.values.active === false ? 'Off' : 'Live'} tone={s.values.active === false ? 'neutral' : 'good'} />
                        </Stack>
                        <Typography variant="caption" color="text.secondary">{strings(s.values.domains).join(', ') || `Key ${txt(s, 'key')}`}</Typography>
                        <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
                          {strings(s.values.collections).map((c) => <StatusChip key={c} label={COLLECTIONS.find(([k]) => k === c)?.[1] ?? c} tone="info" />)}
                        </Stack>
                        <Stack direction="row" spacing={1}>
                          <Button variant="contained" onClick={() => setSite(s.id)}>Open {txt(s, 'name')}</Button>
                          <Button onClick={() => setEditing(s)}>Settings</Button>
                        </Stack>
                      </Stack>
                    </Paper>
                  ))}
                </Box>
              )}
            </>
          );
        }}
      </Loaded>
      {editing && <SiteDialog site={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); state.reload(); }} />}
    </Stack>
  );
}

export function SiteDialog({ site, onClose, onSaved }: Readonly<{ site: Rec | null; onClose: () => void; onSaved: (site: Rec) => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState<SiteForm>(() => ({
    name: txt(site, 'name'), key: txt(site, 'key'), domains: strings(site?.values.domains).join(', '), active: site ? site.values.active !== false : true,
    faviconUrl: txt(site, 'faviconUrl'), seoTitle: txt(site, 'seoTitle'), seoDescription: txt(site, 'seoDescription'),
  }));
  const [collections, setCollections] = useState<string[]>(() => strings(site?.values.collections));
  const [paths, setPaths] = useState<Record<string, string>>(() => Object.fromEntries(COLLECTIONS.map(([c, , key]) => [key, txt(site, key) || `/${c}`])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof SiteForm>(key: K) => (value: SiteForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <FormDialog title={site ? `${txt(site, 'name')} settings` : 'New site'} onClose={onClose} onFieldErrors={setErrors} maxWidth="md"
      onSubmit={async () => {
        const checked = check(siteSchema, form);
        setErrors(checked.errors);
        if (!checked.ok) return { fields: checked.errors };
        const pathValues = Object.fromEntries(COLLECTIONS.filter(([c]) => collections.includes(c)).map(([, , key]) => [key, paths[key]?.trim() || null]));
        const values = { ...checked.value, collections, ...pathValues };
        const saved = site ? await updateRecord(org, 'sites', site, values) : await createRecord(org, 'sites', values);
        onSaved(saved);
      }}>
      <Row>
        <Field label="Name" value={form.name} onChange={(v) => { set('name')(v); if (!site && (!form.key || form.key === slugify(form.name))) set('key')(slugify(v)); }} error={errors.name} required />
        <Field label="Key" value={form.key} onChange={set('key')} error={errors.key} help="Used in the site's API address" required disabled={!!site && SLUG.test(txt(site, 'key'))} />
      </Row>
      <Field label="Domains" value={form.domains} onChange={set('domains')} error={errors.domains} help="example.com, www.example.com" />
      <Toggle label="Site is live" checked={form.active} onChange={set('active')} />
      <Typography variant="subtitle2">Collections</Typography>
      {COLLECTIONS.map(([c, label, key]) => (
        <Stack key={c} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <FormControlLabel sx={{ minWidth: 170 }} label={label} control={<Checkbox checked={collections.includes(c)} onChange={(e) => setCollections((list) => (e.target.checked ? [...list, c] : list.filter((x) => x !== c)))} />} />
          {collections.includes(c) && <Field label={`${label} address`} value={paths[key] ?? ''} onChange={(v) => setPaths((p) => ({ ...p, [key]: v }))} error={errors[key]} />}
        </Stack>
      ))}
      <Field label="Favicon address" value={form.faviconUrl} onChange={set('faviconUrl')} error={errors.faviconUrl} />
      <Row>
        <Field label="SEO title" value={form.seoTitle} onChange={set('seoTitle')} error={errors.seoTitle} />
        <Field label="SEO description" value={form.seoDescription} onChange={set('seoDescription')} error={errors.seoDescription} />
      </Row>
    </FormDialog>
  );
}

function Workspace({ site, onBack, onEdit }: Readonly<{ site: Rec; onBack: () => void; onEdit: () => void }>) {
  const [tab, setTab] = useParam('tab');
  const [doc, setDoc] = useParam('doc');
  const current: TabId = (TABS.find(([t]) => t === tab)?.[0]) ?? 'pages';
  if (doc && (current === 'pages' || current === 'components')) {
    const kind: DesignKind = current === 'pages' ? 'pages' : 'fragments';
    return <Designer kind={kind} id={doc} onClose={() => setDoc(null)} />;
  }
  return (
    <Stack spacing={2}>
      <SectionHeader title={txt(site, 'name')} description={strings(site.values.domains).join(', ') || undefined}
        actions={<Stack direction="row" spacing={1}><Button color="inherit" onClick={onBack}>All sites</Button><Button onClick={onEdit}>Settings</Button></Stack>} />
      <Tabs value={current} onChange={(_, v: TabId) => setTab(v)} variant="scrollable">
        {TABS.map(([id, label]) => <Tab key={id} value={id} label={label} />)}
      </Tabs>
      {current === 'pages' && <PagesTab site={site} onOpen={setDoc} />}
      {current === 'components' && <ComponentsTab site={site} onOpen={setDoc} />}
      {current === 'collections' && <CollectionsTab site={site} />}
      {current === 'design' && <SiteDesign site={site.id} section="design" />}
      {current === 'code' && <SiteDesign site={site.id} section="code" />}
    </Stack>
  );
}

function PagesTab({ site, onOpen }: Readonly<{ site: Rec; onOpen: (id: string) => void }>) {
  const { org } = useSite();
  const state = useApi<Page<Rec>>(listPath(org, 'pages', { site: site.id }));
  const [dialog, setDialog] = useState<{ copy: Rec | null } | null>(null);
  return (
    <Stack spacing={1.5}>
      <Stack direction="row"><Button variant="contained" onClick={() => setDialog({ copy: null })}>New page</Button></Stack>
      <Loaded state={state}>
        {(data) => data.items.length === 0 ? <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">No pages yet.</Typography></Paper> : (
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead><TableRow><TableCell>Page</TableCell><TableCell>Address</TableCell><TableCell>Status</TableCell><TableCell>Changed</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>
                {[...data.items].sort((a, b) => txt(a, 'path').localeCompare(txt(b, 'path'))).map((p) => {
                  const [label, tone] = PAGE_STATUS[txt(p, 'status')] ?? ['Draft', 'neutral'];
                  return (
                    <TableRow key={p.id}>
                      <TableCell>{txt(p, 'title')}</TableCell>
                      <TableCell><code>{txt(p, 'path')}</code></TableCell>
                      <TableCell><StatusChip label={label} tone={tone} /></TableCell>
                      <TableCell>{day(p.updatedAt)}</TableCell>
                      <TableCell align="right">
                        <Button size="small" onClick={() => onOpen(p.id)}>Design</Button>
                        <Button size="small" color="inherit" onClick={() => setDialog({ copy: p })}>Duplicate</Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Paper>
        )}
      </Loaded>
      {dialog && <PageDialog site={site} copy={dialog.copy} onClose={() => setDialog(null)} onSaved={(p) => { setDialog(null); state.reload(); onOpen(p.id); }} />}
    </Stack>
  );
}

function PageDialog({ site, copy, onClose, onSaved }: Readonly<{ site: Rec; copy: Rec | null; onClose: () => void; onSaved: (page: Rec) => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState<PageForm>(() => (copy ? { title: `${txt(copy, 'title')} (copy)`, path: `${txt(copy, 'path') === '/' ? '' : txt(copy, 'path')}-copy` } : { title: '', path: '/' }));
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

const FRAGMENT_KINDS = [['section', 'Section'], ['header', 'Header'], ['footer', 'Footer']] as const;

function ComponentsTab({ site, onOpen }: Readonly<{ site: Rec; onOpen: (id: string) => void }>) {
  const { org } = useSite();
  const state = useApi<Page<Rec>>(listPath(org, 'fragments', { site: site.id }));
  const [adding, setAdding] = useState(false);
  return (
    <Stack spacing={1.5}>
      <Stack direction="row"><Button variant="contained" onClick={() => setAdding(true)}>New component</Button></Stack>
      <Loaded state={state}>
        {(data) => data.items.length === 0 ? <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">No components yet. Headers, footers and sections are built once and placed on many pages.</Typography></Paper> : (
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead><TableRow><TableCell>Component</TableCell><TableCell>Key</TableCell><TableCell>Kind</TableCell><TableCell>Status</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>
                {data.items.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell>{txt(f, 'name')}</TableCell>
                    <TableCell><code>{txt(f, 'key')}</code></TableCell>
                    <TableCell>{FRAGMENT_KINDS.find(([k]) => k === txt(f, 'kind'))?.[1] ?? txt(f, 'kind')}</TableCell>
                    <TableCell><StatusChip label={txt(f, 'status') === 'published' ? 'Published' : 'Draft'} tone={txt(f, 'status') === 'published' ? 'good' : 'neutral'} /></TableCell>
                    <TableCell align="right"><Button size="small" onClick={() => onOpen(f.id)}>Design</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        )}
      </Loaded>
      {adding && <ComponentDialog site={site} onClose={() => setAdding(false)} onSaved={(f) => { setAdding(false); state.reload(); onOpen(f.id); }} />}
    </Stack>
  );
}

function ComponentDialog({ site, onClose, onSaved }: Readonly<{ site: Rec; onClose: () => void; onSaved: (f: Rec) => void }>) {
  const { org } = useSite();
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [kind, setKind] = useState('section');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog title="New component" submitLabel="Create component" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const e: Record<string, string> = {};
        if (!name.trim()) e.name = 'Name the component';
        if (!SLUG.test(key.trim())) e.key = 'A key is lowercase letters, digits and hyphens';
        setErrors(e);
        if (Object.keys(e).length) return { fields: e };
        onSaved(await createRecord(org, 'fragments', { name: name.trim(), key: key.trim(), kind, site: site.id, status: 'draft' }));
      }}>
      <Field label="Name" value={name} onChange={(v) => { if (!key || key === slugify(name)) setKey(slugify(v)); setName(v); }} error={errors.name} required />
      <Field label="Key" value={key} onChange={setKey} error={errors.key} help="Pages place it by this key" required />
      <Choice label="Kind" value={kind} onChange={setKind} options={FRAGMENT_KINDS} />
    </FormDialog>
  );
}

function CollectionsTab({ site }: Readonly<{ site: Rec }>) {
  const { org } = useSite();
  const state = useApi<Page<Rec>>(listPath(org, 'entries', { site: site.id }));
  const enabled = strings(site.values.collections);
  return (
    <Loaded state={state}>
      {(data) => enabled.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">This site has no collections. Turn them on in the site's settings.</Typography></Paper>
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
          {COLLECTIONS.filter(([c]) => enabled.includes(c)).map(([c, label, key]) => {
            const entries = data.items.filter((e) => txt(e, 'collection') === c);
            const live = entries.filter((e) => txt(e, 'status') === 'published').length;
            return (
              <Paper key={c} variant="outlined" sx={{ p: 2 }}>
                <Typography variant="h3">{label}</Typography>
                <Typography variant="caption" color="text.secondary">At {txt(site, key) || `/${c}`}</Typography>
                <Typography variant="body2" sx={{ mt: 1 }}>{entries.length} {entries.length === 1 ? 'entry' : 'entries'}, {live} published</Typography>
                {entries.slice(0, 5).map((e) => <Typography key={e.id} variant="body2" color="text.secondary">· {txt(e, 'title')}</Typography>)}
              </Paper>
            );
          })}
        </Box>
      )}
    </Loaded>
  );
}
