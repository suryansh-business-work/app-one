/**
 * The profit calculator: for one offering or several, what the customers pay, the tax inside it, the business's fee,
 * the channel's cut, the supplier's and the partner's shares, the expenses each side bears, and what each is left
 * with, per batch and over all batches. It starts from the default deductions; a scenario can be saved.
 */
import { Card, formatMoney, SectionHeader, useApi, usePortal, moneyLabel, ScrollBox } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { calculateProfit, num, saveScenario, settingsPath, type ProfitEntry, type ProfitResult, type ProfitTotals, type SettingsAnswer } from './api.ts';
import { Log } from './common.tsx';

type NumberKey = Exclude<keyof ProfitEntry, 'label' | 'expenses'>;
const NUMBERS: Array<[NumberKey, string]> = [
  ['unitPrice', 'Price per unit ({currency}, tax included)'], ['units', 'Units sold'], ['freeUnits', 'Free units'], ['batches', 'Batches'],
  ['taxPct', 'Tax (%)'], ['platformFeePct', 'Our fee (%)'], ['channelCutPct', 'Channel cut (%)'],
  ['supplierAmount', 'Supplier fixed amount ({currency})'], ['supplierCommissionPct', 'Supplier commission (%)'], ['partnerCommissionPct', 'Partner commission (%)'],
];

export function newEntry(settings: Record<string, unknown> | null, n = 1): ProfitEntry {
  const s = (key: string, fallback: number) => num(settings?.[key]) ?? fallback;
  return {
    label: `Offering ${n}`, unitPrice: 1000, units: 30, freeUnits: 0, batches: 1, taxPct: s('gstPct', 18), platformFeePct: s('platformFeePct', 5),
    channelCutPct: s('channelCutPct', 3), supplierAmount: 400, supplierCommissionPct: s('supplierCommissionPct', 10),
    partnerCommissionPct: s('partnerCommissionPct', 10), expenses: [],
  };
}

export function ProfitCalculator({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const settings = useApi<SettingsAnswer>(settingsPath(org.slug));
  const [entries, setEntries] = useState<ProfitEntry[] | null>(null);
  const [answer, setAnswer] = useState<{ results: ProfitResult[]; totals: ProfitTotals } | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!entries && (settings.data || settings.error)) setEntries([newEntry(settings.data?.settings ?? null)]);
  }, [settings.data, settings.error, entries]);

  if (!entries) return null;
  const change = (i: number, patch: Partial<ProfitEntry>) => {
    setEntries((list) => list!.map((e, j) => (j === i ? { ...e, ...patch } : e)));
    setAnswer(null);
  };
  const run = async (save: boolean) => {
    setMessage(null);
    try {
      if (save) {
        if (!name.trim()) {
          setMessage({ tone: 'error', text: 'Name the scenario to save it.' });
          return;
        }
        await saveScenario(org.slug, { name: name.trim(), entries, notes: '' });
        setMessage({ tone: 'success', text: 'Scenario saved.' });
      }
      setAnswer(await calculateProfit(org.slug, entries));
    } catch (error) {
      setMessage({ tone: 'error', text: (error as Error).message });
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who keeps what from a sale, per batch and in total." />
      {entries.map((e, i) => (
        <Card key={i} title={e.label} action={entries.length > 1 && <Button size="small" onClick={() => { setEntries(entries.filter((_, j) => j !== i)); setAnswer(null); }}>Remove</Button>}>
          <Stack spacing={1.5}>
            <TextField label="Name" value={e.label} onChange={(ev) => change(i, { label: ev.target.value })} size="small" fullWidth />
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, 1fr)' } }}>
              {NUMBERS.map(([key, text]) => [key, moneyLabel(text)] as const).map(([key, label]) => (
                <TextField key={key} label={label} type="number" value={e[key]} onChange={(ev) => change(i, { [key]: Number(ev.target.value) || 0 })} size="small" />
              ))}
            </Box>
            <Typography variant="subtitle2">Expenses per batch</Typography>
            {e.expenses.map((x, k) => (
              <Stack key={k} direction="row" spacing={1}>
                <TextField label="What" value={x.label} size="small" onChange={(ev) => change(i, { expenses: e.expenses.map((y, m) => (m === k ? { ...y, label: ev.target.value, key: ev.target.value } : y)) })} />
                <TextField label={moneyLabel('Amount ({currency})')} type="number" value={x.amount} size="small" onChange={(ev) => change(i, { expenses: e.expenses.map((y, m) => (m === k ? { ...y, amount: Number(ev.target.value) || 0 } : y)) })} />
                <TextField select label="Paid by" value={x.borneBy} size="small" sx={{ minWidth: 140 }} onChange={(ev) => change(i, { expenses: e.expenses.map((y, m) => (m === k ? { ...y, borneBy: ev.target.value as typeof y.borneBy } : y)) })}>
                  <MenuItem value="business">The business</MenuItem>
                  <MenuItem value="partner">The partner</MenuItem>
                  <MenuItem value="supplier">The supplier</MenuItem>
                </TextField>
                <Button size="small" onClick={() => change(i, { expenses: e.expenses.filter((_, m) => m !== k) })}>Remove</Button>
              </Stack>
            ))}
            <Box><Button size="small" onClick={() => change(i, { expenses: [...e.expenses, { key: '', label: '', amount: 0, borneBy: 'business' }] })}>Add expense</Button></Box>
          </Stack>
        </Card>
      ))}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button onClick={() => { setEntries([...entries, newEntry(settings.data?.settings ?? null, entries.length + 1)]); setAnswer(null); }}>Add offering</Button>
        <Button variant="contained" color="inherit" onClick={() => void run(false)}>Calculate</Button>
        <TextField label="Scenario name" value={name} onChange={(e) => setName(e.target.value)} size="small" />
        <Button onClick={() => void run(true)}>Save scenario</Button>
      </Stack>
      {message && <Alert severity={message.tone}>{message.text}</Alert>}
      {answer && <Results entries={entries} answer={answer} />}
      <Log module="profit-scenarios" title="Saved scenarios" />
    </Stack>
  );
}

export function Results({ entries, answer }: Readonly<{ entries: ProfitEntry[]; answer: { results: ProfitResult[]; totals: ProfitTotals } }>) {
  const rows: Array<[string, (r: ProfitResult) => number | string]> = [
    ['Paying units', (r) => r.payableUnits],
    ['Collected', (r) => formatMoney(r.collectionTotal)],
    ['Tax inside it', (r) => formatMoney(r.taxAmount)],
    ['Our fee', (r) => formatMoney(r.platformFeeAmount)],
    ['Channel cut', (r) => formatMoney(r.channelCutAmount)],
    ['Supplier receives', (r) => formatMoney(r.supplierReceives)],
    ['Partner receives', (r) => formatMoney(r.partnerReceives)],
    ['Business revenue', (r) => formatMoney(r.businessRevenue)],
    ['Expenses', (r) => formatMoney(r.expenseTotal)],
    ['Business keeps', (r) => formatMoney(r.businessNet)],
    ['Partner keeps', (r) => formatMoney(r.partnerNet)],
    ['Supplier keeps', (r) => formatMoney(r.supplierNet)],
    ['Partner share of the sale', (r) => `${r.partnerNetPercent}%`],
    ['Business keeps, all batches', (r) => formatMoney(r.scaled.businessNet)],
  ];
  return (
    <Card title="Results">
      <ScrollBox label="Results">
        <Table size="small" aria-label="Results">
          <TableHead>
            <TableRow>
              <TableCell />
              {entries.map((e, i) => <TableCell key={i} align="right">{e.label}</TableCell>)}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(([label, value]) => (
              <TableRow key={label}>
                <TableCell>{label}</TableCell>
                {answer.results.map((r, i) => <TableCell key={i} align="right">{value(r)}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
      {answer.results.length > 1 && (
        <Typography variant="body2" sx={{ mt: 1.5 }}>
          {`All offerings, ${answer.totals.batches} batches: collected ${formatMoney(answer.totals.collectionTotal)}, the business keeps ${formatMoney(answer.totals.businessNet)}, partners ${formatMoney(answer.totals.partnerNet)}, suppliers ${formatMoney(answer.totals.supplierNet)}.`}
        </Typography>
      )}
    </Card>
  );
}
