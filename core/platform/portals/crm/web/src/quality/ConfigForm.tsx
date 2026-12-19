/**
 * The scoring model's form: criteria (name, weightage, row controls, on and required switches, automatic check and
 * its threshold, guidance, sub-criteria with their sub-total), the weightage total bar, qualification (gates only or a
 * minimum score) and the bands. Read-only unless a draft is being edited. Issues from the rules show next to the
 * fields they concern.
 */
import { FormNumber, FormSelect, FormSwitch, FormText, StatusChip, useFormScope } from '@dashapp/platform-ui';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useEffect } from 'react';
import type { Criterion, Issue, QualityConfig, SubCriterion } from '../api.ts';
import { bandTone } from '../common.tsx';
import { moved } from '../CustomFields.tsx';
import { modelSchema } from '../schemas.ts';
import type { Limits } from './api.ts';
import { AUTO_CHECK_LABELS, THRESHOLD_LABELS } from './labels.ts';

export const DEFAULT_LIMITS: Limits = { criteria: 30, subCriteria: 12, bands: 8, name: 80, guidance: 300, note: 300 };

export const newCriterion = (): Criterion => ({ key: '', name: '', weightage: 0, enabled: true, mandatory: false, autoCheck: 'none', threshold: null, guidance: '', subCriteria: [] });
export const newSub = (): SubCriterion => ({ key: '', name: '', points: 0, mandatory: false, autoCheck: 'none', threshold: null, guidance: '' });

const round2 = (n: number) => Math.round(n * 100) / 100;
const TONES = [{ value: 'success', label: 'Success' }, { value: 'warning', label: 'Warning' }, { value: 'error', label: 'Error' }];

/** What the fields hold as a model; a number that is missing stays missing. */
export function readModel(typed: object): QualityConfig {
  const { changeNote: _note, ...config } = modelSchema.cast(typed, { assert: false, stripUnknown: true });
  return config as QualityConfig;
}

/** The enabled criteria's weightage (NaN when a value is not a number). */
export const weightTotal = (c: QualityConfig): number => round2(c.criteria.filter((x) => x.enabled).reduce((t, x) => t + x.weightage, 0));
export const subTotal = (c: Criterion): number => round2(c.subCriteria.reduce((t, s) => t + s.points, 0));

/** How the total stands against 100: an alert severity and its words. */
export function totalState(total: number): { severity: 'error' | 'warning' | 'success' | 'info'; text: string } {
  if (!Number.isFinite(total)) return { severity: 'info', text: 'Fix the weightage values to see whether they add up to 100%.' };
  if (total > 100) return { severity: 'error', text: `Total weightage: ${total}%. Weightage cannot exceed 100%.` };
  if (total < 100) return { severity: 'warning', text: `Total weightage: ${total}%. Allocate the remaining ${round2(100 - total)}% before publishing.` };
  return { severity: 'success', text: 'Weightage adds up to 100%.' };
}

/** How a criterion's sub-criteria points stand against its weightage. */
export function subState(c: Criterion): { severity: 'error' | 'warning' | 'success'; text: string } {
  const t = subTotal(c);
  if (t > c.weightage) return { severity: 'error', text: `Sub-criteria points: ${t} of ${c.weightage}. They cannot add up to more than the weightage.` };
  if (t < c.weightage) return { severity: 'warning', text: `Sub-criteria points: ${t} of ${c.weightage}.` };
  return { severity: 'success', text: 'Sub-criteria points add up to the weightage.' };
}

type Checks = { autoChecks: string[]; thresholdChecks: string[] };
type Props = Readonly<Checks & { readOnly: boolean; issues: Issue[]; limits?: Limits }>;

function RowControls({ label, index, count, readOnly, onMove, onDelete }: Readonly<{ label: string; index: number; count: number; readOnly: boolean; onMove: (to: number) => void; onDelete: () => void }>) {
  if (readOnly) return null;
  return (
    <Stack direction="row">
      <Tooltip title="Move up"><span><IconButton size="small" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowUpwardIcon fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title="Move down"><span><IconButton size="small" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}><ArrowDownwardIcon fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete ${label}`} onClick={onDelete}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
    </Stack>
  );
}

function CheckFields({ at, readOnly, autoChecks, thresholdChecks }: Readonly<Checks & { at: string; readOnly: boolean }>) {
  const { watch, setValue } = useFormScope();
  const [autoCheck, threshold] = watch([`${at}.autoCheck`, `${at}.threshold`]) as [string, string | number | null];
  return (
    <>
      <FormSelect
        name={`${at}.autoCheck`} label="Automatic check" disabled={readOnly} options={autoChecks.map((k) => ({ value: k, label: AUTO_CHECK_LABELS[k] ?? k }))}
        onChange={(next) => setValue(`${at}.threshold`, thresholdChecks.includes(next) ? threshold || 1 : null)}
      />
      {thresholdChecks.includes(autoCheck) && (
        <FormNumber
          name={`${at}.threshold`} label={THRESHOLD_LABELS[autoCheck] ?? 'Threshold'} disabled={readOnly} hint="A whole number from 1 to 10,000,000."
          slotProps={{ htmlInput: { min: 1, max: 10_000_000, step: 1 } }}
        />
      )}
    </>
  );
}

/** The fields of the model, inside a form of `modelSchema`. `issues` are the broken rules the server found. */
export function ConfigForm({ readOnly, issues, autoChecks, thresholdChecks, limits = DEFAULT_LIMITS }: Props) {
  const { watch, setValue, setError, clearErrors, getValues, errors } = useFormScope();
  const config = readModel(watch());
  const checks = { autoChecks, thresholdChecks, readOnly };
  const issueAt = (path: string) => issues.find((x) => x.path === path)?.message;
  const total = weightTotal(config);
  const state = totalState(total);
  const put = (path: string, list: readonly unknown[]) => setValue(path, list, { shouldDirty: true });
  const without = <T,>(list: readonly T[], at: number) => list.filter((_, j) => j !== at);
  const gatesOnly = config.minQualificationScore === null;

  useEffect(() => clearErrors(), [issues, clearErrors]);
  // The form drops a message when its field is left or changed; the server's stay until it answers again. One at a
  // list would hide the ones at its rows: it shows beside the list.
  useEffect(() => {
    for (const { path, message } of issues) if (!errors[path] && !Array.isArray(getValues(path))) setError(path, { message });
  });

  return (
    <Stack spacing={2}>
      <Box>
        <LinearProgress
          aria-label="Weightage total"
          variant="determinate"
          value={Number.isFinite(total) ? Math.min(100, Math.max(0, total)) : 0}
          color={state.severity}
          sx={{ height: 8, borderRadius: 4, mb: 1 }}
        />
        <Alert severity={state.severity}>{state.text}</Alert>
        {issueAt('criteria') && <Typography variant="caption" color="error">{issueAt('criteria')}</Typography>}
      </Box>

      {config.criteria.map((c, i) => {
        const path = `criteria.${i}`;
        const label = c.name || `criterion ${i + 1}`;
        const showCheck = c.subCriteria.length === 0 || c.autoCheck !== 'none';
        return (
          <Paper key={`${c.key}-${i}`} variant="outlined" sx={{ p: 1.5 }} aria-label={`Criterion ${label}`}>
            <Stack spacing={1.5}>
              <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                <Typography variant="subtitle2" sx={{ flex: 1 }}>{c.name || 'New criterion'}</Typography>
                {!c.enabled && <StatusChip label="Off" />}
                {c.mandatory && <StatusChip label="Required" tone="info" />}
                <RowControls
                  label={label} index={i} count={config.criteria.length} readOnly={readOnly}
                  onMove={(to) => put('criteria', moved(config.criteria, i, to))} onDelete={() => put('criteria', without(config.criteria, i))}
                />
              </Stack>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 1.5 }}>
                <FormText name={`${path}.name`} label="Name" required disabled={readOnly} slotProps={{ htmlInput: { maxLength: limits.name } }} />
                <FormNumber name={`${path}.weightage`} label="Weightage (%)" disabled={readOnly} slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }} />
              </Box>
              <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
                <FormSwitch name={`${path}.enabled`} label="Enabled" disabled={readOnly} hint="Off: the criterion is kept but not scored." />
                <FormSwitch name={`${path}.mandatory`} label="Mandatory (a gate)" disabled={readOnly} hint="A lead qualifies only when one of its items is verified." />
              </Stack>
              {showCheck && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 1.5 }}>
                  <CheckFields at={path} {...checks} />
                </Box>
              )}
              <FormText name={`${path}.guidance`} label="Guidance" multiline minRows={1} disabled={readOnly} hint="What to check and how to decide." slotProps={{ htmlInput: { maxLength: limits.guidance } }} />

              {c.subCriteria.map((s, k) => {
                const sp = `${path}.subCriteria.${k}`;
                const sl = s.name || `sub-criterion ${k + 1}`;
                return (
                  <Box key={`${s.key}-${k}`} sx={{ pl: 2, borderLeft: 2, borderColor: 'divider' }} aria-label={`Sub-criterion ${sl}`}>
                    <Stack spacing={1}>
                      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr auto' }, gap: 1, alignItems: 'start' }}>
                        <FormText name={`${sp}.name`} label="Sub-criterion" required disabled={readOnly} slotProps={{ htmlInput: { maxLength: limits.name } }} />
                        <FormNumber name={`${sp}.points`} label="Points" disabled={readOnly} slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }} />
                        <RowControls
                          label={sl} index={k} count={c.subCriteria.length} readOnly={readOnly}
                          onMove={(to) => put(`${path}.subCriteria`, moved(c.subCriteria, k, to))} onDelete={() => put(`${path}.subCriteria`, without(c.subCriteria, k))}
                        />
                      </Box>
                      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 2fr 1fr' }, gap: 1, alignItems: 'start' }}>
                        <FormSwitch name={`${sp}.mandatory`} label="Mandatory" disabled={readOnly} />
                        <CheckFields at={sp} {...checks} />
                      </Box>
                      <FormText name={`${sp}.guidance`} label="Guidance" multiline disabled={readOnly} slotProps={{ htmlInput: { maxLength: limits.guidance } }} />
                    </Stack>
                  </Box>
                );
              })}
              {c.subCriteria.length > 0 && <Alert severity={subState(c).severity} aria-label={`Sub-total of ${label}`}>{subState(c).text}</Alert>}
              {issueAt(`${path}.subCriteria`) && <Typography variant="caption" color="error">{issueAt(`${path}.subCriteria`)}</Typography>}
              {!readOnly && (
                <Button size="small" color="inherit" sx={{ alignSelf: 'flex-start' }} disabled={c.subCriteria.length >= limits.subCriteria}
                  onClick={() => put(`${path}.subCriteria`, [...c.subCriteria, newSub()])}>Add sub-criterion</Button>
              )}
            </Stack>
          </Paper>
        );
      })}
      {!readOnly && (
        <Button color="inherit" variant="outlined" sx={{ alignSelf: 'flex-start' }} disabled={config.criteria.length >= limits.criteria}
          onClick={() => put('criteria', [...config.criteria, newCriterion()])}>Add criterion</Button>
      )}

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack spacing={1.5}>
          <Typography variant="subtitle2">Qualification</Typography>
          <FormControlLabel label="Qualify on gates only" control={
            <Switch checked={gatesOnly} disabled={readOnly} onChange={(e) => setValue('minQualificationScore', e.target.checked ? null : 60, { shouldDirty: true })} />
          } />
          {!gatesOnly && <FormNumber name="minQualificationScore" label="Minimum qualifying score" required disabled={readOnly} hint="From 0 to 100, at most 2 decimals." sx={{ maxWidth: 280 }} />}
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack spacing={1.5}>
          <Typography variant="subtitle2">Classification bands</Typography>
          {config.bands.map((b, i) => (
            <Stack key={`${b.key}-${i}`} direction="row" sx={{ gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }} aria-label={`Band ${b.label || i + 1}`}>
              <Box sx={{ pt: 1 }}><StatusChip label={b.label || 'Band'} tone={bandTone(b.tone)} /></Box>
              <FormText name={`bands.${i}.label`} label="Label" fullWidth={false} disabled={readOnly} slotProps={{ htmlInput: { maxLength: limits.name } }} />
              <FormNumber name={`bands.${i}.min`} label="Minimum score" disabled={readOnly} sx={{ width: 150 }} />
              <FormSelect name={`bands.${i}.tone`} label="Tone" options={TONES} disabled={readOnly} sx={{ width: 140 }} />
              {!readOnly && <IconButton aria-label={`Delete band ${b.label || i + 1}`} onClick={() => put('bands', without(config.bands, i))}><DeleteOutlineIcon fontSize="small" /></IconButton>}
            </Stack>
          ))}
          {issueAt('bands') && <Typography variant="caption" color="error">{issueAt('bands')}</Typography>}
          {!readOnly && (
            <Button size="small" color="inherit" sx={{ alignSelf: 'flex-start' }} disabled={config.bands.length >= limits.bands}
              onClick={() => put('bands', [...config.bands, { key: '', label: '', min: 0, tone: 'warning' }])}>Add band</Button>
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}
