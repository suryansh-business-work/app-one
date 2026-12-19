/** Everything off the website with one switch, how much one visit may get, and the script with its health. */
import { canManage, Card, CodeBlock, Form, formatDateTime, FormNumber, FormSubmit, FormSwitch, FormText, notifySuccess, Stat, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Loading, Problem } from '../common.tsx';
import { safetySchema } from '../schemas.ts';
import { safetyPath, saveSafety, type Health } from './api.ts';

export function Safety() {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const health = useApi<Health>(safetyPath(org.slug));
  if (!health.data) return health.error ? <Problem error={health.error} retry={health.reload} /> : <Loading />;
  const h = health.data;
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
      {manager && <Switches health={h} onSaved={health.reload} />}
    </Stack>
  );
}

function Switches({ health: h, onSaved }: Readonly<{ health: Health; onSaved: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(safetySchema, {
    defaultValues: { off: h.off, reason: h.reason, maxPerVisit: String(h.maxPerVisit) },
    onSubmit: async (v) => {
      await saveSafety(org.slug, v);
      notifySuccess('Saved. Visitors get it with the next page they open.');
      onSaved();
    },
  });
  return (
    <Card title="Safety">
      <Form form={form} label="Safety">
        <FormSwitch name="off" label="Take everything off the website" />
        {form.watch('off') && <FormText name="reason" label="Why" hint="Your team sees it here" />}
        <FormNumber name="maxPerVisit" label="Pop-ups and corner cards in one visit" hint="From 1 to 5" sx={{ maxWidth: 320 }} />
        <div><FormSubmit>Save safety</FormSubmit></div>
      </Form>
    </Card>
  );
}
