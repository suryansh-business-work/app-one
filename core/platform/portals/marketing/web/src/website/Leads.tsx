/** The people who sent a form of a website campaign. */
import { canManage, DataTable, useApi, usePortal, type BulkAction, type DataColumn } from '@dashapp/platform-ui';
import { Loading, Problem, Status } from '../common.tsx';
import { leadAct, leadsPath, type Lead } from './api.ts';

const COLUMNS: DataColumn<Lead>[] = [
  { field: 'email', header: 'Email', hideable: false },
  { field: 'name', header: 'Name' },
  { field: 'phone', header: 'Phone' },
  { field: 'message', header: 'Message' },
  { field: 'campaignName', header: 'Campaign' },
  { field: 'page', header: 'Page' },
  { field: 'times', header: 'Times sent', type: 'number', align: 'right', hidden: true },
  { field: 'consent', header: 'Agreed to', hidden: true },
  { field: 'updatedAt', header: 'Last sent', type: 'datetime' },
  { field: 'handled', header: 'State', type: 'boolean', render: (l) => <Status value={l.handled ? 'done' : 'open'} /> },
];

export function Leads({ campaign = '' }: Readonly<{ campaign?: string }>) {
  const { org, session } = usePortal();
  const leads = useApi<{ items: Lead[] }>(leadsPath(org.slug, campaign));
  if (!leads.data) return leads.error ? <Problem error={leads.error} retry={leads.reload} /> : <Loading />;
  const action = (id: string, label: string, more: Partial<BulkAction<Lead>> = {}): BulkAction<Lead> => ({
    id, label, scopes: ['rows'], ...more,
    run: async (s) => {
      for (const l of (s as { rows: Lead[] }).rows) await leadAct(org.slug, l.id, id);
      leads.reload();
    },
  });
  const actions = [action('done', 'Mark as done'), action('open', 'Open again')];
  if (canManage(session, org)) actions.push(action('remove', 'Delete', { destructive: true, confirm: 'What they sent is deleted for good. Their contacts stay. Delete?' }));
  return (
    <DataTable
      tableId="web-leads"
      ariaLabel="Website leads"
      columns={COLUMNS}
      rows={leads.data.items}
      getRowId={(l) => l.id}
      rowLabel={(l) => l.email}
      emptyText="No leads yet. A pop-up or corner card with a form brings them here, and into your contacts."
      bulkActions={actions}
    />
  );
}
