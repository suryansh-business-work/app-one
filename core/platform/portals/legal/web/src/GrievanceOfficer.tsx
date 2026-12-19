/**
 * The grievance officer the organization publishes: name, email, phone and address. Everyone sees it; owners and
 * admins change it.
 */
import { Card, Form, FormSubmit, FormText, notifySuccess, SectionHeader, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import { api, str, type Officer } from './api.ts';
import { Loading, Problem, Row, useManager } from './common.tsx';
import { officerSchema } from './schemas.ts';

export function GrievanceOfficer({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const current = useApi<Officer>(api.officer(org.slug));
  const officer = current.data?.officer ?? null;
  const v = officer?.values;
  const form = useSchemaForm(officerSchema, {
    defaultValues: { name: '', email: '', phone: '', address: '' },
    values: v && { name: str(v.name), email: str(v.email), phone: str(v.phone), address: str(v.address) },
    onSubmit: async (values) => {
      await api.saveOfficer(org.slug, { ...values, version: officer?.version });
      notifySuccess('Grievance officer saved.');
      current.reload();
    },
  });

  if (current.loading && !current.data) return <Loading />;
  if (current.error && !current.data) return <Problem error={current.error} retry={current.reload} />;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who people can raise a grievance with. Published wherever the organization lists its grievance officer." />
      {!officer && <Alert severity="warning">No grievance officer is published yet.</Alert>}
      {!manager && <Alert severity="info">Only owners and admins can change the grievance officer.</Alert>}
      <Card>
        <Form form={form} spacing={1.5}>
          <Row>
            <FormText name="name" label="Name" disabled={!manager} />
            <FormText name="email" label="Email" disabled={!manager} />
            <FormText name="phone" label="Phone" disabled={!manager} />
          </Row>
          <FormText name="address" label="Address" multiline minRows={3} disabled={!manager} />
          {manager && <FormSubmit sx={{ alignSelf: 'flex-start' }} />}
        </Form>
      </Card>
    </Stack>
  );
}
