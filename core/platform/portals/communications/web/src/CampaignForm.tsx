/**
 * Writing a campaign: its name, the message (the same fields as New message), the people with their own values
 * (pasted, or read from a CSV), when it starts and whether it comes again. Saving keeps a draft; nothing is sent.
 */
import { ApiError, Card, errorMessage, notify, SectionHeader, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { saveCampaign, type CampaignDetail, type ListAnswer } from './campaignApi.ts';
import { count, Loading, Problem } from './common.tsx';
import { people } from './Compose.tsx';
import { bodyOf, draftOf, emptyDraft, MessageFields, useSources } from './MessageFields.tsx';

const REPEATS: Array<[number, string]> = [[0, 'Once'], [1, 'Every day'], [7, 'Every week'], [14, 'Every two weeks'], [30, 'Every 30 days'], [90, 'Every 90 days']];
const HINT = 'Write {{city}} to fill in the column “city” of your list.';

/** An instant as the date and time field shows it, in this browser's zone. */
function localInput(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** What was read from the list, in one line; '' when nothing was pasted. */
export function listLine(list: ListAnswer): string {
  if (!list.read) return '';
  const parts = [`${people(list.read)} read`];
  if (list.duplicates) parts.push(`${count(list.duplicates)} there already`);
  if (list.wrongCount) parts.push(`${count(list.wrongCount)} cannot be used: ${list.wrong.slice(0, 5).join(', ')}`);
  return parts.join(' · ');
}

export function CampaignForm({ campaign, onSaved, onCancel }: Readonly<{ campaign?: CampaignDetail; onSaved: (c: CampaignDetail) => void; onCancel: () => void }>) {
  const { org } = usePortal();
  const was = campaign?.values;
  const [draft, setDraft] = useState(() => (campaign ? draftOf(campaign.message) : emptyDraft({ category: 'marketing' })));
  const [name, setName] = useState(was?.name ?? '');
  const [list, setList] = useState('');
  const [mode, setMode] = useState<'replace' | 'add'>('replace');
  const [sendAt, setSendAt] = useState(was?.sendAt ? localInput(was.sendAt) : '');
  const [repeat, setRepeat] = useState(was?.repeatDays ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sources = useSources(org.slug, draft);
  const email = draft.channel === 'email';
  const there = campaign?.people.total ?? 0;
  const repeats = REPEATS.some(([d]) => d === repeat) ? REPEATS : [...REPEATS, [repeat, `Every ${repeat} days`] as [number, string]];

  const save = async () => {
    setBusy(true);
    setProblem(null);
    setErrors({});
    try {
      const { to: _to, sendAt: _at, ...message } = bodyOf(draft, sources);
      const saved = await saveCampaign(
        org.slug,
        { name, message: { ...message, to: '' }, people: list, addPeople: mode === 'add', sendAt: sendAt && new Date(sendAt).toISOString(), repeatDays: repeat },
        campaign && { id: campaign.id, version: campaign.version },
      );
      const line = listLine(saved.list!);
      notify(line ? `Saved. ${line}` : 'Saved.', saved.list!.wrongCount ? 'warning' : 'success');
      onSaved(saved);
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setProblem(errorMessage(e));
      setBusy(false);
    }
  };

  if (sources.error) return <Problem error={sources.error} retry={sources.retry} />;
  if (!sources.ready) return <Loading />;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={campaign ? `Change ${was!.name}` : 'New campaign'} description="Saving keeps it as a draft. You see who gets it, and what it looks like, before you start it."
        actions={<Button onClick={onCancel}>Back</Button>}
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2, alignItems: 'start' }}>
        <Card title="Message">
          <Stack spacing={2}>
            <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} error={!!errors.name} helperText={errors.name ?? 'Only your team sees it.'} />
            <MessageFields draft={draft} onChange={setDraft} sources={sources} errors={errors} onPick={() => setErrors({})} hint={HINT} />
          </Stack>
        </Card>
        <Stack spacing={2}>
          <Card title="People">
            <Stack spacing={2}>
              {there > 0 && (
                <TextField select size="small" label="The list below" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} helperText={`${people(there)} on the list now. Leave the field empty to keep them.`}>
                  <MenuItem value="replace">Takes their place</MenuItem>
                  <MenuItem value="add">Is added to them</MenuItem>
                </TextField>
              )}
              <TextField
                size="small" label="List" multiline minRows={6} maxRows={14} value={list} onChange={(e) => setList(e.target.value)} error={!!errors.people}
                placeholder={email ? 'email,name,city\nasha@example.com,Asha,Pune' : 'phone,name,city\n+919876543210,Asha,Pune'}
                helperText={errors.people ?? `${email ? 'Addresses' : 'Numbers with their country code'}, one per line, or a sheet with the column names in its first line. At most 10,000 people.`}
              />
              <Button component="label" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
                Read a CSV file
                <input
                  type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden aria-label="Read a CSV file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void file?.text().then(setList);
                  }}
                />
              </Button>
            </Stack>
          </Card>
          <Card title="When">
            <Stack spacing={2}>
              <TextField
                size="small" type="datetime-local" label="Starts at (optional)" value={sendAt} onChange={(e) => setSendAt(e.target.value)} error={!!errors.sendAt}
                helperText={errors.sendAt ?? 'Leave it empty to send as soon as you start it.'} slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField select size="small" label="Again" value={String(repeat)} onChange={(e) => setRepeat(Number(e.target.value))} error={!!errors.repeatDays} helperText={errors.repeatDays ?? 'The same people get it every time, until you cancel it.'}>
                {repeats.map(([d, label]) => <MenuItem key={d} value={String(d)}>{label}</MenuItem>)}
              </TextField>
            </Stack>
          </Card>
          {problem && <Alert severity="error">{problem}</Alert>}
          <Button variant="contained" onClick={() => void save()} disabled={busy} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Saving…' : 'Save'}</Button>
        </Stack>
      </Box>
    </Stack>
  );
}
