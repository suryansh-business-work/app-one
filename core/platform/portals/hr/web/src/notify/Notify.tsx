/** Sends a notice to everyone, a department or chosen people, and lists the ones sent before. */
import {
  Card, DataTable, Form, formatDateTime, FormAutocomplete, FormSelect, FormSubmit, FormText, notifySuccess, rules, SectionHeader, useApi, useConfirm, useSchemaForm, y, type DataColumn, type InferType,
} from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { hrApi, hrPost, text, type Rec } from '../api.ts';
import { Loaded, NoAccess, Row, useHr } from '../common.tsx';
import { useEmployees } from '../people/fields.tsx';

export type Notice = { id: string; kind: string; title: string; text: string; link: string; audience: string; department: string; sent: number; by: string; at: string };

const KINDS = [{ value: 'general', label: 'General' }, { value: 'reminder', label: 'Reminder' }, { value: 'event', label: 'Event' }, { value: 'policy', label: 'Policy' }, { value: 'urgent', label: 'Urgent' }];
const AUDIENCES = [{ value: 'all', label: 'Everyone' }, { value: 'department', label: 'One department' }, { value: 'people', label: 'Chosen people' }];
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export const noticeSchema = y.object({
  kind: y.string().required(),
  title: rules.text(120).required('Give it a title.'),
  text: rules.text(2000),
  link: rules.url(),
  audience: y.string().required(),
  department: y.string().when('audience', ([audience], s) => (audience === 'department' ? s.required('Choose the department.') : s.transform(() => ''))),
  employees: y.array().of(y.string().required()).required().when('audience', ([audience], s) => (audience === 'people' ? s.min(1, 'Choose at least one person.') : s.transform(() => []))),
});
type Values = InferType<typeof noticeSchema>;

const EMPTY = { kind: 'general', title: '', text: '', link: '', audience: 'all', department: '', employees: [] as string[] };

function NoticeForm({ org, staff, onSent }: Readonly<{ org: string; staff: Rec[]; onSent: () => void }>) {
  const confirm = useConfirm();
  const working = staff.filter((p) => p.values.status !== 'exited');
  const departments = [...new Set(working.map((p) => text(p, 'department')).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const countOf = (v: Values) => {
    if (v.audience === 'people') return v.employees.length;
    return working.filter((p) => v.audience === 'all' || text(p, 'department') === v.department).length;
  };
  const form = useSchemaForm(noticeSchema, {
    defaultValues: EMPTY,
    onSubmit: async (values) => {
      const sure = await confirm({ title: `Send to ${people(countOf(values))}?`, message: 'They get it on the Employee portal and by email. It cannot be taken back.', confirmLabel: 'Send' });
      if (!sure) return;
      const made = await hrPost<Notice>(org, 'notices', values);
      notifySuccess(`Sent to ${people(made.sent)}.`);
      form.reset(EMPTY);
      onSent();
    },
  });
  const audience = form.watch('audience');
  return (
    <Card title="New notice">
      <Form form={form}>
        <Row>
          <FormSelect name="audience" label="Who gets it" options={AUDIENCES} />
          <FormSelect name="kind" label="About" options={KINDS} />
        </Row>
        {audience === 'department' && <FormSelect name="department" label="Department" required options={departments.map((d) => ({ value: d, label: d }))} />}
        {audience === 'people' && <FormAutocomplete name="employees" label="People" required multiple options={working.map((p) => ({ value: p.id, label: `${text(p, 'name')} (${text(p, 'email')})` }))} />}
        <FormText name="title" label="Title" required />
        <FormText name="text" label="Message" multiline minRows={3} />
        <FormText name="link" label="Link" hint="Where to read more. It starts with https://." />
        <FormSubmit>Send the notice</FormSubmit>
      </Form>
    </Card>
  );
}

const COLUMNS: DataColumn<Notice>[] = [
  { field: 'title', header: 'Title', hideable: false },
  { field: 'kind', header: 'About', type: 'enum', options: KINDS },
  { field: 'audience', header: 'Sent to', type: 'enum', options: AUDIENCES, render: (n) => (n.audience === 'department' ? n.department : AUDIENCES.find((a) => a.value === n.audience)?.label) },
  { field: 'sent', header: 'People', type: 'number' },
  { field: 'by', header: 'By' },
  { field: 'at', header: 'When', type: 'datetime', render: (n) => formatDateTime(n.at) },
  { field: 'text', header: 'Message', hidden: true },
  { field: 'link', header: 'Link', hidden: true },
];

export function Notify({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const staff = useEmployees(org, canAct);
  const sent = useApi<{ items: Notice[] }>(canAct ? hrApi(org, 'notices') : null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={canAct ? 'Tell people something on the Employee portal and by email.' : undefined} />
      {canAct ? (
        <>
          <NoticeForm org={org} staff={staff} onSent={sent.reload} />
          <Loaded state={sent}>
            {({ items }) => <DataTable tableId="hr-notices" ariaLabel="Sent notices" columns={COLUMNS} rows={items} getRowId={(n) => n.id} savedViews={false} emptyText="Nothing was sent yet." />}
          </Loaded>
        </>
      ) : <NoAccess />}
    </Stack>
  );
}
