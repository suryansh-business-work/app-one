import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import FileUploadOutlined from '@mui/icons-material/FileUploadOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import PostAddOutlined from '@mui/icons-material/PostAddOutlined';
import Search from '@mui/icons-material/Search';
import { Badge, Box, Button, InputAdornment, Stack, Tab, Tabs, TextField, Typography, useMediaQuery, type Theme } from '@mui/material';
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { catalogFor, envKeysFor, getDef, GROUPS, type GroupDef, type GroupId, type IntegrationDef, type SlotDef, type SlotId } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import { effectiveEnv, scopePath, type Target } from './api.ts';
import { ConfigureDialog } from './ConfigureDialog.tsx';
import { IntegrationCard } from './IntegrationCard.tsx';
import { InUseOverview, SlotStatusText, summarizeSlot } from './InUseOverview.tsx';
import { TestHistoryDialog } from './TestHistoryDialog.tsx';
import { ExportDialog, ImportDialog, readTransferFile, type LoadedTransferFile } from './TransferDialogs.tsx';

/**
 * `only` limits the view to some integrations (for example the ones a portal manages). `onStates` receives the whole
 * list after "Make default" (other integrations stop being default); `onReload` runs after an upload.
 */
type Props = Readonly<{
  target: Target; states: IntegrationState[]; onChange: (state: IntegrationState) => void;
  onStates?: (states: IntegrationState[]) => void; onReload?: () => void; only?: readonly string[];
}>;

type Section = { group: GroupDef; slots: Array<{ slot: SlotDef; defs: IntegrationDef[] }> };
const OVERVIEW = 'in-use';

/**
 * Vertical group tabs: a divider rail, the selected group marked in the accent. The org Integrations portal
 * (core/platform/portals/integrations) uses the same look, so both read as one design.
 */
export const groupTabsSx = (narrow: boolean) => ({
  borderRight: narrow ? 0 : 1, borderBottom: narrow ? 1 : 0, borderColor: 'divider',
  '& .MuiTabs-indicator': { display: 'none' },
  '& .MuiTabs-list': { gap: 0.25, pr: narrow ? 0 : 1, pb: narrow ? 0.5 : 0 },
  '& .MuiTab-root': { alignItems: narrow ? 'center' : 'flex-start', textAlign: 'left', minHeight: 36, py: 0.75, px: 1.25, borderRadius: 1, minWidth: 0 },
  '& .MuiTab-root.Mui-selected': { bgcolor: 'action.selected', color: 'primary.main', boxShadow: (t: Theme) => `inset 2px 0 0 ${t.palette.primary.main}` },
});

/** The open group and slot, kept in the URL (`?group=communications&slot=sms`): a reload or shared link opens the same tab. */
function useTabsInUrl(fallback: string) {
  const [params, setParams] = useSearchParams();
  const update = (changes: Record<string, string | null>) => setParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    return next;
  }, { replace: true });
  return {
    tab: params.get('group') ?? fallback,
    slot: params.get('slot'),
    open: (group: string, slot: string | null = null) => update({ group: group === fallback ? null : group, slot }),
    openSlot: (slot: string) => update({ slot }),
  };
}

/** Groups as vertical tabs (an "In use" overview first), slots as sub-tabs, integrations as cards. */
export function IntegrationGrid({ target, states: allStates, onChange, onStates, onReload, only }: Props) {
  const narrow = useMediaQuery('(max-width: 899px)');
  const states = only ? allStates.filter((state) => only.includes(state.id)) : allStates;
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | 'all' | null>(null);
  const [exportIds, setExportIds] = useState<string[] | 'all' | null>(null);
  const [upload, setUpload] = useState<LoadedTransferFile | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const sections = useMemo<Section[]>(() => {
    const defs = catalogFor(target.scope).filter((def) => !only || only.includes(def.id));
    return GROUPS.map((group) => ({ group, slots: group.slots.map((slot) => ({ slot, defs: defs.filter((def) => def.slot === slot.id) })).filter((s) => s.defs.length > 0) }))
      .filter((section) => section.slots.length > 0);
  }, [target.scope, only]);
  // A portal's few integrations open on their first group; the full page opens on the overview.
  const urlTabs = useTabsInUrl(only ? sections[0]?.group.id ?? OVERVIEW : OVERVIEW);
  const known = urlTabs.tab === OVERVIEW ? !only : sections.some((section) => section.group.id === urlTabs.tab);
  const tab = (known ? urlTabs.tab : only ? sections[0]?.group.id ?? OVERVIEW : OVERVIEW) as GroupId | typeof OVERVIEW;
  const stateOf = (id: string) => states.find((state) => state.id === id);
  const replaceAll = (list: IntegrationState[]) => (onStates ? onStates(list) : list.forEach(onChange));

  const stats = useMemo(() => {
    const enabled = states.filter((state) => state.enabled);
    const failing = enabled.filter((state) => {
      const def = getDef(state.id);
      return def ? envKeysFor(def).some((env) => effectiveEnv(state, env).view?.lastTest?.level === 'error') : false;
    });
    return { enabled: enabled.length, total: states.length, failing: failing.length };
  }, [states]);

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) setUpload(await readTransferFile(file));
  };

  const card = (def: IntegrationDef) => {
    const state = stateOf(def.id);
    if (!state) return null;
    return (
      <IntegrationCard key={def.id} def={def} target={target} state={state} onChange={onChange} onStates={replaceAll}
        onConfigure={() => setOpenId(def.id)} onHistory={() => setHistoryId(def.id)} onExport={() => setExportIds([def.id])} />
    );
  };
  const cards = (defs: IntegrationDef[]) => (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 1.5 }}>{defs.map(card)}</Box>
  );
  const slotHeader = (slot: SlotDef) => (
    <Box sx={{ mb: 1.5 }}>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700 }}>{slot.name}</Typography>
      <Typography variant="body2" color="text.secondary">{slot.summary}</Typography>
      <Box sx={{ mt: 0.5 }}><SlotStatusText summary={summarizeSlot(states, slot.id)} /></Box>
    </Box>
  );

  const needle = query.trim().toLowerCase();
  const search = needle
    ? sections.map((section) => ({ ...section, slots: section.slots.map((s) => ({ ...s, defs: s.defs.filter((def) => `${def.name} ${def.description} ${def.id} ${s.slot.name} ${section.group.name}`.toLowerCase().includes(needle)) })).filter((s) => s.defs.length > 0) }))
      .filter((section) => section.slots.length > 0)
    : null;
  const current = sections.find((section) => section.group.id === tab);
  const currentSlot = current ? current.slots.find((s) => s.slot.id === urlTabs.slot) ?? current.slots[0] : undefined;
  const openDef = openId ? getDef(openId) : undefined;
  const openState = openId ? stateOf(openId) : undefined;
  const activeIn = (section: Section) => section.slots.reduce((sum, s) => sum + s.defs.filter((def) => stateOf(def.id)?.enabled).length, 0);

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ alignItems: { md: 'center' } }}>
        <TextField size="small" placeholder="Search all integrations" value={query} onChange={(event) => setQuery(event.target.value)} sx={{ minWidth: { md: 280 } }}
          slotProps={{ htmlInput: { 'aria-label': 'Search all integrations' }, input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
        <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
          {stats.enabled} of {stats.total} active{stats.failing ? ` · ${stats.failing} failing` : ''}
        </Typography>
        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          <Button size="small" startIcon={<FileDownloadOutlined />} onClick={() => setExportIds('all')}>Download all</Button>
          <Button size="small" startIcon={<FileUploadOutlined />} onClick={() => fileInput.current?.click()}>Upload</Button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden aria-label="Upload integration settings" onChange={(event) => void pickFile(event)} />
          <Button size="small" startIcon={<HistoryOutlined />} onClick={() => setHistoryId('all')}>Test logs</Button>
          {target.scope === 'global' && <Button size="small" startIcon={<PostAddOutlined />} component={Link} to="/integration-requests">Integration requests</Button>}
        </Stack>
      </Stack>

      {search ? (
        <Stack spacing={2.5} aria-live="polite">
          {search.length === 0 && <Typography color="text.secondary">No integrations match “{query.trim()}”.</Typography>}
          {search.map((section) => (
            <Box key={section.group.id}>
              <Typography variant="overline" sx={{ fontWeight: 700, letterSpacing: '0.08em', color: 'text.secondary' }}>{section.group.name}</Typography>
              <Stack spacing={2}>
                {section.slots.map((s) => <Box key={s.slot.id}>{slotHeader(s.slot)}{cards(s.defs)}</Box>)}
              </Stack>
            </Box>
          ))}
        </Stack>
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : '220px minmax(0, 1fr)', gap: 2.5 }}>
          <Tabs
            orientation={narrow ? 'horizontal' : 'vertical'} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile value={tab}
            onChange={(_, value: GroupId | typeof OVERVIEW) => urlTabs.open(value)} aria-label="Integration groups"
            sx={groupTabsSx(narrow)}
          >
            {!only && <Tab value={OVERVIEW} label="In use" />}
            {sections.map((section) => {
              const active = activeIn(section);
              return (
                <Tab key={section.group.id} value={section.group.id} aria-label={`${section.group.name}, ${active} active`}
                  label={<Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', width: '100%', pr: 1 }}><span>{section.group.name}</span>{active > 0 && <Badge badgeContent={active} color="primary" sx={{ ml: 'auto', '& .MuiBadge-badge': { position: 'static', transform: 'none' } }} />}</Stack>} />
              );
            })}
          </Tabs>
          <Box sx={{ minWidth: 0 }}>
            {tab === OVERVIEW && (
              <InUseOverview groups={sections.map((section) => ({ group: section.group, slots: section.slots.map((s) => s.slot) }))} states={states}
                onOpen={(group, slot) => urlTabs.open(group, slot)} />
            )}
            {current && currentSlot && (
              <Stack spacing={1.5}>
                <Box>
                  <Typography variant="h6" component="h2">{current.group.name}</Typography>
                  <Typography variant="body2" color="text.secondary">{current.group.summary}</Typography>
                </Box>
                {current.slots.length > 1 && (
                  <Tabs value={currentSlot.slot.id} onChange={(_, value: SlotId) => urlTabs.openSlot(value)} variant="scrollable" scrollButtons="auto"
                    aria-label={`${current.group.name} slots`} sx={{ borderBottom: 1, borderColor: 'divider' }}>
                    {current.slots.map((s) => <Tab key={s.slot.id} value={s.slot.id} label={s.slot.name} />)}
                  </Tabs>
                )}
                <Box>{slotHeader(currentSlot.slot)}{cards(currentSlot.defs)}</Box>
              </Stack>
            )}
          </Box>
        </Box>
      )}

      {openDef && openState && <ConfigureDialog def={openDef} target={target} state={openState} onChange={onChange} onClose={() => setOpenId(null)} />}
      {historyId && (
        <TestHistoryDialog
          title={historyId === 'all' ? 'Test logs' : `Test history · ${getDef(historyId)?.name ?? historyId}`}
          path={historyId === 'all' ? `${scopePath(target)}/tests` : `${scopePath(target)}/${historyId}/tests`}
          fileName={historyId === 'all' ? `integration-tests-${target.scope}` : `integration-tests-${historyId}`}
          showIntegration={historyId === 'all'} onClose={() => setHistoryId(null)} />
      )}
      {exportIds && (
        <ExportDialog target={target} ids={exportIds === 'all' ? only?.slice() : exportIds}
          label={exportIds === 'all' ? 'Download all settings' : `Download ${getDef(exportIds[0] ?? '')?.name ?? ''} settings`} onClose={() => setExportIds(null)} />
      )}
      {upload && <ImportDialog target={target} loaded={upload} onClose={() => setUpload(null)} onImported={() => onReload?.()} />}
    </Stack>
  );
}
