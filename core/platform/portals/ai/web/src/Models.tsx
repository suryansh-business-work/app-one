import { Card, check, FormDialog, sectionPath, Stat, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { modelsPath, num, saveRecord, str, type Models as Data } from './api.ts';
import { Columns, count, DailyBars, Figures, GroupTable, Loaded, pct, PROVIDERS, RangePage, Rows, usd, when } from './common.tsx';
import { rateSchema, type RateForm } from './schemas.ts';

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
  const [editing, setEditing] = useState<{ rate: PortalRecord | null; model?: string } | null>(null);
  return (
    <RangePage
      title={title} description="What each task and model costs, and the prices calls are priced on." what="model spend and prices"
      actions={<Button variant="contained" onClick={() => setEditing({ rate: null })}>Add a price</Button>}
    >
      {(days) => (
        <Loaded<Data> path={modelsPath(org.slug, days)}>
          {(data, reload) => (
            <>
              {data.unpricedModels.length > 0 && (
                <Alert severity="warning">
                  {'No price is set for '}
                  {data.unpricedModels.map((m, i) => (
                    <span key={m}>
                      {i > 0 && ', '}
                      <Button sx={{ p: 0, minWidth: 0, textTransform: 'none', verticalAlign: 'baseline' }} onClick={() => setEditing({ rate: null, model: m })}>{m}</Button>
                    </span>
                  ))}
                  {'. Their calls count as $0 until you add one. '}
                  <Link to={`${sectionPath(org.slug, 'usage')}?unpriced=true`}>See these calls</Link>
                </Alert>
              )}
              <Figures>
                <Stat label="Spent" value={usd(data.totals.costUsd)} />
                <Stat label="Spent since the start" value={usd(data.allTime.costUsd)} hint={`${count(data.allTime.calls)} calls, ${count(data.allTime.totalTokens)} tokens in the log`} />
                <Stat label="Calls" value={count(data.totals.calls)} />
                <Stat label="Failed" value={pct(data.totals.errorRate)} hint={`${count(data.totals.failedCalls)} calls`} />
                <Stat label="Tokens" value={count(data.totals.totalTokens)} />
                <Stat label="Calls with no price" value={count(data.totals.unpricedCalls)} />
              </Figures>
              <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
              <Columns>
                <Card title="By task"><GroupTable rows={data.byTask} label="Spend by task" first="Task" /></Card>
                <Card title="By model"><GroupTable rows={data.byModel} label="Spend by model" first="Model" /></Card>
              </Columns>
              <Card title="Prices">
                <Rows
                  label="Prices" rows={data.rates} id={(r) => r.id} empty="No prices yet. Add the models your calls use."
                  cols={[
                    { head: 'Model', cell: (r) => str(r.values.model) },
                    { head: 'Provider', cell: (r) => PROVIDERS[str(r.values.provider)] ?? '—' },
                    { head: 'Input / 1M', num: true, cell: (r) => usd(num(r.values.inputPer1m)) },
                    { head: 'Output / 1M', num: true, cell: (r) => usd(num(r.values.outputPer1m)) },
                    { head: 'Updated', cell: (r) => when(r.updatedAt) },
                    { head: '', num: true, cell: (r) => <Button color="inherit" aria-label={`Edit ${str(r.values.model)}`} onClick={() => setEditing({ rate: r })}>Edit</Button> },
                  ]}
                />
              </Card>
              {editing && <RateDialog rate={editing.rate} model={editing.model} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
            </>
          )}
        </Loaded>
      )}
    </RangePage>
  );
}
