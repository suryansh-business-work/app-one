/** Campaigns: one message to a list of people. The list of them, the form and the page of one, by the address. */
import { Card, DataTable, SectionHeader, StatusChip, useApi, useParam, usePortal, type DataColumn } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { campaignsPath, type Campaign, type CampaignDetail } from './campaignApi.ts';
import { CampaignForm } from './CampaignForm.tsx';
import { CAMPAIGN_STATUS, CampaignPage, reached } from './CampaignPage.tsx';
import { Empty, Loading, Problem } from './common.tsx';

const CHANNELS = [{ value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }, { value: 'whatsapp', label: 'WhatsApp' }];
const STATUSES = Object.entries(CAMPAIGN_STATUS).map(([value, [label]]) => ({ value, label }));
const number = (field: string, header: string, value: (c: Campaign) => number): DataColumn<Campaign> => ({ field, header, type: 'number', align: 'right', value });
const COLUMNS: DataColumn<Campaign>[] = [
  { field: 'name', header: 'Name', value: (c) => c.values.name, hideable: false },
  { field: 'channel', header: 'Channel', type: 'enum', options: CHANNELS, value: (c) => c.values.channel },
  { field: 'status', header: 'Status', type: 'enum', options: STATUSES, value: (c) => c.values.status, render: ({ values: { status } }) => <StatusChip label={CAMPAIGN_STATUS[status][0]} tone={CAMPAIGN_STATUS[status][1]} /> },
  number('people', 'People', (c) => c.values.people),
  number('sent', 'Sent', (c) => reached(c.counts).sent),
  number('read', 'Read', (c) => reached(c.counts).read),
  number('failed', 'Failed', (c) => reached(c.counts).failed),
  { field: 'cost', header: 'Cost', type: 'number', align: 'right', hidden: true, value: (c) => c.cost },
  { field: 'sendAt', header: 'Starts at', type: 'datetime', value: (c) => c.values.sendAt },
  { field: 'createdAt', header: 'Created', type: 'datetime', value: (c) => c.createdAt },
];

function All({ title, onNew, onOpen }: Readonly<{ title: string; onNew: () => void; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<{ items: Campaign[] }>(campaignsPath(org.slug));
  const create = <Button variant="contained" onClick={onNew}>New campaign</Button>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="One email, SMS or WhatsApp message to up to 10,000 people, each with their own values: now, at a set time, or again every few days." actions={create} />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (data.items.length === 0 ? (
        <Card><Empty>No campaigns yet. Write one, paste the people, and see who gets it before it goes.</Empty></Card>
      ) : (
        <DataTable<Campaign>
          tableId="communications.campaigns" ariaLabel="Campaigns" columns={COLUMNS} rows={data.items} getRowId={(c) => c.id}
          onRowClick={(c) => onOpen(c.id)} defaultSort={{ field: 'createdAt', dir: 'desc' }}
        />
      ))}
    </Stack>
  );
}

export function Campaigns({ title }: Readonly<{ title: string }>) {
  const [id, setId] = useParam('campaign');
  const [editing, setEditing] = useState<CampaignDetail | null>(null);
  const back = () => {
    setEditing(null);
    setId(null);
  };
  const saved = (c: CampaignDetail) => {
    setEditing(null);
    setId(c.id);
  };
  if (id === 'new') return <CampaignForm onSaved={saved} onCancel={back} />;
  if (editing) return <CampaignForm campaign={editing} onSaved={saved} onCancel={() => setEditing(null)} />;
  if (id) return <CampaignPage key={id} id={id} onEdit={setEditing} onOpen={setId} onBack={back} />;
  return <All title={title} onNew={() => setId('new')} onOpen={setId} />;
}
