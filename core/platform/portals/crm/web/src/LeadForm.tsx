/**
 * Built-in details of the lead form (Settings › Dynamic fields): for which lead types each group shows. A business
 * that has no creators or communities hides their followers and rate cards here; a lead that already has something in
 * a group keeps showing it.
 */
import { Card, notifyError, notifySuccess, ScrollBox, useApi, usePortal } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { leadFormPath, saveLeadForm, type FormGroup, type LeadFormAnswer, type Option, type Shown } from './api.ts';
import { Loading, Problem } from './common.tsx';

const EVERY = '*';

/** "Every lead type", "Creator, Community" or "Hidden". */
export function shownFor(s: Shown, types: readonly Option[]): string {
  if (s.every) return 'Every lead type';
  const names = types.filter((t) => s.leadTypes.includes(t.value)).map((t) => t.label);
  return names.length ? names.join(', ') : 'Hidden';
}

/** What a click in the picker means: "Every lead type" and single types replace each other. */
export function pickTypes(before: Shown, picked: readonly string[]): Shown {
  if (picked.includes(EVERY) && !before.every) return { every: true, leadTypes: [] };
  return { every: false, leadTypes: picked.filter((v) => v !== EVERY) };
}

/** A multi-select of lead types with "Every lead type" first. */
export function TypesPicker({ label, value, types, onChange, disabled, error, hideLabel }: Readonly<{
  label: string; value: Shown; types: readonly Option[]; onChange: (s: Shown) => void; disabled?: boolean; error?: string; hideLabel?: boolean;
}>) {
  return (
    <TextField
      select size="small" fullWidth disabled={disabled} error={Boolean(error)} helperText={error}
      label={hideLabel ? undefined : label}
      value={value.every ? [EVERY] : value.leadTypes.filter((t) => types.some((x) => x.value === t))}
      onChange={(e) => onChange(pickTypes(value, e.target.value as unknown as string[]))}
      slotProps={{
        select: { multiple: true, displayEmpty: true, renderValue: () => shownFor(value, types), ...(hideLabel ? { SelectDisplayProps: { 'aria-label': label } } : {}) },
        inputLabel: { shrink: true },
      }}
    >
      <MenuItem value={EVERY}>Every lead type</MenuItem>
      {types.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
    </TextField>
  );
}

export function LeadFormGroups({ types, canManage }: Readonly<{ types: readonly Option[]; canManage: boolean }>) {
  const { org } = usePortal();
  const answer = useApi<LeadFormAnswer>(leadFormPath(org.slug));
  const [busy, setBusy] = useState(false);

  const save = async (a: LeadFormAnswer, g: FormGroup, s: Shown) => {
    setBusy(true);
    try {
      await saveLeadForm(org.slug, { [g.id]: s }, a.revision);
      notifySuccess(`${g.label}: ${shownFor(s, types)}`);
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      answer.reload();
      setBusy(false);
    }
  };

  const a = answer.data;
  return (
    <Card title="Built-in details">
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Pick the lead types each group shows for. A lead that already has something in a group keeps showing it.
      </Typography>
      {!a && (answer.error ? <Problem error={answer.error} retry={answer.reload} /> : <Loading />)}
      {a && (
        <ScrollBox label="Built-in details">
          <Table size="small" aria-label="Built-in details">
            <TableHead>
              <TableRow>
                <TableCell>Group</TableCell>
                <TableCell sx={{ width: 320 }}>Shown for</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {a.groups.map((g) => (
                <TableRow key={g.id}>
                  <TableCell>
                    {g.label}
                    <Typography variant="caption" color="text.secondary" component="div">{g.details.join(', ')}</Typography>
                  </TableCell>
                  <TableCell>
                    <TypesPicker hideLabel label={`${g.label} shown for`} value={g} types={types} disabled={!canManage || busy} onChange={(s) => void save(a, g, s)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
    </Card>
  );
}
