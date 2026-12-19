/**
 * Membership: the plans members can join (price, billing, a badge, a colour) and the benefits table that compares
 * them, one row per benefit and one column per plan. A plan's key names its column, so it cannot change later.
 */
import { Card, check, formatMoney, FormDialog, moneyLabel, ScrollBox, SectionHeader, StatusChip, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { allPath, bool, createRecord, deleteRecord, jsonObject, num, str, updateRecord, type Page } from './api.ts';
import { Empty, Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
import { benefitSchema, keyOf, planSchema } from './schemas.ts';

export const BILLING: Record<string, string> = { free: 'Free', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly', 'one-time': 'One time' };

/** What a plan's card says it costs: its own label, else the price and the billing. */
export function priceText(v: PortalRecord['values']): string {
  if (str(v.priceLabel)) return str(v.priceLabel);
  const billing = str(v.billing);
  const price = num(v.price);
  if (billing === 'free' || price === 0) return 'Free';
  if (price === null) return '—';
  const per = { monthly: ' / month', quarterly: ' / quarter', yearly: ' / year' }[billing] ?? '';
  return `${formatMoney(price)}${per}`;
}

const byOrder = (a: PortalRecord, b: PortalRecord) => (num(a.values.sortOrder) ?? 0) - (num(b.values.sortOrder) ?? 0) || str(a.values.name ?? a.values.label).localeCompare(str(b.values.name ?? b.values.label));

// ---- Plans ----

export function Plans({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const plans = useApi<Page>(allPath(org.slug, 'membership-plans', 'sortOrder'));
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PortalRecord | null>(null);

  if (plans.loading && !plans.data) return <Loading />;
  if (plans.error && !plans.data) return <Problem error={plans.error} retry={plans.reload} />;
  const items = [...(plans.data?.items ?? [])].sort(byOrder);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="The plans people can join, in the order they are shown."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New plan</Button>}
      />
      {!manager && <ReadOnly />}
      {items.length === 0 ? <Card><Empty>No plans yet.</Empty></Card> : (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' } }}>
          {items.map((p) => (
            <Card
              key={p.id}
              title={str(p.values.name)}
              action={manager && (
                <Stack direction="row" spacing={0.5}>
                  <Button size="small" color="inherit" onClick={() => setEditing(p)} aria-label={`Edit ${str(p.values.name)}`}>Edit</Button>
                  <Button size="small" color="error" onClick={() => setDeleting(p)} aria-label={`Delete ${str(p.values.name)}`}>Delete</Button>
                </Stack>
              )}
            >
              <Stack spacing={1} sx={{ borderTop: 4, borderColor: str(p.values.accentColor) || 'divider', pt: 1 }}>
                <Stack direction="row" spacing={1}>
                  {str(p.values.badgeLabel) && <StatusChip label={str(p.values.badgeLabel)} tone="info" />}
                  {!bool(p.values.active) && <StatusChip label="Hidden" />}
                </Stack>
                <Typography variant="h2" component="p">{priceText(p.values)}</Typography>
                {str(p.values.priceNote) && <Typography variant="caption" color="text.secondary">{str(p.values.priceNote)}</Typography>}
                {str(p.values.tagline) && <Typography variant="body2">{str(p.values.tagline)}</Typography>}
                <Typography variant="caption" color="text.secondary">Key: {str(p.values.key)} · {BILLING[str(p.values.billing)] ?? 'Not set'}</Typography>
              </Stack>
            </Card>
          ))}
        </Box>
      )}
      {editing && (
        <PlanDialog
          plan={editing === 'new' ? null : editing}
          nextOrder={items.length}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            plans.reload();
          }}
        />
      )}
      {deleting && (
        <FormDialog
          title="Delete plan"
          description={`Delete “${str(deleting.values.name)}”? Its column leaves the benefits table; subscribers keep their records.`}
          submitLabel="Delete"
          busyLabel="Deleting…"
          danger
          onClose={() => setDeleting(null)}
          onSubmit={async () => {
            await deleteRecord(org.slug, 'membership-plans', deleting);
            setDeleting(null);
            plans.reload();
          }}
        >
          <span />
        </FormDialog>
      )}
    </Stack>
  );
}

type PlanDraft = {
  name: string; key: string; tagline: string; priceLabel: string; priceNote: string; price: string; billing: string;
  badgeLabel: string; accentColor: string; ctaLabel: string; sortOrder: string; active: boolean;
};

export function PlanDialog({ plan, nextOrder, onClose, onDone }: Readonly<{ plan: PortalRecord | null; nextOrder: number; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const v = plan?.values ?? {};
  const [draft, setDraft] = useState<PlanDraft>({
    name: str(v.name), key: str(v.key), tagline: str(v.tagline), priceLabel: str(v.priceLabel), priceNote: str(v.priceNote),
    price: num(v.price) === null ? '' : String(num(v.price)), billing: str(v.billing) || 'monthly', badgeLabel: str(v.badgeLabel),
    accentColor: str(v.accentColor), ctaLabel: str(v.ctaLabel), sortOrder: String(num(v.sortOrder) ?? nextOrder), active: plan ? bool(v.active) : true,
  });
  const [keyTouched, setKeyTouched] = useState(Boolean(plan));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof PlanDraft) => text((value) => setDraft((d) => ({ ...d, [key]: value })));
  const field = (key: keyof PlanDraft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );

  return (
    <FormDialog
      title={plan ? 'Edit plan' : 'New plan'}
      submitLabel={plan ? 'Save' : 'Add plan'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const input = {
          ...draft,
          price: draft.price.trim() === '' ? null : Number(draft.price),
          sortOrder: draft.sortOrder.trim() === '' ? 0 : Number(draft.sortOrder),
        };
        const checked = check(planSchema, input);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        if (plan) await updateRecord(org.slug, 'membership-plans', plan, checked.value);
        else await createRecord(org.slug, 'membership-plans', checked.value);
        onDone();
      }}
    >
      <TextField
        label="Name"
        value={draft.name}
        onChange={text((name) => setDraft((d) => ({ ...d, name, key: keyTouched ? d.key : keyOf(name).slice(0, 40) })))}
        error={Boolean(errors.name)}
        helperText={errors.name}
        size="small"
        fullWidth
      />
      <TextField
        label="Key"
        value={draft.key}
        disabled={Boolean(plan)}
        onChange={text((key) => {
          setKeyTouched(true);
          setDraft((d) => ({ ...d, key }));
        })}
        error={Boolean(errors.key)}
        helperText={errors.key ?? 'Names the plan’s column in the benefits table; it cannot change later.'}
        size="small"
        fullWidth
      />
      {field('tagline', 'Tagline')}
      <Stack direction="row" spacing={1}>
        {field('price', moneyLabel('Price ({currency})'), { slotProps: { htmlInput: { inputMode: 'decimal' } } })}
        <TextField select label="Billing" value={draft.billing} onChange={set('billing')} size="small" fullWidth>
          {Object.entries(BILLING).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>
      </Stack>
      {field('priceLabel', 'Price label', { helperText: errors.priceLabel ?? 'Shown instead of the price, e.g. “499 a month”' })}
      {field('priceNote', 'Price note')}
      <Stack direction="row" spacing={1}>
        {field('badgeLabel', 'Badge')}
        {field('accentColor', 'Colour', { placeholder: '#5B3DF5' })}
      </Stack>
      <Stack direction="row" spacing={1}>
        {field('ctaLabel', 'Button text')}
        {field('sortOrder', 'Order', { slotProps: { htmlInput: { inputMode: 'numeric' } } })}
      </Stack>
      <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />} label="Shown to people" />
    </FormDialog>
  );
}

// ---- Benefits ----

/** The benefit's cell for each plan key: "" when the plan does not include it. */
export const cellsOf = (b: PortalRecord): Record<string, string> => {
  const raw = jsonObject<Record<string, unknown>>(b.values.cells);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v === true ? '✓' : typeof v === 'string' ? v : '']));
};

/** Benefits by group, in order: the group order is that of each group's first benefit. */
export function grouped(benefits: PortalRecord[]): Array<[string, PortalRecord[]]> {
  const out = new Map<string, PortalRecord[]>();
  for (const b of [...benefits].sort(byOrder)) {
    const g = str(b.values.group) || 'Other';
    out.set(g, [...(out.get(g) ?? []), b]);
  }
  return [...out.entries()];
}

export function Benefits({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const plans = useApi<Page>(allPath(org.slug, 'membership-plans', 'sortOrder'));
  const benefits = useApi<Page>(allPath(org.slug, 'membership-benefits', 'sortOrder'));
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PortalRecord | null>(null);

  if ((plans.loading && !plans.data) || (benefits.loading && !benefits.data)) return <Loading />;
  if (plans.error && !plans.data) return <Problem error={plans.error} retry={plans.reload} />;
  if (benefits.error && !benefits.data) return <Problem error={benefits.error} retry={benefits.reload} />;
  const columns = [...(plans.data?.items ?? [])].sort(byOrder);
  const rows = grouped(benefits.data?.items ?? []);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="What each plan includes. Leave a cell empty when the plan does not include the benefit; write ✓ or a short note when it does."
        actions={manager && <Button variant="contained" color="inherit" disabled={columns.length === 0} onClick={() => setEditing('new')}>New benefit</Button>}
      />
      {!manager && <ReadOnly />}
      <Card>
        {columns.length === 0 ? <Empty>Add a plan first: each plan is a column here.</Empty> : rows.length === 0 ? <Empty>No benefits yet.</Empty> : (
          <ScrollBox label="Benefits">
            <Table size="small" aria-label="Benefits">
              <TableHead>
                <TableRow>
                  <TableCell>Benefit</TableCell>
                  {columns.map((p) => <TableCell key={p.id} align="center">{str(p.values.name)}</TableCell>)}
                  {manager && <TableCell />}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map(([group, items]) => [
                  <TableRow key={`g-${group}`}>
                    <TableCell colSpan={columns.length + (manager ? 2 : 1)} sx={{ fontWeight: 600, bgcolor: 'action.hover' }}>{group}</TableCell>
                  </TableRow>,
                  ...items.map((b) => {
                    const cells = cellsOf(b);
                    return (
                      <TableRow key={b.id}>
                        <TableCell>{str(b.values.label)}{!bool(b.values.active) && <Box component="span" sx={{ ml: 1 }}><StatusChip label="Off" /></Box>}</TableCell>
                        {columns.map((p) => <TableCell key={p.id} align="center">{cells[str(p.values.key)] || '—'}</TableCell>)}
                        {manager && (
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                            <Button size="small" color="inherit" onClick={() => setEditing(b)} aria-label={`Edit ${str(b.values.label)}`}>Edit</Button>
                            <Button size="small" color="error" onClick={() => setDeleting(b)} aria-label={`Delete ${str(b.values.label)}`}>Delete</Button>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  }),
                ])}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {editing && (
        <BenefitDialog
          benefit={editing === 'new' ? null : editing}
          plans={columns}
          groups={rows.map(([g]) => g)}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            benefits.reload();
          }}
        />
      )}
      {deleting && (
        <FormDialog
          title="Delete benefit"
          description={`Delete “${str(deleting.values.label)}” from every plan?`}
          submitLabel="Delete"
          busyLabel="Deleting…"
          danger
          onClose={() => setDeleting(null)}
          onSubmit={async () => {
            await deleteRecord(org.slug, 'membership-benefits', deleting);
            setDeleting(null);
            benefits.reload();
          }}
        >
          <span />
        </FormDialog>
      )}
    </Stack>
  );
}

export function BenefitDialog({ benefit, plans, groups, onClose, onDone }: Readonly<{
  benefit: PortalRecord | null;
  plans: PortalRecord[];
  groups: string[];
  onClose: () => void;
  onDone: () => void;
}>) {
  const { org } = usePortal();
  const v = benefit?.values ?? {};
  const [label, setLabel] = useState(str(v.label));
  const [group, setGroup] = useState(str(v.group) || groups[0] || '');
  const [sortOrder, setSortOrder] = useState(String(num(v.sortOrder) ?? 0));
  const [active, setActive] = useState(benefit ? bool(v.active) : true);
  const [cells, setCells] = useState<Record<string, string>>(() => {
    const stored = benefit ? cellsOf(benefit) : {};
    return Object.fromEntries(plans.map((p) => [str(p.values.key), stored[str(p.values.key)] ?? '']));
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  return (
    <FormDialog
      title={benefit ? 'Edit benefit' : 'New benefit'}
      submitLabel={benefit ? 'Save' : 'Add benefit'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(benefitSchema, { label, group, sortOrder: sortOrder.trim() === '' ? 0 : Number(sortOrder), active, cells });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const kept = Object.fromEntries(Object.entries(checked.value.cells).filter(([, c]) => c !== ''));
        const values = { ...checked.value, cells: JSON.stringify(kept) };
        if (benefit) await updateRecord(org.slug, 'membership-benefits', benefit, values);
        else await createRecord(org.slug, 'membership-benefits', values);
        onDone();
      }}
    >
      <TextField label="Benefit" value={label} onChange={text(setLabel)} error={Boolean(errors.label)} helperText={errors.label} size="small" fullWidth />
      <TextField
        label="Group"
        value={group}
        onChange={text(setGroup)}
        error={Boolean(errors.group)}
        helperText={errors.group ?? (groups.length ? `Existing: ${groups.join(', ')}` : undefined)}
        size="small"
        fullWidth
      />
      <TextField label="Order" value={sortOrder} onChange={text(setSortOrder)} error={Boolean(errors.sortOrder)} helperText={errors.sortOrder} size="small" fullWidth />
      <Typography variant="subtitle2">What each plan gets</Typography>
      {plans.map((p) => {
        const key = str(p.values.key);
        return (
          <TextField
            key={p.id}
            label={str(p.values.name)}
            value={cells[key]}
            onChange={text((c) => setCells((old) => ({ ...old, [key]: c })))}
            error={Boolean(errors[`cells.${key}`])}
            helperText={errors[`cells.${key}`] ?? 'Empty: not included'}
            size="small"
            fullWidth
          />
        );
      })}
      <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Shown in the table" />
    </FormDialog>
  );
}
