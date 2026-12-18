/** The pay form's lines (label, type, monthly amount, target-linked) with the month's totals under them. */
import { formatMoney } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Delete from '@mui/icons-material/DeleteOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { CompTotals } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { LINE_KIND, PAY_REASON, options } from '../labels.ts';
import { EMPLOYEE_LIMITS, payTotals, type PayLineValues, type PayValues } from './schemas.ts';
import { applySalaryTemplate, fromTemplate, needsCtc, type TemplateLine } from './template.ts';

export function Totals({ totals }: Readonly<{ totals: CompTotals }>) {
  const rows: Array<[string, number]> = [
    ['Fixed gross', totals.fixed], ['Target-linked', totals.variable], ['Gross / month', totals.gross], ['Deductions', totals.deductions],
    ['Net / month', totals.net], ['Employer cost', totals.employer], ['Annual CTC', totals.annualCtc],
  ];
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' }, gap: 1 }} aria-label="Pay totals">
      {rows.map(([l, v]) => (
        <Box key={l}>
          <Typography variant="caption" color="text.secondary">{l}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatMoney(v)}</Typography>
        </Box>
      ))}
    </Box>
  );
}

/** The salary template, filled in from an annual CTC when its lines are worked out from one. */
function Template({ template, onApply }: Readonly<{ template: TemplateLine[]; onApply: (lines: PayLineValues[]) => void }>) {
  const [ctc, setCtc] = useState('');
  const [problem, setProblem] = useState('');
  if (!needsCtc(template)) return <Button size="small" color="inherit" onClick={() => onApply(fromTemplate(template))}>Apply salary template</Button>;
  const apply = () => {
    const annual = Number(ctc);
    if (!(annual > 0) || annual > EMPLOYEE_LIMITS.amountMax * 12) { setProblem('Enter what they cost a year, above zero.'); return; }
    const { lines, over } = applySalaryTemplate(annual, template);
    onApply(lines);
    setProblem(over ? 'The template’s lines come to more than this CTC. Check them.' : '');
  };
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'start' }}>
      <Field label="Annual CTC" type="number" value={ctc} onChange={setCtc} error={problem || undefined} help="The template works the pay lines out from it." />
      <Button color="inherit" sx={{ flexShrink: 0 }} onClick={apply}>Apply salary template</Button>
    </Stack>
  );
}

type Props = Readonly<{
  value: PayValues;
  onChange: (value: PayValues) => void;
  errors: Record<string, string>;
  /** The error keys' prefix ("pay." in the hire form). */
  prefix?: string;
  template?: TemplateLine[];
  hideReason?: boolean;
}>;

export function PayFields({ value, onChange, errors, prefix = '', template = [], hideReason }: Props) {
  const err = (key: string) => errors[`${prefix}${key}`];
  const setLine = (index: number, patch: Partial<PayLineValues>) => onChange({ ...value, lines: value.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)) });
  return (
    <Stack spacing={1.5}>
      <Row>
        <Field label="Effective from" type="date" value={value.effectiveFrom} onChange={(effectiveFrom) => onChange({ ...value, effectiveFrom })} error={err('effectiveFrom')} help="One revision per day. A future date starts later." required />
        {hideReason
          ? <Field label="Currency" value={value.currency} onChange={(currency) => onChange({ ...value, currency })} error={err('currency')} />
          : <Choice label="Reason" value={value.reason} onChange={(reason) => onChange({ ...value, reason })} options={options(PAY_REASON)} error={err('reason')} />}
      </Row>
      {template.length > 0 && <Box><Template template={template} onApply={(lines) => onChange({ ...value, lines })} /></Box>}
      {value.lines.map((line, index) => (
        <Box key={index} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '2fr 1.5fr 1.2fr auto auto' }, gap: 1, alignItems: 'start' }}>
          <Field label="Pay line" value={line.label} onChange={(label) => setLine(index, { label })} error={err(`lines.${index}.label`)} maxLength={EMPLOYEE_LIMITS.componentLabelMax} />
          <Choice label="Type" value={line.kind} onChange={(kind) => setLine(index, { kind: kind as PayLineValues['kind'], targetLinked: kind === 'earning' && line.targetLinked })} options={options(LINE_KIND)} />
          <Field label="Monthly amount" type="number" value={line.amount} onChange={(amount) => setLine(index, { amount })} error={err(`lines.${index}.amount`)} />
          <Box>
            <FormControlLabel
              control={<Checkbox size="small" checked={line.targetLinked} disabled={line.kind !== 'earning'} onChange={(e) => setLine(index, { targetLinked: e.target.checked })} />}
              label="Linked to targets"
            />
            {err(`lines.${index}.targetLinked`) && <FormHelperText error>{err(`lines.${index}.targetLinked`)}</FormHelperText>}
          </Box>
          <IconButton aria-label={`Remove pay line ${index + 1}`} onClick={() => onChange({ ...value, lines: value.lines.filter((_, i) => i !== index) })}><Delete fontSize="small" /></IconButton>
        </Box>
      ))}
      {err('lines') && <FormHelperText error>{err('lines')}</FormHelperText>}
      <Box>
        <Button size="small" color="inherit" startIcon={<Add />} disabled={value.lines.length >= EMPLOYEE_LIMITS.componentsMax}
          onClick={() => onChange({ ...value, lines: [...value.lines, { label: '', kind: 'earning', amount: '', targetLinked: false }] })}>
          Add pay line
        </Button>
      </Box>
      <Totals totals={payTotals(value.lines)} />
      <Field label="Note" value={value.note} onChange={(note) => onChange({ ...value, note })} error={err('note')} multiline />
    </Stack>
  );
}
