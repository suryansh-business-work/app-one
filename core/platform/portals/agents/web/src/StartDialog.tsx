/** Starts a live bot for one person, then opens their chat. */
import { check, FormDialog, joinPhone, DEFAULT_DIAL, PhoneInput, sectionPath, useApi, usePortal, z, type PortalRecord } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { paths, startBot, type BusinessNumber } from './api.ts';
import { numberName, str, tags } from './common.tsx';

const schema = z.object({
  digits: z.string().trim().min(4, 'Enter the phone number.'),
  number: z.string().min(1, 'Choose the number that writes.'),
});

export function StartDialog({ bot, onClose }: Readonly<{ bot: PortalRecord; onClose: () => void }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const { data } = useApi<{ items: BusinessNumber[] }>(paths.numbers(org.slug));
  const mine = tags(bot.values.numbers);
  const [form, setForm] = useState({ digits: '', dial: DEFAULT_DIAL, number: mine[0] ?? '', name: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Start ${str(bot.values.name)} for a contact`}
      description="The bot writes first. WhatsApp allows that only when the person wrote within the last 24 hours, or when the bot opens with an approved template."
      submitLabel="Start" busyLabel="Starting…" onClose={onClose}
      onSubmit={async () => {
        const c = check(schema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const { chat } = await startBot(org.slug, bot.id, { phone: joinPhone(form.dial, form.digits), number: form.number, name: form.name.trim() });
        await navigate(`${sectionPath(org.slug, 'chats')}?chat=${encodeURIComponent(chat)}`);
      }}
    >
      <PhoneInput label="Phone" value={form.digits} dial={form.dial} onChange={(digits, dial) => setForm({ ...form, digits, dial })} error={!!errors.digits} helperText={errors.digits} required fullWidth />
      <TextField size="small" label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} helperText="Kept with the contact when they are new." />
      <TextField select size="small" label="From" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} error={!!errors.number} helperText={errors.number}>
        {mine.map((n) => <MenuItem key={n} value={n}>{numberName(n, data?.items ?? [])}</MenuItem>)}
      </TextField>
    </FormDialog>
  );
}
