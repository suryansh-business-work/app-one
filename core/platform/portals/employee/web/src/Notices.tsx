/** Notices: what happened with my leave, salary, bank account, targets and claims, newest first. */
import {
  errorMessage, formatDateTime, NoticeBell, noticesChanged, notifyError, sectionPath, SectionHeader, useApi, useNoticesChanged, usePortal, UrlTabs, type PortalRecord,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { noticesPath, readNotices, str, type Notices as Answer } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';
import { NoticeSettings } from './NoticeSettings.tsx';

const isUnread = (n: PortalRecord) => !str(n.values.readAt);

/** The list itself; the home page shows its first few. */
export function NoticeList({ items, onRead }: Readonly<{ items: PortalRecord[]; onRead?: (n: PortalRecord) => void }>) {
  return (
    <List dense disablePadding>
      {items.map((n) => (
        <ListItem key={n.id} disableGutters sx={{ gap: 1, flexWrap: 'wrap' }}>
          <ListItemText
            sx={{ minWidth: 220 }}
            primary={<Typography component="span" variant="body2" sx={{ fontWeight: isUnread(n) ? 650 : 400 }}>{str(n.values.subject)}</Typography>}
            secondary={onRead ? `${str(n.values.text)} · ${formatDateTime(n.createdAt)}` : formatDateTime(n.createdAt)}
          />
          {onRead && str(n.values.link) && <Button size="small" color="inherit" href={str(n.values.link)}>Open</Button>}
          {onRead && isUnread(n) && <Button size="small" color="inherit" onClick={() => onRead(n)}>Mark as read</Button>}
        </ListItem>
      ))}
    </List>
  );
}

/** The bell in the header: the latest notices on every page. */
export function NoticesBell() {
  const { org } = usePortal();
  const page = sectionPath(org.slug, 'notices');
  return (
    <NoticeBell<Answer>
      path={noticesPath(org.slug)}
      read={({ items, unread }) => ({
        unread,
        items: items.map((n) => ({ id: n.id, title: str(n.values.subject), detail: str(n.values.text), at: n.createdAt, unread: isUnread(n), href: str(n.values.link) || page })),
      })}
      onSeen={() => readNotices(org.slug)}
      onOpen={(n) => readNotices(org.slug, n.id)}
      page={page}
    />
  );
}

export function Notices({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What happened with your leave, salary, claims, bank account and targets." />
      <UrlTabs label="Notices" items={[{ value: 'inbox', label: 'Inbox', content: <Inbox /> }, { value: 'settings', label: 'What reaches me', content: <NoticeSettings /> }]} />
    </Stack>
  );
}

function Inbox() {
  const { org } = usePortal();
  const all = useApi<Answer>(noticesPath(org.slug));
  useNoticesChanged(all.reload);
  if (all.loading && !all.data) return <Loading />;
  if (all.error && !all.data) return <Problem error={all.error} retry={all.reload} />;
  const { items, unread } = all.data!;
  const read = (id?: string) => readNotices(org.slug, id).then(noticesChanged, (e: unknown) => notifyError(errorMessage(e)));

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="body2" color="text.secondary">{unread ? `${unread} not read yet.` : 'You have read everything.'}</Typography>
        {unread > 0 && <Button variant="outlined" color="inherit" onClick={() => void read()}>Mark all as read</Button>}
      </Stack>
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        {items.length === 0 ? <Empty>Nothing yet. Decisions on your leave and claims appear here.</Empty> : <NoticeList items={items} onRead={(n) => void read(n.id)} />}
      </Paper>
    </Stack>
  );
}
