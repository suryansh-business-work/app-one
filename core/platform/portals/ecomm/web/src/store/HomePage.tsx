/** The first page of the shop, the products saved for later, and the shop's own texts. */
import { formatDate, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useParams } from 'react-router-dom';
import { Greeting } from './Occasion.tsx';
import { useStore, type HomeRow, type Listing } from './api.ts';
import { useTitle } from './head.ts';
import { Cards, Nothing, Picture, Prose, Said, Shown, Title, To } from './parts.tsx';

function Row({ row }: Readonly<{ row: HomeRow }>) {
  return (
    <Box component="section">
      <Stack direction="row" sx={{ alignItems: 'baseline', gap: 2, mb: 1.5 }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="h2">{row.title}</Typography>
          {row.text && <Typography variant="body2" color="text.secondary">{row.text}</Typography>}
        </Box>
        <To to={row.more.sale ? '/deals' : `/shop?${new URLSearchParams(row.more).toString()}`}>See all<Said> of {row.title}</Said></To>
      </Stack>
      <Cards products={row.products} label={row.title} />
    </Box>
  );
}

export function HomePage() {
  const { api, facts, friend, account } = useStore();
  const state = useApi<{ rows: HomeRow[] }>(`${api}/home`);
  useTitle('');
  const top = facts.categories.filter((c) => !c.parent);
  return (
    <Stack spacing={4}>
      <Greeting />
      {facts.referralsOn && friend && !account && <Alert severity="info">A friend sent you here. <To to="/account">Sign in</To> before your first order, so that they are thanked for it.</Alert>}
      <Title text={facts.tagline}>{facts.name}</Title>
      {top.length > 0 && (
        <Box component="ul" aria-label="Categories" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
          {top.map((c) => (
            <Paper key={c.id} component="li" variant="outlined" sx={{ p: 1, textAlign: 'center', overflowWrap: 'anywhere' }}>
              <Picture id={c.image} />
              <Typography sx={{ mt: 1 }}><To to={`/shop?category=${encodeURIComponent(c.slug)}`}>{c.name}</To></Typography>
            </Paper>
          ))}
        </Box>
      )}
      <Shown state={state}>
        {({ rows }) => (rows.length > 0
          ? rows.map((r) => <Row key={r.title} row={r} />)
          : <Typography color="text.secondary">New products are on their way.</Typography>)}
      </Shown>
    </Stack>
  );
}

export function SavedPage() {
  const { api, saved, account, asking, facts } = useStore();
  const state = useApi<Listing>(saved.length > 0 ? `${api}/products?${new URLSearchParams({ slugs: saved.join(',') }).toString()}` : null);
  useTitle('Saved products', { hidden: true });
  if (!saved.length) return <Nothing title="Saved products" text={`Nothing is saved yet. Press the heart on a product to keep it here${account ? '' : ', on this device'}.`} />;
  return (
    <Stack spacing={2}>
      <Title text={account ? 'Kept in your account, on every device.' : 'Kept on this device.'}>Saved products</Title>
      {facts.accountsOn && !account && !asking && <Typography variant="body2"><To to="/account?next=/saved">Sign in</To> to have them on your other devices too.</Typography>}
      <Shown state={state}>
        {({ items }) => (
          <>
            <Cards products={items.filter((p) => saved.includes(p.slug))} label="Saved products" />
            {saved.some((slug) => !items.some((p) => p.slug === slug)) && <Typography variant="body2" color="text.secondary">Some saved products are no longer in the shop.</Typography>}
          </>
        )}
      </Shown>
    </Stack>
  );
}

type Text = { title: string; content: string | null; updatedAt: string };

function TextBody({ page }: Readonly<{ page: Text }>) {
  useTitle(page.title);
  return (
    <Stack component="article" spacing={2} sx={{ maxWidth: 760 }}>
      <Title>{page.title}</Title>
      <Prose text={page.content} />
      <Typography variant="caption" color="text.secondary">Last changed {formatDate(page.updatedAt.slice(0, 10))}</Typography>
    </Stack>
  );
}

export function TextPage() {
  const { api } = useStore();
  const state = useApi<Text>(`${api}/pages/${encodeURIComponent(useParams().slug!)}`);
  return <Shown state={state}>{(page) => <TextBody page={page} />}</Shown>;
}
