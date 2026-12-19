/**
 * The React (MUI) renderer of SDUI screens, in the website theme of @dashapp/platform-ui (light and dark). One
 * component per node type, in a registry a portal can extend; unknown types render nothing.
 */
import { errorMessage, formatValue, Loading, Problem, TrendChart, tokens } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SearchIcon from '@mui/icons-material/Search';
import SendIcon from '@mui/icons-material/Send';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { ActionRunner, conditionSignals, evaluate, resolve, signalsIn, startFeed, type ActionHost } from './runtime.ts';
import { isObject, parseScreen, type Action, type ChatThread, type Condition, type Json, type ListItem, type ListPage, type Node, type Screen, type SignalBatch, type Tone } from './schema.ts';
import { asText, SignalBus, SignalStore, useSignal, useSignals } from './signals.ts';

// ---------- context ----------

export type Sdui = {
  store: SignalStore;
  bus: SignalBus;
  run: (actions: Action[] | undefined, event?: Json) => Promise<void>;
  get: <T>(url: string) => Promise<T>;
  registry: Registry;
};

const SduiContext = createContext<Sdui | null>(null);

export function useSdui(): Sdui {
  const v = useContext(SduiContext);
  if (!v) throw new Error('useSdui must be used inside an SDUI screen');
  return v;
}

export type NodeProps = Readonly<{ node: Node }>;
export type Registry = Record<string, ComponentType<NodeProps>>;

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const actions = (v: unknown): Action[] => (Array.isArray(v) ? (v as Action[]) : []);
const nodes = (v: unknown): Node[] => (Array.isArray(v) ? (v as Node[]).filter((n) => isObject(n) && typeof n.type === 'string') : []);

export const toneColor = (tone: unknown): string => {
  switch (tone) {
    case 'success': return tokens.success;
    case 'warning': return tokens.warning;
    case 'error': return tokens.error;
    case 'info': return tokens.violet;
    case 'accent': return tokens.accentText;
    default: return tokens.textSecondary;
  }
};

const toneBg = (tone: unknown): string => {
  switch (tone) {
    case 'success': return 'color-mix(in srgb, var(--dash-success) 12%, transparent)';
    case 'warning': return 'color-mix(in srgb, var(--dash-warning) 14%, transparent)';
    case 'error': return 'color-mix(in srgb, var(--dash-error) 12%, transparent)';
    case 'info': return tokens.violetSoft;
    case 'accent': return tokens.accentSoft;
    default: return tokens.raised;
  }
};

const severity = (tone: unknown): 'success' | 'info' | 'warning' | 'error' =>
  tone === 'success' || tone === 'warning' || tone === 'error' ? tone : 'info';

// ---------- the tree ----------

/** Renders a node when its `visibleWhen` holds; re-checks only when the signals it reads change. */
export function SduiNode({ node }: NodeProps) {
  const { store, registry } = useSdui();
  const names = useMemo(() => conditionSignals(node.visibleWhen), [node.visibleWhen]);
  useSignals(store, names);
  if (!evaluate(node.visibleWhen, store)) return null;
  const C = registry[node.type];
  if (!C) return null;
  return <C node={node} />;
}

function Children({ list }: Readonly<{ list: unknown }>) {
  return <>{nodes(list).map((n, i) => <SduiNode key={n.id ?? i} node={n} />)}</>;
}

function useEnabled(c: Condition | undefined): boolean {
  const { store } = useSdui();
  const names = useMemo(() => conditionSignals(c), [c]);
  useSignals(store, names);
  return evaluate(c, store);
}

// ---------- layout ----------

function Column({ node }: NodeProps) {
  return <Stack sx={{ gap: `${num(node.gap, 16)}px`, minWidth: 0 }}><Children list={node.children} /></Stack>;
}

function Row({ node }: NodeProps) {
  return (
    <Stack direction="row" sx={{ gap: `${num(node.gap, 8)}px`, alignItems: 'center', flexWrap: node.wrap ? 'wrap' : 'nowrap', minWidth: 0, '& > *': node.wrap ? { flex: '1 1 200px' } : {} }}>
      {nodes(node.children).map((n, i) => (
        <Box key={n.id ?? i} sx={{ minWidth: 0, flexGrow: n.grow ? 1 : 0 }}><SduiNode node={n} /></Box>
      ))}
    </Stack>
  );
}

function Grid({ node }: NodeProps) {
  return (
    <Box sx={{ display: 'grid', gap: `${num(node.gap, 12)}px`, gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${num(node.min, 220)}px), 1fr))` }}>
      <Children list={node.children} />
    </Box>
  );
}

function CardNode({ node }: NodeProps) {
  return (
    <Paper variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      {typeof node.title === 'string' && <Typography variant="h2" component="h2" sx={{ mb: 1.5 }}>{node.title}</Typography>}
      <Stack sx={{ gap: 1.5 }}><Children list={node.children} /></Stack>
    </Paper>
  );
}

function Section({ node }: NodeProps) {
  return (
    <Box component="section" sx={{ minWidth: 0 }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{str(node.title)}</Typography>
        <Children list={node.actions} />
      </Stack>
      <Stack sx={{ gap: 1.5 }}><Children list={node.children} /></Stack>
    </Box>
  );
}

// ---------- display ----------

function Text({ node }: NodeProps) {
  const text = str(node.text);
  switch (node.style) {
    case 'title': return <Typography variant="h1" component="h1">{text}</Typography>;
    case 'heading': return <Typography variant="h2" component="h2">{text}</Typography>;
    case 'caption': return <Typography variant="body2" color="text.secondary">{text}</Typography>;
    case 'label': return <Typography variant="caption" color="text.secondary" sx={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>{text}</Typography>;
    case 'mono': return <Typography sx={{ fontFamily: tokens.mono, fontSize: '0.8125rem' }}>{text}</Typography>;
    default: return <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap' }}>{text}</Typography>;
  }
}

export function ToneBadge({ text, tone }: Readonly<{ text: string; tone: unknown }>) {
  return <Chip size="small" label={text} sx={{ bgcolor: toneBg(tone), color: toneColor(tone), fontWeight: 600, height: 22 }} />;
}

function BadgeNode({ node }: NodeProps) {
  return <ToneBadge text={str(node.text)} tone={node.tone} />;
}

function Kpi({ node }: NodeProps) {
  const { run } = useSdui();
  const click = actions(node.onClick);
  const body = (
    <>
      <Typography variant="caption" color="text.secondary">{str(node.label)}</Typography>
      <Typography sx={{ fontSize: '1.5rem', fontWeight: 650, lineHeight: 1.3, color: node.tone && node.tone !== 'neutral' ? toneColor(node.tone) : 'text.primary' }}>{str(node.value)}</Typography>
      {typeof node.hint === 'string' && <Typography variant="caption" color="text.secondary">{node.hint}</Typography>}
    </>
  );
  return (
    <Paper
      variant="outlined"
      component={click.length ? 'button' : 'div'}
      onClick={click.length ? () => void run(click) : undefined}
      sx={{ p: 1.5, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', width: '100%', font: 'inherit', cursor: click.length ? 'pointer' : 'default', borderLeft: node.tone && node.tone !== 'neutral' ? `3px solid ${toneColor(node.tone)}` : undefined, '&:hover': click.length ? { bgcolor: tokens.hover } : {} }}
    >
      {body}
    </Paper>
  );
}

function ProgressNode({ node }: NodeProps) {
  const value = Math.round(num(node.value) * 100);
  return (
    <Box>
      <LinearProgress variant="determinate" value={value} aria-label={str(node.label, `${value}%`)} sx={{ height: 8, borderRadius: 4 }} />
      {typeof node.label === 'string' && <Typography variant="caption" color="text.secondary">{node.label}</Typography>}
    </Box>
  );
}

function KeyValue({ node }: NodeProps) {
  const items = Array.isArray(node.items) ? (node.items as Array<{ label: string; value: string }>) : [];
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 180px), 1fr))', gap: 1.5 }}>
      {items.map((i) => (
        <Box key={i.label} sx={{ minWidth: 0 }}>
          <Typography component="dt" variant="caption" color="text.secondary">{i.label}</Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, overflowWrap: 'anywhere' }}>{i.value || '—'}</Typography>
        </Box>
      ))}
    </Box>
  );
}

function Chart({ node }: NodeProps) {
  const labels = Array.isArray(node.labels) ? (node.labels as string[]) : [];
  const series = (Array.isArray(node.series) ? (node.series as Array<{ label: string; data: number[] }>) : []).map((s, i) => ({ key: `s${i}`, label: s.label, data: s.data }));
  const format = node.format === 'currency' || node.format === 'percent' ? node.format : 'number';
  return <TrendChart title={str(node.title, series.map((s) => s.label).join(', '))} type={node.kind === 'line' ? 'line' : 'bar'} axis="category" labels={labels} series={series} format={format} currency={str(node.currency) || undefined} height={220} />;
}

function Funnel({ node }: NodeProps) {
  const steps = Array.isArray(node.steps) ? (node.steps as Array<{ label: string; value: number; note?: string | null }>) : [];
  const top = Math.max(1, ...steps.map((s) => s.value));
  return (
    <Stack sx={{ gap: 1 }} role="list">
      {steps.map((s) => (
        <Box key={s.label} role="listitem">
          <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
            <Typography variant="body2">{s.label}</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatValue(s.value, 'number')}{s.note ? <Typography component="span" variant="caption" color="text.secondary"> · {s.note}</Typography> : null}</Typography>
          </Stack>
          <Box sx={{ height: 10, borderRadius: 1, bgcolor: tokens.raised, overflow: 'hidden' }}>
            <Box sx={{ height: '100%', width: `${(s.value / top) * 100}%`, bgcolor: tokens.violet, transition: 'width .3s' }} />
          </Box>
        </Box>
      ))}
    </Stack>
  );
}

function Timeline({ node }: NodeProps) {
  const { run } = useSdui();
  const items = Array.isArray(node.items) ? (node.items as Array<Record<string, unknown>>) : [];
  return (
    <Stack component="ol" sx={{ m: 0, p: 0, listStyle: 'none', gap: 0 }}>
      {items.map((i, n) => (
        <Stack key={n} component="li" direction="row" sx={{ gap: 1.5, alignItems: 'flex-start', py: 1, borderBottom: n < items.length - 1 ? `1px solid ${tokens.border}` : 'none' }}>
          {i.done ? <CheckCircleIcon fontSize="small" sx={{ color: tokens.success, mt: 0.25 }} /> : <RadioButtonUncheckedIcon fontSize="small" sx={{ color: toneColor(i.tone), mt: 0.25 }} />}
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{str(i.title)}</Typography>
            {typeof i.subtitle === 'string' && <Typography variant="caption" color="text.secondary">{i.subtitle}</Typography>}
          </Box>
          {typeof i.actionLabel === 'string' && <Button size="small" onClick={() => void run(actions(i.onClick))}>{i.actionLabel}</Button>}
        </Stack>
      ))}
    </Stack>
  );
}

function BannerNode({ node }: NodeProps) {
  return <Alert severity={severity(node.tone)} variant="outlined">{str(node.text)}</Alert>;
}

function EmptyNode({ node }: NodeProps) {
  return (
    <Box sx={{ py: 3, textAlign: 'center' }}>
      <Typography variant="body1" sx={{ fontWeight: 600 }}>{str(node.title)}</Typography>
      <Typography variant="body2" color="text.secondary">{str(node.text)}</Typography>
    </Box>
  );
}

function LinkNode({ node }: NodeProps) {
  const { run } = useSdui();
  return <Link component="button" type="button" underline="hover" onClick={() => void run(actions(node.onClick))} sx={{ alignSelf: 'flex-start', fontSize: '0.875rem' }}>{str(node.text)}</Link>;
}

// ---------- input ----------

function useFieldError(node: Node): string {
  const { store } = useSdui();
  const errors = useSignal(store, typeof node.errors === 'string' ? node.errors : undefined);
  return isObject(errors) && typeof node.field === 'string' ? asText((errors as Record<string, Json>)[node.field] ?? null) : '';
}

function TextFieldNode({ node }: NodeProps) {
  const { store } = useSdui();
  const bind = str(node.bind);
  const value = useSignal(store, bind);
  const error = useFieldError(node);
  const enabled = useEnabled(node.enabledWhen);
  return (
    <TextField
      label={str(node.label)}
      value={asText(value)}
      onChange={(e) => store.set(bind, e.target.value)}
      error={!!error}
      helperText={error || str(node.help) || undefined}
      type={node.inputType === 'number' || node.inputType === 'date' || node.inputType === 'email' ? node.inputType : 'text'}
      multiline={!!node.multiline}
      minRows={node.multiline ? 3 : undefined}
      disabled={!enabled}
      fullWidth
      slotProps={node.inputType === 'date' ? { inputLabel: { shrink: true } } : undefined}
    />
  );
}

function SelectNode({ node }: NodeProps) {
  const { store } = useSdui();
  const bind = str(node.bind);
  const value = useSignal(store, bind);
  const error = useFieldError(node);
  const options = Array.isArray(node.options) ? (node.options as Array<{ value: string; label: string }>) : [];
  return (
    <TextField select label={str(node.label)} value={asText(value)} onChange={(e) => store.set(bind, e.target.value)} error={!!error} helperText={error || undefined} fullWidth>
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

function ButtonNode({ node }: NodeProps) {
  const { store, run } = useSdui();
  const busy = useSignal(store, typeof node.busy === 'string' ? node.busy : undefined) === true;
  const enabled = useEnabled(node.enabledWhen);
  const variant = node.variant === 'secondary' ? 'outlined' : node.variant === 'text' ? 'text' : 'contained';
  return (
    <Button
      variant={variant}
      color={node.variant === 'danger' ? 'error' : 'primary'}
      disabled={!enabled || busy}
      onClick={() => void run(actions(node.onClick))}
      startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}
      sx={{ alignSelf: 'flex-start', whiteSpace: 'nowrap' }}
    >
      {str(node.label)}
    </Button>
  );
}

function TabsNode({ node }: NodeProps) {
  const { store } = useSdui();
  const bind = str(node.bind);
  const value = asText(useSignal(store, bind));
  const tabs = Array.isArray(node.tabs) ? (node.tabs as Array<{ id: string; label: string }>) : [];
  return (
    <Tabs value={tabs.some((t) => t.id === value) ? value : false} onChange={(_, v: string) => store.set(bind, v)} variant="scrollable" allowScrollButtonsMobile sx={{ borderBottom: `1px solid ${tokens.border}` }}>
      {tabs.map((t) => <Tab key={t.id} value={t.id} label={t.label} />)}
    </Tabs>
  );
}

// ---------- data ----------

/** Re-runs `load` when an event signal in `refreshOn` fires. */
function useRefreshOn(node: Node, load: () => void) {
  const { bus } = useSdui();
  const keys = Array.isArray(node.refreshOn) ? (node.refreshOn as string[]) : [];
  const key = keys.join('|');
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => (key ? bus.on(key.split('|'), () => ref.current()) : undefined), [bus, key]);
}

function ListNode({ node }: NodeProps) {
  const { store, get, run } = useSdui();
  const source = isObject(node.source) ? node.source : {};
  const url = str(source.url);
  const params = (source.params ?? {}) as Json;
  const search = isObject(node.search) ? (node.search as { bind: string; placeholder?: string }) : null;
  const filters = Array.isArray(node.filters) ? (node.filters as Array<{ bind: string; label: string; options: Array<{ value: string; label: string }> }>) : [];
  const watched = useMemo(() => signalsIn(params), [params]);
  const key = useSignals(store, watched);
  const pageSize = num(node.pageSize, 25);
  const [items, setItems] = useState<ListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  const [term, setTerm] = useState(() => (search ? asText(store.get(search.bind)) : ''));

  // The search box writes its signal after a pause, so typing does not fetch on every key.
  useEffect(() => {
    if (!search) return;
    const t = setTimeout(() => store.set(search.bind, term), 300);
    return () => clearTimeout(t);
  }, [term, search?.bind, store]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async (p: number, append: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const resolved = resolve(params, store);
      const q = new URLSearchParams();
      if (isObject(resolved)) for (const [k, v] of Object.entries(resolved)) if (v !== null && v !== '') q.set(k, asText(v as Json));
      q.set('page', String(p));
      q.set('pageSize', String(pageSize));
      const answer = await get<ListPage>(`${url}?${q.toString()}`);
      setItems((before) => (append ? [...before, ...answer.items] : answer.items));
      setTotal(answer.total);
      setPage(p);
    } catch (e) {
      setError(e instanceof Error ? e : new Error(errorMessage(e)));
    } finally {
      setLoading(false);
    }
  }, [url, key, pageSize, get, store]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { void load(1, false); }, [load, tick]);
  useRefreshOn(node, () => setTick((t) => t + 1));

  return (
    <Stack sx={{ gap: 1.5 }}>
      {(search || filters.length > 0) && (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          {search && (
            <TextField
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder={search.placeholder ?? 'Search'}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': search.placeholder ?? 'Search' } }}
              sx={{ flex: '1 1 220px' }}
            />
          )}
          {filters.map((f) => <ListFilter key={f.bind} filter={f} />)}
        </Stack>
      )}
      {error && <Problem error={error} retry={() => void load(1, false)} />}
      {!error && !loading && items.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>{str(node.empty, 'Nothing here yet.')}</Typography>}
      {items.length > 0 && (
        <Paper variant="outlined" component="ul" sx={{ m: 0, p: 0, listStyle: 'none', overflow: 'hidden' }}>
          {items.map((item, i) => (
            <Box component="li" key={item.id} sx={{ borderTop: i ? `1px solid ${tokens.border}` : 'none' }}>
              <Box
                component={item.onClick?.length ? 'button' : 'div'}
                onClick={item.onClick?.length ? () => void run(item.onClick) : undefined}
                sx={{ all: 'unset', boxSizing: 'border-box', display: 'flex', gap: 1.5, alignItems: 'center', width: '100%', px: 2, py: 1.25, cursor: item.onClick?.length ? 'pointer' : 'default', '&:hover': item.onClick?.length ? { bgcolor: tokens.hover } : {}, '&:focus-visible': { outline: `2px solid ${tokens.focus}`, outlineOffset: -2 } }}
              >
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</Typography>
                  {item.subtitle && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{item.subtitle}</Typography>}
                  {item.meta && item.meta.length > 0 && <Typography variant="caption" color="text.secondary">{item.meta.join(' · ')}</Typography>}
                  {typeof item.progress === 'number' && <LinearProgress variant="determinate" value={item.progress * 100} sx={{ mt: 0.5, height: 4, borderRadius: 2, maxWidth: 240 }} aria-label={`${Math.round(item.progress * 100)}%`} />}
                </Box>
                <Stack sx={{ alignItems: 'flex-end', gap: 0.5, flexShrink: 0 }}>
                  {item.trailing && <Typography variant="body2" sx={{ fontWeight: 600 }}>{item.trailing}</Typography>}
                  {item.badge && <ToneBadge text={item.badge.text} tone={item.badge.tone} />}
                </Stack>
              </Box>
            </Box>
          ))}
        </Paper>
      )}
      {loading && <Loading />}
      {!loading && items.length < total && <Button onClick={() => void load(page + 1, true)} sx={{ alignSelf: 'center' }}>Load more ({total - items.length})</Button>}
    </Stack>
  );
}

function ListFilter({ filter }: Readonly<{ filter: { bind: string; label: string; options: Array<{ value: string; label: string }> } }>) {
  const { store } = useSdui();
  const value = asText(useSignal(store, filter.bind));
  return (
    <TextField select label={filter.label} value={value} onChange={(e) => store.set(filter.bind, e.target.value)} sx={{ minWidth: 160 }}>
      {filter.options.map((o) => <MenuItem key={o.value || 'all'} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

function formatAt(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? at : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function Chat({ node }: NodeProps) {
  const { store, get, run } = useSdui();
  const url = str(isObject(node.source) ? node.source.url : '');
  const send = isObject(node.send) ? (node.send as { url: string; bind: string; busy?: string }) : null;
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const draft = useSignal(store, send?.bind);
  const busy = useSignal(store, send?.busy) === true;
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    try {
      setThread(await get<ChatThread>(url));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e : new Error(errorMessage(e)));
    }
  }, [get, url]);
  useEffect(() => { void load(); }, [load]);
  useRefreshOn(node, () => void load());
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }); }, [thread?.messages.length]);
  const submit = () => {
    if (!send || !asText(draft).trim()) return;
    void run([{ type: 'request', method: 'POST', url: send.url, body: { body: `$signal:${send.bind}` }, busy: send.busy, onSuccess: [{ type: 'set', signal: send.bind, value: '' }] }]).then(load);
  };
  return (
    <Paper variant="outlined" sx={{ display: 'flex', flexDirection: 'column', minHeight: 260 }}>
      <Stack sx={{ gap: 1.25, p: 2, flexGrow: 1, maxHeight: 520, overflowY: 'auto' }} role="log" aria-live="polite" aria-label="Conversation">
        {error && <Problem error={error} retry={() => void load()} />}
        {!thread && !error && <Loading />}
        {thread?.messages.map((m) => (
          <Box key={m.id} sx={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '80%' }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: m.mine ? 'right' : 'left' }}>
              {m.mine ? 'You' : m.authorName}{m.role === 'team' && !m.mine ? ' · DashApp team' : ''} · {formatAt(m.at)}
            </Typography>
            <Box sx={{ px: 1.5, py: 1, borderRadius: 2, bgcolor: m.mine ? tokens.button : tokens.raised, color: m.mine ? tokens.onButton : tokens.text, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.875rem' }}>{m.body}</Box>
          </Box>
        ))}
        <div ref={end} />
      </Stack>
      {send && thread?.canSend !== false && (
        <Stack direction="row" component="form" onSubmit={(e) => { e.preventDefault(); submit(); }} sx={{ gap: 1, p: 1.5, borderTop: `1px solid ${tokens.border}`, alignItems: 'flex-end' }}>
          <TextField
            value={asText(draft)}
            onChange={(e) => store.set(send.bind, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
            placeholder={str(node.placeholder, 'Write a message')}
            multiline
            maxRows={6}
            fullWidth
            slotProps={{ htmlInput: { 'aria-label': 'Message' } }}
          />
          <Button type="submit" variant="contained" disabled={busy || !asText(draft).trim()} aria-label="Send" sx={{ minWidth: 44 }}>
            {busy ? <CircularProgress size={16} color="inherit" /> : <SendIcon fontSize="small" />}
          </Button>
        </Stack>
      )}
      {thread?.canSend === false && <Typography variant="caption" color="text.secondary" sx={{ p: 1.5, borderTop: `1px solid ${tokens.border}` }}>This conversation is closed.</Typography>}
    </Paper>
  );
}

export const defaultRegistry: Registry = {
  column: Column,
  row: Row,
  grid: Grid,
  card: CardNode,
  section: Section,
  text: Text,
  badge: BadgeNode,
  kpi: Kpi,
  progress: ProgressNode,
  keyValue: KeyValue,
  chart: Chart,
  funnel: Funnel,
  timeline: Timeline,
  list: ListNode,
  textField: TextFieldNode,
  select: SelectNode,
  button: ButtonNode,
  tabs: TabsNode,
  chat: Chat,
  banner: BannerNode,
  empty: EmptyNode,
  divider: () => <Divider />,
  link: LinkNode,
};

// ---------- the screen ----------

export type Fetcher = ActionHost['fetch'];

export type SduiScreenProps = Readonly<{
  /** `GET` base of the screens: the route is appended (`/api/o/acme/client/screens`). */
  screensUrl: string;
  route: string;
  /** The long-poll endpoint of server signals; leave out for no live updates. */
  signalsUrl?: string;
  fetcher: Fetcher;
  navigate: (route: string) => void;
  back?: () => void;
  switchOrg?: (org: string) => void;
  registry?: Registry;
  /** Called with each loaded screen (to set the page title). */
  onScreen?: (screen: Screen) => void;
}>;

type Confirming = { title: string; text: string; label: string; done: (ok: boolean) => void };

/** Loads and renders the screen at `route`, runs its actions and listens to server signals while open. */
export function SduiScreen({ screensUrl, route, signalsUrl, fetcher, navigate, back, switchOrg, registry, onScreen }: SduiScreenProps) {
  const store = useMemo(() => new SignalStore(), []);
  const bus = useMemo(() => new SignalBus(), []);
  const [screen, setScreen] = useState<Screen | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: Tone; key: number } | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [tick, setTick] = useState(0);
  const loaded = useRef<string | null>(null);

  const get = useCallback(async <T,>(url: string): Promise<T> => {
    const a = await fetcher('GET', url, undefined);
    if (!a.ok) throw new Error(isObject(a.data) && typeof a.data.error === 'string' ? a.data.error : 'This could not be loaded. Try again.');
    return a.data as T;
  }, [fetcher]);

  const host = useMemo<ActionHost>(() => ({
    fetch: fetcher,
    navigate,
    back: back ?? (() => window.history.back()),
    reload: () => setTick((t) => t + 1),
    toast: (text, tone) => setToast({ text, tone, key: Date.now() }),
    // Same tab: a payment page returns here when done, and a browser blocks a new tab opened after a request.
    openUrl: (url) => { if (/^https:\/\//.test(url)) window.location.assign(url); },
    switchOrg: switchOrg ?? (() => {}),
    confirm: (title, text, label) => new Promise<boolean>((done) => setConfirming({ title, text, label, done })),
  }), [fetcher, navigate, back, switchOrg]);
  const runner = useMemo(() => new ActionRunner(store, bus, host), [store, bus, host]);
  const run = useCallback((list: Action[] | undefined, event: Json = null) => runner.run(list, event), [runner]);

  useEffect(() => {
    let live = true;
    setError(null);
    get<unknown>(`${screensUrl}/${route}`)
      .then((value) => {
        if (!live) return;
        const s = parseScreen(value);
        store.seed(s.state ?? {}, loaded.current === route);
        loaded.current = route;
        setScreen(s);
        onScreen?.(s);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e : new Error(errorMessage(e))));
    return () => { live = false; };
  }, [get, screensUrl, route, tick, store]); // eslint-disable-line react-hooks/exhaustive-deps

  // The screen's own handlers of server signals (`on`).
  useEffect(() => {
    const on = screen?.on ?? {};
    const offs = Object.entries(on).map(([key, list]) => bus.on([key], (_, data) => void runner.run(list, data)));
    return () => offs.forEach((off) => off());
  }, [screen, bus, runner]);

  useEffect(() => {
    if (!signalsUrl) return;
    const feed = startFeed(signalsUrl, bus, (url) => get<SignalBatch>(url));
    return () => feed.stop();
  }, [signalsUrl, bus, get]);

  const value = useMemo<Sdui>(() => ({ store, bus, run, get, registry: { ...defaultRegistry, ...registry } }), [store, bus, run, get, registry]);

  let body: ReactNode;
  if (error) body = <Problem error={error} retry={() => setTick((t) => t + 1)} />;
  else if (!screen || loaded.current !== route) body = <Loading />;
  else body = <SduiNode node={screen.root} />;

  return (
    <SduiContext.Provider value={value}>
      {body}
      <Snackbar open={!!toast} key={toast?.key} autoHideDuration={4000} onClose={() => setToast(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={severity(toast?.tone)} variant="filled" onClose={() => setToast(null)}>{toast?.text}</Alert>
      </Snackbar>
      <Dialog open={!!confirming} onClose={() => { confirming?.done(false); setConfirming(null); }}>
        <DialogTitle>{confirming?.title}</DialogTitle>
        {confirming?.text && <DialogContent><DialogContentText>{confirming.text}</DialogContentText></DialogContent>}
        <DialogActions>
          <Button onClick={() => { confirming?.done(false); setConfirming(null); }}>Cancel</Button>
          <Button variant="contained" onClick={() => { confirming?.done(true); setConfirming(null); }}>{confirming?.label}</Button>
        </DialogActions>
      </Dialog>
    </SduiContext.Provider>
  );
}

/** The same-origin fetcher of a portal: JSON, `x-portal-request` on writes, the session cookie. */
export const browserFetcher: Fetcher = async (method, url, body) => {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (method !== 'GET') headers['x-portal-request'] = '1';
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(url, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) });
  const text = res.status === 204 ? '' : await res.text();
  let data: Json = null;
  try { data = text ? (JSON.parse(text) as Json) : null; } catch { data = null; }
  if (res.status === 401 && isObject(data) && typeof data.login === 'string') {
    const login = new URL(data.login);
    login.searchParams.set('return', window.location.href);
    window.location.assign(login.toString());
  }
  return { ok: res.ok, status: res.status, data };
};
