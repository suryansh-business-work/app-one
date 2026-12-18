/**
 * Expense settings: the lists the ledger picks from (categories, payment methods, ways of paying people back, what
 * spend relates to). Built-in options can be renamed or switched off; new ones can be added. Keys are stored as
 * FOOD_AND_BEVERAGE whatever is typed. An added option no expense uses can be deleted.
 */
import { Card, check, errorMessage, FormDialog, notifyError, recordApi, request, ScrollBox, SectionHeader, StatusChip, useApi, useConfirm, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { createRecord, deleteRecord, optionsPath, updateRecord, type Option, type Options } from './api.ts';
import { Loading, Problem, ReadOnlyNote, useManager } from './common.tsx';
import { optionSchema } from './schemas.ts';

export const KINDS: Array<{ kind: string; title: string }> = [
  { kind: 'category', title: 'Categories' },
  { kind: 'payment-method', title: 'Payment methods' },
  { kind: 'compensation-method', title: 'Ways of paying people back' },
  { kind: 'related-type', title: 'Spend relates to' },
];

export function ExpenseSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const options = useApi<Options>(optionsPath(org.slug));
  const [editing, setEditing] = useState<{ kind: string; option: Option | null } | null>(null);
  const confirm = useConfirm();
  const remove = async (o: Option) => {
    if (!(await confirm({ title: `Delete “${o.label}”?`, confirmLabel: 'Delete', destructive: true }))) return;
    try {
      const current = await request<PortalRecord>(recordApi(org.slug, 'expense-options', o.id!));
      await deleteRecord(org.slug, 'expense-options', current.id, current.version);
      options.reload();
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };
  if (options.loading && !options.data) return <Loading />;
  if (options.error && !options.data) return <Problem error={options.error} retry={options.reload} />;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What the ledger offers for categories, payment methods and the rest." />
      {!manager && <ReadOnlyNote />}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        {KINDS.map(({ kind, title: heading }) => (
          <Card key={kind} title={heading} action={manager && <Button size="small" onClick={() => setEditing({ kind, option: null })}>Add</Button>}>
            <ScrollBox label={heading}>
              <Table size="small" aria-label={heading}>
                <TableHead>
                  <TableRow>
                    <TableCell>Label</TableCell>
                    <TableCell>Key</TableCell>
                    <TableCell align="right">Expenses</TableCell>
                    <TableCell>Offered</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(options.data?.[kind] ?? []).map((o) => (
                    <TableRow key={o.key}>
                      <TableCell>{o.label}</TableCell>
                      <TableCell>{o.key}</TableCell>
                      <TableCell align="right">{o.used ?? 0}</TableCell>
                      <TableCell>{o.active ? <StatusChip label="On" tone="good" /> : <StatusChip label="Off" />}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {manager && <Button size="small" aria-label={`Edit ${o.label}`} onClick={() => setEditing({ kind, option: o })}>Edit</Button>}
                        {manager && o.id && !o.builtIn && !o.used && <Button size="small" color="error" aria-label={`Delete ${o.label}`} onClick={() => void remove(o)}>Delete</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </Card>
        ))}
      </Box>
      {editing && <OptionDialog kind={editing.kind} option={editing.option} onClose={() => setEditing(null)} onDone={() => { setEditing(null); options.reload(); }} />}
    </Stack>
  );
}

export function OptionDialog({ kind, option, onClose, onDone }: Readonly<{ kind: string; option: Option | null; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ key: option?.key ?? '', label: option?.label ?? '', sortOrder: String(option?.sortOrder ?? 100), active: option?.active ?? true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={option ? `Edit ${option.label}` : 'New option'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(optionSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const values = { kind, key: checked.value.key, label: checked.value.label, sortOrder: checked.value.sortOrder, active: draft.active };
        if (option?.id) {
          const current = await request<PortalRecord>(recordApi(org.slug, 'expense-options', option.id));
          await updateRecord(org.slug, 'expense-options', current, values);
        } else {
          await createRecord(org.slug, 'expense-options', values);
        }
        onDone();
      }}
    >
      <TextField label="Label" value={draft.label} onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))} error={Boolean(errors.label)} helperText={errors.label} size="small" fullWidth />
      <TextField label="Key" value={draft.key} disabled={Boolean(option)} onChange={(e) => setDraft((d) => ({ ...d, key: e.target.value }))} error={Boolean(errors.key)}
        helperText={errors.key ?? 'Stored in capitals with underscores.'} size="small" fullWidth />
      <TextField label="Order" type="number" value={draft.sortOrder} onChange={(e) => setDraft((d) => ({ ...d, sortOrder: e.target.value }))} error={Boolean(errors.sortOrder)} helperText={errors.sortOrder} size="small" fullWidth />
      <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />} label="Offered in the ledger" />
    </FormDialog>
  );
}
