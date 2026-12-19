/**
 * Sending rules, one card per channel: stop everything for a while, the most messages a day and per person a week, a
 * monthly target, and what each kind of message costs when the provider does not say. Admins change them; everyone
 * sees them.
 */
import {
  canManage, Card, Form, formatDateTime, FormSubmit, FormSwitch, FormText, notifySuccess, orgCurrency, rules, SectionHeader, useApi, useConfirm, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { count, Loading, Problem } from './common.tsx';
import { rulesPath, saveRules, type ChannelRules, type Rules } from './deskApi.ts';

type NumberKey = 'dailyCap' | 'personWeeklyCap' | 'monthlyTarget' | 'rateMarketing' | 'rateUtility' | 'rateAuthentication' | 'rateService';
const LIMITS: Array<[NumberKey, string, string]> = [
  ['dailyCap', 'Most messages a day', 'In any 24 hours. More wait on hold until there is room; sign-in codes always go out.'],
  ['personWeeklyCap', 'Most messages per person a week', 'Counts only what a person may switch off. More are skipped, with the reason in the log.'],
  ['monthlyTarget', 'Monthly target', 'Shown as progress on the dashboard.'],
];
const RATES: Array<[NumberKey, string]> = [['rateMarketing', 'Marketing'], ['rateUtility', 'Utility'], ['rateAuthentication', 'Sign-in codes'], ['rateService', 'Service']];

type Draft = { paused: boolean; pauseReason: string } & Record<NumberKey, string>;
const KEYS = [...LIMITS.map(([k]) => k), ...RATES.map(([k]) => k)];
const draftOf = (r: Rules): Draft => ({
  paused: r.paused === true,
  pauseReason: r.pauseReason ?? '',
  ...(Object.fromEntries(KEYS.map((k) => [k, r[k] ? String(r[k]) : ''])) as Record<NumberKey, string>),
});

const limit = y.string().trim().default('').matches(/^\d*$/, 'Enter a whole number, or leave it empty for no limit');
const price = y.string().trim().default('').matches(/^(\d+(\.\d{1,4})?)?$/, 'Enter an amount of 0 or more, with at most 4 decimals');
const schema = y.object({
  paused: y.boolean().defined(),
  pauseReason: rules.text(200).when('paused', { is: true, then: (s) => s.min(3, 'Say why sending stops, so others know') }),
  dailyCap: limit, personWeeklyCap: limit, monthlyTarget: limit, rateMarketing: price, rateUtility: price, rateAuthentication: price, rateService: price,
});

/** The saved form of a draft: an empty limit is 0 (none), and a price nobody ever set stays unset. */
export function rulesOf(d: Draft, was: Rules): Rules {
  const out: Rules = { paused: d.paused, pauseReason: d.paused ? d.pauseReason : '' };
  for (const [k] of LIMITS) out[k] = Number(d[k]);
  for (const [k] of RATES) if (d[k] || typeof was[k] === 'number') out[k] = Number(d[k]);
  return out;
}

function ChannelCard({ org, item, editable, onSaved }: Readonly<{ org: string; item: ChannelRules; editable: boolean; onSaved: (items: ChannelRules[]) => void }>) {
  const confirm = useConfirm();
  const form = useSchemaForm(schema, {
    defaultValues: draftOf(item.rules),
    onSubmit: async (draft) => {
      if (draft.paused && !item.rules.paused) {
        const sure = await confirm({ title: `Stop sending ${item.name}?`, message: 'New messages wait on hold until you start again. Sign-in codes are skipped, because a late code is no use.', destructive: true, confirmLabel: 'Stop sending' });
        if (!sure) return;
      }
      const a = await saveRules(org, item.channel, item.version, rulesOf(draft, item.rules));
      notifySuccess(a.released ? `Saved. ${count(a.released)} waiting messages go out now.` : 'Saved.');
      onSaved(a.items);
    },
  });
  const field = (k: NumberKey, label: string, hint?: string) => <FormText key={k} size="small" name={k} label={label} hint={hint} disabled={!editable} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />;
  return (
    <Card title={item.name}>
      <Form form={form} label={item.name} spacing={1.5}>
        <Typography variant="body2" color="text.secondary">
          {count(item.sentToday)} sent in 24 hours{item.held > 0 && ` · ${count(item.held)} on hold`}
          {item.updatedAt && ` · Changed ${formatDateTime(item.updatedAt)}${item.updatedBy ? ` by ${item.updatedBy}` : ''}`}
        </Typography>
        {item.rules.paused && <Alert severity="warning">Sending is stopped: {item.rules.pauseReason}</Alert>}
        <FormSwitch name="paused" label={`Stop sending ${item.name}`} disabled={!editable} />
        {form.watch('paused') && <FormText size="small" name="pauseReason" label="Why it is stopped" disabled={!editable} />}
        {LIMITS.map(([k, l, h]) => field(k, l, h))}
        <Typography variant="caption" color="text.secondary">Cost of one message in {orgCurrency()}, used when the provider does not tell the price.</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>{RATES.map(([k, l]) => field(k, l))}</Box>
        {editable && <FormSubmit color="primary" disabled={!form.changed} sx={{ alignSelf: 'flex-start' }} />}
      </Form>
    </Card>
  );
}

export function SendingRules({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const { data, error, reload } = useApi<{ items: ChannelRules[] }>(rulesPath(org.slug));
  const [saved, setSaved] = useState<ChannelRules[] | null>(null);
  const items = saved ?? data?.items;
  const editable = canManage(session, org);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Stop a channel, limit how much goes out, set a target and what a message costs. Every message follows these rules, whoever sends it." />
      {!editable && <Alert severity="info">Only admins of the organization can change these.</Alert>}
      {error && <Problem error={error} retry={reload} />}
      {!items && !error && <Loading />}
      {items && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'repeat(3, 1fr)' }, gap: 2, alignItems: 'start' }}>
          {items.map((i) => <ChannelCard key={`${i.channel}/${i.version}`} org={org.slug} item={i} editable={editable} onSaved={setSaved} />)}
        </Box>
      )}
    </Stack>
  );
}
