/** The organization's own words in English: one text at a time, or one word everywhere ("Lead" becomes "Enquiry"). */
import {
  FormDialog, FormSelect, FormText, Loading, msg, notifySuccess, Problem, rules, ScrollBox, SectionHeader, t, tn, useApi, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { languagesPath, previewRename, rename, SOURCE, type Overview, type RenamePreview } from './api.ts';
import { PublishButton } from './parts.tsx';
import { TextTable } from './TextTable.tsx';

/** At most this many texts in the list to choose from. */
const SHOWN = 200;

const RENAME = y.object({
  from: rules.text().required(msg('Enter the word that is there now.')), to: rules.text().required(msg('Enter your word.')),
  fromMany: rules.text(), toMany: rules.text(), portal: rules.text(),
});

function RenameDialog({ overview, onClose, onDone }: Readonly<{ overview: Overview; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [preview, setPreview] = useState<RenamePreview | null>(null);
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const stale = () => setPreview(null);
  const items = preview?.items ?? [];
  const chosen = items.filter((i) => !skipped.includes(i.id));

  const form = useSchemaForm(RENAME, {
    defaultValues: { from: '', to: '', fromMany: '', toMany: '', portal: '' },
    onSubmit: async (input) => {
      if (!preview) {
        setPreview(await previewRename(org.slug, input));
        setSkipped([]);
        return;
      }
      const done = await rename(org.slug, { ...input, fromMany: preview.fromMany, toMany: preview.toMany, ids: chosen.map((i) => i.id) });
      notifySuccess(tn(done.changed, 'Changed {{count}} text.', 'Changed {{count}} texts.'));
      onDone();
    },
  });

  return (
    <FormDialog
      title={t('Use another word')}
      description={t('Changes a word in every English text at once, with its plural. Nothing changes before you have seen the list.')}
      submitLabel={preview ? tn(chosen.length, 'Change {{count}} text', 'Change {{count}} texts') : t('Show what changes')}
      disabled={preview !== null && chosen.length === 0}
      maxWidth="md"
      onClose={onClose}
      form={form}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <FormText name="from" label={t('The word now')} placeholder={t('Lead')} required autoFocus onChange={stale} />
        <FormText name="to" label={t('Your word')} placeholder={t('Enquiry')} required onChange={stale} />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <FormText name="fromMany" label={t('Its plural now (when it is not the usual one)')} placeholder={preview?.fromMany} slotProps={{ inputLabel: { shrink: true } }} onChange={stale} />
        <FormText name="toMany" label={t('The plural of your word')} placeholder={preview?.toMany} slotProps={{ inputLabel: { shrink: true } }} onChange={stale} />
      </Stack>
      <FormSelect name="portal" label={t('Where')} none={t('In every portal')} options={overview.portals.map((p) => ({ value: p.id, label: t(p.name) }))} onChange={stale} />
      {preview && items.length === 0 && <Alert severity="info">{t('No text has this word.')}</Alert>}
      {items.length > 0 && (
        <>
          <Box sx={{ maxHeight: 360, overflowY: 'auto' }}>
            <ScrollBox label={t('What changes')}>
              <Table size="small" stickyHeader aria-label={t('What changes')}>
                <TableHead><TableRow><TableCell padding="checkbox" /><TableCell>{t('Now')}</TableCell><TableCell>{t('Then')}</TableCell></TableRow></TableHead>
                <TableBody>
                  {items.slice(0, SHOWN).map((i) => (
                    <TableRow key={i.id}>
                      <TableCell padding="checkbox">
                        <Checkbox
                          size="small"
                          checked={!skipped.includes(i.id)}
                          onChange={(e) => setSkipped(e.target.checked ? skipped.filter((id) => id !== i.id) : [...skipped, i.id])}
                          slotProps={{ input: { 'aria-label': t('Change “{{text}}”', { text: i.now }) } }}
                        />
                      </TableCell>
                      <TableCell>{i.now}</TableCell>
                      <TableCell>{i.then}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </Box>
          {items.length > SHOWN && <Alert severity="info">{t('The first {{shown}} are listed; all {{total}} change.', { shown: SHOWN, total: items.length })}</Alert>}
          <Alert severity="info">{t('Translations of these texts stay, marked as outdated until someone checks them.')}</Alert>
        </>
      )}
    </FormDialog>
  );
}

export function Wording({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<Overview>(languagesPath(org.slug));
  const [renaming, setRenaming] = useState(false);
  const [version, setVersion] = useState(0);
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={t('Call things what your business calls them. Only your organization sees these words.')}
        actions={data && (
          <>
            {data.manages && <Button variant="outlined" onClick={() => setRenaming(true)}>{t('Use another word')}</Button>}
            <PublishButton overview={data} onDone={reload} />
          </>
        )}
      />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <TextTable
          overview={data}
          language={SOURCE}
          states={[{ state: 'approved', label: t('Yours') }, { state: 'review', label: t('Needs review') }]}
          onChanged={reload}
          version={version}
        />
      )}
      {data && renaming && (
        <RenameDialog overview={data} onClose={() => setRenaming(false)} onDone={() => { setRenaming(false); setVersion((v) => v + 1); reload(); }} />
      )}
    </Stack>
  );
}
