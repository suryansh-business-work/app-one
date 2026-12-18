/** The organization's own words in English: one text at a time, or one word everywhere ("Lead" becomes "Enquiry"). */
import { FormDialog, Loading, notifySuccess, Problem, ScrollBox, SectionHeader, t, tn, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { languagesPath, previewRename, rename, SOURCE, type Overview, type RenameInput, type RenamePreview } from './api.ts';
import { PublishButton } from './parts.tsx';
import { TextTable } from './TextTable.tsx';

/** At most this many texts in the list to choose from. */
const SHOWN = 200;

function RenameDialog({ overview, onClose, onDone }: Readonly<{ overview: Overview; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [input, setInput] = useState<RenameInput>({ from: '', to: '', fromMany: '', toMany: '', portal: '' });
  const [preview, setPreview] = useState<RenamePreview | null>(null);
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const set = (change: Partial<RenameInput>) => { setInput({ ...input, ...change }); setPreview(null); };
  const items = preview?.items ?? [];
  const chosen = items.filter((i) => !skipped.includes(i.id));

  const submit = async () => {
    if (!preview) {
      setPreview(await previewRename(org.slug, input));
      setSkipped([]);
      return;
    }
    const done = await rename(org.slug, { ...input, fromMany: preview.fromMany, toMany: preview.toMany, ids: chosen.map((i) => i.id) });
    notifySuccess(tn(done.changed, 'Changed {{count}} text.', 'Changed {{count}} texts.'));
    onDone();
  };
  const many = (key: 'fromMany' | 'toMany', label: string) => (
    <TextField fullWidth label={label} value={input[key]} placeholder={preview?.[key]} onChange={(e) => set({ [key]: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
  );

  return (
    <FormDialog
      title={t('Use another word')}
      description={t('Changes a word in every English text at once, with its plural. Nothing changes before you have seen the list.')}
      submitLabel={preview ? tn(chosen.length, 'Change {{count}} text', 'Change {{count}} texts') : t('Show what changes')}
      disabled={!input.from.trim() || !input.to.trim() || (preview !== null && chosen.length === 0)}
      maxWidth="md"
      onClose={onClose}
      onSubmit={submit}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField autoFocus required fullWidth label={t('The word now')} placeholder={t('Lead')} value={input.from} onChange={(e) => set({ from: e.target.value })} />
        <TextField required fullWidth label={t('Your word')} placeholder={t('Enquiry')} value={input.to} onChange={(e) => set({ to: e.target.value })} />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {many('fromMany', t('Its plural now (when it is not the usual one)'))}
        {many('toMany', t('The plural of your word'))}
      </Stack>
      <TextField select label={t('Where')} value={input.portal} onChange={(e) => set({ portal: e.target.value })} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
        <MenuItem value="">{t('In every portal')}</MenuItem>
        {overview.portals.map((p) => <MenuItem key={p.id} value={p.id}>{t(p.name)}</MenuItem>)}
      </TextField>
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
