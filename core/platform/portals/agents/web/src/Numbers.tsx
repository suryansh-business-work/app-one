/** The connected WhatsApp numbers: the bots that answer on each, its default bot and its chats. */
import {
  Empty, FormDialog, FormField, FormSelect, Loading, notifySuccess, Problem, rules, SectionHeader, sectionPath, StatusChip, useApi, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { linkNumber, paths, type Bot, type BusinessNumber } from './api.ts';
import { BotSwitch } from './BotSwitch.tsx';
import { BotChip, count, numberName, str, useIsAdmin } from './common.tsx';

const LINK = y.object({ bots: y.array(y.string().defined()).defined(), defaultBot: rules.textOrNull() });

function LinkDialog({ number, all, onDone, onClose }: Readonly<{ number: BusinessNumber; all: BusinessNumber[]; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const bots = useApi<{ items: Bot[] }>(paths.bots(org.slug));
  const form = useSchemaForm(LINK, {
    defaultValues: { bots: number.bots.map((b) => b.id), defaultBot: str(number.values.defaultBot) },
    onSubmit: async (values) => {
      await linkNumber(org.slug, number.id, values);
      notifySuccess('The number is saved.');
      onDone();
    },
  });
  const items = bots.data?.items ?? [];
  const nameOf = (id: string) => str(items.find((b) => b.id === id)?.values.name ?? number.bots.find((b) => b.id === id)?.name);
  return (
    <FormDialog
      title={`Bots on ${numberName(str(number.values.number), all)}`} onClose={onClose} form={form}
      description="A message goes to the live bot whose trigger words fit it best, then to the default bot, then to a bot without trigger words."
    >
      <FormField<string[]> name="bots">
        {({ value, onChange, onBlur, inputRef, error }) => (
          <Autocomplete
            multiple disableCloseOnSelect options={items.map((b) => b.id)} value={value} getOptionLabel={nameOf} noOptionsText="No bots yet." onBlur={onBlur}
            onChange={(_, next) => { onChange(next); if (!next.includes(form.getValues('defaultBot'))) form.setValue('defaultBot', ''); }}
            renderInput={(params) => <TextField {...params} inputRef={inputRef} label="Bots" error={!!error} helperText={error} />}
          />
        )}
      </FormField>
      <FormSelect name="defaultBot" label="Default bot" hint="Answers what no other bot takes.">
        <MenuItem value="">None</MenuItem>
        {form.watch('bots').map((id) => <MenuItem key={id} value={id}>{nameOf(id)}</MenuItem>)}
      </FormSelect>
    </FormDialog>
  );
}

export function Numbers({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const { data, error, reload } = useApi<{ items: BusinessNumber[] }>(paths.numbers(org.slug));
  const [open, setOpen] = useState<BusinessNumber | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The WhatsApp numbers connected in Integrations and the bots that answer on them." />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : data.items.length === 0 ? (
        <Empty>No WhatsApp number yet. Connect one in the Integrations portal; it shows here by itself.</Empty>
      ) : data.items.map((n) => {
        const number = str(n.values.number);
        return (
          <Paper key={n.id} variant="outlined" component="section" aria-label={numberName(number, data.items)} sx={{ p: 1.5 }}>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="h2" component="h2">{numberName(number, data.items)}</Typography>
              <StatusChip label={n.values.active ? 'Connected' : 'Not connected'} tone={n.values.active ? 'good' : 'bad'} />
              <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>{str(n.values.provider)}</Typography>
              <Link component={RouterLink} to={`${sectionPath(org.slug, 'chats')}?number=${encodeURIComponent(number)}`} variant="body2">{`${count(n.chats)} chats`}</Link>
              {admin && <Button size="small" variant="outlined" color="inherit" onClick={() => setOpen(n)}>Choose bots</Button>}
            </Stack>
            {n.bots.length === 0 ? <Empty>No bot answers here: people answer every message.</Empty> : (
              <Stack component="ul" spacing={0.75} sx={{ listStyle: 'none', p: 0, m: 0, mt: 1 }}>
                {n.bots.map((b) => (
                  <Stack key={b.id} component="li" direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Link component={RouterLink} to={`${sectionPath(org.slug, 'bots')}?bot=${encodeURIComponent(b.id)}`} variant="body2">{b.name}</Link>
                    <BotChip status={b.status} />
                    {b.testMode && <StatusChip label="Test" tone="info" />}
                    {n.values.defaultBot === b.id && <StatusChip label="Default" />}
                    <Typography variant="caption" color="text.secondary">{b.keywords.length ? `Words: ${b.keywords.join(', ')}` : 'No trigger words'}</Typography>
                    {admin && <BotSwitch bot={b} onDone={reload} />}
                  </Stack>
                ))}
              </Stack>
            )}
          </Paper>
        );
      })}
      {open && data && <LinkDialog number={open} all={data.items} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </Stack>
  );
}
