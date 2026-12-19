/** Starts a live bot for one person, then opens their chat. */
import { FormDialog, FormPhone, FormSelect, FormText, type PortalRecord, rules, sectionPath, useApi, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import { useNavigate } from 'react-router-dom';
import { paths, startBot, type BusinessNumber } from './api.ts';
import { numberName, str, tags } from './common.tsx';

const START = y.object({ phone: rules.phone().required('Enter the phone number.'), number: y.string().required('Choose the number that writes.'), name: rules.text() });

export function StartDialog({ bot, onClose }: Readonly<{ bot: PortalRecord; onClose: () => void }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const { data } = useApi<{ items: BusinessNumber[] }>(paths.numbers(org.slug));
  const mine = tags(bot.values.numbers);
  const form = useSchemaForm(START, {
    defaultValues: { phone: '', number: mine[0] ?? '', name: '' },
    onSubmit: async (values) => {
      const { chat } = await startBot(org.slug, bot.id, values);
      await navigate(`${sectionPath(org.slug, 'chats')}?chat=${encodeURIComponent(chat)}`);
    },
  });
  return (
    <FormDialog
      title={`Start ${str(bot.values.name)} for a contact`}
      description="The bot writes first. WhatsApp allows that only when the person wrote within the last 24 hours, or when the bot opens with an approved template."
      submitLabel="Start" busyLabel="Starting…" onClose={onClose} form={form}
    >
      <FormPhone name="phone" label="Phone" required />
      <FormText name="name" label="Name" hint="Kept with the contact when they are new." />
      <FormSelect name="number" label="From" options={mine.map((value) => ({ value, label: numberName(value, data?.items ?? []) }))} />
    </FormDialog>
  );
}
