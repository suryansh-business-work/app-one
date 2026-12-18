/**
 * The scoring model's form: criteria (name, weightage, row controls, on and required switches, automatic check and
 * its threshold, guidance, sub-criteria with their sub-total), the weightage total bar, qualification (gates only or a
 * minimum score) and the bands. Read-only unless a draft is being edited. Issues from the rules show next to the
 * fields they concern.
 */
import { StatusChip } from '@dashapp/platform-ui';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { Band, Criterion, Issue, QualityConfig, SubCriterion } from '../api.ts';
import { bandTone } from '../common.tsx';
import type { Limits } from './api.ts';
import { AUTO_CHECK_LABELS, THRESHOLD_LABELS } from './labels.ts';

export const DEFAULT_LIMITS: Limits = { criteria: 30, subCriteria: 12, bands: 8, name: 80, guidance: 300, note: 300 };

export const newCriterion = (): Criterion => ({ key: '', name: '', weightage: 0, enabled: true, mandatory: false, autoCheck: 'none', threshold: null, guidance: '', subCriteria: [] });
export const newSub = (): SubCriterion => ({ key: '', name: '', points: 0, mandatory: false, autoCheck: 'none', threshold: null, guidance: '' });

const round2 = (n: number) => Math.round(n * 100) / 100;
/** The enabled criteria's weightage (NaN when a value is not a number). */
export const weightTotal = (c: QualityConfig): number => round2(c.criteria.filter((x) => x.enabled).reduce((t, x) => t + x.weightage, 0));
export const subTotal = (c: Criterion): number => round2(c.subCriteria.reduce((t, s) => t + s.points, 0));

/** Moves item `i` of a list by `by` (-1 up, +1 down); the same list when it cannot move. */
export function move<T>(list: readonly T[], i: number, by: -1 | 1): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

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

const toNumber = (s: string): number => (s.trim() === '' ? Number.NaN : Number(s));

type Props = Readonly<{
  config: QualityConfig;
  onChange: (next: QualityConfig) => void;
  readOnly: boolean;
  issues: Issue[];
  autoChecks: string[];
  thresholdChecks: string[];
  limits?: Limits;
}>;

function RowControls({ label, index, count, readOnly, onMove, onDelete }: Readonly<{ label: string; index: number; count: number; readOnly: boolean; onMove: (by: -1 | 1) => void; onDelete: () => void }>) {
  if (readOnly) return null;
  return (
    <Stack direction="row">
      <Tooltip title="Move up"><span><IconButton size="small" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUpwardIcon fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title="Move down"><span><IconButton size="small" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDownwardIcon fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete ${label}`} onClick={onDelete}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
    </Stack>
  );
}

function CheckFields({ autoCheck, threshold, readOnly, autoChecks, thresholdChecks, path, issueAt, onChange }: Readonly<{
  autoCheck: string;
  threshold: number | null;
  readOnly: boolean;
  autoChecks: string[];
  thresholdChecks: string[];
  path: string;
  issueAt: (p: string) => string | undefined;
  onChange: (patch: { autoCheck?: string; threshold?: number | null }) => void;
}>) {
  const needs = thresholdChecks.includes(autoCheck);
  return (
    <>
      <TextField
        select
        size="small"
        label="Automatic check"
        value={autoCheck}
        disabled={readOnly}
        onChange={(e) => onChange({ autoCheck: e.target.value, threshold: thresholdChecks.includes(e.target.value) ? threshold ?? 1 : null })}
        error={Boolean(issueAt(`${path}.autoCheck`))}
        helperText={issueAt(`${path}.autoCheck`)}
      >
        {autoChecks.map((k) => <MenuItem key={k} value={k}>{AUTO_CHECK_LABELS[k] ?? k}</MenuItem>)}
      </TextField>
      {needs && (
        <TextField
          size="small"
          type="number"
          label={THRESHOLD_LABELS[autoCheck] ?? 'Threshold'}
          value={threshold ?? ''}
          disabled={readOnly}
          onChange={(e) => onChange({ threshold: e.target.value === '' ? null : Number(e.target.value) })}
          error={Boolean(issueAt(`${path}.threshold`))}
          helperText={issueAt(`${path}.threshold`) ?? 'A whole number from 1 to 10,000,000.'}
          slotProps={{ htmlInput: { min: 1, max: 10_000_000, step: 1 } }}
        />
      )}
    </>
  );
}

export function ConfigForm({ config, onChange, readOnly, issues, autoChecks, thresholdChecks, limits = DEFAULT_LIMITS }: Props) {
  const issueAt = (path: string) => issues.find((x) => x.path === path)?.message;
  const total = weightTotal(config);
  const state = totalState(total);
  const setCriterion = (i: number, patch: Partial<Criterion>) => onChange({ ...config, criteria: config.criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setSub = (i: number, k: number, patch: Partial<SubCriterion>) =>
    setCriterion(i, { subCriteria: config.criteria[i]!.subCriteria.map((s, j) => (j === k ? { ...s, ...patch } : s)) });
  const setBand = (i: number, patch: Partial<Band>) => onChange({ ...config, bands: config.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const gatesOnly = config.minQualificationScore === null;

  return (
    <Stack spacing={2}>
      <Box>
        <LinearProgress
          aria-label="Weightage total"
          variant="determinate"
          value={Number.isFinite(total) ? Math.min(100, Math.max(0, total)) : 0}
          color={state.severity === 'success' ? 'success' : state.severity === 'error' ? 'error' : state.severity === 'warning' ? 'warning' : 'info'}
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
                  label={label}
                  index={i}
                  count={config.criteria.length}
                  readOnly={readOnly}
                  onMove={(by) => onChange({ ...config, criteria: move(config.criteria, i, by) })}
                  onDelete={() => onChange({ ...config, criteria: config.criteria.filter((_, j) => j !== i) })}
                />
              </Stack>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 1.5 }}>
                <TextField size="small" label="Name" required value={c.name} disabled={readOnly} onChange={(e) => setCriterion(i, { name: e.target.value })}
                  error={Boolean(issueAt(`${path}.name`))} helperText={issueAt(`${path}.name`)} slotProps={{ htmlInput: { maxLength: limits.name } }} />
                <TextField size="small" type="number" label="Weightage (%)" value={Number.isNaN(c.weightage) ? '' : c.weightage} disabled={readOnly}
                  onChange={(e) => setCriterion(i, { weightage: toNumber(e.target.value) })}
                  error={Boolean(issueAt(`${path}.weightage`))} helperText={issueAt(`${path}.weightage`)} slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }} />
              </Box>
              <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
                <Box>
                  <FormControlLabel label="Enabled" control={<Switch checked={c.enabled} disabled={readOnly} onChange={(e) => setCriterion(i, { enabled: e.target.checked })} />} />
                  <Typography variant="caption" color="text.secondary" component="div">Off: the criterion is kept but not scored.</Typography>
                </Box>
                <Box>
                  <FormControlLabel label="Mandatory (a gate)" control={<Switch checked={c.mandatory} disabled={readOnly} onChange={(e) => setCriterion(i, { mandatory: e.target.checked })} />} />
                  <Typography variant="caption" color="text.secondary" component="div">A lead qualifies only when one of its items is verified.</Typography>
                </Box>
              </Stack>
              {showCheck && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 1.5 }}>
                  <CheckFields autoCheck={c.autoCheck} threshold={c.threshold} readOnly={readOnly} autoChecks={autoChecks} thresholdChecks={thresholdChecks} path={path} issueAt={issueAt}
                    onChange={(p) => setCriterion(i, p)} />
                </Box>
              )}
              <TextField size="small" label="Guidance" multiline minRows={1} value={c.guidance} disabled={readOnly} onChange={(e) => setCriterion(i, { guidance: e.target.value })}
                error={Boolean(issueAt(`${path}.guidance`))} helperText={issueAt(`${path}.guidance`) ?? 'What to check and how to decide.'} slotProps={{ htmlInput: { maxLength: limits.guidance } }} />

              {c.subCriteria.map((s, k) => {
                const sp = `${path}.subCriteria.${k}`;
                const sl = s.name || `sub-criterion ${k + 1}`;
                return (
                  <Box key={`${s.key}-${k}`} sx={{ pl: 2, borderLeft: 2, borderColor: 'divider' }} aria-label={`Sub-criterion ${sl}`}>
                    <Stack spacing={1}>
                      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr auto' }, gap: 1, alignItems: 'start' }}>
                        <TextField size="small" label="Sub-criterion" required value={s.name} disabled={readOnly} onChange={(e) => setSub(i, k, { name: e.target.value })}
                          error={Boolean(issueAt(`${sp}.name`))} helperText={issueAt(`${sp}.name`)} slotProps={{ htmlInput: { maxLength: limits.name } }} />
                        <TextField size="small" type="number" label="Points" value={Number.isNaN(s.points) ? '' : s.points} disabled={readOnly} onChange={(e) => setSub(i, k, { points: toNumber(e.target.value) })}
                          error={Boolean(issueAt(`${sp}.points`))} helperText={issueAt(`${sp}.points`)} slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }} />
                        <RowControls label={sl} index={k} count={c.subCriteria.length} readOnly={readOnly}
                          onMove={(by) => setCriterion(i, { subCriteria: move(c.subCriteria, k, by) })}
                          onDelete={() => setCriterion(i, { subCriteria: c.subCriteria.filter((_, j) => j !== k) })} />
                      </Box>
                      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 2fr 1fr' }, gap: 1, alignItems: 'start' }}>
                        <FormControlLabel label="Mandatory" control={<Switch checked={s.mandatory} disabled={readOnly} onChange={(e) => setSub(i, k, { mandatory: e.target.checked })} />} />
                        <CheckFields autoCheck={s.autoCheck} threshold={s.threshold} readOnly={readOnly} autoChecks={autoChecks} thresholdChecks={thresholdChecks} path={sp} issueAt={issueAt}
                          onChange={(p) => setSub(i, k, p)} />
                      </Box>
                      <TextField size="small" label="Guidance" multiline value={s.guidance} disabled={readOnly} onChange={(e) => setSub(i, k, { guidance: e.target.value })}
                        error={Boolean(issueAt(`${sp}.guidance`))} helperText={issueAt(`${sp}.guidance`)} slotProps={{ htmlInput: { maxLength: limits.guidance } }} />
                    </Stack>
                  </Box>
                );
              })}
              {c.subCriteria.length > 0 && <Alert severity={subState(c).severity} aria-label={`Sub-total of ${label}`}>{subState(c).text}</Alert>}
              {issueAt(`${path}.subCriteria`) && <Typography variant="caption" color="error">{issueAt(`${path}.subCriteria`)}</Typography>}
              {!readOnly && (
                <Button size="small" color="inherit" sx={{ alignSelf: 'flex-start' }} disabled={c.subCriteria.length >= limits.subCriteria}
                  onClick={() => setCriterion(i, { subCriteria: [...c.subCriteria, newSub()] })}>Add sub-criterion</Button>
              )}
            </Stack>
          </Paper>
        );
      })}
      {!readOnly && (
        <Button color="inherit" variant="outlined" sx={{ alignSelf: 'flex-start' }} disabled={config.criteria.length >= limits.criteria}
          onClick={() => onChange({ ...config, criteria: [...config.criteria, newCriterion()] })}>Add criterion</Button>
      )}

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack spacing={1.5}>
          <Typography variant="subtitle2">Qualification</Typography>
          <FormControlLabel label="Qualify on gates only" control={
            <Switch checked={gatesOnly} disabled={readOnly} onChange={(e) => onChange({ ...config, minQualificationScore: e.target.checked ? null : 60 })} />
          } />
          {!gatesOnly && (
            <TextField size="small" type="number" label="Minimum qualifying score" required value={Number.isNaN(config.minQualificationScore) ? '' : config.minQualificationScore ?? ''} disabled={readOnly}
              onChange={(e) => onChange({ ...config, minQualificationScore: toNumber(e.target.value) })}
              error={Boolean(issueAt('minQualificationScore'))} helperText={issueAt('minQualificationScore') ?? 'From 0 to 100, at most 2 decimals.'} sx={{ maxWidth: 280 }} />
          )}
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack spacing={1.5}>
          <Typography variant="subtitle2">Classification bands</Typography>
          {config.bands.map((b, i) => (
            <Stack key={`${b.key}-${i}`} direction="row" sx={{ gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }} aria-label={`Band ${b.label || i + 1}`}>
              <Box sx={{ pt: 1 }}><StatusChip label={b.label || 'Band'} tone={bandTone(b.tone)} /></Box>
              <TextField size="small" label="Label" value={b.label} disabled={readOnly} onChange={(e) => setBand(i, { label: e.target.value })}
                error={Boolean(issueAt(`bands.${i}.label`))} helperText={issueAt(`bands.${i}.label`)} slotProps={{ htmlInput: { maxLength: limits.name } }} />
              <TextField size="small" type="number" label="Minimum score" value={Number.isNaN(b.min) ? '' : b.min} disabled={readOnly} onChange={(e) => setBand(i, { min: toNumber(e.target.value) })}
                error={Boolean(issueAt(`bands.${i}.min`))} helperText={issueAt(`bands.${i}.min`)} sx={{ width: 150 }} />
              <TextField select size="small" label="Tone" value={b.tone} disabled={readOnly} onChange={(e) => setBand(i, { tone: e.target.value })} sx={{ width: 140 }}
                error={Boolean(issueAt(`bands.${i}.tone`))} helperText={issueAt(`bands.${i}.tone`)}>
                <MenuItem value="success">Success</MenuItem>
                <MenuItem value="warning">Warning</MenuItem>
                <MenuItem value="error">Error</MenuItem>
              </TextField>
              {!readOnly && <IconButton aria-label={`Delete band ${b.label || i + 1}`} onClick={() => onChange({ ...config, bands: config.bands.filter((_, j) => j !== i) })}><DeleteOutlineIcon fontSize="small" /></IconButton>}
            </Stack>
          ))}
          {issueAt('bands') && <Typography variant="caption" color="error">{issueAt('bands')}</Typography>}
          {!readOnly && (
            <Button size="small" color="inherit" sx={{ alignSelf: 'flex-start' }} disabled={config.bands.length >= limits.bands}
              onClick={() => onChange({ ...config, bands: [...config.bands, { key: '', label: '', min: 0, tone: 'warning' }] })}>Add band</Button>
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}
