/** What the hours are worth: rates per person and project in the organization's currency, budgets, and the draft of an invoice. Owners and admins only. */
import {
  Card, type DataColumn, DataTable, DetailDrawer, errorMessage, FormDialog, formatMoney, FormMoney, FormNumber, FormSwitch, KeyValues, msg, notifyError, notifySuccess, numberText, PanelSection, rules,
  ScrollBox, sectionPath, Stat, StatusChip, t, TrendChart, UrlTabs, useApi, useConfirm, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, askInvoice, saveRate, type Bill, type BilledProject, type Share } from './api.ts';
import { Files, Frame, HOUR, hours, inHours, Loaded, percent, PeriodBar, type Range, rangeOf } from './common.tsx';

const MOST_RATE = 1_000_000;
const amount = (most: number) => rules.money().max(most).nullable().default(null);
export const PROJECT_RATE = y.object({
  billable: y.boolean().defined(), rate: amount(MOST_RATE),
  budgetHours: y.number().min(0, msg('Use a number from 0 up')).max(MOST_RATE).nullable().default(null), budgetAmount: amount(1_000_000_000_000),
});
export const PERSON_RATE = y.object({ rate: amount(MOST_RATE), pay: amount(MOST_RATE) });

const nameOf = (p: BilledProject) => p.name || (p.id ? t('A project that is gone') : t('No project'));
/** How much of its budget a project used, the tighter one of hours and money; null without a budget. */
export function used(p: Pick<BilledProject, 'budgetHours' | 'budgetAmount' | 'usedMs' | 'usedAmount'>): number | null {
  const shares: number[] = [];
  if (p.budgetHours) shares.push(p.usedMs / (p.budgetHours * HOUR));
  if (p.budgetAmount) shares.push(p.usedAmount / p.budgetAmount);
  return shares.length > 0 ? Math.round(Math.max(...shares) * 100) : null;
}
function Budget({ project }: Readonly<{ project: BilledProject }>) {
  const share = used(project);
  if (share === null) return <>—</>;
  if (share > 100) return <StatusChip tone="bad" label={t('Over budget: {{share}}', { share: percent(share) })} />;
  return <StatusChip tone={share > 80 ? 'warn' : 'good'} label={percent(share)} />;
}
const rateText = (rate: number | null | undefined, currency: string) => (rate === null || rate === undefined ? t('Not set') : formatMoney(rate, currency));

function ProjectRate({ project, currency, onClose, onDone }: Readonly<{ project: BilledProject; currency: string; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(PROJECT_RATE, {
    defaultValues: { billable: project.billable, rate: project.rate, budgetHours: project.budgetHours, budgetAmount: project.budgetAmount },
    onSubmit: async (values) => { await saveRate(org.slug, { kind: 'project', id: project.id, ...values }); notifySuccess(t('Saved.')); onDone(); },
  });
  return (
    <FormDialog title={t('Rate and budget of {{name}}', { name: nameOf(project) })} form={form} onClose={onClose}>
      <FormSwitch name="billable" label={t('Bill the time of this project')} />
      <FormMoney name="rate" currency={currency} label={t('An hour costs the client')} hint={t('Empty: the rate of the person who worked.')} />
      <FormNumber name="budgetHours" label={t('Budget in hours')} hint={t('Optional. From the beginning of the project.')} />
      <FormMoney name="budgetAmount" currency={currency} label={t('Budget in money')} hint={t('Optional')} />
    </FormDialog>
  );
}

function PersonRate({ person, currency, onClose, onDone }: Readonly<{ person: Share; currency: string; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(PERSON_RATE, {
    defaultValues: { rate: person.rate, pay: person.pay ?? null },
    onSubmit: async ({ rate, pay }) => {
      const same = { id: person.email, billable: true, budgetHours: null, budgetAmount: null };
      await saveRate(org.slug, { ...same, kind: 'person', rate });
      await saveRate(org.slug, { ...same, kind: 'pay', rate: pay });
      notifySuccess(t('Saved.'));
      onDone();
    },
  });
  return (
    <FormDialog title={t('Rates of {{name}}', { name: person.name })} form={form} onClose={onClose}>
      <FormMoney name="rate" currency={currency} label={t('An hour costs the client')} hint={t('A project with a rate of its own uses that one.')} />
      <FormMoney name="pay" currency={currency} label={t('An hour earns the person')} hint={t('Optional. The person sees what their hours earned; their manager does not.')} />
    </FormDialog>
  );
}

function ProjectPanel({ project, bill, range, onClose, onChange }: Readonly<{ project: BilledProject; bill: Bill; range: Range; onClose: () => void; onChange: () => void }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const money = (n: number) => formatMoney(n, bill.currency);
  const invoice = async () => {
    const yes = await confirm({
      title: t('Ask Finance for a draft invoice?'), confirmLabel: t('Ask Finance'),
      message: t('{{amount}} for {{hours}}. Finance checks the draft before anybody gets it.', { amount: money(project.amount), hours: hours(project.ms) }),
    });
    if (!yes) return;
    try {
      await askInvoice(org.slug, { project: project.id, ...range });
      notifySuccess(t('Finance was asked for the draft.'));
      void navigate(sectionPath(org.slug, 'invoice-drafts'));
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  const budget = (total: number | null, text: (n: number) => string, now: number) => (total ? t('{{used}} of {{budget}}', { used: text(now), budget: text(total) }) : text(now));
  return (
    <DetailDrawer
      open onClose={onClose} title={nameOf(project)} subtitle={project.client}
      footer={project.id && (
        <>
          <Button color="inherit" variant="outlined" onClick={() => setEditing(true)}>{t('Change rate and budget')}</Button>
          {project.amount > 0 && <Button color="inherit" variant="contained" onClick={() => void invoice()}>{t('Draft an invoice')}</Button>}
        </>
      )}
    >
      <Stack spacing={2.5}>
        <KeyValues items={[
          [t('Time'), hours(project.ms)], [t('Amount'), project.billable ? money(project.amount) : t('Not billed')],
          [t('Rate of the project'), rateText(project.rate, bill.currency)], [t('Budget used'), <Budget key="budget" project={project} />],
          [t('Hours since the beginning'), budget(project.budgetHours && project.budgetHours * HOUR, hours, project.usedMs)],
          [t('Amount since the beginning'), budget(project.budgetAmount, money, project.usedAmount)],
        ]} />
        {project.people.length > 0 && (
          <PanelSection title={t('Who worked on it')}>
            <ScrollBox label={t('Who worked on it')}>
              <Table size="small" aria-label={t('Who worked on it')}>
                <TableHead><TableRow><TableCell>{t('Person')}</TableCell><TableCell align="right">{t('Time')}</TableCell><TableCell align="right">{t('Rate')}</TableCell><TableCell align="right">{t('Amount')}</TableCell></TableRow></TableHead>
                <TableBody>
                  {project.people.map((s) => (
                    <TableRow key={s.email}>
                      <TableCell sx={{ overflowWrap: 'anywhere' }}>{s.name}</TableCell><TableCell align="right">{hours(s.ms)}</TableCell>
                      <TableCell align="right">{rateText(s.rate, bill.currency)}</TableCell><TableCell align="right">{money(s.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </PanelSection>
        )}
      </Stack>
      {editing && <ProjectRate project={project} currency={bill.currency} onClose={() => setEditing(false)} onDone={() => { setEditing(false); onChange(); }} />}
    </DetailDrawer>
  );
}

function Projects({ bill, range, onChange }: Readonly<{ bill: Bill; range: Range; onChange: () => void }>) {
  const [open, setOpen] = useState<string | null>(null);
  const chosen = bill.projects.find((p) => p.id === open);
  const columns: DataColumn<BilledProject>[] = [
    { field: 'name', header: t('Project'), hideable: false, minWidth: 160, value: nameOf },
    { field: 'client', header: t('Client'), minWidth: 120 },
    { field: 'ms', header: t('Time'), type: 'number', align: 'right', render: (p) => hours(p.ms), exportValue: (p) => inHours(p.ms) },
    { field: 'amount', header: t('Amount'), type: 'number', align: 'right', render: (p) => (p.billable ? formatMoney(p.amount, bill.currency) : t('Not billed')) },
    { field: 'unpriced', header: t('Rate'), filterable: false, value: (p) => (p.unpriced ? t('Rate missing') : rateText(p.rate, bill.currency)), render: (p) => (p.unpriced ? <StatusChip tone="warn" label={t('Rate missing')} /> : rateText(p.rate, bill.currency)) },
    { field: 'used', header: t('Budget used'), filterable: false, value: (p) => used(p) ?? '', render: (p) => <Budget project={p} /> },
  ];
  return (
    <>
      <DataTable
        tableId="tracker-billing" ariaLabel={t('Projects')} columns={columns} rows={bill.projects} getRowId={(p) => p.id || 'none'} rowLabel={nameOf} onRowClick={(p) => setOpen(p.id)}
        emptyText={t('Nobody worked in these days.')}
      />
      {chosen && <ProjectPanel project={chosen} bill={bill} range={range} onClose={() => setOpen(null)} onChange={onChange} />}
    </>
  );
}

/** What each person's hours are worth in these days, with their rates. */
function People({ bill, onChange }: Readonly<{ bill: Bill; onChange: () => void }>) {
  const [open, setOpen] = useState<Share | null>(null);
  const shares = bill.projects.flatMap((p) => p.people);
  const rows = bill.rates.map((r) => {
    const own = shares.filter((s) => s.email === r.email);
    return { ...r, ms: own.reduce((sum, s) => sum + s.ms, 0), amount: own.reduce((sum, s) => sum + s.amount, 0) };
  });
  const rate = (field: 'rate' | 'pay', header: string): DataColumn<Share> => ({ field, header, type: 'number', align: 'right', render: (s) => rateText(s[field], bill.currency) });
  const columns: DataColumn<Share>[] = [
    { field: 'name', header: t('Person'), hideable: false, minWidth: 160 },
    { field: 'email', header: t('Email'), hidden: true },
    { field: 'ms', header: t('Time'), type: 'number', align: 'right', render: (s) => hours(s.ms), exportValue: (s) => inHours(s.ms) },
    { field: 'amount', header: t('Amount'), type: 'number', align: 'right', render: (s) => formatMoney(s.amount, bill.currency) },
    rate('rate', t('Client pays an hour')), rate('pay', t('Person earns an hour')),
  ];
  const most = rows.filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 12);
  return (
    <Stack spacing={2}>
      {most.length > 0 && (
        <Card>
          <TrendChart
            title={t('Amount per person ({{currency}})', { currency: bill.currency })} type="bar" labels={most.map((r) => r.name)}
            series={[{ key: 'amount', label: t('Amount'), data: most.map((r) => r.amount) }]}
          />
        </Card>
      )}
      <DataTable
        tableId="tracker-rates" ariaLabel={t('Rates per person')} columns={columns} rows={rows} getRowId={(s) => s.email} rowLabel={(s) => s.name} onRowClick={setOpen}
        emptyText={t('Nobody has tracking access yet. Give it on the People page.')}
      />
      {open && <PersonRate person={open} currency={bill.currency} onClose={() => setOpen(null)} onDone={() => { setOpen(null); onChange(); }} />}
    </Stack>
  );
}

function Shown({ bill, range, onChange }: Readonly<{ bill: Bill; range: Range; onChange: () => void }>) {
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <Stat label={t('To bill')} value={formatMoney(bill.amount, bill.currency)} />
        <Stat label={t('Billable time')} value={hours(bill.billableMs)} hint={t('{{time}} in all', { time: hours(bill.ms) })} />
        <Stat label={t('Projects without a rate')} value={numberText(bill.projects.filter((p) => p.unpriced).length)} />
        <Stat label={t('Over budget')} value={numberText(bill.projects.filter((p) => used(p)! > 100).length)} />
      </Box>
      <UrlTabs label={t('Billing')} items={[
        { value: 'projects', label: t('Projects'), content: <Projects bill={bill} range={range} onChange={onChange} /> },
        { value: 'people', label: t('People and rates'), content: <People bill={bill} onChange={onChange} /> },
      ]} />
    </Stack>
  );
}

function Asked() {
  const { org } = usePortal();
  const [range, setRange] = useState<Range>(() => rangeOf('month'));
  const state = useApi<Bill>(api(org.slug, 'billing', range));
  return (
    <Stack spacing={2}>
      <PeriodBar range={range} onRange={setRange}><Files path="billing/file" query={range} name="billing" /></PeriodBar>
      <Loaded state={state}>{(bill) => <Shown bill={bill} range={range} onChange={state.reload} />}</Loaded>
    </Stack>
  );
}

export function Billing({ title }: Readonly<{ title: string }>) {
  return <Frame title={title} need="own" description={t('Recorded hours and approved time away from the computer, times your rates. Idle time is never billed.')}>{() => <Asked />}</Frame>;
}
