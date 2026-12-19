/** Everything off the website with one switch, how much one visit may get, and the script with its health. */
import { canManage, Card, CodeBlock, formatDateTime, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Loading, Problem, useRun } from '../common.tsx';
import { safetyPath, saveSafety, type Health, type Safety as Values } from './api.ts';

export function Safety() {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const health = useApi<Health>(safetyPath(org.slug));
  const [edit, setEdit] = useState<Partial<Values>>({});
  const [busy, run] = useRun();
  if (!health.data) return health.error ? <Problem error={health.error} retry={health.reload} /> : <Loading />;
  const h = health.data;
  const s = { off: h.off, reason: h.reason, maxPerVisit: h.maxPerVisit, ...edit };
  const put = (more: Partial<Values>) => setEdit({ ...edit, ...more });
  const save = async () => {
    if (!(await run(() => saveSafety(org.slug, s), 'Saved. Visitors get it with the next page they open.'))) return;
    setEdit({});
    health.reload();
  };
  return (
    <Stack spacing={2}>
      {h.off && <Alert severity="warning">Nothing shows on the website. {h.reason}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 2 }}>
        <Stat label="On the website now" value={h.live} />
        <Stat label="Script last seen" value={h.seenAt ? formatDateTime(h.seenAt) : 'Never'} hint={h.seenOn ?? undefined} />
        <Stat label="Errors in 7 days" value={h.errors} hint="Problems the script met on your pages" />
      </Box>
      <Card title="Put it on your website">
        <Stack spacing={1.5}>
          <Typography variant="body2">Paste this line once into every page, before the end of the body. A tag manager works too.</Typography>
          <CodeBlock label="Website script" text={`<script async src="${window.location.origin}/api/p/${org.slug}/site.js"></script>`} />
          <Typography variant="body2">
            The script also tells what people do after they click a short link to your website. Add this line where somebody signs up or orders; the value is the money of the order.
          </Typography>
          <CodeBlock label="After an order" text="window.dashMarketing?.track('order', { value: 1200 })" />
          <Typography variant="caption" color="text.secondary">A browser that asks not to be followed gets no number of its own and leaves no journey.</Typography>
        </Stack>
      </Card>
      {manager && (
        <Card title="Safety">
          <Stack spacing={2}>
            <FormControlLabel control={<Switch checked={s.off} onChange={(e) => put({ off: e.target.checked })} />} label="Take everything off the website" />
            {s.off && <TextField label="Why" value={s.reason} onChange={(e) => put({ reason: e.target.value })} helperText="Your team sees it here" />}
            <TextField type="number" size="small" label="Pop-ups and corner cards in one visit" value={s.maxPerVisit} onChange={(e) => put({ maxPerVisit: Math.trunc(Number(e.target.value)) })} helperText="From 1 to 5" sx={{ maxWidth: 320 }} />
            <Box><Button variant="contained" disabled={busy} onClick={() => void save()}>Save safety</Button></Box>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
