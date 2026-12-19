/** One text: where it stands, its translation into every language, one place that reads differently, and its history. */
import { DetailDrawer, Empty, formatDateTime, Loading, msg, PanelSection, Problem, t, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { historyPath, KINDS, languageName, reads, SHARED, SOURCE, textPath, type HistoryLine, type Language, type OrgLanguage, type TextDetail, type Translation } from './api.ts';
import { TextEditor } from './TextEditor.tsx';

/** What happened, as the history names it. */
const ACTIONS: Readonly<Record<string, string>> = { saved: msg('Saved'), approved: msg('Approved'), 'sent back': msg('Sent back'), removed: msg('Removed') };

/** The places a text can read differently in: its portals, and the lists and fields in them. */
export function placesOf(text: TextDetail): Array<{ place: string; label: string }> {
  const out = new Map<string, string>();
  for (const p of text.places) {
    if (p.portal === SHARED) continue;
    out.set(p.portal, t('All of {{portal}}', { portal: p.portalName }));
    if (p.place) out.set(`${p.portal}/${p.place}`, `${p.portalName} · ${p.place}`);
  }
  return [...out].map(([place, label]) => ({ place, label }));
}

function History({ id }: Readonly<{ id: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<{ items: HistoryLine[] }>(historyPath(org.slug, id));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (data.items.length === 0) return <Empty>{t('Nobody has changed this text yet.')}</Empty>;
  return (
    <Stack component="ul" spacing={1} sx={{ listStyle: 'none', p: 0, m: 0 }}>
      {data.items.map((h) => (
        <li key={h.id}>
          <Typography variant="body2">
            <strong>{t(ACTIONS[h.action] ?? h.action)}</strong> · {h.locale}{h.place && ` · ${h.place}`} · <span dir="auto">{reads(h.value)}</span>
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {[h.by, h.at && formatDateTime(h.at), h.was !== null && reads(h.was) !== reads(h.value) && t('before: {{text}}', { text: reads(h.was) })].filter(Boolean).join(' · ')}
          </Typography>
        </li>
      ))}
    </Stack>
  );
}

type Props = Readonly<{ id: string; languages: readonly OrgLanguage[]; language: string; manages: boolean; onClose: () => void; onChanged: () => void }>;

export function TextDrawer({ id, languages, language, manages, onClose, onChanged }: Props) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<TextDetail>(textPath(org.slug, id));
  const [extra, setExtra] = useState('');
  const [history, setHistory] = useState(0);
  const changed = () => { reload(); onChanged(); setHistory((n) => n && n + 1); };

  const current = languages.find((l) => l.code === language)!;
  const others = languages.filter((l) => l.code !== language && l.on);
  const find = (code: string, place: string): Translation | null => data!.translations.find((x) => x.locale === code && x.place === place) ?? null;
  const editor = (l: Language, place: string, heading: string) => {
    const translation = find(l.code, place);
    return <TextEditor key={`${l.code}/${place}`} text={data!} language={l} translation={translation} place={place} heading={heading} manages={manages} onChanged={changed} />;
  };
  const places = data ? placesOf(data) : [];
  const special = places.filter((p) => p.place === extra || (data && find(language, p.place)));
  const heading = (l: Language) => (l.code === SOURCE ? t('Your own wording in English') : languageName(l));

  return (
    <DetailDrawer open onClose={onClose} title={data?.text ?? t('Text')} subtitle={data?.one ?? undefined}>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <Stack spacing={1}>
          {data.wording !== data.text && <Typography variant="body2">{t('You say: {{wording}}', { wording: data.wording })}</Typography>}
          {data.names.length > 0 && (
            <Typography variant="body2" color="text.secondary">{t('Keep {{names}} as it is: the screen puts the real value there.', { names: data.names.join(', ') })}</Typography>
          )}
          <Typography variant="body2" color="text.secondary">
            {t('Shown in')}: {data.places.map((p) => [t(p.portalName), p.place, KINDS[p.kind] && t(KINDS[p.kind]!)].filter(Boolean).join(' · ')).join('; ')}
          </Typography>
          {data.glossary.map((g) => (
            <Typography key={`${g.term}/${g.translation}`} variant="body2" color="text.secondary">
              {g.keep ? t('Glossary: “{{term}}” is never translated.', { term: g.term }) : t('Glossary: “{{term}}” is “{{translation}}”.', { term: g.term, translation: g.translation })}
            </Typography>
          ))}
          {editor(current, '', heading(current))}
          {places.length > 0 && (
            <PanelSection title={t('Different in one place')}>
              {special.map((p) => editor(current, p.place, p.label))}
              <TextField select size="small" fullWidth label={t('Say it differently in')} value={extra} onChange={(e) => setExtra(e.target.value)} sx={{ mt: 1 }}>
                <MenuItem value="">{t('No other place')}</MenuItem>
                {places.map((p) => <MenuItem key={p.place} value={p.place}>{p.label}</MenuItem>)}
              </TextField>
            </PanelSection>
          )}
          {others.length > 0 && (
            <PanelSection title={t('Other languages')}>{others.map((l) => editor(l, '', heading(l)))}</PanelSection>
          )}
          <PanelSection title={t('History')} action={history === 0 && <Button size="small" color="inherit" onClick={() => setHistory(1)}>{t('Show')}</Button>}>
            {history > 0 && <History key={history} id={id} />}
          </PanelSection>
        </Stack>
      )}
    </DetailDrawer>
  );
}
