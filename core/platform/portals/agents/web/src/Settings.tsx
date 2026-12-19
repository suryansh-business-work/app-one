/** What holds for every bot: the words people stop and start messages with, and how long bots stay quiet for a person. */
import { ApiError, Form, FormNumber, FormSubmit, FormText, Loading, notifySuccess, Problem, rules, SectionHeader, useApi, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { paths, saveSettings, type BotSettings } from './api.ts';
import { useIsAdmin, WordsInput, wordsRule } from './common.tsx';

const SETTINGS = y.object({
  stopWords: wordsRule, stopText: rules.text(1000), startWords: wordsRule, startText: rules.text(1000), version: y.number().defined(),
  takeoverHours: y.number().typeError('Enter a number of hours.').required('Enter a number of hours.').min(0, 'Use 0 to 168 hours.').max(168, 'Use 0 to 168 hours.'),
});

function SettingsForm({ saved }: Readonly<{ saved: BotSettings }>) {
  const { org } = usePortal();
  const readOnly = !useIsAdmin();
  const form = useSchemaForm(SETTINGS, {
    defaultValues: saved,
    onSubmit: async (values) => {
      try {
        form.reset(await saveSettings(org.slug, values));
      } catch (err) {
        throw err instanceof ApiError && err.status === 409 ? new Error('Somebody else changed the settings. Open the page again and make your change.') : err;
      }
      notifySuccess('The settings are saved.');
    },
  });
  return (
    <Form form={form} label="Settings" sx={{ maxWidth: 640 }}>
      <WordsInput name="stopWords" label="Words that stop messages" disabled={readOnly} help="When one is the whole message, the person gets nothing more from any bot." />
      <FormText name="stopText" label="Answer to them" disabled={readOnly} multiline minRows={2} hint="Empty sends no answer." />
      <WordsInput name="startWords" label="Words that start messages again" disabled={readOnly} />
      <FormText name="startText" label="Answer to those" disabled={readOnly} multiline minRows={2} hint="Empty sends no answer." />
      <FormNumber name="takeoverHours" label="Bots stay quiet after a person answers (hours)" disabled={readOnly} hint="0: until the chat is given back. A bot can have its own hours." />
      {!readOnly && <FormSubmit size="small" sx={{ alignSelf: 'flex-start' }} />}
    </Form>
  );
}

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<BotSettings>(paths.settings(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What holds for every bot of this organization." />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : <SettingsForm saved={data} />}
    </Stack>
  );
}
