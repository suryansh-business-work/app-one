/** Pieces every shop page shares: who may act, addresses inside a section, forms, the product picker, photos and timelines. */
import { canManage, Card, Empty, errorMessage, fileUrl, FormDialog, formatDateTime, formatMoney, KeyValues, Loading, notifyError, notifySuccess, orgApi, Problem, sectionPath, StatusChip, useApi, useChoices, useDebounced, usePortal, withQuery } from '@dashapp/platform-ui';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import Autocomplete from '@mui/material/Autocomplete';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { ADDRESS_PARTS, isAmount, type Address, type Level, type Levels, type TimelineEvent } from './api.ts';
import { toneOf } from './labels.ts';

/** The open shop. `manager`: an owner or admin of the organization, who may also give money and points away, delete and change settings. */
export function useShop() {
  const { session, org } = usePortal();
  return { org: org.slug, manager: canManage(session, org), api: `${orgApi(org.slug)}/shop` };
}

/** The parts of the address under a section (`/o/acme/orders/o1/edit` is `['o1', 'edit']`) and a way to move inside it. */
export function useSection(id: string) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const base = sectionPath(org.slug, id);
  const parts = useLocation().pathname.slice(base.length).split('/').filter(Boolean).map(decodeURIComponent);
  return { base, parts, go: (to: string, replace = false) => navigate(`${base}${to}`, { replace }) };
}

/** Nothing lives at this address. */
export function Missing({ onBack }: Readonly<{ onBack: () => void }>) {
  return (
    <Stack spacing={1.5} sx={{ alignItems: 'flex-start', py: 4 }}>
      <Typography variant="h1">Page not found</Typography>
      <Typography color="text.secondary">There is nothing at this address. The record may have been deleted, or the link is wrong.</Typography>
      <Button variant="contained" color="inherit" onClick={onBack}>Back to the list</Button>
    </Stack>
  );
}

/** A link to a record's page in another section. */
export function RecordLink({ section, id, children }: Readonly<{ section: string; id: string; children: ReactNode }>) {
  const { org } = usePortal();
  return <Link component={RouterLink} to={`${sectionPath(org.slug, section)}/${encodeURIComponent(id)}`}>{children}</Link>;
}

type ApiState<T> = { data: T | null; error: Error | null; reload: () => void };

/** Loading, the error, or the page for what was loaded. */
export function Loaded<T>({ state, children }: Readonly<{ state: ApiState<T>; children: (data: T) => ReactNode }>) {
  if (state.error) return <Problem error={state.error} retry={state.reload} />;
  return state.data ? <>{children(state.data)}</> : <Loading />;
}

/** Runs something a button started: a toast says how it went. Resolves to whether it worked. */
export async function act(work: () => Promise<unknown>, done: string): Promise<boolean> {
  try {
    await work();
    notifySuccess(done);
    return true;
  } catch (error) {
    notifyError(errorMessage(error));
    return false;
  }
}

/** A record's choice (a status, a reason) as a coloured label, named as the organization names it. */
export function ChoiceChip({ module, field, value }: Readonly<{ module: string; field: string; value: unknown }>) {
  const { label } = useChoices(module, field);
  return value ? <StatusChip label={label(value)} tone={toneOf(String(value))} /> : null;
}

/** A product's photo, or an empty frame. */
export function Photo({ id, size = 40 }: Readonly<{ id?: string | null; size?: number }>) {
  const { org } = useShop();
  return <Avatar variant="rounded" src={id ? fileUrl(org, id) : undefined} alt="" sx={{ width: size, height: size, bgcolor: 'action.hover', color: 'text.disabled' }}><ImageOutlined fontSize="small" /></Avatar>;
}

// ---- Form fields ----

export type Errors = Record<string, string>;

type FieldProps = Readonly<{
  label: string; value: string; onChange: (value: string) => void; error?: string; help?: string; type?: string; required?: boolean; multiline?: boolean; disabled?: boolean;
}>;

export function Field({ label, value, onChange, error, help, type, required, multiline, disabled }: FieldProps) {
  return (
    <TextField label={label} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error ?? help} type={type}
      required={required} multiline={multiline} minRows={multiline ? 2 : undefined} disabled={disabled} size="small" fullWidth />
  );
}

type Option = { value: string; label: string };

/** A drop-down. `empty` names the choice of nothing. */
export function Choice({ label, value, onChange, options, error, help, empty }: Readonly<{
  label: string; value: string; onChange: (value: string) => void; options: readonly Option[]; error?: string; help?: string; empty?: string;
}>) {
  return (
    <TextField select label={label} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error ?? help} size="small" fullWidth>
      {empty && <MenuItem value="">{empty}</MenuItem>}
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

export function Toggle({ label, value, onChange, help, disabled }: Readonly<{ label: string; value: boolean; onChange: (value: boolean) => void; help?: string; disabled?: boolean }>) {
  return (
    <Box>
      <FormControlLabel control={<Switch size="small" checked={value} onChange={(e) => onChange(e.target.checked)} />} label={label} disabled={disabled} />
      {help && <FormHelperText sx={{ mt: 0 }}>{help}</FormHelperText>}
    </Box>
  );
}

/** Fields side by side on wide screens. */
export function Row({ children, columns = 2 }: Readonly<{ children: ReactNode; columns?: number }>) {
  return <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: `repeat(${columns}, minmax(0, 1fr))` }, gap: 1.5, alignItems: 'start' }}>{children}</Box>;
}

const ADDRESS_LABELS: Record<keyof Address, string> = {
  name: 'Name on the parcel', phone: 'Phone at the address', line1: 'Address', line2: 'Address, second line', city: 'City', region: 'State or region', postalCode: 'Postal code', country: 'Country',
};

/** The fields of one address. `group` keeps two addresses on a page apart ("Billing"). */
export function AddressFields({ value, onChange, group, errors = {} }: Readonly<{ value: Address; onChange: (value: Address) => void; group: string; errors?: Errors }>) {
  return (
    <Box role="group" aria-label={group}>
      <Row>
        {ADDRESS_PARTS.map((part) => (
          <Field key={part} label={ADDRESS_LABELS[part]} value={value[part]} onChange={(v) => onChange({ ...value, [part]: v })} error={errors[part]} />
        ))}
      </Row>
    </Box>
  );
}

export const isEmptyAddress = (a: Address): boolean => ADDRESS_PARTS.every((part) => !a[part].trim());

/** An address as it goes on a parcel, one part per line. */
export function AddressText({ value }: Readonly<{ value: Address }>) {
  const lines = [value.name, value.line1, value.line2, [value.city, value.region, value.postalCode].filter(Boolean).join(', '), value.country, value.phone].filter(Boolean);
  if (!lines.length) return <Typography variant="body2" color="text.secondary">No address.</Typography>;
  return <Typography variant="body2" component="address" sx={{ fontStyle: 'normal', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{lines.join('\n')}</Typography>;
}

// ---- A dialog that asks for a few values ----

export type Ask = {
  key: string; label: string; help?: string; required?: boolean;
  /** Plain text when left out. `amount` takes two decimals. A `switch` needs its value in the dialog's `start`. */
  kind?: 'long' | 'amount' | 'choice' | 'switch';
  /** Of a `choice`. */
  options?: readonly Option[];
  /** Shown only while this is true. */
  when?: (values: Answers) => boolean;
};
export type Answers = Record<string, string | boolean>;

function problemOf(ask: Ask, value: string): string | null {
  if (!value.trim()) return ask.required ? 'Fill this in.' : null;
  if (ask.kind === 'amount' && !isAmount(value)) return 'Enter an amount such as 120 or 99.50.';
  return null;
}

/** Asks for a few values, then runs `onSubmit` and closes. What the server refuses shows under its field. */
export function AskDialog({ title, description, asks, start = {}, submitLabel, danger, onSubmit, onClose }: Readonly<{
  title: string; description?: ReactNode; asks: readonly Ask[]; start?: Answers; submitLabel: string; danger?: boolean;
  onSubmit: (values: Answers) => Promise<unknown>; onClose: () => void;
}>) {
  const [values, setValues] = useState<Answers>(() => Object.fromEntries(asks.map((a) => [a.key, start[a.key] ?? ''])));
  const [errors, setErrors] = useState<Errors>({});
  const shown = asks.filter((a) => !a.when || a.when(values));
  const set = (key: string) => (value: string | boolean) => setValues((now) => ({ ...now, [key]: value }));

  const submit = async () => {
    const found = Object.fromEntries(shown.flatMap((a) => {
      const problem = problemOf(a, String(values[a.key]));
      return problem ? [[a.key, problem]] : [];
    }));
    setErrors(found);
    if (Object.keys(found).length) return;
    await onSubmit(values);
    onClose();
  };

  return (
    <FormDialog title={title} description={description} submitLabel={submitLabel} danger={danger} onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      {shown.map((a) => {
        if (a.kind === 'switch') return <Toggle key={a.key} label={a.label} value={values[a.key] === true} onChange={set(a.key)} help={a.help} />;
        const common = { label: a.label, value: String(values[a.key]), onChange: set(a.key), error: errors[a.key], help: a.help };
        return a.kind === 'choice'
          ? <Choice key={a.key} {...common} options={a.options!} empty={a.required ? undefined : 'Not set'} />
          : <Field key={a.key} {...common} required={a.required} multiline={a.kind === 'long'} />;
      })}
    </FormDialog>
  );
}

// ---- Products ----

export const nameOf = (level: Pick<Level, 'name' | 'label'>): string => (level.label ? `${level.name} (${level.label})` : level.name);

/** Finds a product to sell, return or count by its name, SKU or barcode; scanning a barcode and Enter picks it. */
export function VariantPicker({ label, onPick, activeOnly }: Readonly<{ label: string; onPick: (level: Level) => void; activeOnly?: boolean }>) {
  const { api } = useShop();
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const q = useDebounced(typed, 250);
  const found = useApi<Levels>(open ? withQuery(`${api}/stock`, new URLSearchParams({ q, pageSize: '20', ...(activeOnly ? { active: 'true' } : {}) }).toString()) : null);
  return (
    <Autocomplete<Level>
      options={found.data?.items ?? []} value={null} inputValue={typed} size="small" fullWidth autoHighlight blurOnSelect
      open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} loading={found.loading}
      filterOptions={(all) => all} getOptionLabel={nameOf} getOptionKey={(o) => o.variant} noOptionsText={found.error ? found.error.message : 'No product matches.'}
      onInputChange={(_, next, reason) => setTyped(reason === 'input' ? next : '')}
      // Never null: nothing stays chosen, so there is nothing to clear.
      onChange={(_, level) => onPick(level!)}
      renderOption={({ key, ...props }, o) => (
        <li key={key} {...props}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0, width: '100%' }}>
            <Photo id={o.image} size={32} />
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography variant="body2" noWrap>{nameOf(o)}</Typography>
              <Typography variant="caption" color="text.secondary">{o.sku} · {formatMoney(o.price)} · {o.state === 'not-tracked' ? 'stock not tracked' : `${o.stock} in stock`}</Typography>
            </Box>
          </Stack>
        </li>
      )}
      renderInput={(params) => <TextField {...params} label={label} placeholder="Name, SKU or barcode" />}
    />
  );
}

// ---- What happened ----

/** The history of an order or return, newest first. */
export function Timeline({ events }: Readonly<{ events: readonly TimelineEvent[] }>) {
  if (!events.length) return <Empty>Nothing happened yet.</Empty>;
  return (
    <Stack component="ol" spacing={1.25} sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {events.toReversed().map((e, i) => (
        <Box component="li" key={`${e.at}-${i}`} sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.25 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{e.text}</Typography>
          {e.note && <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{e.note}</Typography>}
          <Typography variant="caption" color="text.secondary">{formatDateTime(e.at)}{e.by && ` · ${e.by}`}</Typography>
        </Box>
      ))}
    </Stack>
  );
}

/** A card of labels and values that leaves out what is empty. */
export function Facts({ title, items, columns = 2 }: Readonly<{ title: string; items: Array<[string, ReactNode]>; columns?: number }>) {
  return <Card title={title}><KeyValues items={items.filter(([, value]) => value !== '' && value !== null && value !== undefined)} columns={columns} /></Card>;
}
