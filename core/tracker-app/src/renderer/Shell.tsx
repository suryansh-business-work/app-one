import { Alert, Badge, Box, Button, ButtonBase, Link, Stack, Typography } from '@mui/material';
import AwayIcon from '@mui/icons-material/EventNote';
import MessageIcon from '@mui/icons-material/ChatBubbleOutlined';
import SettingsIcon from '@mui/icons-material/SettingsOutlined';
import TimeIcon from '@mui/icons-material/CalendarMonth';
import TodayIcon from '@mui/icons-material/TimerOutlined';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import type { Notice } from '../shared/api.ts';
import { t, tn, type TextKey } from '../shared/texts.ts';
import { useAction, useApp, useCall } from './bridge.tsx';
import { Brand } from './kit/Brand.tsx';
import { ErrorLine } from './kit/layout.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Messages } from './pages/Messages.tsx';
import { MyTime } from './pages/MyTime.tsx';
import { OffComputer } from './pages/OffComputer.tsx';
import { Settings } from './pages/Settings.tsx';
import { UpdateLine } from './pages/UpdateLine.tsx';
import { hidden } from './theme.ts';

type PageName = 'today' | 'time' | 'away' | 'messages' | 'settings';
type Entry = { name: PageName; label: TextKey; Icon: typeof TodayIcon; Content: ComponentType<{ onDetail: () => void }> };

const PAGES: readonly Entry[] = [
  { name: 'today', label: 'nav.today', Icon: TodayIcon, Content: Dashboard },
  { name: 'time', label: 'nav.time', Icon: TimeIcon, Content: MyTime },
  { name: 'away', label: 'nav.away', Icon: AwayIcon, Content: OffComputer },
  { name: 'messages', label: 'nav.messages', Icon: MessageIcon, Content: Messages },
  { name: 'settings', label: 'nav.settings', Icon: SettingsIcon, Content: Settings },
];

const WIDE = '@media (min-width: 900px)';

/** The frame of the app: the menu at the side (below in a narrow window), what is important now, and the page. */
export function Shell() {
  const [page, setPage] = useState<PageName>('today');
  const main = useRef<HTMLElement>(null);
  const shown = useRef(page);
  const { Content, label } = PAGES.find(({ name }) => name === page)!;
  // Another page: the keyboard and screen readers go on at its beginning.
  useEffect(() => {
    document.title = `${t(label)} · ${t('app.name')}`;
    if (shown.current !== page) main.current!.focus();
    shown.current = page;
    return () => {
      document.title = t('app.name');
    };
  }, [label, page]);
  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', [WIDE]: { flexDirection: 'row' } }}>
      <Link href="#content" sx={{ position: 'absolute', left: 8, top: -80, zIndex: 3, bgcolor: 'background.paper', color: 'text.primary', p: 1.5, '&:focus': { top: 8 } }}>{t('app.skip')}</Link>
      <Menu page={page} onChange={setPage} />
      <Box component="main" id="content" ref={main} tabIndex={-1} sx={{ flex: 1, minWidth: 0, p: { xs: 2, sm: 4 }, pb: 12, '&:focus-visible': { outline: 'none' }, [WIDE]: { pb: 5 } }}>
        <Box sx={{ maxWidth: 1080, mx: 'auto', display: 'grid', gap: 3, gridTemplateColumns: 'minmax(0, 1fr)' }}>
          {page !== 'settings' && <UpdateLine />}
          <Notices />
          <Content onDetail={() => setPage('time')} />
        </Box>
      </Box>
    </Box>
  );
}

function Menu({ page, onChange }: Readonly<{ page: PageName; onChange: (page: PageName) => void }>) {
  const { unread } = useApp();
  return (
    <Box
      component="nav" aria-label={t('nav.label')}
      sx={{
        position: 'fixed', insetInline: 0, bottom: 0, zIndex: 2, bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider',
        [WIDE]: { position: 'sticky', top: 0, height: '100dvh', width: 248, flexShrink: 0, borderTop: 0, borderRight: 1, borderColor: 'divider', p: 2, overflowY: 'auto' },
      }}
    >
      <Box sx={{ display: 'none', [WIDE]: { display: 'block', px: 1, py: 1.5, mb: 2 } }}><Brand /></Box>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', [WIDE]: { gridTemplateColumns: 'minmax(0, 1fr)', gap: 0.5 } }}>
        {PAGES.map((entry) => <li key={entry.name}><MenuButton entry={entry} current={page === entry.name} count={entry.name === 'messages' ? unread : 0} onChange={onChange} /></li>)}
      </Box>
    </Box>
  );
}

function MenuButton({ entry: { name, label, Icon }, current, count, onChange }: Readonly<{ entry: Entry; current: boolean; count: number; onChange: (page: PageName) => void }>) {
  return (
    <ButtonBase
      aria-current={current ? 'page' : undefined} onClick={() => onChange(name)}
      sx={{
        width: '100%', height: '100%', minHeight: 60, flexDirection: 'column', justifyContent: 'flex-start', gap: 0.25, px: 0.25, py: 1, color: 'text.secondary', '&:hover': { color: 'text.primary' },
        '&[aria-current]': { color: 'text.primary', bgcolor: 'action.selected' }, '&:focus-visible': { outlineOffset: '-2px' },
        [WIDE]: { flexDirection: 'row', justifyContent: 'flex-start', minHeight: 44, alignItems: 'center', gap: 1.5, px: 1.5, borderRadius: 1 },
      }}
    >
      <Badge badgeContent={count} color="primary" slotProps={{ badge: { 'aria-hidden': true } }}><Icon aria-hidden="true" /></Badge>
      <Typography component="span" sx={{ fontSize: '0.6875rem', lineHeight: 1.2, fontWeight: 600, overflowWrap: 'normal', [WIDE]: { fontSize: '0.9375rem', lineHeight: 1.5 } }}>{t(label)}</Typography>
      {count > 0 && <Box component="span" sx={hidden}>{tn('messages.unread', count)}</Box>}
    </ButtonBase>
  );
}

function Notices() {
  const { notices } = useApp();
  return notices.map((notice) => <NoticeLine key={notice.id} notice={notice} />);
}

function NoticeLine({ notice: { id, title, text, from } }: Readonly<{ notice: Notice }>) {
  const call = useCall();
  const { busy, error, run } = useAction();
  return (
    <Alert severity="info" role="region" aria-label={t('notice.label', { title })}>
      <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
        <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{text}</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('notice.from', { name: from })}</Typography>
        <ErrorLine text={error} />
        <Button size="small" loading={busy} onClick={() => void run(() => call('notice.seen', { id }))}>{t('notice.seen')}</Button>
      </Stack>
    </Alert>
  );
}
