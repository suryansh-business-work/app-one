/** The portal's first page: how far each language is, in all and per portal, and what to do next. */
import { Card, JobsDrawer, Loading, Problem, ScrollBox, SectionHeader, sectionPath, StatusChip, t, tn, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router-dom';
import { languageName, languagesPath, share, targets, type Overview, type OrgLanguage } from './api.ts';
import { CoverageBar, PublishButton, Running } from './parts.tsx';
import { JOB, useTranslating } from './useTranslating.ts';

/** The texts page with a filter. */
export const textsLink = (org: string, filter: Record<string, string>) => `${sectionPath(org, 'texts')}?${new URLSearchParams(filter).toString()}`;

function LanguageCard({ language, main, busy, onTranslate }: Readonly<{ language: OrgLanguage; main: boolean; busy: boolean; onTranslate: () => void }>) {
  const { org } = usePortal();
  const coverage = language.coverage!;
  return (
    <Card
      title={languageName(language)}
      action={(
        <>
          {main && <StatusChip label={t('Default')} tone="info" />}
          {!language.on && <StatusChip label={t('Off')} />}
        </>
      )}
    >
      <Stack spacing={1}>
        <CoverageBar name={language.name} coverage={coverage} />
        <Typography variant="body2" color="text.secondary">{tn(language.people, '{{count}} person reads in it', '{{count}} people read in it')}</Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
          {coverage.review > 0 && (
            <Button size="small" variant="outlined" component={RouterLink} to={textsLink(org.slug, { lang: language.code, state: 'review' })}>
              {t('Review {{count}}', { count: coverage.review })}
            </Button>
          )}
          {coverage.missing > 0 && (
            <Button size="small" variant="outlined" disabled={busy} onClick={onTranslate}>{t('Translate {{count}} with AI', { count: coverage.missing })}</Button>
          )}
          <Button size="small" color="inherit" component={RouterLink} to={textsLink(org.slug, { lang: language.code })}>{t('All texts')}</Button>
        </Stack>
      </Stack>
    </Card>
  );
}

function PerPortal({ overview }: Readonly<{ overview: Overview }>) {
  const { org } = usePortal();
  const languages = targets(overview.languages);
  return (
    <Card title={t('Per portal')}>
      <ScrollBox label={t('Approved texts per portal')}>
        <Table size="small" aria-label={t('Approved texts per portal')}>
          <TableHead>
            <TableRow>
              <TableCell>{t('Portal')}</TableCell>
              <TableCell align="right">{t('Texts')}</TableCell>
              {languages.map((l) => <TableCell key={l.code} align="right">{l.name}</TableCell>)}
            </TableRow>
          </TableHead>
          <TableBody>
            {overview.portals.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{t(p.name)}{!p.on && <Typography component="span" variant="caption" color="text.secondary"> · {t('not translated')}</Typography>}</TableCell>
                <TableCell align="right">{p.texts}</TableCell>
                {languages.map((l) => {
                  const c = p.coverage?.[l.code];
                  return (
                    <TableCell key={l.code} align="right">
                      {c ? <Link component={RouterLink} to={textsLink(org.slug, { lang: l.code, portal: p.id })}>{t('{{percent}}%', { percent: Math.floor(share(c) * 100) })}</Link> : '—'}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
    </Card>
  );
}

export function Progress({ title }: Readonly<{ title: string }>) {
  const { definition, org } = usePortal();
  const { data, error, reload } = useApi<Overview>(languagesPath(org.slug));
  const translating = useTranslating(reload);
  const languages = data ? targets(data.languages) : [];

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={definition.description}
        actions={(
          <>
            <JobsDrawer kind={JOB} title={t('AI translations')} />
            {data && <PublishButton overview={data} onDone={reload} />}
          </>
        )}
      />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.unpublished && (
        <Alert severity="info">
          {data.autoPublish ? t('Approved texts are on their way to the portals.') : t('Approved texts wait until an owner or admin publishes them.')}
        </Alert>
      )}
      <Running jobs={translating.running} cancel={translating.cancel} />
      {data && languages.length === 0 && (
        <Card title={t('Every screen is in English')}>
          <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
            <Typography variant="body2">{t('Add the languages your people read. AI can write the first translation; you check and approve it.')}</Typography>
            <Button variant="contained" component={RouterLink} to={sectionPath(org.slug, 'languages')}>{t('Add a language')}</Button>
          </Stack>
        </Card>
      )}
      {data && languages.length > 0 && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr', lg: 'repeat(3, 1fr)' }, gap: 1.5 }}>
            {languages.map((l) => (
              <LanguageCard
                key={l.code}
                language={l}
                main={l.code === data.default}
                busy={translating.starting || translating.running.length > 0}
                onTranslate={() => void translating.start({ language: l.code })}
              />
            ))}
          </Box>
          <PerPortal overview={data} />
        </>
      )}
    </Stack>
  );
}
