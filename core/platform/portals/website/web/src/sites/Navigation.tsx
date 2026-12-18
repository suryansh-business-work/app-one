/** Navigation menus: a site's header and footer links, grouped, in the order visitors see them. */
import { check, errorMessage, FormDialog, SectionHeader, StatusChip } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord, deleteRecord, num, post, txt, updateRecord, type Rec } from '../api.ts';
import { Choice, Field, Loaded, Nothing, Row, strings, Toggle, useAct, useParam, useRecords, useSite } from '../common.tsx';
import { move } from './blocks.ts';
import { navSchema, type NavForm } from '../schemas.ts';
import { COLLECTIONS } from './SiteDialog.tsx';

type Area = 'header' | 'footer';

/** The links in the order they show: by their number, then by when they were added. */
export const ordered = (items: Rec[]) =>
  [...items].sort((a, b) => (num(a, 'sortOrder') ?? Number.MAX_SAFE_INTEGER) - (num(b, 'sortOrder') ?? Number.MAX_SAFE_INTEGER) || a.createdAt.localeCompare(b.createdAt));

export function Navigation({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const act = useAct();
  const sites = useRecords('sites');
  const [site, setSite] = useParam('site');
  const [area, setArea] = useState<Area>('header');
  const filters: Record<string, string> = { area, ...(site ? { site } : {}) };
  const state = useRecords('nav-items', filters);
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const reorder = async (items: Rec[], from: number, by: -1 | 1) => {
    const next = move(items, from, by);
    setProblem(null);
    try {
      await post(org, 'navigation/reorder', { ids: next.map((i) => i.id) });
      state.reload();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const remove = async (item: Rec) => {
    const label = txt(item, 'label');
    const ask = { title: `Remove ${label}?`, message: 'Visitors no longer see this link. The page it opens stays.', confirmLabel: 'Remove', destructive: true };
    if (await act(() => deleteRecord(org, 'nav-items', item), { ask, done: `${label} is removed` })) state.reload();
  };

  const siteOptions = (sites.data ?? []).map((s) => [s.id, txt(s, 'name')] as const);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The links in the site's header and footer." actions={<Button variant="contained" onClick={() => setEditing('new')}>Add link</Button>} />
      <Row>
        <Choice label="Site" value={site ?? ''} onChange={(v) => setSite(v || null)} options={siteOptions} allowEmpty="Every site" />
        <div />
      </Row>
      <Tabs value={area} onChange={(_, v: Area) => setArea(v)} aria-label="Menus">
        <Tab value="header" label="Header" />
        <Tab value="footer" label="Footer" />
      </Tabs>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Loaded state={state}>
        {(data) => {
          const items = ordered(data);
          if (!items.length) return <Nothing>No {area} links yet.</Nothing>;
          return (
            <Paper variant="outlined">
              {items.map((item, i) => (
                <Stack key={item.id} direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, px: 2, py: 1, borderTop: i ? 1 : 0, borderColor: 'divider' }}>
                  <Stack sx={{ flex: '1 1 160px', minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{txt(item, 'label')}{txt(item, 'group') ? <Typography component="span" variant="caption" color="text.secondary"> · {txt(item, 'group')}</Typography> : null}</Typography>
                    <Typography variant="caption" color="text.secondary" noWrap>{txt(item, 'url')}</Typography>
                  </Stack>
                  {item.values.active === false && <StatusChip label="Hidden" />}
                  {item.values.newTab === true && <StatusChip label="New tab" tone="info" />}
                  <IconButton size="small" aria-label={`Move ${txt(item, 'label')} up`} disabled={i === 0} onClick={() => void reorder(items, i, -1)}>↑</IconButton>
                  <IconButton size="small" aria-label={`Move ${txt(item, 'label')} down`} disabled={i === items.length - 1} onClick={() => void reorder(items, i, 1)}>↓</IconButton>
                  <Button size="small" aria-label={`Edit ${txt(item, 'label')}`} onClick={() => setEditing(item)}>Edit</Button>
                  <Button size="small" color="error" aria-label={`Remove ${txt(item, 'label')}`} onClick={() => void remove(item)}>Remove</Button>
                </Stack>
              ))}
            </Paper>
          );
        }}
      </Loaded>
      {editing && (
        <NavDialog item={editing === 'new' ? null : editing} site={site} sites={sites.data ?? []} area={area} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); state.reload(); }} />
      )}
    </Stack>
  );
}

/** The addresses a link can go to without typing one: the site's pages and the lists of its collections. */
function useTargets(sites: readonly Rec[], site: string | null): ReadonlyArray<readonly [string, string]> {
  const pages = useRecords('pages', site ? { site } : {}).data ?? [];
  const lists = sites.filter((s) => !site || s.id === site).flatMap((s) => COLLECTIONS
    .filter(([c]) => strings(s.values.collections).includes(c))
    .map(([c, label, key]) => [txt(s, key) || `/${c}`, label] as const));
  return [...new Map([...pages.map((p) => [txt(p, 'path'), txt(p, 'title')] as const), ...lists])].sort(([a], [b]) => a.localeCompare(b));
}

function NavDialog({ item, site, sites, area, onClose, onSaved }: Readonly<{ item: Rec | null; site: string | null; sites: readonly Rec[]; area: Area; onClose: () => void; onSaved: () => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState<NavForm>(() => ({
    label: txt(item, 'label'), url: txt(item, 'url'), area: txt(item, 'area') || area, group: txt(item, 'group'), sortOrder: txt(item, 'sortOrder'),
    newTab: item?.values.newTab === true, active: item ? item.values.active !== false : true,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const targets = useTargets(sites, txt(item, 'site') || site);
  const set = <K extends keyof NavForm>(key: K) => (value: NavForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <FormDialog title={item ? 'Edit link' : 'Add link'} onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(navSchema, form);
        setErrors(checked.errors);
        if (!checked.ok) return { fields: checked.errors };
        if (item) await updateRecord(org, 'nav-items', item, checked.value);
        else await createRecord(org, 'nav-items', { ...checked.value, ...(site ? { site } : {}) });
        onSaved();
      }}>
      <Field label="Label" value={form.label} onChange={set('label')} error={errors.label} required />
      {targets.length > 0 && (
        <Choice label="Page" value={targets.some(([path]) => path === form.url) ? form.url : ''} allowEmpty="Another address" options={targets.map(([path, title]) => [path, `${title} (${path})`] as const)}
          onChange={(path) => setForm((f) => ({ ...f, url: path, label: f.label || new Map([['', ''], ...targets]).get(path)! }))} />
      )}
      <Field label="Link" value={form.url} onChange={set('url')} error={errors.url} help="/about, https://…, mailto: or tel:" required />
      <Row>
        <Choice label="Where" value={form.area} onChange={set('area')} options={[['header', 'Header'], ['footer', 'Footer']]} error={errors.area} />
        <Field label="Group" value={form.group} onChange={set('group')} error={errors.group} help="Footer column or menu heading" />
      </Row>
      <Field label="Order" type="number" value={form.sortOrder} onChange={set('sortOrder')} error={errors.sortOrder} />
      <Stack direction="row" spacing={2}>
        <Toggle label="Open in a new tab" checked={form.newTab} onChange={set('newTab')} />
        <Toggle label="Shown" checked={form.active} onChange={set('active')} />
      </Stack>
    </FormDialog>
  );
}
