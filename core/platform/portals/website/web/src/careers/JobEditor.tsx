/** The job post form: its numbers, then every field of a post in sections, checked as the server checks it. */
import {
  Card, DayBars, Form, FormDate, FormNumber, FormSelect, FormSubmit, FormSwitch, FormText, SectionHeader, sectionPath, Stat, useApi, useSchemaForm,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { Link } from 'react-router-dom';
import { post, put, siteApi, type CareerSettings, type JobRow, type JobStats, type Rec } from '../api.ts';
import { choices, day, Loaded, Row, saving, useSite } from '../common.tsx';
import { FormImage } from '../images/Images.tsx';
import { EMPLOYMENT_TYPES, JOB_LIMITS as L, jobForm, jobSchema, SALARY_PERIODS, slugify, WORK_MODES } from '../schemas.ts';

/** The date `days` from today (YYYY-MM-DD, UTC), where a new post closes by default; empty for none. */
export function expiryDate(days: number, now = new Date()): string {
  if (!days || days <= 0) return "";
  return new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

type Props = Readonly<{ row: JobRow | null; settings: CareerSettings; onClose: () => void; onSaved: (job: Rec) => void }>;

export function JobEditor({ row, settings, onClose, onSaved }: Props) {
  const { org } = useSite();
  const job = row?.job ?? null;
  const form = useSchemaForm(jobSchema, {
    defaultValues: job ? { ...jobForm(job.values), imageUrl: row!.imageUrl ?? '' } : { ...jobForm(null), applyBy: expiryDate(settings.defaultExpiryDays) },
    onSubmit: async ({ imageUrl, ...values }) => {
      const answer = job
        ? await saving(put<{ job: Rec }>(org, `careers/jobs/${encodeURIComponent(job.id)}`, { values, imageUrl, version: job.version }), 'Someone else changed this job post. Reload to see their changes.')
        : await post<{ job: Rec }>(org, 'careers/jobs', { values, imageUrl });
      onSaved(answer.job);
    },
  });
  const [title, slug] = form.watch(['title', 'slug']);

  return (
    <Form form={form}>
      <SectionHeader
        title={job ? `Edit ${title || 'job post'}` : 'New job post'}
        description={job ? `Lives at /careers/${slug || slugify(title)}` : 'The web address is made from the title unless you choose one.'}
        actions={<Stack direction="row" spacing={1}><Button color="inherit" onClick={onClose} disabled={form.busy}>Cancel</Button><FormSubmit>Save job post</FormSubmit></Stack>}
      />
      {job && <Numbers job={job} />}
      <Card title="The role">
        <Stack spacing={1.5}>
          <Row>
            <FormText name="title" label="Job title" required slotProps={{ htmlInput: { maxLength: L.title } }} />
            <FormText name="slug" label="Web address (slug)" hint="Leave empty to make one from the title" />
          </Row>
          <Row><FormText name="department" label="Department" required /><FormText name="location" label="Location" required /></Row>
          <Row>
            <FormSelect name="employmentType" label="Employment type" options={choices(EMPLOYMENT_TYPES)} />
            <FormSelect name="workMode" label="Work mode" options={choices(WORK_MODES)} />
          </Row>
          <FormText name="summary" label="Summary" required multiline minRows={2} hint="One or two lines for the job list" />
          <FormText name="description" label="Description" required multiline minRows={6} />
          <FormImage name="imageUrl" label="Picture" help="Shown with the post on the careers page" />
        </Stack>
      </Card>
      <Card title="Experience and pay">
        <Stack spacing={1.5}>
          <Row><FormNumber name="experienceMin" label="Experience from (years)" /><FormNumber name="experienceMax" label="Experience up to (years)" /></Row>
          <Row><FormText name="education" label="Education" /><FormNumber name="openings" label="Openings" /></Row>
          <Row><FormNumber name="salaryMin" label="Salary from" /><FormNumber name="salaryMax" label="Salary up to" /></Row>
          <Row>
            <FormText name="salaryCurrency" label="Currency" hint="Three letters, like INR" />
            <FormSelect name="salaryPeriod" label="Salary period" options={choices(SALARY_PERIODS)} />
          </Row>
          <FormSwitch name="showSalary" label="Show the salary on the job page" />
        </Stack>
      </Card>
      <Card title="Details (one item per line)">
        <Stack spacing={1.5}>
          <FormText name="responsibilities" label="Responsibilities" multiline minRows={3} />
          <FormText name="requirements" label="Requirements" multiline minRows={3} />
          <FormText name="niceToHave" label="Nice to have" multiline minRows={2} />
          <Row><FormText name="skills" label="Skills" multiline minRows={2} /><FormText name="benefits" label="Benefits" multiline minRows={2} /></Row>
        </Stack>
      </Card>
      <Card title="Applying">
        <Stack spacing={1.5}>
          <Row>
            <FormDate name="applyBy" label="Apply by" hint={settings.defaultExpiryDays ? `Leave empty to close ${settings.defaultExpiryDays} days after posting` : undefined} />
            <FormNumber name="sortOrder" label="Order on the page" />
          </Row>
          <Row>
            <FormText name="hrEmail" label="HR email" hint={settings.hrEmail ? `Leave empty to use ${settings.hrEmail}` : undefined} />
            <FormText name="hrPhone" label="HR phone" />
          </Row>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
            <FormSwitch name="published" label="Published" />
            <FormSwitch name="applicationsClosed" label="Applications closed" />
          </Stack>
        </Stack>
      </Card>
      <Card title="Search engines">
        <Stack spacing={1.5}>
          <FormText name="seoTitle" label="SEO title" hint={`Up to ${L.seoTitle} characters`} />
          <FormText name="seoDescription" label="SEO description" hint={`Up to ${L.seoDescription} characters`} multiline minRows={2} />
        </Stack>
      </Card>
    </Form>
  );
}

/** How often the post was opened and how many applied, with the last 30 days. */
function Numbers({ job }: Readonly<{ job: Rec }>) {
  const { org } = useSite();
  const state = useApi<JobStats>(siteApi(org, `careers/jobs/${encodeURIComponent(job.id)}/stats`));
  return (
    <Card title="How it is doing" action={<Button component={Link} to={`${sectionPath(org, 'applications')}?job=${encodeURIComponent(job.id)}`} size="small">Open applications</Button>}>
      <Loaded state={state}>
        {(s) => (
          <Stack spacing={1.5}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1 }}>
              <Stat label="Views" value={s.views} hint={`${s.uniqueViews} unique`} />
              <Stat label="People who applied" value={s.applicants} hint={s.uniqueViews ? `${Math.round((s.applicants / s.uniqueViews) * 100)}% of unique views` : undefined} />
              <Stat label="Shortlisted" value={s.byStatus.shortlisted ?? 0} />
              <Stat label="Hired" value={s.byStatus.hired ?? 0} />
            </Box>
            <DayBars label="Views in the last 30 days" bars={s.days.map((d) => ({ key: d.day, text: `${day(d.day)}: ${d.views} views, ${d.applications} applications`, parts: [{ value: d.views, color: 'primary.main' }] }))} />
          </Stack>
        )}
      </Loaded>
    </Card>
  );
}
