/** The languages of the organization: which are on, the default, and what happens by itself. */
import { Card, FormDialog, Loading, notifySuccess, Problem, SectionHeader, t, useApi, useConfirm, usePortal } from '@dashapp/platform-ui';
import Delete from '@mui/icons-material/DeleteOutlined';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import Radio from '@mui/material/Radio';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { explain, languageName, languagesPath, saveLanguages, share, SHARED, SOURCE, type Choice, type Language, type Overview } from './api.ts';

const choiceOf = (o: Overview): Choice => ({
  default: o.default, autoPublish: o.autoPublish, autoTranslate: o.autoTranslate, portals: o.chosenPortals,
  languages: o.languages.map(({ code, name, nativeName, rtl, on }) => ({ code, name, nativeName, rtl, on })),
});

const BLANK: Language = { code: '', name: '', nativeName: '', rtl: false };

function AddDialog({ overview, onAdd, onClose }: Readonly<{ overview: Overview; onAdd: (l: Language) => Promise<void>; onClose: () => void }>) {
  const [picked, setPicked] = useState<Language | null>(null);
  const [own, setOwn] = useState(false);
  const [problem, setProblem] = useState('');
  const language = picked ?? BLANK;
  const set = (change: Partial<Language>) => setPicked({ ...language, ...change });
  const there = overview.languages.map((l) => l.code);
  return (
    <FormDialog
      title={t('Add a language')}
      description={t('It is on at once: people can choose it, and read English where a translation is missing.')}
      submitLabel={t('Add')}
      disabled={!language.code.trim() || !language.name.trim()}
      onClose={onClose}
      onFieldErrors={(fields) => setProblem(Object.values(fields).join(' '))}
      onSubmit={() => onAdd({ code: language.code.trim(), name: language.name.trim(), nativeName: language.nativeName.trim() || language.name.trim(), rtl: language.rtl })}
    >
      {own ? (
        <>
          <TextField autoFocus required label={t('Code')} value={language.code} onChange={(e) => set({ code: e.target.value })} helperText={t('Like hi or pt-BR (ISO 639 and, where needed, the country).')} />
          <TextField required label={t('Name in English')} value={language.name} onChange={(e) => set({ name: e.target.value })} />
          <TextField label={t('Its own name')} value={language.nativeName} onChange={(e) => set({ nativeName: e.target.value })} helperText={t('What people see when they choose it.')} />
          <FormControlLabel control={<Checkbox checked={language.rtl} onChange={(e) => set({ rtl: e.target.checked })} />} label={t('Written from right to left')} />
        </>
      ) : (
        <Autocomplete
          options={overview.known.filter((l) => !there.includes(l.code))}
          value={picked}
          onChange={(_, value) => setPicked(value)}
          getOptionLabel={languageName}
          isOptionEqualToValue={(a, b) => a.code === b.code}
          renderInput={(params) => <TextField {...params} autoFocus label={t('Language')} />}
        />
      )}
      <Button size="small" color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => { setOwn(!own); setPicked(null); }}>
        {own ? t('Choose from the list') : t('It is not in the list')}
      </Button>
      {problem && <FormHelperText error>{problem}</FormHelperText>}
    </FormDialog>
  );
}

export function Languages({ title }: Readonly<{ title: string }>) {
  const { org, reload: reloadSession } = usePortal();
  const confirm = useConfirm();
  const loaded = useApi<Overview>(languagesPath(org.slug));
  const [saved, setSaved] = useState<Overview | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const data = saved ?? loaded.data;
  const reload = () => { setSaved(null); setProblem(null); loaded.reload(); };

  const save = async (change: (c: Choice) => Partial<Choice>, done: string) => {
    const now = choiceOf(data!);
    const next = await saveLanguages(org.slug, { ...now, ...change(now) }, data!.version);
    setSaved(next);
    setProblem(null);
    notifySuccess(done);
    // The language menu of the person comes with the session.
    reloadSession?.();
  };
  const change = async (next: (c: Choice) => Partial<Choice>, done: string) => {
    setBusy(true);
    try {
      await save(next, done);
    } catch (error) {
      setProblem(explain(error));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (language: Language) => {
    const sure = await confirm({
      title: t('Remove {{language}}?', { language: language.name }),
      message: t('People who read in it get the default language. Its translations are kept and come back when you add it again.'),
      confirmLabel: t('Remove'), destructive: true,
    });
    if (sure) await change((c) => ({ languages: c.languages.filter((l) => l.code !== language.code) }), t('{{language}} is removed.', { language: language.name }));
  };
  const done = t('Saved.');
  const fixed = !data?.manages || busy;
  const portals = data?.portals.filter((p) => p.id !== SHARED) ?? [];

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={t('Everyone chooses their own language in the menu under their name. Who chose none gets the default.')}
        actions={data?.manages && <Button variant="contained" disabled={busy} onClick={() => setAdding(true)}>{t('Add a language')}</Button>}
      />
      {loaded.error && <Problem error={loaded.error} retry={reload} />}
      {problem && <Alert severity="error" action={<Button color="inherit" size="small" onClick={reload}>{t('Load again')}</Button>}>{problem}</Alert>}
      {!data && !loaded.error && <Loading />}
      {data && (
        <>
          <Card>
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label={t('Languages')}>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('Language')}</TableCell>
                    <TableCell>{t('Code')}</TableCell>
                    <TableCell align="right">{t('People')}</TableCell>
                    <TableCell align="right">{t('Approved')}</TableCell>
                    <TableCell>{t('On')}</TableCell>
                    <TableCell>{t('Default')}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.languages.map((l) => (
                    <TableRow key={l.code}>
                      <TableCell>
                        {languageName(l)}
                        {l.rtl && <Typography component="span" variant="caption" color="text.secondary"> · {t('right to left')}</Typography>}
                      </TableCell>
                      <TableCell>{l.code}</TableCell>
                      <TableCell align="right">{l.people}</TableCell>
                      <TableCell align="right">{l.coverage ? t('{{percent}}%', { percent: Math.floor(share(l.coverage) * 100) }) : '—'}</TableCell>
                      <TableCell>
                        <Switch
                          size="small"
                          checked={l.on}
                          disabled={fixed || l.code === data.default}
                          slotProps={{ input: { 'aria-label': t('{{language}} is on', { language: l.name }) } }}
                          onChange={(e) => {
                            const on = e.target.checked;
                            void change((c) => ({ languages: c.languages.map((x) => (x.code === l.code ? { ...x, on } : x)) }), done);
                          }}
                        />
                      </TableCell>
                      <TableCell>
                        <Radio
                          size="small"
                          checked={l.code === data.default}
                          disabled={fixed || !l.on}
                          slotProps={{ input: { 'aria-label': t('{{language}} is the default', { language: l.name }) } }}
                          onChange={() => void change(() => ({ default: l.code }), done)}
                        />
                      </TableCell>
                      <TableCell align="right">
                        {data.manages && l.code !== SOURCE && (
                          <IconButton size="small" aria-label={t('Remove {{language}}', { language: l.name })} disabled={busy || l.code === data.default} onClick={() => void remove(l)}>
                            <Delete fontSize="small" />
                          </IconButton>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
            <Typography variant="caption" color="text.secondary">{t('English cannot be removed: everything is translated from it, and it shows where a translation is missing.')}</Typography>
          </Card>
          <Card title={t('By itself')}>
            <Stack spacing={0.5}>
              <FormControlLabel
                control={<Switch checked={data.autoPublish} disabled={fixed} onChange={(e) => { const on = e.target.checked; void change(() => ({ autoPublish: on }), done); }} />}
                label={t('Publish approved texts')}
              />
              <FormHelperText>{t('They reach the portals within a minute. Switched off, an owner or admin publishes them.')}</FormHelperText>
              <FormControlLabel
                control={<Switch checked={data.autoTranslate} disabled={fixed} onChange={(e) => { const on = e.target.checked; void change(() => ({ autoTranslate: on }), done); }} />}
                label={t('Translate new texts with AI')}
              />
              <FormHelperText>{t('Uses the AI model of your organization. People still approve every translation.')}</FormHelperText>
            </Stack>
          </Card>
          <Card title={t('Portals to translate')}>
            <Autocomplete
              multiple
              disabled={fixed}
              options={portals.map((p) => p.id)}
              value={data.chosenPortals}
              getOptionLabel={(id) => t(portals.find((p) => p.id === id)?.name ?? id)}
              onChange={(_, value) => void change(() => ({ portals: value }), done)}
              renderInput={(params) => <TextField {...params} label={t('Portals')} placeholder={data.chosenPortals.length ? undefined : t('All portals')} helperText={t('Leave it empty to translate all of them. The others stay in English.')} />}
            />
          </Card>
        </>
      )}
      {adding && (
        <AddDialog
          overview={data!}
          onClose={() => setAdding(false)}
          onAdd={async (language) => {
            await save((c) => ({ languages: [...c.languages, { ...language, on: true }] }), t('{{language}} is added.', { language: language.name }));
            setAdding(false);
          }}
        />
      )}
    </Stack>
  );
}
