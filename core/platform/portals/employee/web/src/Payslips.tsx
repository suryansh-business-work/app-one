/** Payslips: every month HR has released, and one payslip in full (earnings, deductions, adjustments), printable. */
import { Card, dates, DownloadButton, formatDate, formatDateTime, formatMoney, KeyValues, orgApi, ScrollBox, SectionHeader, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { jsonList, minePath, num, str, type Mine } from './api.ts';
import { Empty, Loading, Problem, Status } from './common.tsx';

export type PayLine = { label: string; kind: 'earning' | 'deduction' | 'employer'; amount: number; targetLinked?: boolean; percent?: number };
export type Adjustment = { label: string; kind: 'earning' | 'deduction'; amount: number; note?: string };

const KIND_TITLE: Record<PayLine['kind'], string> = { earning: 'Earnings', deduction: 'Deductions', employer: 'Paid by the employer' };

export function Payslips({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const mine = useApi<Mine>(minePath(org.slug, 'payslips'));
  const [open, setOpen] = useState<string | null>(null);

  if (mine.loading && !mine.data) return <Loading />;
  if (mine.error && !mine.data) return <Problem error={mine.error} retry={mine.reload} />;
  const items = mine.data!.items;
  const slip = items.find((p) => p.id === open);
  if (slip) return <PayslipDetail slip={slip} onBack={() => setOpen(null)} />;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Your salary for each month HR has released." />
      <Card>
        {items.length === 0 ? <Empty>No payslips yet. They appear here once HR releases a month's salary.</Empty> : (
          <ScrollBox label="Payslips">
            <Table size="small" aria-label="Payslips">
              <TableHead>
                <TableRow>
                  <TableCell>Month</TableCell>
                  <TableCell>Pay date</TableCell>
                  <TableCell>Payment</TableCell>
                  <TableCell align="right">Days paid</TableCell>
                  <TableCell align="right">Gross</TableCell>
                  <TableCell align="right">Net pay</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{dates.formatMonth(str(p.values.month))}</TableCell>
                    <TableCell>{str(p.values.payOn) ? formatDate(str(p.values.payOn)) : '—'}</TableCell>
                    <TableCell>{str(p.values.payStatus) ? <Status value={p.values.payStatus} /> : '—'}</TableCell>
                    <TableCell align="right">{num(p.values.payableDays) ?? '—'}</TableCell>
                    <TableCell align="right">{formatMoney(num(p.values.gross))}</TableCell>
                    <TableCell align="right">{formatMoney(num(p.values.net))}</TableCell>
                    <TableCell align="right"><Button size="small" onClick={() => setOpen(p.id)}>View</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
    </Stack>
  );
}

function Lines({ rows, currency }: Readonly<{ rows: Array<{ label: string; amount: number; note?: string }>; currency?: string }>) {
  return (
    <ScrollBox label="Amounts">
      <Table size="small" aria-label="Amounts">
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={`${r.label}-${i}`}>
              <TableCell>{r.label}{r.note && <Typography variant="caption" color="text.secondary" component="div">{r.note}</Typography>}</TableCell>
              <TableCell align="right">{formatMoney(r.amount, currency)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

/** A card for each kind of line: earnings, deductions and what the employer pays. */
export function LineCards({ lines, labelOf, currency }: Readonly<{ lines: PayLine[]; labelOf: (line: PayLine) => string; currency?: string }>) {
  return (['earning', 'deduction', 'employer'] as const).map((kind) => {
    const rows = lines.filter((l) => l.kind === kind).map((l) => ({ label: labelOf(l), amount: l.amount }));
    return rows.length ? <Card key={kind} title={KIND_TITLE[kind]}><Lines rows={rows} currency={currency} /></Card> : null;
  });
}

export function PayslipDetail({ slip, onBack }: Readonly<{ slip: PortalRecord; onBack: () => void }>) {
  const { org } = usePortal();
  const v = slip.values;
  const lines = jsonList<PayLine>(v.breakdown);
  const adjustments = jsonList<Adjustment>(v.adjustments);
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={`Payslip · ${dates.formatMonth(str(v.month))}`}
        description={[str(v.employeeName), str(v.employeeCode)].filter(Boolean).join(' · ') || undefined}
        actions={
          <Stack direction="row" spacing={1} className="no-print">
            <Button color="inherit" onClick={onBack}>All payslips</Button>
            <Button color="inherit" onClick={() => window.print()}>Print</Button>
            <DownloadButton variant="contained" path={`${orgApi(org.slug)}/me/payslips/${slip.id}/pdf`} fileName={`payslip-${str(v.month)}.pdf`}>Download PDF</DownloadButton>
          </Stack>
        }
      />
      <Card title="Summary">
        <KeyValues
          columns={3}
          items={[
            ['Pay date', str(v.payOn) ? formatDate(str(v.payOn)) : null],
            ['Payment', str(v.payStatus) ? <Status key="pay" value={v.payStatus} /> : null],
            ['Paid at', str(v.paidAt) ? formatDateTime(str(v.paidAt)) : null],
            ['Bank reference', str(v.payReference)],
            ['Days in month', num(v.daysInMonth)],
            ['Days paid', num(v.payableDays)],
            ['Unpaid days', num(v.lopDays)],
            ['Gross', formatMoney(num(v.gross))],
            ['Deductions', formatMoney(num(v.deductions))],
            ['Net pay', <strong key="net">{formatMoney(num(v.net))}</strong>],
          ]}
        />
      </Card>
      <LineCards lines={lines} labelOf={(l) => (l.targetLinked && l.percent !== undefined ? `${l.label} (${l.percent}% of target)` : l.label)} />
      {adjustments.length > 0 && (
        <Card title="Adjustments">
          <Lines rows={adjustments.map((a) => ({ label: `${a.label} (${a.kind === 'earning' ? 'added' : 'taken off'})`, amount: a.amount, note: a.note }))} />
        </Card>
      )}
      {lines.length === 0 && adjustments.length === 0 && <Empty>HR sent no line-by-line breakdown for this month.</Empty>}
    </Stack>
  );
}
