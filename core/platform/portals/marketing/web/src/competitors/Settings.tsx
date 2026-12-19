/** How the competitors are scored, how often they refresh, and what a search for new ones looks for. */
import { Card, Form, FormField, FormNumber, FormSubmit, FormSwitch, FormText, notifySuccess, SliderField, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Loading, Problem } from '../common.tsx';
import { setupSchema } from '../schemas.ts';
import { PART_NAMES, PARTS, saveSetup, setupPath, type Setup } from './api.ts';

const KINDS: Record<string, string> = { places: 'places search', web: 'web search', email: 'email check' };

export function Settings({ onSaved }: Readonly<{ onSaved: () => void }>) {
  const { org } = usePortal();
  const setup = useApi<Setup>(setupPath(org.slug));
  if (!setup.data) return setup.error ? <Problem error={setup.error} retry={setup.reload} /> : <Loading />;
  return <SetupForm setup={setup.data} onSaved={onSaved} />;
}

function SetupForm({ setup, onSaved }: Readonly<{ setup: Setup; onSaved: () => void }>) {
  const { org } = usePortal();
  const { weights, auto, refreshDays, what, area, connected } = setup;
  const form = useSchemaForm(setupSchema, {
    defaultValues: { weights, auto, refreshDays: String(refreshDays), what, area },
    onSubmit: async (values) => {
      await saveSetup(org.slug, { ...setup, ...values, weights: values.weights as Setup['weights'] });
      notifySuccess('Settings saved.');
      onSaved();
    },
  });
  return (
    <Form form={form}>
      <Card title="How much each part counts">
        <FormField<Setup['weights']> name="weights">
          {({ value, onChange, error }) => (
            <>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 4 }}>
                {PARTS.map((p) => <SliderField key={p} label={PART_NAMES[p]} value={value[p]} min={0} max={10} unit="" onChange={(n) => onChange({ ...value, [p]: n })} />)}
              </Box>
              {error && <Typography variant="body2" color="error" role="alert">{error}</Typography>}
            </>
          )}
        </FormField>
      </Card>
      <Card title="Refresh">
        <Stack spacing={2}>
          <Typography variant="body2">
            {connected.length > 0 ? `Connected: ${connected.map((k) => KINDS[k] ?? k).join(', ')}.` : 'No search is connected. Connect one in the Integrations portal; figures written down by hand work without it.'}
          </Typography>
          <FormSwitch name="auto" label="Refresh competitors by itself" />
          <FormNumber name="refreshDays" label="Days between two refreshes" hint="From 1 to 30" sx={{ maxWidth: 260 }} />
        </Stack>
      </Card>
      <Card title="Finding new ones">
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          <FormText name="what" label="What you are" hint="For example: yoga studios" />
          <FormText name="area" label="Where you are" hint="City or area" />
        </Box>
      </Card>
      <div><FormSubmit>Save settings</FormSubmit></div>
    </Form>
  );
}
