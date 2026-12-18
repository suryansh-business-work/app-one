/**
 * The content sections: blog, newsroom, solutions, products and the entries of a site's collections. Each is a list to search,
 * filter, export and publish from, and a writing screen for one item (`?item=<id>`, `?item=new`).
 */
import { ModuleDataTable, recordApi, SectionHeader, useApi, usePortal, type BulkAction, type ColumnFilter, type TableSelection } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import { deleteRecord, txt, updateRecord, type Rec } from '../api.ts';
import { Choice, Loaded, useParam, useRecords, useSite } from '../common.tsx';
import { ItemEditor } from './ItemEditor.tsx';

type Props = Readonly<{ title: string }>;
type Kind = Readonly<{ module: string; about: string; must?: readonly string[]; bySite?: boolean }>;

const BLOG: Kind = { module: 'posts', about: 'Posts for your blog. Write one now and let it go live by itself later.' };
const NEWSROOM: Kind = { module: 'press-releases', about: 'Press releases, announcements and what others wrote about you.' };
const SOLUTIONS: Kind = { module: 'solutions', about: 'What you offer, and for whom.' };
const PRODUCTS: Kind = { module: 'products', about: 'What you sell. Each product has its own page on the sites that show products.' };
const ENTRIES: Kind = { module: 'entries', about: 'The items of a site’s collections: each one belongs to a site and one of its collections.', must: ['site'], bySite: true };

export const Blog = ({ title }: Props) => <ContentSection title={title} kind={BLOG} />;
export const Newsroom = ({ title }: Props) => <ContentSection title={title} kind={NEWSROOM} />;
export const Solutions = ({ title }: Props) => <ContentSection title={title} kind={SOLUTIONS} />;
export const Products = ({ title }: Props) => <ContentSection title={title} kind={PRODUCTS} />;
export const Entries = ({ title }: Props) => <ContentSection title={title} kind={ENTRIES} />;

function ContentSection({ title, kind }: Props & Readonly<{ kind: Kind }>) {
  const { definition } = usePortal();
  const { org } = useSite();
  const module = definition.modules.find((m) => m.id === kind.module)!;
  const [item, setItem] = useParam('item');
  const state = useApi<Rec>(item && item !== 'new' ? recordApi(org, module.id, item) : null);
  const [site, setSite] = useState('');
  const refetch = useRef<(() => void) | null>(null);
  const close = () => setItem(null);

  if (item === 'new') return <ItemEditor key="new" module={module} item={null} must={kind.must} onClose={close} onCreated={(rec) => setItem(rec.id)} onReload={close} />;
  if (item) {
    return (
      <Loaded state={state.data?.id === item || state.error ? state : { ...state, data: null }}>
        {(rec) => <ItemEditor key={`${rec.id}:${rec.version}`} module={module} item={rec} must={kind.must} onClose={close} onCreated={close} onReload={state.reload} />}
      </Loaded>
    );
  }

  const each = (work: (rec: Rec) => Promise<unknown>) => async (selection: TableSelection<Rec>) => {
    for (const rec of (selection as Extract<TableSelection<Rec>, { kind: 'rows' }>).rows) await work(rec);
    refetch.current!();
  };
  const bulkActions: BulkAction<Rec>[] = [
    { id: 'publish', label: 'Publish', scopes: ['rows'], run: each((rec) => updateRecord(org, module.id, rec, { status: 'published' })) },
    { id: 'draft', label: 'Back to draft', scopes: ['rows'], run: each((rec) => updateRecord(org, module.id, rec, { status: 'draft' })) },
    { id: 'delete', label: 'Delete', scopes: ['rows'], destructive: true, confirm: (n) => `Delete ${n} ${n === 1 ? module.singular.toLowerCase() : 'items'}? The website stops showing them.`, run: each((rec) => deleteRecord(org, module.id, rec)) },
  ];
  const externalFilters: ColumnFilter[] = site ? [{ field: 'site', op: 'eq', value: site }] : [];
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={kind.about} actions={<Button variant="contained" onClick={() => setItem('new')}>New {module.singular.toLowerCase()}</Button>} />
      {kind.bySite && <SiteFilter value={site} onChange={setSite} />}
      <ModuleDataTable module={module} tableId={`website-${module.id}`} refetchRef={refetch} onRowClick={(rec) => setItem(rec.id)} bulkActions={bulkActions} externalFilters={externalFilters}
        emptyText={`Nothing here yet, or nothing matches. Add one with “New ${module.singular.toLowerCase()}”.`} />
    </Stack>
  );
}

function SiteFilter({ value, onChange }: Readonly<{ value: string; onChange: (id: string) => void }>) {
  const sites = useRecords('sites');
  return <Box sx={{ maxWidth: 360 }}><Choice label="Site" value={value} onChange={onChange} options={(sites.data ?? []).map((s) => [s.id, txt(s, 'name')] as const)} allowEmpty="Every site" /></Box>;
}
