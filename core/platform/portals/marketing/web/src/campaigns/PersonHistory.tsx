/** Every campaign one contact was part of, and finding the contact first. */
import { Card, formatDateTime, listQuery, moduleApi, StatusChip, useApi, useDebounced, usePortal, withQuery, type PortalRecord } from '@dashapp/platform-ui';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { str, type Page } from '../api.ts';
import { Empty, Loading, Problem } from '../common.tsx';
import { historyPath, type History } from './api.ts';
import { channelName, personState } from './parts.tsx';

type Open = Readonly<{ onOpen: (id: string) => void }>;

export function PersonHistory({ contact, onOpen }: Open & Readonly<{ contact: string }>) {
  const { org } = usePortal();
  const history = useApi<History>(historyPath(org.slug, contact));
  if (!history.data) return history.error ? <Problem error={history.error} retry={history.reload} /> : <Loading />;
  const { items, reached, opened, clicked } = history.data;
  return (
    <Card title="Campaigns this person got">
      <Typography variant="body2" color="text.secondary">{reached} sent, {opened} opened, {clicked} clicked</Typography>
      {items.length === 0 && <Empty>No campaign was sent to this person.</Empty>}
      <List dense disablePadding>
        {items.map((i) => (
          <ListItem key={i.id} disablePadding>
            <ListItemButton onClick={() => onOpen(i.campaign)}>
              <ListItemText primary={i.campaignName} secondary={[channelName(i.channel), formatDateTime(i.sentAt ?? i.at), i.reason].filter(Boolean).join(' · ')} />
              <StatusChip {...personState(i)} />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
    </Card>
  );
}

export function ByPerson({ onOpen }: Open) {
  const { org } = usePortal();
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim(), 300);
  const [contact, setContact] = useState<PortalRecord | null>(null);
  const found = useApi<Page>(search ? withQuery(moduleApi(org.slug, 'contacts'), listQuery({ q: search, pageSize: 10 })) : null);
  const people = search ? found.data?.items : undefined;
  return (
    <Stack spacing={2}>
      <TextField label="Find a contact by name, email or phone" value={q} onChange={(e) => { setQ(e.target.value); setContact(null); }} size="small" />
      {found.error && <Problem error={found.error} retry={found.reload} />}
      {!contact && people?.length === 0 && <Empty>No contact matches.</Empty>}
      {!contact && (
        <List dense disablePadding aria-label="Contacts found">
          {people?.map((c) => (
            <ListItem key={c.id} disablePadding>
              <ListItemButton onClick={() => setContact(c)}>
                <ListItemText primary={str(c.values.name)} secondary={str(c.values.email) || str(c.values.phone)} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      )}
      {contact && <Typography variant="h3" component="h2">{str(contact.values.name)}</Typography>}
      {contact && <PersonHistory contact={contact.id} onOpen={onOpen} />}
    </Stack>
  );
}
