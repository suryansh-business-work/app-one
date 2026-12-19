/** Messages between a person and the people who manage their time, and notices that the app shows everybody. The desktop app has the same. */
import {
  Card, Empty, errorMessage, Form, FormAutocomplete, FormDialog, formatDateTime, FormSubmit, FormText, msg, notifyError, notifySuccess, rules, t, tn, tokens, UrlTabs, useApi, useConfirm, useParam,
  usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import { api, sendNotice, takeNoticeBack, threadPath, writeMessage, type Conversation, type Me, type Message, type PastNotice, type SentNotice, type Thread } from './api.ts';
import { Frame, isTracked, Loaded, moment, useFresh, type Named } from './common.tsx';
import { NoAccess } from './NoAccess.tsx';

const TEXT = y.object({ text: rules.text(2000).required(msg('Write a message first')) });

function Bubbles({ messages }: Readonly<{ messages: Message[] }>) {
  const box = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.id;
  // The newest message is the one to read.
  useEffect(() => { box.current!.scrollTop = box.current!.scrollHeight; }, [last]);
  return (
    <Box ref={box} role="log" aria-label={t('Conversation')} tabIndex={0} sx={{ maxHeight: 420, overflowY: 'auto', display: 'grid', gap: 1, alignContent: 'start' }}>
      {messages.length === 0 && <Empty>{t('No messages yet.')}</Empty>}
      {messages.map((m) => (
        <Box key={m.id} sx={{ justifySelf: m.from === 'me' ? 'end' : 'start', maxWidth: '85%', px: 1.5, py: 1, borderRadius: 1, bgcolor: m.from === 'me' ? tokens.violetSoft : tokens.raised }}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{m.text}</Typography>
          <Typography variant="caption" component="div" sx={{ color: tokens.textSecondary }}>{m.from === 'me' ? t('You') : m.name} · {formatDateTime(new Date(m.at).toISOString())}</Typography>
        </Box>
      ))}
    </Box>
  );
}

/** A conversation and the field to answer. Without `person` it is my own with the people who manage my time. */
function Talk({ person, onRead }: Readonly<{ person: string; onRead?: () => void }>) {
  const { org } = usePortal();
  const state = useApi<Conversation>(threadPath(org.slug, person));
  useFresh(['message'], state.reload);
  const form = useSchemaForm(TEXT, {
    defaultValues: { text: '' },
    onSubmit: async ({ text }) => {
      await writeMessage(org.slug, person, text);
      form.reset();
      state.reload();
    },
  });
  // Opening a conversation reads it: the list may take its mark away.
  const loaded = state.data !== null;
  const read = useRef(onRead);
  useEffect(() => { if (loaded) read.current?.(); }, [loaded]);
  return (
    <Loaded state={state}>{(data) => (
      <Card title={person ? data.person.name : undefined}>
        <Stack spacing={2}>
          <Bubbles messages={data.messages} />
          <Form form={form} label={t('Answer')} spacing={1}>
            <FormText name="text" label={t('Message')} multiline minRows={2} />
            <Box><FormSubmit busyLabel={t('Sending…')}>{t('Send')}</FormSubmit></Box>
          </Form>
        </Stack>
      </Card>
    )}</Loaded>
  );
}

function Team({ me }: Readonly<{ me: Me }>) {
  const { org } = usePortal();
  const state = useApi<{ threads: Thread[] }>(api(org.slug, 'team/messages'));
  const [open, setOpen] = useParam('with');
  useFresh(['message'], state.reload);
  return (
    <Loaded state={state}>{({ threads }) => {
      if (threads.length === 0) return <Card><Empty>{me.manages ? t('Nobody but you tracks time yet.') : t('Nobody you manage tracks time yet.')}</Empty></Card>;
      const chosen = threads.find((th) => th.email === open) ?? threads[0]!;
      return (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { md: '280px minmax(0, 1fr)' }, alignItems: 'start' }}>
          <Card>
            <List aria-label={t('People')} disablePadding sx={{ maxHeight: 480, overflowY: 'auto' }}>
              {threads.map((th) => (
                <ListItem key={th.email} disablePadding>
                  <ListItemButton selected={th === chosen} aria-current={th === chosen || undefined} onClick={() => setOpen(th.email)}>
                    <ListItemText primary={th.name} secondary={th.last ? th.last.text.slice(0, 80) : t('No messages yet')} slotProps={{ primary: { sx: { fontWeight: th.unread > 0 ? 700 : 500, overflowWrap: 'anywhere' } }, secondary: { noWrap: true } }} />
                    {th.unread > 0 && <Badge badgeContent={th.unread} color="primary" aria-label={tn(th.unread, '{{count}} new message', '{{count}} new messages')} role="img" sx={{ mx: 1.5 }} />}
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          </Card>
          <Talk key={chosen.email} person={chosen.email} onRead={chosen.unread > 0 ? state.reload : undefined} />
        </Box>
      );
    }}</Loaded>
  );
}

const NOTICE = y.object({
  title: rules.text(120).required(), text: rules.text(2000).required(), to: y.array(y.string().defined()).defined(),
});

function NoticeDialog({ people, onClose, onDone }: Readonly<{ people: Named[]; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(NOTICE, {
    defaultValues: { title: '', text: '', to: [] as string[] },
    onSubmit: async (notice) => { await sendNotice(org.slug, notice); notifySuccess(t('The notice was sent.')); onDone(); },
  });
  return (
    <FormDialog title={t('New notice')} description={t('It shows in the app and on “My time” until each person has seen it.')} submitLabel={t('Send')} busyLabel={t('Sending…')} form={form} onClose={onClose}>
      <FormText name="title" label={t('Title')} required />
      <FormText name="text" label={t('Text')} multiline minRows={3} required />
      <FormAutocomplete name="to" label={t('For')} multiple options={people.map((p) => ({ value: p.email, label: p.name }))} hint={t('Empty: everybody whose time you manage.')} />
    </FormDialog>
  );
}

function Notices() {
  const { org } = usePortal();
  const confirm = useConfirm();
  const state = useApi<{ notices: SentNotice[] }>(api(org.slug, 'team/notices'));
  const people = useApi<{ threads: Thread[] }>(api(org.slug, 'team/messages'));
  const [making, setMaking] = useState(false);
  const back = async (n: SentNotice) => {
    if (!await confirm({ title: t('Take “{{title}}” back?', { title: n.title }), message: t('Whoever has not seen it yet will not see it.'), confirmLabel: t('Take back'), destructive: true })) return;
    try {
      await takeNoticeBack(org.slug, n.id);
      state.reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  return (
    <Stack spacing={2}>
      <Box><Button variant="contained" color="inherit" disabled={!people.data} onClick={() => setMaking(true)}>{t('New notice')}</Button></Box>
      <Loaded state={state}>{({ notices }) => (notices.length === 0 ? <Card><Empty>{t('No notices were sent yet.')}</Empty></Card> : notices.map((n) => (
        <Card key={n.id} title={n.title} action={<Button color="inherit" aria-label={t('Take back {{title}}', { title: n.title })} onClick={() => void back(n)}>{t('Take back')}</Button>}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{n.text}</Typography>
          <Typography variant="caption" color="text.secondary">{n.from} · {moment(n.at)} · {t('seen by {{seen}} of {{all}}', { seen: n.seen.length, all: n.to.length })}</Typography>
        </Card>
      )))}</Loaded>
      {making && <NoticeDialog people={people.data!.threads} onClose={() => setMaking(false)} onDone={() => { setMaking(false); state.reload(); }} />}
    </Stack>
  );
}

/** Every notice to me, also those I have seen. */
function Told() {
  const { org } = usePortal();
  const state = useApi<{ notices: PastNotice[] }>(api(org.slug, 'me/notices'));
  useFresh(['notice'], state.reload);
  return (
    <Card title={t('Notices')}>
      <Loaded state={state}>{({ notices }) => (notices.length === 0 ? <Empty>{t('There were no notices for you yet.')}</Empty> : (
        <Box component="ul" aria-label={t('Notices')} sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1.5 }}>
          {notices.map((n) => (
            <li key={n.id}>
              <Typography variant="subtitle2" component="p">{n.title}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{n.text}</Typography>
              <Typography variant="caption" color="text.secondary">{n.from} · {moment(n.at)}{n.seen ? '' : ` · ${t('new')}`}</Typography>
            </li>
          ))}
        </Box>
      ))}</Loaded>
    </Card>
  );
}

function Mine({ me }: Readonly<{ me: Me }>) {
  if (!isTracked(me) || !me.access.active) return <NoAccess me={me} />;
  return <Stack spacing={2}><Talk person="" /><Told /></Stack>;
}

export function Messages({ title }: Readonly<{ title: string }>) {
  return (
    <Frame title={title} description={t('Questions about time, between a person and the people who manage it. The app shows them too.')}>
      {(me) => (!me.leads ? <Mine me={me} /> : (
        <UrlTabs label={t('Messages')} items={[
          { value: 'team', label: t('Team'), content: <Team me={me} /> },
          { value: 'mine', label: t('My manager'), content: <Mine me={me} /> },
          { value: 'notices', label: t('Notices'), content: <Notices /> },
        ]} />
      ))}
    </Frame>
  );
}
