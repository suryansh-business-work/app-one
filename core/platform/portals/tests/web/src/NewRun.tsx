/** "New run": which cases, where, until when and who runs them. */
import {
  FormDialog, listQuery, moduleApi, notifySuccess, orgApi, request, StaffPicker, useApi, useChoices, usePortal, withQuery, type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { textOf, type ManualRun } from './api.ts';
import { projectOptions, SelectField, useProjects } from './common.tsx';

const WHAT = [{ value: 'all', label: 'Every case of the project' }, { value: 'plan', label: 'The cases of a plan' }, { value: 'cases', label: 'Cases I choose' }];

/** The records of a module that belong to a project, by title; nothing until there is a project. */
function useOfProject(module: string, project: string, sort: string): PortalRecord[] {
  const { org } = usePortal();
  const query = listQuery({ filters: { project }, sort: { field: sort, dir: 'asc' }, page: 1, pageSize: 100 });
  return useApi<RecordPage>(project ? withQuery(moduleApi(org.slug, module), query) : null).data?.items ?? [];
}

/** `again` is an earlier run whose failed and blocked cases are run once more. */
export function NewRunDialog({ project: first = '', again, onStarted, onClose }: Readonly<{
  project?: string; again?: PortalRecord; onStarted: (id: string) => void; onClose: () => void;
}>) {
  const { org } = usePortal();
  const environments = useChoices('manual-runs', 'environment');
  const projects = useProjects();
  const old = (key: string) => (again ? textOf(again, key) : '');
  const [form, setForm] = useState({
    name: again ? `${old('name')}, failed cases again`.slice(0, 200) : '', project: again ? old('project') : first, environment: old('environment'), build: '', dueDate: '', notes: '', assignee: '',
  });
  const [what, setWhat] = useState('all');
  const [plan, setPlan] = useState('');
  const [cases, setCases] = useState<PortalRecord[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const plans = useOfProject('plans', form.project, 'name');
  const choices = useOfProject('cases', what === 'cases' ? form.project : '', 'title');
  const set = (next: Partial<typeof form>) => setForm((current) => ({ ...current, ...next }));
  const text = (key: 'name' | 'build' | 'notes' | 'dueDate', label: string, more: object = {}) => (
    <TextField size="small" label={label} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} error={Boolean(errors[key])} helperText={errors[key]} {...more} />
  );

  return (
    <FormDialog
      title={again ? 'Run the failed cases again' : 'New manual run'} submitLabel="Start run" onFieldErrors={setErrors} onClose={onClose}
      description="Every case goes in as it is now: later changes to it do not change this run."
      onSubmit={async () => {
        setErrors({});
        if (!again && what === 'cases' && cases.length === 0) return { fields: { cases: 'Choose at least one case.' } };
        const started = await request<ManualRun>(`${orgApi(org.slug)}/manual-runs`, {
          method: 'POST',
          body: { ...form, plan: !again && what === 'plan' ? plan : '', cases: !again && what === 'cases' ? cases.map((c) => c.id) : [], failedOf: again?.id ?? '' },
        });
        notifySuccess('Run started.');
        onStarted(started.run.id);
        return undefined;
      }}
    >
      {text('name', 'Name')}
      {!again && (
        <>
          <SelectField
            label="Project" options={projectOptions(projects.data?.items ?? [])} value={projects.data ? form.project : ''} error={errors.project}
            onChange={(project) => { set({ project }); setPlan(''); setCases([]); }}
          />
          <SelectField label="What to run" options={WHAT} value={what} onChange={setWhat} error={what === 'all' ? errors.cases : undefined} />
          {what === 'plan' && (
            <SelectField label="Plan" options={plans.map((p) => ({ value: p.id, label: textOf(p, 'name') }))} value={plan} onChange={setPlan} error={errors.plan ?? errors.cases} />
          )}
          {what === 'cases' && (
            <Autocomplete
              multiple size="small" options={choices} value={cases} onChange={(_, next) => setCases(next)} getOptionLabel={(c) => textOf(c, 'title')} getOptionKey={(c) => c.id}
              isOptionEqualToValue={(a, b) => a.id === b.id} filterSelectedOptions disableCloseOnSelect noOptionsText={form.project ? 'No cases' : 'Choose a project first'}
              renderInput={(params) => <TextField {...params} label="Cases" error={Boolean(errors.cases)} helperText={errors.cases} />}
            />
          )}
        </>
      )}
      {again && errors.cases && <Typography variant="body2" color="error">{errors.cases}</Typography>}
      <SelectField label="Environment" all="Not said" options={environments.offered(form.environment)} value={form.environment} onChange={(environment) => set({ environment })} error={errors.environment} />
      {text('build', 'Version tested (optional)')}
      {text('dueDate', 'Due (optional)', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
      <StaffPicker
        label="Who runs every case (optional)" value={form.assignee || null} onChange={(m) => set({ assignee: m?.email ?? '' })} error={Boolean(errors.assignee)}
        helperText={errors.assignee ?? "Leave it empty to keep each case's own assignee."}
      />
      {text('notes', 'Notes (optional)', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}
