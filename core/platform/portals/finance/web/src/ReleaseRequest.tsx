/**
 * A release request: several payees asked to be paid together, with the agreed terms and how each amount is made up.
 * Finance approves all of it at once (or each payee alone, from the lists), and keeps the bills with each payee.
 */
import {
  DetailDrawer, errorMessage, FieldInput, formatDate, formatDateTime, formatMoney, FormDialog, KeyValues, moneyLabel, notifyError, notifySuccess, PanelSection, RepeatingRows, useApi, useChoices, usePortal,
  type FileValue, type PortalRecord,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { num, str } from './api.ts';
import { newRequestId } from './billing.ts';
import { FileLinks, Loaded, Status, Tiles, useManager } from './common.tsx';
import { approveReleases, askReleases, releasePath, saveProof, type Part, type ReleasePage } from './desk.ts';
import { Field, type FieldProps } from './Field.tsx';

// ---- Asking ----

type PartDraft = { label: string; amount: string };
type RowDraft = { payee: string; payeeEmail: string; kind: string; description: string; collected: string; amount: string; parts: PartDraft[] };
const two = { display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } };
/** What a row asks for: the parts together when there are any. */
const amountOf = (r: RowDraft) => (r.parts.length > 0 ? Math.round(r.parts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) * 100) / 100 : Number(r.amount) || 0);

export function AskDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (request: string) => void }>) {
  const { org } = usePortal();
  const kinds = useChoices('payouts', 'kind');
  const blank = (): RowDraft => ({ payee: '', payeeEmail: '', kind: kinds.initial('partner'), description: '', collected: '', amount: '', parts: [] });
  const [head, setHead] = useState({ title: '', terms: '', periodStart: '', periodEnd: '' });
  const [rows, setRows] = useState<RowDraft[]>(() => [blank()]);
  const [requestId] = useState(newRequestId);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (key: keyof typeof head, label: string, extra: { type?: string; rows?: number; help?: string } = {}) => (
    <Field label={label} value={head[key]} onChange={(v) => setHead((h) => ({ ...h, [key]: v }))} error={errors[key]} {...extra} />
  );
  return (
    <FormDialog
      title="Ask for releases" description="One request for everyone who is paid together. Each payee becomes a release of their own." submitLabel="Ask for them" maxWidth="md" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const page = await askReleases(org.slug, {
          ...head, requestId,
          rows: rows.map(({ parts, collected, ...r }) => ({
            ...r, collected: collected.trim() ? Number(collected) : null, amount: amountOf({ ...r, collected, parts }), breakdown: parts.map((p) => ({ label: p.label.trim(), amount: Number(p.amount) || 0 })),
          })),
        });
        onDone(page.request);
      }}
    >
      {field('title', 'Name of the request', { help: 'Like "Workshops in December".' })}
      <Box sx={two}>{field('periodStart', 'Period from', { type: 'date' })}{field('periodEnd', 'Period to', { type: 'date' })}</Box>
      {field('terms', 'Agreed terms', { rows: 2, help: 'What the payees agreed to, in a few lines.' })}
      <RepeatingRows<RowDraft>
        label="Payees" rows={rows} onChange={setRows} newRow={blank} prefix="rows" errors={errors} error={errors.rows} min={1} max={100} addLabel="Add a payee" rowTitle={(r, i) => r.payee || `Payee ${i + 1}`}
        renderRow={(r, { set, errors: wrong }) => <PayeeRow row={r} set={set} errors={wrong} kinds={kinds.offered()} />}
      />
    </FormDialog>
  );
}

function PayeeRow({ row: r, set, errors, kinds }: Readonly<{ row: RowDraft; set: <K extends keyof RowDraft>(key: K, value: RowDraft[K]) => void; errors: Record<string, string>; kinds: Array<{ value: string; label: string }> }>) {
  const text = (key: Exclude<keyof RowDraft, 'parts'>, label: string, extra: Partial<FieldProps> = {}) => <Field label={label} value={r[key]} onChange={(v) => set(key, v)} error={errors[key]} {...extra} />;
  const summed = r.parts.length > 0;
  return (
    <Stack spacing={1.5}>
      <Box sx={two}>
        {text('payee', 'Payee')}{text('payeeEmail', 'Payee email')}
        {text('kind', 'Payee type', { options: kinds })}{text('description', 'For')}
        {text('collected', moneyLabel('Collected ({currency})'), { type: 'number', help: 'What their work brought in, when you know it.' })}
        {text('amount', moneyLabel('Amount ({currency})'), summed ? { value: String(amountOf(r)), disabled: true, help: 'The parts together.' } : { type: 'number' })}
      </Box>
      <RepeatingRows<PartDraft>
        label="Parts" rows={r.parts} onChange={(parts) => set('parts', parts)} newRow={() => ({ label: '', amount: '' })} prefix="parts" error={errors.breakdown} addLabel="Add a part" rowTitle={(_, i) => `Part ${i + 1}`}
        renderRow={(p, part) => (
          <Box sx={two}>
            <Field label="Part" value={p.label} onChange={(v) => part.set('label', v)} />
            <Field label={moneyLabel('Part amount ({currency})')} type="number" value={p.amount} onChange={(v) => part.set('amount', v)} help="Below 0 for a deduction." />
          </Box>
        )}
      />
    </Stack>
  );
}

// ---- One request ----

export function ReleaseDrawer({ id, onClose, onChange }: Readonly<{ id: string; onClose: () => void; onChange: () => void }>) {
  const { org } = usePortal();
  const manager = useManager();
  const page = useApi<ReleasePage>(releasePath(org.slug, id));
  const [approving, setApproving] = useState(false);
  const [left, setLeft] = useState<Array<{ id: string; payee: string; why: string }>>([]);
  const changed = () => { page.reload(); onChange(); };
  const d = page.data;
  return (
    <DetailDrawer
      open width="md" onClose={onClose} title={d?.title || 'Release request'} subtitle={d ? `Asked ${formatDateTime(d.createdAt)} by ${d.createdBy}` : undefined}
      footer={manager && d && d.waiting > 0 && <Button size="small" variant="contained" color="inherit" onClick={() => setApproving(true)}>Approve all that wait</Button>}
    >
      <Loaded from={page}>
        {(p) => (
          <Stack spacing={2}>
            {left.length > 0 && <Alert severity="warning">{left.map((l) => <div key={l.id}>{`${l.payee} is not approved: ${l.why}`}</div>)}</Alert>}
            <Tiles items={[['Asked for', formatMoney(p.totals.asked)], ['Approved', formatMoney(p.totals.approved)], ['To pay', formatMoney(p.totals.toPay)], ['Paid', formatMoney(p.totals.paid)]]} />
            <KeyValues items={[['Period from', p.periodStart && formatDate(p.periodStart)], ['Period to', p.periodEnd && formatDate(p.periodEnd)], ['Agreed terms', p.terms]]} />
            <PanelSection title="Payees">
              <Stack spacing={2.5}>{p.rows.map((r) => <PayeePart key={r.record.id} record={r.record} parts={r.breakdown} onChange={changed} />)}</Stack>
            </PanelSection>
          </Stack>
        )}
      </Loaded>
      {approving && d && (
        <ApproveDialog page={d} onClose={() => setApproving(false)} onDone={(approved, others) => { setApproving(false); setLeft(others); notifySuccess(`Approved: ${approved}.`); changed(); }} />
      )}
    </DetailDrawer>
  );
}

const CLOSED = ['paid', 'rejected'];

/** One payee of a request: the parts of the amount, its status and its files. */
function PayeePart({ record: r, parts, onChange }: Readonly<{ record: PortalRecord; parts: Part[]; onChange: () => void }>) {
  const { org, definition } = usePortal();
  const manager = useManager();
  const files = definition.modules.find((m) => m.id === 'payouts')!.fields.find((f) => f.key === 'evidence')!;
  const v = r.values;
  const save = async (evidence: FileValue[]) => {
    try {
      await saveProof(org.slug, r, evidence);
      onChange();
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };
  return (
    <Box component="section" aria-label={str(v.payee)}>
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography variant="subtitle2" component="h4">{str(v.payee)}</Typography>
        <Status value={v.status} />
        <Typography variant="body2" sx={{ ml: 'auto' }}>{formatMoney(num(v.approvedAmount) ?? num(v.amountRequested))}</Typography>
      </Stack>
      {str(v.description) && <Typography variant="body2" color="text.secondary">{str(v.description)}</Typography>}
      {parts.map((p, i) => (
        <Stack key={i} direction="row" sx={{ justifyContent: 'space-between' }}><Typography variant="body2">{p.label}</Typography><Typography variant="body2">{formatMoney(p.amount)}</Typography></Stack>
      ))}
      {str(v.approvalReason) && <Typography variant="body2" sx={{ mt: 0.5 }}>{`Reason: ${str(v.approvalReason)}`}</Typography>}
      <Box sx={{ mt: 1 }}>
        {manager && !CLOSED.includes(str(v.status))
          ? <FieldInput field={files} module="payouts" value={(v.evidence ?? []) as FileValue[]} onChange={(next) => void save(next as FileValue[])} />
          : <FileLinks files={(v.evidence ?? []) as FileValue[]} />}
      </Box>
    </Box>
  );
}

function ApproveDialog({ page, onClose, onDone }: Readonly<{ page: ReleasePage; onClose: () => void; onDone: (approved: number, left: Array<{ id: string; payee: string; why: string }>) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ note: '', fundingNote: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Approve ${page.waiting} ${page.waiting === 1 ? 'release' : 'releases'}`} description="Each one is approved in full, by the same rules as alone. One that may not be approved stays and says why." submitLabel="Approve all" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        if (!draft.note.trim()) return { fields: { note: 'Say why these are right.' } };
        const answer = await approveReleases(org.slug, page.request, { note: draft.note.trim(), fundingNote: draft.fundingNote.trim() });
        onDone(answer.approved, answer.left);
      }}
    >
      <Field label="Reason" rows={2} value={draft.note} onChange={(note) => setDraft((d) => ({ ...d, note }))} error={errors.note} />
      <Field label="Who funds a shortfall" rows={2} value={draft.fundingNote} onChange={(fundingNote) => setDraft((d) => ({ ...d, fundingNote }))} error={errors.fundingNote} help="Needed when one asks for more than was collected." />
    </FormDialog>
  );
}
