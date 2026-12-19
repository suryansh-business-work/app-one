/** Every text of the portals in one language: what is missing, what waits for review, and what people read. */
import { Card, JobsDrawer, Loading, Problem, SectionHeader, sectionPath, t, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { languagesPath, pickLanguage, STATES, targets, type Overview, type State } from './api.ts';
import { CoverageBar, LanguagePick, PublishButton, Running } from './parts.tsx';
import { TextTable, useFilters } from './TextTable.tsx';
import { JOB, useTranslating } from './useTranslating.ts';

const ORDER: readonly State[] = ['missing', 'review', 'outdated', 'approved'];

export function Texts({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<Overview>(languagesPath(org.slug));
  const [filter, setFilter] = useFilters();
  const [version, setVersion] = useState(0);
  const translating = useTranslating(() => { setVersion((v) => v + 1); reload(); });
  const code = data && pickLanguage(data, filter('lang'));
  const language = data?.languages.find((l) => l.code === code);
  const portal = filter('portal');

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={t('Translate, check and approve what the screens say. People read English where a translation is missing.')}
        actions={(
          <>
            {data && language && <LanguagePick languages={targets(data.languages)} value={language.code} onChange={(lang) => setFilter({ lang, text: '' })} />}
            <JobsDrawer kind={JOB} title={t('AI translations')} />
            {data && <PublishButton overview={data} onDone={reload} />}
          </>
        )}
      />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && !language && (
        <Card title={t('There is only English so far')}>
          <Button variant="contained" component={RouterLink} to={sectionPath(org.slug, 'languages')}>{t('Add a language')}</Button>
        </Card>
      )}
      {data && language && (
        <LanguageTexts
          overview={data}
          language={language}
          left={(portal ? data.portals.find((p) => p.id === portal)?.coverage?.[language.code] : language.coverage)?.missing ?? 0}
          portal={portal}
          translating={translating}
          version={version}
          reload={reload}
        />
      )}
    </Stack>
  );
}

type Props = Readonly<{
  overview: Overview; language: Overview['languages'][number]; portal: string; version: number; reload: () => void;
  /** How many texts here have no translation. */
  left: number;
  translating: ReturnType<typeof useTranslating>;
}>;

function LanguageTexts({ overview, language, portal, left, translating, version, reload }: Props) {
  return (
    <>
      <CoverageBar name={language.name} coverage={language.coverage!} />
      {!language.on && <Typography variant="body2" color="text.secondary">{t('This language is switched off: nobody reads it until you switch it on.')}</Typography>}
      <Running jobs={translating.running} cancel={translating.cancel} />
      <TextTable
        overview={overview}
        language={language.code}
        states={ORDER.map((state) => ({ state, label: t(STATES[state].label) }))}
        onTranslate={(order) => translating.start(order)}
        onChanged={reload}
        version={version}
        actions={left > 0 && (
          <Button size="small" variant="outlined" disabled={translating.starting || translating.running.length > 0} onClick={() => void translating.start({ language: language.code, portal })}>
            {t('Translate {{count}} missing with AI', { count: left })}
          </Button>
        )}
      />
    </>
  );
}
