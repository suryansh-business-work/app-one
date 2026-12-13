import AdminPanelSettings from '@mui/icons-material/AdminPanelSettingsOutlined';
import AccountBalance from '@mui/icons-material/AccountBalanceOutlined';
import AutoAwesome from '@mui/icons-material/AutoAwesomeOutlined';
import Badge from '@mui/icons-material/BadgeOutlined';
import BarChart from '@mui/icons-material/BarChartOutlined';
import Campaign from '@mui/icons-material/CampaignOutlined';
import ChatBubble from '@mui/icons-material/ChatBubbleOutlineOutlined';
import Code from '@mui/icons-material/CodeOutlined';
import Description from '@mui/icons-material/DescriptionOutlined';
import Gavel from '@mui/icons-material/GavelOutlined';
import GridView from '@mui/icons-material/GridViewOutlined';
import Groups from '@mui/icons-material/GroupsOutlined';
import HeadsetMic from '@mui/icons-material/HeadsetMicOutlined';
import Handshake from '@mui/icons-material/HandshakeOutlined';
import Link from '@mui/icons-material/LinkOutlined';
import Person from '@mui/icons-material/PersonOutlineOutlined';
import Search from '@mui/icons-material/Search';
import Shield from '@mui/icons-material/ShieldOutlined';
import ViewInAr from '@mui/icons-material/ViewInArOutlined';
import ViewList from '@mui/icons-material/ViewListOutlined';
import Web from '@mui/icons-material/WebOutlined';
import Widgets from '@mui/icons-material/WidgetsOutlined';
import type { SvgIconComponent } from '@mui/icons-material';
import {
  Alert, Box, Button, Card, CardActionArea, InputAdornment, Skeleton, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { useState } from 'react';
import { useApi } from '../api.ts';
import type { Catalog } from '../components/platform/shared.tsx';
import { monoFont } from '../theme.ts';

/** The catalog names an icon key per app; unknown keys get a generic icon. */
const ICONS: Record<string, SvgIconComponent> = {
  superadmin: AdminPanelSettings, admin: Shield, analytics: BarChart, logs: Description, ai: AutoAwesome, integrations: Link,
  crm: Groups, marketing: Campaign, website: Web, communications: ChatBubble, finance: AccountBalance, legal: Gavel,
  support: HeadsetMic, tech: ViewInAr, developers: Code, hr: Badge, employee: Person, client: Handshake,
};

type View = 'grid' | 'list';
type Item = { id: string; icon: string; name: string; summary: string; host: string; url: string };
const VIEW_KEY = 'portal-apps-view';

function AppIcon({ icon }: Readonly<{ icon: string }>) {
  const Icon = ICONS[icon] ?? Widgets;
  return (
    <Box aria-hidden sx={{ width: 32, height: 32, flexShrink: 0, borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: 'action.hover', border: 1, borderColor: 'divider', color: 'text.secondary' }}>
      <Icon sx={{ fontSize: 17 }} />
    </Box>
  );
}

function Host({ host }: Readonly<{ host: string }>) {
  return <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, fontSize: 11, overflowWrap: 'anywhere' }}>{host}</Typography>;
}

/** One app as a card that opens the portal in a new tab. */
function AppCard({ item }: Readonly<{ item: Item }>) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardActionArea href={item.url} target="_blank" rel="noopener" aria-label={`Open ${item.name} (${item.host})`} sx={{ height: '100%', p: 1.75, display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
        <AppIcon icon={item.icon} />
        <Stack spacing={0.5} sx={{ minWidth: 0, flexGrow: 1, height: '100%' }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>{item.name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 12.5, lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {item.summary}
          </Typography>
          <Box sx={{ flexGrow: 1 }} />
          <Host host={item.host} />
        </Stack>
      </CardActionArea>
    </Card>
  );
}

/** One app as a row of the list view. */
function AppRow({ item }: Readonly<{ item: Item }>) {
  return (
    <CardActionArea href={item.url} target="_blank" rel="noopener" aria-label={`Open ${item.name} (${item.host})`}
      sx={{ px: 1.75, py: 1.25, display: 'flex', alignItems: 'center', gap: 1.5, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
      <AppIcon icon={item.icon} />
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>{item.name}</Typography>
        <Typography variant="body2" color="text.secondary" noWrap sx={{ fontSize: 12.5 }}>{item.summary}</Typography>
      </Box>
      <Box sx={{ display: { xs: 'none', sm: 'block' }, flexShrink: 0 }}><Host host={item.host} /></Box>
    </CardActionArea>
  );
}

/** A group: overline with its count, a rule, its use case on the right, then its apps. */
function Group({ name, summary, items, view }: Readonly<{ name: string; summary: string; items: Item[]; view: View }>) {
  return (
    <Box component="section" aria-label={name}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1.25 }}>
        <Typography variant="overline" sx={{ fontWeight: 700, letterSpacing: '0.08em', lineHeight: 1.5, flexShrink: 0 }}>
          {name} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 500, ml: 0.75 }}>{items.length}</Box>
        </Typography>
        <Box sx={{ flexGrow: 1, borderTop: 1, borderColor: 'divider' }} />
        <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0, display: { xs: 'none', sm: 'block' } }}>{summary}</Typography>
      </Stack>
      {view === 'grid' ? (
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } }}>
          {items.map((item) => <AppCard key={item.id} item={item} />)}
        </Box>
      ) : (
        <Card variant="outlined">{items.map((item) => <AppRow key={item.id} item={item} />)}</Card>
      )}
    </Box>
  );
}

/** Every app of the platform, grouped, as cards or a list, with search. Each organization opens the portals at its own address. */
export function AppsPage() {
  const { data, error, reload } = useApi<Catalog>('/platform/catalog');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'));

  const changeView = (next: View | null) => {
    if (!next) return;
    localStorage.setItem(VIEW_KEY, next);
    setView(next);
  };

  const needle = query.trim().toLowerCase();
  const matches = (item: Item) => !needle || `${item.name} ${item.summary} ${item.host}`.toLowerCase().includes(needle);
  const groups = data
    ? [
      {
        id: 'superadmin', name: 'Platform', summary: 'Organizations, people and their portal access.',
        items: [{ id: 'superadmin', icon: 'superadmin', name: data.superadmin.name, summary: data.superadmin.summary, host: data.superadmin.host, url: `https://${data.superadmin.host}` }],
      },
      ...data.groups.map((group) => ({
        id: group.id, name: group.name, summary: group.summary,
        items: data.apps.filter((app) => app.group === group.id).map((app) => ({ id: app.id, icon: app.icon, name: app.name, summary: app.summary, host: `${app.id}.${data.domain}`, url: app.url })),
      })),
    ].map((group) => ({ ...group, items: group.items.filter(matches) })).filter((group) => group.items.length > 0)
    : [];

  return (
    <Stack spacing={3} sx={{ maxWidth: 1180 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'flex-start' }, justifyContent: 'space-between' }}>
        <Box sx={{ maxWidth: 520 }}>
          <Typography variant="h4" component="h2">Apps</Typography>
          <Typography variant="body2" color="text.secondary">Every app on the platform and what it is for. Each organization opens the portals at its own address.</Typography>
        </Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexShrink: 0 }}>
          <TextField size="small" placeholder="Search apps" value={query} onChange={(event) => setQuery(event.target.value)} sx={{ width: { xs: '100%', sm: 220 } }}
            slotProps={{ htmlInput: { 'aria-label': 'Search apps' }, input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
          <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, next: View | null) => changeView(next)} aria-label="View">
            <ToggleButton value="grid" aria-label="Grid view"><GridView fontSize="small" /></ToggleButton>
            <ToggleButton value="list" aria-label="List view"><ViewList fontSize="small" /></ToggleButton>
          </ToggleButtonGroup>
        </Stack>
      </Stack>
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={320} />}
      {data && groups.length === 0 && <Typography color="text.secondary">No apps match “{query.trim()}”.</Typography>}
      {groups.map((group) => <Group key={group.id} name={group.name} summary={group.summary} items={group.items} view={view} />)}
    </Stack>
  );
}
