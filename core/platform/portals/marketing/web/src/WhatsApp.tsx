/** WhatsApp templates and prices as Integrations knows them: picking a template, and what a campaign costs. */
import { canManage, Card, FormDialog, formatMoney, moneyLabel, orgApi, orgCurrency, request, uiLocale, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { plural } from './common.tsx';

export type Template = {
  id: string; name: string; language: string | null; category: string | null; status: string; reason: string | null; header: string | null; body: string | null; footer: string | null; variables: number | null;
};
export type Cost = {
  messages: number; category: string; amount: number; unpriced: number; sent: boolean; lines: Array<{ code: string; price: number; messages: number; amount: number }>;
};
export const templatesPath = (org: string) => `${orgApi(org)}/whatsapp/templates`;
export const pricePath = (org: string) => `${orgApi(org)}/whatsapp/price`;
export const costPath = (org: string, campaign: string) => `${orgApi(org)}/campaigns/${encodeURIComponent(campaign)}/cost`;

const STATE: Record<string, string> = { pending: 'in review', rejected: 'refused', paused: 'paused', disabled: 'switched off' };
const KINDS: Record<string, string> = { marketing: 'marketing', utility: 'utility', authentication: 'sign-in code' };

/** What is wrong with a template for a message with `given` values; '' when it fits. */
export function templateProblem(t: Template, given: number): string {
  if (t.status !== 'approved') return `WhatsApp has not approved this template: it is ${STATE[t.status] ?? 'not ready'}${t.reason ? ` (${t.reason})` : ''}.`;
  if (t.variables !== null && t.variables !== given) return `It needs ${plural(t.variables, 'value', 'values')}, and ${given} ${given === 1 ? 'is' : 'are'} written below.`;
  return '';
}

/** The name of a template: picked from the provider's, or typed when Integrations has not read them. */
export function TemplateField({ label, value, given, onChange, error, helperText }: Readonly<{
  label: string; value: string; given: number; onChange: (name: string) => void; error?: string; helperText: string;
}>) {
  const { org } = usePortal();
  const all = useApi<{ items: Template[] }>(templatesPath(org.slug)).data?.items ?? [];
  const same = all.filter((t) => t.name === value.trim());
  const picked = same.find((t) => t.status === 'approved') ?? same[0];
  const problem = picked ? templateProblem(picked, given) : '';
  const names = [...new Set(all.map((t) => t.name))];
  return (
    <div>
      <Autocomplete<string, false, true, true>
        freeSolo
        disableClearable
        options={names}
        inputValue={value}
        onInputChange={(_, v) => onChange(v)}
        renderInput={(p) => <TextField {...p} label={label} error={Boolean(error)} helperText={error ?? helperText} size="small" fullWidth />}
      />
      {picked?.body && (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mt: 1, pl: 1.5, borderLeft: 3, borderColor: 'divider' }}>{picked.body}{picked.footer ? `\n${picked.footer}` : ''}</Typography>
      )}
      {problem && <Alert severity="warning" sx={{ mt: 1 }}>{problem}</Alert>}
    </div>
  );
}

/** One message's price, with every decimal the price list has. */
const unitPrice = (n: number) => new Intl.NumberFormat(uiLocale(), { style: 'currency', currency: orgCurrency(), maximumFractionDigits: 4 }).format(n);
const place = (code: string) => (code === 'own' ? 'Your own price' : code ? `Country code ${code}` : 'Every other country');

/** What a WhatsApp campaign costs now, or cost once it went out. */
export function CostCard({ campaign }: Readonly<{ campaign: string }>) {
  const { org, session } = usePortal();
  const cost = useApi<Cost>(costPath(org.slug, campaign));
  const [pricing, setPricing] = useState(false);
  const c = cost.data;
  // Before the audience is picked there is nothing to count; the page says what is missing.
  if (!c) return null;
  return (
    <Card title="What it costs" action={canManage(session, org) && <Button onClick={() => setPricing(true)}>Set your own price</Button>}>
      <Typography variant="body1">
        {c.sent ? '' : 'About '}{formatMoney(c.amount)} for {plural(c.messages, `${KINDS[c.category] ?? c.category} message`, `${KINDS[c.category] ?? c.category} messages`)}{c.sent ? ' sent' : ''}
      </Typography>
      {c.lines.map((l) => (
        <Typography key={`${l.code}-${l.price}`} variant="body2" color="text.secondary">{place(l.code)}: {l.messages} × {unitPrice(l.price)} = {formatMoney(l.amount)}</Typography>
      ))}
      {c.unpriced > 0 && (
        <Alert severity="info" sx={{ mt: 1 }}>
          No price is known for {plural(c.unpriced, 'message', 'messages')}, so the amount leaves {c.unpriced === 1 ? 'it' : 'them'} out. Add prices under Message prices in Integrations, or set your own here.
        </Alert>
      )}
      {pricing && (
        <PriceDialog
          onClose={() => setPricing(false)}
          onDone={() => {
            setPricing(false);
            cost.reload();
          }}
        />
      )}
    </Card>
  );
}

function PriceDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const now = useApi<{ price: number | null }>(pricePath(org.slug));
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState('');
  const price = typed ?? String(now.data?.price ?? '');
  return (
    <FormDialog
      title="Your own price"
      description="Used for every number whose country has no price in Integrations."
      submitLabel="Save price"
      onClose={onClose}
      onFieldErrors={(f) => setError(f.price ?? '')}
      onSubmit={async () => {
        await request(pricePath(org.slug), { method: 'PUT', body: { price: price.trim() === '' ? null : Number(price) } });
        onDone();
      }}
    >
      <TextField label={moneyLabel('Price of one message ({currency})')} type="number" value={price} onChange={(e) => setTyped(e.target.value)} error={Boolean(error)} helperText={error || 'Leave it empty when you do not know it.'} slotProps={{ htmlInput: { step: 'any', min: 0 } }} fullWidth />
    </FormDialog>
  );
}
