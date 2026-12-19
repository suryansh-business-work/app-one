/** Forms of the competitors: who they are, and what their public pages show on a day. */
import { FormDialog, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { NETWORKS, today } from '../common.tsx';
import { saveCompetitor, saveFigures, type Account, type Competitor, type Detail, type FiguresInput } from './api.ts';

const EMPTY = { name: '', status: 'active', category: '', website: '', place: '', note: '' };
const networks = Object.entries(NETWORKS).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>);

export function CompetitorDialog({ competitor, own, onClose, onDone }: Readonly<{ competitor: Competitor | null; own: boolean; onClose: () => void; onDone: (c: Competitor) => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState<typeof EMPTY>(competitor ?? EMPTY);
  const [accounts, setAccounts] = useState<Account[]>(competitor?.accounts ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (k: keyof typeof EMPTY, label: string, hint?: string) => (
    <TextField label={label} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} error={Boolean(errors[k])} helperText={errors[k] ?? hint} multiline={k === 'note'} fullWidth />
  );
  const setAccount = (i: number, more: Partial<Account>) => setAccounts(accounts.map((a, n) => (n === i ? { ...a, ...more } : a)));
  const title = own ? 'Your own business' : 'Add a competitor';
  return (
    <FormDialog
      title={competitor ? `Edit ${competitor.name}` : title}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const { name, status, category, website, place, note } = form;
        onDone(await saveCompetitor(org.slug, competitor?.id ?? null, { name, status, category, website, place, note, own, accounts, rev: competitor?.rev }));
      }}
    >
      {field('name', 'Name')}
      {field('website', 'Website', 'The web search counts its pages')}
      {field('place', 'City or area', 'Helps the places search find the right one')}
      {field('category', 'Category')}
      {competitor && (
        <TextField select label="Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} helperText="Paused ones do not refresh by themselves; archived ones are not compared.">
          <MenuItem value="active">Active</MenuItem>
          <MenuItem value="paused">Paused</MenuItem>
          <MenuItem value="archived">Archived</MenuItem>
        </TextField>
      )}
      <Typography variant="subtitle2">Social accounts</Typography>
      {accounts.map((a, i) => (
        <Stack key={`account-${String(i)}`} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField select label={`Network ${i + 1}`} value={a.network} onChange={(e) => setAccount(i, { network: e.target.value })} sx={{ minWidth: 140 }}>{networks}</TextField>
          <TextField label={`Account ${i + 1}`} value={a.handle} onChange={(e) => setAccount(i, { handle: e.target.value })} fullWidth />
          <Button color="error" onClick={() => setAccounts(accounts.filter((_, n) => n !== i))} aria-label={`Remove account ${i + 1}`}>Remove</Button>
        </Stack>
      ))}
      {errors.accounts && <Typography variant="body2" color="error">{errors.accounts}</Typography>}
      <Button color="inherit" variant="outlined" disabled={accounts.length >= 12} onClick={() => setAccounts([...accounts, { network: 'instagram', handle: '' }])}>Add an account</Button>
      {field('note', 'Note')}
    </FormDialog>
  );
}

type Asked = Array<[Exclude<keyof FiguresInput, 'network' | 'day'>, string, string]>;
const SOCIAL: Asked = [
  ['followers', 'Followers', 'As the page shows them'],
  ['engagement', 'Engagement (%)', 'Likes, comments and shares of a usual post, as a part of the followers'],
  ['postsPerWeek', 'Posts a week', ' '],
];
const PLACE: Asked = [['rating', 'Rating', 'From 0 to 5'], ['reviews', 'Number of ratings', ' ']];

export function FiguresDialog({ competitor, onClose, onDone }: Readonly<{ competitor: Competitor; onClose: () => void; onDone: (d: Detail) => void }>) {
  const { org } = usePortal();
  const [network, setNetwork] = useState(competitor.accounts[0]?.network ?? 'instagram');
  const [day, setDay] = useState(today());
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const shown = network === 'google' ? PLACE : SOCIAL;
  return (
    <FormDialog
      title={`Figures of ${competitor.name}`}
      description="Write down what its public page shows. Leave a field empty when you do not know it."
      submitLabel="Save figures"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const given = shown.filter(([k]) => values[k]).map(([k]) => [k, Number(values[k])]);
        onDone(await saveFigures(org.slug, competitor.id, { network, day, ...Object.fromEntries(given) }));
      }}
    >
      <TextField select label="Where" value={network} onChange={(e) => setNetwork(e.target.value)} error={Boolean(errors.network)} helperText={errors.network}>
        {networks}
        <MenuItem value="google">Google ratings</MenuItem>
      </TextField>
      <TextField type="date" label="Day" value={day} onChange={(e) => setDay(e.target.value)} error={Boolean(errors.day)} helperText={errors.day} slotProps={{ inputLabel: { shrink: true } }} />
      {shown.map(([k, label, hint]) => (
        <TextField key={k} type="number" label={label} value={values[k] ?? ''} onChange={(e) => setValues({ ...values, [k]: e.target.value })} error={Boolean(errors[k])} helperText={errors[k] ?? hint} />
      ))}
    </FormDialog>
  );
}
