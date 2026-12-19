/** Running one case of a manual run: a result and a note per step, the case's own result, and files as evidence. */
import {
  formatDateTime, FormField, FormProblem, FormRecordInput, FormScope, FormSelect, FormText, KeyValues, notifySuccess, orgApi, request, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { textOf, type CaseResult } from './api.ts';
import { BugChip, BugDialog, Files, filesOf, Plain } from './common.tsx';
import { executeSchema, resultOf } from './schemas.ts';

const RESULTS = [{ value: 'passed', label: 'Passed' }, { value: 'failed', label: 'Failed' }, { value: 'blocked', label: 'Blocked' }, { value: 'skipped', label: 'Skipped' }];

export function Execute({ result, locked, onSaved, onNext }: Readonly<{
  result: CaseResult;
  /** The run is finished: everything is shown, nothing can be changed. */
  locked: boolean;
  onSaved: () => void;
  /** Goes to the next case nobody has run; left out when there is none. */
  onNext?: () => void;
}>) {
  const { definition, org } = usePortal();
  const t = (key: string) => textOf(result, key);
  const url = `${orgApi(org.slug)}/case-results/${result.id}`;
  const field = definition.modules.find((m) => m.id === 'case-results')!.fields.find((f) => f.key === 'evidence')!;
  const form = useSchemaForm(executeSchema, {
    defaultValues: {
      marks: result.stepList.map(({ status, note }) => ({ status, note })),
      // "" follows the steps; a result chosen against them is kept as it was chosen.
      status: t('status') === resultOf(result.stepList) ? '' : t('status'), note: t('note'), evidence: filesOf(result.values.evidence),
    },
    onSubmit: async ({ status, ...done }, intent) => {
      await request(url, { method: 'PUT', body: { ...done, status: status || null, version: result.version } });
      notifySuccess('Result saved.');
      onSaved();
      if (intent === 'continue') onNext?.();
    },
  });
  const [bug, setBug] = useState(false);

  return (
    <FormScope value={form}>
      <Stack spacing={1.5}>
        {t('preconditions') && <div><Typography variant="subtitle2">Before you start</Typography><Plain>{t('preconditions')}</Plain></div>}
        {result.stepList.length > 0 && (
          <Box component="ol" aria-label="Steps" sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {result.stepList.map((step, i) => (
              <Box component="li" key={i} aria-label={`Step ${i + 1}`} sx={{ borderBottom: 1, borderColor: 'divider', py: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{i + 1}. {step.action}</Typography>
                {step.expected && <Typography variant="body2" color="text.secondary">Should happen: {step.expected}</Typography>}
                <Stack direction="row" sx={{ gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
                  <FormField<string> name={`marks.${i}.status`}>
                    {({ value, onChange }) => (
                      <ToggleButtonGroup size="small" exclusive disabled={locked} value={value} onChange={(_, next: string | null) => onChange(next ?? '')} aria-label={`Result of step ${i + 1}`}>
                        {RESULTS.map((r) => <ToggleButton key={r.value} value={r.value}>{r.label}</ToggleButton>)}
                      </ToggleButtonGroup>
                    )}
                  </FormField>
                  <FormText name={`marks.${i}.note`} label="Note" disabled={locked} fullWidth={false} sx={{ flexGrow: 1 }} slotProps={{ htmlInput: { maxLength: 300 } }} />
                </Stack>
              </Box>
            ))}
          </Box>
        )}
        <FormSelect name="status" label="Result of the case" none={result.stepList.length > 0 ? 'As the steps say' : 'Not run yet'} options={RESULTS} disabled={locked} />
        <FormText name="note" label="Note" multiline minRows={2} disabled={locked} hint="Say what went wrong when the case failed or is blocked." />
        {locked ? <Files files={filesOf(result.values.evidence)} /> : <FormRecordInput field={field} module="case-results" />}
        <FormProblem problem={form.problem} />
        {!locked && (
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <Button variant="contained" disabled={form.busy} onClick={() => void form.submit()}>Save result</Button>
            {onNext && <Button color="inherit" variant="outlined" disabled={form.busy} onClick={() => void form.submit(undefined, 'continue')}>Save and open the next</Button>}
          </Stack>
        )}
        {result.bug && <div>Bug: <BugChip bug={result.bug} /></div>}
        {!result.bug && ['failed', 'blocked'].includes(t('status')) && <div><Button color="inherit" variant="outlined" onClick={() => setBug(true)}>Raise bug</Button></div>}
        {t('executedAt') && <KeyValues items={[['Run by', t('executedBy') || 'An AI client'], ['Run at', formatDateTime(t('executedAt'))]]} />}
        {bug && <BugDialog path={`${url}/bug`} title={`${t('title')} fails`.slice(0, 180)} onDone={onSaved} onClose={() => setBug(false)} />}
      </Stack>
    </FormScope>
  );
}
