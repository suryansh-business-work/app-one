/**
 * A site's collections: where each one lives, what is in it, and its two pages (the list and one item). A collection
 * has standard pages from the start; designing one begins with the same parts.
 */
import { sectionPath } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Link } from 'react-router-dom';
import { createRecord, deleteRecord, documentPath, put, txt, type Rec } from '../api.ts';
import { Loaded, many, Nothing, RowMenu, strings, useAct, useRecords, useSite } from '../common.tsx';
import { templateBlocks, toHtml } from './blocks.ts';
import { COLLECTIONS } from './SiteDialog.tsx';

/** The section where a collection's items are written; the others are entries. */
const HOMES: Record<string, string> = { careers: 'careers', newsletter: 'newsletter', products: 'products' };
const TEMPLATES = [['collection-list', 'List page', 'list'], ['collection-detail', 'Item page', 'item']] as const;

export function CollectionsTab({ site, onOpen }: Readonly<{ site: Rec; onOpen: (id: string) => void }>) {
  const { org } = useSite();
  const act = useAct();
  const entries = useRecords('entries', { site: site.id });
  const pages = useRecords('pages', { site: site.id });
  const enabled = strings(site.values.collections);

  const design = (collection: string, name: string, [kind, , word]: (typeof TEMPLATES)[number]) => act(async () => {
    const page = await createRecord(org, 'pages', {
      title: `${name}, ${word} page`, path: `/template-${collection}-${word}`, site: site.id, kind, collection, status: 'draft', showHeader: true, showFooter: true,
    });
    const blocks = templateBlocks(kind, collection);
    await put(org, `${documentPath('pages', page.id)}/draft`, { blocks: JSON.stringify(blocks), html: toHtml(blocks), css: '', baseUpdatedAt: null });
    onOpen(page.id);
  }, { done: 'Start from the standard page. Visitors see yours once you publish it.' });
  const drop = (page: Rec) => act(() => deleteRecord(org, 'pages', page), {
    done: 'The standard page is back',
    ask: { title: 'Use the standard page again?', message: 'Your design of this page and its versions are deleted.', confirmLabel: 'Use the standard page', destructive: true },
  }).then((ok) => { if (ok) pages.reload(); });

  if (!enabled.length) return <Nothing>This site has no collections. Turn them on in the site's settings.</Nothing>;
  return (
    <Loaded state={pages}>
      {(all) => (
        <Loaded state={entries}>
          {(data) => (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '1fr 1fr' }, gap: 1.5 }}>
              {COLLECTIONS.filter(([c]) => enabled.includes(c)).map(([c, label, key]) => {
                const own = data.filter((e) => txt(e, 'collection') === c);
                const live = own.filter((e) => txt(e, 'status') === 'published').length;
                return (
                  <Paper key={c} variant="outlined" component="section" aria-label={label} sx={{ p: 2 }}>
                    <Typography variant="h3" component="h2">{label}</Typography>
                    <Typography variant="caption" color="text.secondary">At {txt(site, key) || `/${c}`}</Typography>
                    <Typography variant="body2" sx={{ mt: 1 }}>{many(own.length, 'entry', 'entries')}, {live} published</Typography>
                    {own.slice(0, 5).map((e) => <Typography key={e.id} variant="body2" color="text.secondary">· {txt(e, 'title')}</Typography>)}
                    <Stack spacing={0.5} sx={{ my: 1 }}>
                      {TEMPLATES.map((template) => {
                        const [kind, name] = template;
                        const page = all.find((p) => txt(p, 'kind') === kind && txt(p, 'collection') === c);
                        return (
                          <Stack key={kind} direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                            <Typography variant="body2" sx={{ flexGrow: 1 }}>{name}: {!page ? 'standard' : txt(page, 'status') === 'published' ? 'your design' : 'standard, your design is a draft'}</Typography>
                            <Button size="small" aria-label={`Design the ${name.toLowerCase()} of ${label}`} onClick={() => (page ? onOpen(page.id) : void design(c, label, template))}>Design</Button>
                            {page && <RowMenu name={`${label}, ${name.toLowerCase()}`} actions={[{ label: 'Use the standard page', danger: true, onClick: () => void drop(page) }]} />}
                          </Stack>
                        );
                      })}
                    </Stack>
                    <Button component={Link} to={sectionPath(org, HOMES[c] ?? 'entries')}>Manage {label.toLowerCase()}</Button>
                  </Paper>
                );
              })}
            </Box>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
