/** Error pages: what a site shows for a missing page (404), a failure (500) and maintenance (503). */
import { errorMessage, SectionHeader, StatusChip } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord, txt, type Rec } from '../api.ts';
import { Choice, Loaded, Nothing, useParam, useRecords, useSite } from '../common.tsx';
import { ERROR_PAGES } from '../schemas.ts';
import { Designer } from './Designer.tsx';

export function ErrorPages({ title }: Readonly<{ title: string }>) {
  const sites = useRecords('sites');
  const [site, setSite] = useParam('site');
  const [doc, setDoc] = useParam('doc');

  if (doc) return <Designer kind="pages" id={doc} onClose={() => setDoc(null)} />;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Each site has its own 404, 500 and 503 page. Design them like any page; publish to use them." />
      <Loaded state={sites}>
        {(data) => {
          if (!data.length) return <Nothing>Add a site first: error pages belong to a site.</Nothing>;
          const chosen = data.find((s) => s.id === site) ?? data[0]!;
          return (
            <>
              <Box sx={{ maxWidth: 360 }}>
                <Choice label="Site" value={chosen.id} onChange={(v) => setSite(v)} options={data.map((s) => [s.id, txt(s, 'name')] as const)} />
              </Box>
              <SitePages key={chosen.id} site={chosen} onOpen={setDoc} />
            </>
          );
        }}
      </Loaded>
    </Stack>
  );
}

function SitePages({ site, onOpen }: Readonly<{ site: Rec; onOpen: (id: string) => void }>) {
  const { org } = useSite();
  const pages = useRecords('pages', { site: site.id });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const create = async (code: (typeof ERROR_PAGES)[number]) => {
    setBusy(code.code);
    setProblem(null);
    try {
      const made = await createRecord(org, 'pages', {
        title: code.title, site: site.id, path: code.path, kind: 'page', status: 'draft', noindex: true, showHeader: true, showFooter: true, inNavigation: false,
      });
      onOpen(made.id);
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Loaded state={pages}>
      {(data) => (
        <Stack spacing={1.5}>
          {problem && <Alert severity="error">{problem}</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}>
            {ERROR_PAGES.map((code) => {
              const page = data.find((p) => txt(p, 'path') === code.path);
              const live = txt(page, 'status') === 'published';
              return (
                <Paper key={code.code} variant="outlined" sx={{ p: 2 }}>
                  <Stack spacing={1}>
                    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                      <Typography variant="h3">{code.code}</Typography>
                      <StatusChip label={!page ? 'Not made' : live ? 'Live' : 'Draft'} tone={live ? 'good' : page ? 'warn' : 'neutral'} />
                    </Stack>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{page ? txt(page, 'title') : code.title}</Typography>
                    <Typography variant="caption" color="text.secondary">{code.hint}</Typography>
                    {page
                      ? <Button variant="outlined" onClick={() => onOpen(page.id)}>Design {code.code} page</Button>
                      : <Button variant="contained" disabled={busy !== null} onClick={() => void create(code)}>{busy === code.code ? 'Creating…' : `Create ${code.code} page`}</Button>}
                  </Stack>
                </Paper>
              );
            })}
          </Box>
          {!data.some((p) => txt(p, 'path') === '/404' && txt(p, 'status') === 'published') && (
            <Alert severity="info">Until a 404 page is published, a missing address shows a plain “Page not found”.</Alert>
          )}
        </Stack>
      )}
    </Loaded>
  );
}
