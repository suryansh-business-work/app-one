/**
 * Writes an invoice draft, new or again: who it is for, its lines and terms. The server prices it while it is typed
 * (rates, discounts and rounding are its work), and it stays a draft without a number until it is issued.
 */
import { FormDialog, formatMoney, KeyValues, moneyLabel, RepeatingRows, useApi, useDebounced, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { jsonList, str } from './api.ts';
import { createInvoice, docSettingsPath, priceInvoice, updateInvoice, type DocSettingsAnswer, type InvoiceDraft, type Line, type LineDraft, type TaxRate, type Totals } from './billing.ts';
import { Field } from './Field.tsx';

const newLine = (): LineDraft => ({ description: '', unit: '', quantity: '1', unitPrice: '', discountPct: '0', tax: '' });

/** A kept draft as the form types it; a new one starts with one empty line. */
export function draftFrom(record: PortalRecord | null, inclusive: boolean): InvoiceDraft {
  const v = record?.values ?? {};
  const lines = jsonList<Line>(v.items).map((l) => ({
    description: l.description, unit: l.unit ?? '', quantity: String(l.quantity), unitPrice: String(l.unitPrice ?? 0), discountPct: String(l.discountPct ?? 0), tax: l.tax ?? '',
  }));
  return {
    customer: str(v.customer), customerEmail: str(v.customerEmail), customerPhone: str(v.customerPhone), billingAddress: str(v.billingAddress), customerTaxId: str(v.customerTaxId),
    reference: str(v.reference), lines: lines.length ? lines : [newLine()], taxInclusive: record ? v.taxInclusive === true : inclusive, issueDate: str(v.issueDate),
    dueDate: str(v.dueDate), paymentUrl: str(v.paymentUrl), terms: str(v.terms), notes: str(v.notes),
  };
}

/** The rates a line may take: none, the organization's, and one a kept line still has though it was removed since. */
export function rateChoices(rates: readonly TaxRate[], record: PortalRecord | null): Array<{ value: string; label: string }> {
  const kept = jsonList<Line>(record?.values.items).flatMap((l) => (l.tax ? [{ id: l.tax, name: l.taxName ?? l.tax, pct: l.taxPct ?? 0 }] : []));
  const all = new Map([...kept, ...rates].map((r) => [r.id, `${r.name} (${r.pct}%)`]));
  return [{ value: '', label: 'No tax' }, ...[...all].map(([value, label]) => ({ value, label }))];
}

export function InvoiceEditor({ record, settings, onClose, onSaved }: Readonly<{ record: PortalRecord | null; settings: DocSettingsAnswer; onClose: () => void; onSaved: (r: PortalRecord) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState(() => draftFrom(record, settings.settings.taxInclusive));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [totals, setTotals] = useState<Totals | null>(null);
  const typed = useDebounced(draft, 400);
  useEffect(() => {
    let live = true;
    // A line still being written is left out: the server refuses one without a description or a price.
    const lines = typed.lines.filter((l) => l.description.trim() && l.unitPrice);
    if (!lines.length) {
      setTotals(null);
      return undefined;
    }
    priceInvoice(org.slug, { ...typed, lines }).then((t) => live && setTotals(t), () => live && setTotals(null));
    return () => { live = false; };
  }, [org.slug, typed]);
  const set = <K extends keyof InvoiceDraft>(key: K, value: InvoiceDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const text = (key: Exclude<keyof InvoiceDraft, 'lines' | 'taxInclusive'>, label: string, more: { type?: string; rows?: number; help?: string } = {}) => (
    <Field label={label} value={draft[key]} onChange={(v) => set(key, v)} error={errors[key]} {...more} />
  );
  const rates = rateChoices(settings.rates, record);
  const two = { display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } };
  return (
    <FormDialog
      title={record ? 'Edit the draft' : 'New invoice'}
      description="It stays a draft without a number until it is issued. An issued invoice is not changed: cancel it and make a copy."
      submitLabel="Save draft"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const saved = record ? await updateInvoice(org.slug, record.id, record.version, draft) : await createInvoice(org.slug, draft);
        onSaved(saved.record);
      }}
    >
      <Box sx={two}>
        {text('customer', 'Customer')}
        {text('customerEmail', 'Customer email', { type: 'email', help: 'Where the invoice and its reminders go.' })}
        {text('customerPhone', 'Customer phone')}
        {text('customerTaxId', `Customer ${settings.taxLabel}`)}
      </Box>
      {text('billingAddress', 'Billing address', { rows: 2 })}
      <Box sx={two}>
        {text('reference', 'Reference', { help: 'An order or purchase number.' })}
        {text('paymentUrl', 'Payment link', { help: 'A page where the customer pays.' })}
        {text('issueDate', 'Invoice date', { type: 'date', help: 'Empty: the day it is issued.' })}
        {text('dueDate', 'Due date', { type: 'date', help: `Empty: ${settings.settings.paymentTermsDays} days after the invoice date.` })}
      </Box>
      <RepeatingRows
        label="Lines" rows={draft.lines} onChange={(lines) => set('lines', lines)} newRow={newLine} prefix="items" errors={errors} error={errors.items} min={1} max={100} addLabel="Add line" reorderable
        renderRow={(l, { errors: e, set: put }) => (
          <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: '2fr 1fr 1fr 1fr 1fr 1.4fr' }, '& > :first-of-type': { gridColumn: { xs: '1 / -1', sm: 'auto' } } }}>
            <Field label="Description" value={l.description} onChange={(v) => put('description', v)} error={e.description} />
            <Field label="Quantity" type="number" value={l.quantity} onChange={(v) => put('quantity', v)} error={e.quantity} />
            <Field label="Unit" value={l.unit} onChange={(v) => put('unit', v)} error={e.unit} />
            <Field label={moneyLabel('Price ({currency})')} type="number" value={l.unitPrice} onChange={(v) => put('unitPrice', v)} error={e.unitPrice} />
            <Field label="Discount (%)" type="number" value={l.discountPct} onChange={(v) => put('discountPct', v)} error={e.discountPct} />
            <Field label="Tax" value={l.tax} onChange={(v) => put('tax', v)} error={e.tax} options={rates} />
          </Box>
        )}
      />
      <FormControlLabel control={<Switch checked={draft.taxInclusive} onChange={(e) => set('taxInclusive', e.target.checked)} />} label="Prices include tax" />
      {totals ? (
        <Box aria-label="What it comes to" role="status">
          <KeyValues items={[['Subtotal', formatMoney(totals.subtotal)], ['Discount', formatMoney(totals.discount)], ['Tax', formatMoney(totals.tax)], ['Round-off', formatMoney(totals.roundOff)], ['Total', <b key="total">{formatMoney(totals.total)}</b>]]} />
        </Box>
      ) : <Typography variant="body2" color="text.secondary">Fill in the lines to see the total.</Typography>}
      {text('terms', 'Terms', { rows: 2, help: 'Empty: the terms from the invoice settings.' })}
      {text('notes', 'Notes to the customer', { rows: 2 })}
    </FormDialog>
  );
}

/** The editor once the rates and terms are loaded. */
export function useDocSettings(): DocSettingsAnswer | null {
  const { org } = usePortal();
  return useApi<DocSettingsAnswer>(docSettingsPath(org.slug)).data;
}
