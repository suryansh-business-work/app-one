import { Card, check, FormDialog, SectionHeader, Stat, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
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
import { useState } from 'react';
import { modelsPath, num, saveRecord, str, type Models as Data } from './api.ts';
import { AdminsOnly, Columns, count, Empty, Figures, GroupTable, Loading, Problem, RangePicker, usd, useIsAdmin, when } from './common.tsx';
import { rateSchema, type RateForm } from './schemas.ts';

const PROVIDERS: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', mistral: 'Mistral', other: 'Other' };

/** Add or change the price of one model, in USD per million tokens. */
function RateDialog({ rate, model, onDone, onClose }: Readonly<{ rate: PortalRecord | null; model?: string; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const v = rate?.values ?? {};
  const [form, setForm] = useState<RateForm>({
    model: str(v.model) || model || '',
    provider: str(v.provider) || 'other',
    inputPer1m: num(v.inputPer1m) === null ? '' : String(num(v.inputPer1m)),
    outputPer1m: num(v.outputPer1m) === null ? '' : String(num(v.outputPer1m)),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof RateForm) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <FormDialog
      title={rate ? `Price of ${str(v.model)}` : 'Add a model price'}
      description="Calls are priced when they are recorded; changing a price does not change calls already logged."
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(rateSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        await saveRecord(org.slug, 'rate-cards', {
          model: c.value.model, provider: c.value.provider, inputPer1m: Number(c.value.inputPer1m), outputPer1m: Number(c.value.outputPer1m), priceSource: 'manual',
        }, rate);
        onDone();
      }}
    >
      <TextField label="Model" value={form.model} onChange={set('model')} error={!!errors.model} helperText={errors.model ?? 'The model id calls report, e.g. gpt-4o-mini'} required />
      <TextField select label="Provider" value={form.provider} onChange={set('provider')}>
        {Object.entries(PROVIDERS).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
      </TextField>
      <TextField label="Input, USD per 1M tokens" value={form.inputPer1m} onChange={set('inputPer1m')} error={!!errors.inputPer1m} helperText={errors.inputPer1m} inputMode="decimal" required />
      <TextField label="Output, USD per 1M tokens" value={form.outputPer1m} onChange={set('outputPer1m')} error={!!errors.outputPer1m} helperText={errors.outputPer1m} inputMode="decimal" required />
    </FormDialog>
  );
}

/** Spend by task and by model, models with no price, and the price list every call is priced on. */
export function Models({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const [days, setDays] = useState(30);
  const [editing, setEditing] = useState<{ rate: PortalRecord | null; model?: string } | null>(null);
  const { data, error, reload } = useApi<Data>(admin ? modelsPath(org.slug, days) : null);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="What each task and model costs, and the prices calls are priced on."
        actions={admin && (
          <Stack direction="row" sx={{ gap: 1 }}>
            <RangePicker value={days} onChange={setDays} />
            <Button variant="contained" size="small" onClick={() => setEditing({ rate: null })}>Add a price</Button>
          </Stack>
        )}
      />
      {!admin ? <AdminsOnly what="model spend and prices" /> : error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          {data.unpricedModels.length > 0 && (
            <Alert severity="warning">
              {'No price is set for '}
              {data.unpricedModels.map((m, i) => (
                <span key={m}>
                  {i > 0 && ', '}
                  <Button size="small" sx={{ p: 0, minWidth: 0, textTransform: 'none', verticalAlign: 'baseline' }} onClick={() => setEditing({ rate: null, model: m })}>{m}</Button>
                </span>
              ))}
              {'. Their calls count as $0 until you add one.'}
            </Alert>
          )}
          <Figures>
            <Stat label="Spent" value={usd(data.totals.costUsd)} />
            <Stat label="Calls" value={count(data.totals.calls)} />
            <Stat label="Tokens" value={count(data.totals.totalTokens)} />
            <Stat label="Calls with no price" value={count(data.totals.unpricedCalls)} />
          </Figures>
          <Columns>
            <Card title="By task"><GroupTable rows={data.byTask} label="Spend by task" first="Task" /></Card>
            <Card title="By model"><GroupTable rows={data.byModel} label="Spend by model" first="Model" /></Card>
          </Columns>
          <Card title="Prices">
            {data.rates.length === 0 ? <Empty>No prices yet. Add the models your calls use.</Empty> : (
              <Box sx={{ overflowX: 'auto' }}>
                <Table size="small" aria-label="Prices">
                  <TableHead>
                    <TableRow><TableCell>Model</TableCell><TableCell>Provider</TableCell><TableCell align="right">Input / 1M</TableCell><TableCell align="right">Output / 1M</TableCell><TableCell>Updated</TableCell><TableCell /></TableRow>
                  </TableHead>
                  <TableBody>
                    {data.rates.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>{str(r.values.model)}</TableCell>
                        <TableCell>{PROVIDERS[str(r.values.provider)] ?? '—'}</TableCell>
                        <TableCell align="right">{usd(num(r.values.inputPer1m))}</TableCell>
                        <TableCell align="right">{usd(num(r.values.outputPer1m))}</TableCell>
                        <TableCell>{when(r.updatedAt)}</TableCell>
                        <TableCell align="right"><Button size="small" color="inherit" onClick={() => setEditing({ rate: r })}>Edit</Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </Card>
        </>
      )}
      {editing && <RateDialog rate={editing.rate} model={editing.model} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </Stack>
  );
}
