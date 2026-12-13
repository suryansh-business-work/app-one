/** The job post form: every field of a post in sections, checked as the server checks it before saving. */
import { ApiError, Card, errorMessage, SectionHeader } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState, type FormEvent } from 'react';
import { post, put, type CareerSettings, type Rec } from '../api.ts';
import { Choice, Field, Row, Toggle, useSite } from '../common.tsx';
import { EMPLOYMENT_TYPES, JOB_LIMITS as L, jobForm, jobIssues, jobValues, SALARY_PERIODS, slugify, WORK_MODES, type JobForm } from '../schemas.ts';

/** The date `days` from today (YYYY-MM-DD, UTC), where a new post closes by default; empty for none. */
export function expiryDate(days: number, now = new Date()): string {
  if (!days || days <= 0) return "";
  return new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

type Props = Readonly<{ job: Rec | null; settings: CareerSettings; onClose: () => void; onSaved: (job: Rec) => void }>;

export function JobEditor({ job, settings, onClose, onSaved }: Props) {
  const { org } = useSite();
  const [form, setForm] = useState<JobForm>(() => (job ? jobForm(job.values) : { ...jobForm(null), applyBy: expiryDate(settings.defaultExpiryDays) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof JobForm>(key: K) => (value: JobForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof JobForm, label: string, extra: { required?: boolean; multiline?: boolean; rows?: number; help?: string; type?: string; maxLength?: number } = {}) => (
    <Field label={label} value={form[key] as string} onChange={set(key) as (v: string) => void} error={errors[key]} {...extra} />
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const issues = jobIssues(form);
    setErrors(issues);
    setProblem(null);
    if (Object.keys(issues).length) {
      setProblem('Check the highlighted fields.');
      return;
    }
    setBusy(true);
    try {
      const values = jobValues(form);
      const answer = job
        ? await put<{ job: Rec }>(org, `careers/jobs/${encodeURIComponent(job.id)}`, { values, version: job.version })
        : await post<{ job: Rec }>(org, 'careers/jobs', { values });
      onSaved(answer.job);
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(error instanceof ApiError && error.status === 409 ? 'Someone else changed this job post. Reload to see their changes.' : errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack component="form" spacing={2} onSubmit={(e) => void submit(e)} noValidate>
      <SectionHeader
        title={job ? `Edit ${form.title || 'job post'}` : 'New job post'}
        description={job ? `Lives at /careers/${form.slug || slugify(form.title)}` : 'The web address is made from the title unless you choose one.'}
        actions={<Stack direction="row" spacing={1}><Button color="inherit" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" variant="contained" disabled={busy}>{busy ? 'Saving…' : 'Save job post'}</Button></Stack>}
      />
      {problem && <Alert severity="error">{problem}</Alert>}
      <Card title="The role">
        <Stack spacing={1.5}>
          <Row>{text('title', 'Job title', { required: true, maxLength: L.title })}{text('slug', 'Web address (slug)', { help: 'Leave empty to make one from the title' })}</Row>
          <Row>{text('department', 'Department', { required: true })}{text('location', 'Location', { required: true })}</Row>
          <Row>
            <Choice label="Employment type" value={form.employmentType} onChange={set('employmentType')} options={EMPLOYMENT_TYPES} error={errors.employmentType} />
            <Choice label="Work mode" value={form.workMode} onChange={set('workMode')} options={WORK_MODES} error={errors.workMode} />
          </Row>
          {text('summary', 'Summary', { required: true, multiline: true, help: 'One or two lines for the job list' })}
          {text('description', 'Description', { required: true, multiline: true, rows: 6 })}
        </Stack>
      </Card>
      <Card title="Experience and pay">
        <Stack spacing={1.5}>
          <Row>{text('experienceMin', 'Experience from (years)', { type: 'number' })}{text('experienceMax', 'Experience up to (years)', { type: 'number' })}</Row>
          <Row>{text('education', 'Education')}{text('openings', 'Openings', { type: 'number' })}</Row>
          <Row>{text('salaryMin', 'Salary from', { type: 'number' })}{text('salaryMax', 'Salary up to', { type: 'number' })}</Row>
          <Row>
            {text('salaryCurrency', 'Currency', { help: 'Three letters, like INR' })}
            <Choice label="Salary period" value={form.salaryPeriod} onChange={set('salaryPeriod')} options={SALARY_PERIODS} />
          </Row>
          <Toggle label="Show the salary on the job page" checked={form.showSalary} onChange={set('showSalary')} />
        </Stack>
      </Card>
      <Card title="Details (one item per line)">
        <Stack spacing={1.5}>
          {text('responsibilities', 'Responsibilities', { multiline: true, rows: 3 })}
          {text('requirements', 'Requirements', { multiline: true, rows: 3 })}
          {text('niceToHave', 'Nice to have', { multiline: true, rows: 2 })}
          <Row>{text('skills', 'Skills', { multiline: true, rows: 2 })}{text('benefits', 'Benefits', { multiline: true, rows: 2 })}</Row>
        </Stack>
      </Card>
      <Card title="Applying">
        <Stack spacing={1.5}>
          <Row>
            {text('applyBy', 'Apply by', { type: 'date', help: settings.defaultExpiryDays ? `Leave empty to close ${settings.defaultExpiryDays} days after posting` : undefined })}
            {text('sortOrder', 'Order on the page', { type: 'number' })}
          </Row>
          <Row>
            {text('hrEmail', 'HR email', { help: settings.hrEmail ? `Leave empty to use ${settings.hrEmail}` : undefined })}
            {text('hrPhone', 'HR phone')}
          </Row>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
            <Toggle label="Published" checked={form.published} onChange={set('published')} />
            <Toggle label="Applications closed" checked={form.applicationsClosed} onChange={set('applicationsClosed')} />
          </Stack>
        </Stack>
      </Card>
      <Card title="Search engines">
        <Stack spacing={1.5}>
          {text('seoTitle', 'SEO title', { help: `Up to ${L.seoTitle} characters` })}
          {text('seoDescription', 'SEO description', { multiline: true, help: `Up to ${L.seoDescription} characters` })}
        </Stack>
      </Card>
    </Stack>
  );
}
