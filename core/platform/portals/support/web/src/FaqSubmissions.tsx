/**
 * FAQ submissions: questions people asked from the help pages. A new one is answered and published as an FAQ in one
 * step, or set aside.
 */
import { Card, check, errorMessage, formatDateTime, FormDialog, ScrollBox, SectionHeader, useApi, useChoices, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { convertQuestion, ignoreQuestion, listPath, str } from './api.ts';
import { Chip, Empty, Loading, Problem, SelectField } from './common.tsx';
import { faqSchema } from './schemas.ts';

const STATUSES = [
  { value: 'new', label: 'New' },
  { value: 'converted', label: 'Converted' },
  { value: 'ignored', label: 'Ignored' },
];

export function FaqSubmissions({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState('new');
  const [converting, setConverting] = useState<PortalRecord | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const list = useApi<RecordPage>(listPath(org.slug, 'faq-submissions', { status }, '', { field: 'createdAt', dir: 'desc' }));

  const ignore = async (s: PortalRecord) => {
    setProblem(null);
    try {
      await ignoreQuestion(org.slug, s.id);
      list.reload();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Questions people asked; answer the good ones as FAQs." />
      <Box sx={{ maxWidth: 260 }}>
        <SelectField label="Status" value={status} onChange={setStatus} options={STATUSES} all="All" />
      </Box>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : !list.data?.items.length ? (
          <Empty>No questions here.</Empty>
        ) : (
          <ScrollBox label="Questions">
            <Table size="small" aria-label="Questions">
              <TableHead>
                <TableRow>
                  <TableCell>Question</TableCell>
                  <TableCell>From</TableCell>
                  <TableCell>Page</TableCell>
                  <TableCell>Asked</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>{str(s.values.question)}</TableCell>
                    <TableCell>{str(s.values.email) || 'Anonymous'}</TableCell>
                    <TableCell>{str(s.values.page) || '—'}</TableCell>
                    <TableCell>{formatDateTime(s.createdAt)}</TableCell>
                    <TableCell><Chip value={s.values.status} /></TableCell>
                    <TableCell align="right">
                      {str(s.values.status) !== 'converted' && (
                        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                          <Button size="small" onClick={() => setConverting(s)}>Answer as FAQ</Button>
                          {str(s.values.status) === 'new' && <Button size="small" color="inherit" onClick={() => void ignore(s)}>Ignore</Button>}
                        </Stack>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {converting && (
        <ConvertDialog
          submission={converting}
          onClose={() => setConverting(null)}
          onDone={() => {
            setConverting(null);
            list.reload();
          }}
        />
      )}
    </Stack>
  );
}

export function ConvertDialog({ submission, onClose, onDone }: Readonly<{ submission: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const categories = useChoices('faqs', 'category');
  const [draft, setDraft] = useState({ question: str(submission.values.question), answer: '', category: categories.initial('general'), active: true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Answer as FAQ"
      submitLabel="Publish FAQ"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(faqSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        await convertQuestion(org.slug, submission.id, checked.value);
        onDone();
      }}
    >
      <TextField label="Question" value={draft.question} onChange={(e) => setDraft((d) => ({ ...d, question: e.target.value }))} size="small" error={Boolean(errors.question)} helperText={errors.question} />
      <TextField label="Answer" value={draft.answer} onChange={(e) => setDraft((d) => ({ ...d, answer: e.target.value }))} multiline minRows={4} size="small" error={Boolean(errors.answer)} helperText={errors.answer} />
      <SelectField label="Category" value={draft.category} onChange={(c) => setDraft((d) => ({ ...d, category: c }))} options={categories.offered(draft.category)} error={errors.category} />
      <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />} label="Show it on the help pages" />
    </FormDialog>
  );
}
