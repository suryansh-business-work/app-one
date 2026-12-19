import { Card, FormDialog, FormSelect, FormText, type PortalRecord, sectionPath, Stat, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { followProvider, modelsPath, num, saveRecord, str, type Models as Data } from './api.ts';
import { Columns, count, DailyBars, Figures, GroupTable, Loaded, pct, PROVIDERS, RangePage, Rows, usd, useAct, when, DECIMAL } from './common.tsx';
import { rateSchema } from './schemas.ts';

/** Add or change the price of one model, in USD per million tokens. */
function RateDialog({ rate, model, onDone, onClose }: Readonly<{ rate: PortalRecord | null; model?: string; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const v = rate?.values ?? {};
  const form = useSchemaForm(rateSchema, {
    defaultValues: { model: str(v.model) || model || '', provider: str(v.provider) || 'other', inputPer1m: num(v.inputPer1m), outputPer1m: num(v.outputPer1m) },
    onSubmit: async (values) => {
      await saveRecord(org.slug, 'rate-cards', { ...values, priceSource: 'manual' }, rate);
      onDone();
    },
  });
  return (
    <FormDialog
      title={rate ? `Price of ${str(v.model)}` : 'Add a model price'}
      description="Calls are priced when they are recorded, and calls without a price when their model gets one. A price you write here stays, whatever the provider changes."
      onClose={onClose}
      form={form}
    >
      <FormText name="model" label="Model" hint="The model id calls report, e.g. gpt-4o-mini" required />
      <FormSelect name="provider" label="Provider" options={Object.entries(PROVIDERS).map(([value, label]) => ({ value, label }))} />
      <FormText name="inputPer1m" label="Input, USD per 1M tokens" slotProps={DECIMAL} required />
      <FormText name="outputPer1m" label="Output, USD per 1M tokens" slotProps={DECIMAL} required />
    </FormDialog>
  );
}

/** Where a price comes from; a typed one can follow the provider again. */
function Source({ rate, known, onChanged }: Readonly<{ rate: PortalRecord; known: Data['providerPrices'][string] | undefined; onChanged: () => void }>) {
  const { org } = usePortal();
  const act = useAct();
  if (rate.values.priceSource === 'provider') return 'Provider';
  if (!known) return 'Written here';
  const follow = async () => {
    if (await act(() => followProvider(org.slug, rate.id), 'This price follows the provider now.')) onChanged();
  };
  return (
    <>
      {`Written here. The provider asks ${usd(known.input)} and ${usd(known.output)}. `}
      <Button size="small" color="inherit" aria-label={`Use the provider's price for ${str(rate.values.model)}`} onClick={() => void follow()}>Use it</Button>
    </>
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
                  label="Prices" rows={data.rates} id={(r) => r.id} empty="No prices yet. They come from your AI connections by themselves; add one for a model without a price."
                  cols={[
                    { head: 'Model', cell: (r) => str(r.values.model) },
                    { head: 'Provider', cell: (r) => PROVIDERS[str(r.values.provider)] ?? '—' },
                    { head: 'Input / 1M', num: true, cell: (r) => usd(num(r.values.inputPer1m)) },
                    { head: 'Output / 1M', num: true, cell: (r) => usd(num(r.values.outputPer1m)) },
                    { head: 'From', cell: (r) => <Source rate={r} known={data.providerPrices[str(r.values.model).toLowerCase()]} onChanged={reload} /> },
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
