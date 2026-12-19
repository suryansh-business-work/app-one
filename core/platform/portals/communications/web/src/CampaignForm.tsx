/**
 * Writing a campaign: its name, the message (the same fields as New message), the people with their own values
 * (pasted, or read from a CSV), when it starts and whether it comes again. Saving keeps a draft; nothing is sent.
 */
import { ApiError, Card, Form, FormDateTime, FormSelect, FormSubmit, FormText, notify, rules, SectionHeader, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { saveCampaign, type CampaignDetail, type ListAnswer } from './campaignApi.ts';
import { count, Loading, Problem } from './common.tsx';
import { people } from './Compose.tsx';
import { atFields, bodyOf, draftOf, emptyDraft, MessageFields, messageSchema, useSources } from './MessageFields.tsx';

const REPEATS = [
  { value: '0', label: 'Once' }, { value: '1', label: 'Every day' }, { value: '7', label: 'Every week' },
  { value: '14', label: 'Every two weeks' }, { value: '30', label: 'Every 30 days' }, { value: '90', label: 'Every 90 days' },
];
const campaignSchema = messageSchema.shape({ name: rules.text(120).required('Give it a name'), people: y.string().default(''), mode: y.string().defined(), repeatDays: rules.whole(0, 90) });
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
  const form = useSchemaForm(campaignSchema, {
    defaultValues: {
      ...(campaign ? draftOf(campaign.message) : emptyDraft({ category: 'marketing' })),
      name: was?.name ?? '', people: '', mode: 'replace', sendAt: was?.sendAt ? localInput(was.sendAt) : '', repeatDays: String(was?.repeatDays ?? 0),
    },
    onSubmit: async (values) => {
      const { to: _, sendAt, ...message } = bodyOf(values, sources);
      try {
        const saved = await saveCampaign(
          org.slug,
          { name: values.name, message: { ...message, to: '' }, people: values.people, addPeople: values.mode === 'add', sendAt: sendAt!, repeatDays: values.repeatDays },
          campaign && { id: campaign.id, version: campaign.version },
        );
        const line = listLine(saved.list!);
        notify(line ? `Saved. ${line}` : 'Saved.', saved.list!.wrongCount ? 'warning' : 'success');
        onSaved(saved);
      } catch (e) {
        throw e instanceof ApiError ? new ApiError(e.status, e.message, atFields(e.fields, values.vars, sources)) : e;
      }
    },
  });
  const draft = form.watch();
  const sources = useSources(org.slug, draft);
  const email = draft.channel === 'email';
  const there = campaign?.people.total ?? 0;
  const own = String(was?.repeatDays ?? 0);
  const repeats = REPEATS.some((r) => r.value === own) ? REPEATS : [...REPEATS, { value: own, label: `Every ${own} days` }];

  if (sources.error) return <Problem error={sources.error} retry={sources.retry} />;
  if (!sources.ready) return <Loading />;
  return (
    <Form form={form}>
      <SectionHeader
        title={campaign ? `Change ${was!.name}` : 'New campaign'} description="Saving keeps it as a draft. You see who gets it, and what it looks like, before you start it."
        actions={<Button onClick={onCancel}>Back</Button>}
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2, alignItems: 'start' }}>
        <Card title="Message">
          <Stack spacing={2}>
            <FormText size="small" name="name" label="Name" hint="Only your team sees it." />
            <MessageFields form={form} sources={sources} hint={HINT} />
          </Stack>
        </Card>
        <Stack spacing={2}>
          <Card title="People">
            <Stack spacing={2}>
              {there > 0 && (
                <FormSelect
                  size="small" name="mode" label="The list below" hint={`${people(there)} on the list now. Leave the field empty to keep them.`}
                  options={[{ value: 'replace', label: 'Takes their place' }, { value: 'add', label: 'Is added to them' }]}
                />
              )}
              <FormText
                size="small" name="people" label="List" multiline minRows={6} maxRows={14} placeholder={email ? 'email,name,city\nasha@example.com,Asha,Pune' : 'phone,name,city\n+919876543210,Asha,Pune'}
                hint={`${email ? 'Addresses' : 'Numbers with their country code'}, one per line, or a sheet with the column names in its first line. At most 10,000 people.`}
              />
              <Button component="label" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
                Read a CSV file
                <input
                  type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden aria-label="Read a CSV file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void file?.text().then((text) => form.setValue('people', text));
                  }}
                />
              </Button>
            </Stack>
          </Card>
          <Card title="When">
            <Stack spacing={2}>
              <FormDateTime size="small" name="sendAt" label="Starts at (optional)" hint="Leave it empty to send as soon as you start it." />
              <FormSelect size="small" name="repeatDays" label="Again" hint="The same people get it every time, until you cancel it." options={repeats} />
            </Stack>
          </Card>
          <FormSubmit color="primary" sx={{ alignSelf: 'flex-start' }} />
        </Stack>
      </Box>
    </Form>
  );
}
