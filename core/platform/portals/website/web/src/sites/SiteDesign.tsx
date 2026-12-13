/** A site's design system (tokens, fonts, base CSS) and its code (head, body end, CSS, script), with revisions. */
import { ApiError, Card, check, errorMessage, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { post, put, siteApi, type Design, type Font, type SiteCode, type SiteDesign as SiteDesignAnswer, type Token } from '../api.ts';
import { Choice, day, Field, Loaded, Toggle, useSite } from '../common.tsx';
import { designSchema } from '../schemas.ts';

type Section = 'design' | 'code';

export function SiteDesign({ site, section }: Readonly<{ site: string; section: Section }>) {
  const { org } = useSite();
  const state = useApi<SiteDesignAnswer>(siteApi(org, `sites/${encodeURIComponent(site)}/design`));
  return (
    <Loaded state={state}>
      {(data) => (
        <Stack spacing={2}>
          {!data.canEdit && <Alert severity="info">Only the organization's owners and admins can change the site's {section === 'design' ? 'design system' : 'code'}.</Alert>}
          {section === 'design'
            ? <DesignForm key={JSON.stringify(data.design)} site={site} design={data.design} canEdit={data.canEdit} onSaved={state.reload} />
            : <CodeForm key={JSON.stringify(data.code)} site={site} code={data.code} canEdit={data.canEdit} onSaved={state.reload} />}
          <Revisions site={site} answer={data} section={section} onRestored={state.reload} />
        </Stack>
      )}
    </Loaded>
  );
}

function SaveBar({ busy, canEdit, problem, saved, label }: Readonly<{ busy: boolean; canEdit: boolean; problem: string | null; saved: boolean; label: string }>) {
  return (
    <Stack spacing={1}>
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && <Alert severity="success">Saved. Pages pick it up straight away.</Alert>}
      {canEdit && <Stack direction="row"><Button type="submit" variant="contained" disabled={busy}>{busy ? 'Saving…' : label}</Button></Stack>}
    </Stack>
  );
}

const emptyToken: Token = { name: '--', value: '', group: '' };
const emptyFont: Font = { family: '', source: 'google', weights: [400, 700], italic: false, role: 'body', fallback: 'sans-serif', url: '' };

function DesignForm({ site, design, canEdit, onSaved }: Readonly<{ site: string; design: Design; canEdit: boolean; onSaved: () => void }>) {
  const { org } = useSite();
  const [d, setD] = useState<Design>(design);
  const [fontUrls, setFontUrls] = useState(design.fontUrls.join('\n'));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const edit = (next: Partial<Design>) => { setSaved(false); setD((x) => ({ ...x, ...next })); };
  const token = (i: number, v: Partial<Token>) => edit({ tokens: d.tokens.map((t, j) => (j === i ? { ...t, ...v } : t)) });
  const font = (i: number, v: Partial<Font>) => edit({ fonts: d.fonts.map((f, j) => (j === i ? { ...f, ...v } : f)) });

  const submit = async () => {
    const value = { ...d, fontUrls: fontUrls.split(/\r?\n/).map((u) => u.trim()).filter(Boolean) };
    const checked = check(designSchema, value);
    setErrors(checked.errors);
    setProblem(null);
    if (!checked.ok) { setProblem('Check the highlighted fields.'); return; }
    setBusy(true);
    try {
      await put(org, `sites/${encodeURIComponent(site)}/design`, checked.value);
      setSaved(true);
      onSaved();
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack component="form" spacing={2} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <Card title="Tokens" action={canEdit && <Button size="small" onClick={() => edit({ tokens: [...d.tokens, { ...emptyToken }] })}>Add token</Button>}>
        {d.tokens.length === 0 ? <Typography variant="body2" color="text.secondary">No tokens. A token is a CSS variable every page can use, like --color-primary.</Typography> : (
          <Stack spacing={1}>
            {d.tokens.map((t, i) => (
              <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                <Field label="Name" value={t.name} onChange={(v) => token(i, { name: v })} error={errors[`tokens.${i}.name`]} disabled={!canEdit} mono />
                <Field label="Value" value={t.value} onChange={(v) => token(i, { value: v })} error={errors[`tokens.${i}.value`]} disabled={!canEdit} mono />
                <Field label="Group" value={t.group} onChange={(v) => token(i, { group: v })} disabled={!canEdit} />
                {canEdit && <IconButton aria-label={`Remove token ${i + 1}`} onClick={() => edit({ tokens: d.tokens.filter((_, j) => j !== i) })}>×</IconButton>}
              </Stack>
            ))}
          </Stack>
        )}
      </Card>
      <Card title="Fonts" action={canEdit && <Button size="small" onClick={() => edit({ fonts: [...d.fonts, { ...emptyFont }] })}>Add font</Button>}>
        {d.fonts.length === 0 ? <Typography variant="body2" color="text.secondary">No fonts. The browser's fonts are used.</Typography> : (
          <Stack spacing={1.5}>
            {d.fonts.map((f, i) => (
              <Stack key={i} spacing={1}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                  <Field label="Family" value={f.family} onChange={(v) => font(i, { family: v })} error={errors[`fonts.${i}.family`]} disabled={!canEdit} />
                  <Choice label="From" value={f.source} onChange={(v) => font(i, { source: v as Font['source'] })} options={[['google', 'Google Fonts'], ['custom', 'Own file']]} disabled={!canEdit} />
                  <Choice label="Used for" value={f.role} onChange={(v) => font(i, { role: v })} options={[['heading', 'Headings'], ['body', 'Body'], ['accent', 'Accent'], ['none', 'Nothing yet']]} disabled={!canEdit} />
                  {canEdit && <IconButton aria-label={`Remove font ${i + 1}`} onClick={() => edit({ fonts: d.fonts.filter((_, j) => j !== i) })}>×</IconButton>}
                </Stack>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Field label="Weights" value={f.weights.join(', ')} onChange={(v) => font(i, { weights: v.split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n)) })} help="100 to 900" disabled={!canEdit} />
                  <Field label="Fallback" value={f.fallback} onChange={(v) => font(i, { fallback: v })} error={errors[`fonts.${i}.fallback`]} disabled={!canEdit} />
                  {f.source === 'custom' && <Field label="File address" value={f.url} onChange={(v) => font(i, { url: v })} error={errors[`fonts.${i}.url`]} disabled={!canEdit} />}
                  <Toggle label="Italic" checked={f.italic} onChange={(v) => font(i, { italic: v })} disabled={!canEdit} />
                </Stack>
              </Stack>
            ))}
          </Stack>
        )}
      </Card>
      <Card title="Stylesheets and base CSS">
        <Stack spacing={1.5}>
          <Field label="Stylesheet links" value={fontUrls} onChange={(v) => { setSaved(false); setFontUrls(v); }} multiline help="One https link per line" error={Object.entries(errors).find(([k]) => k.startsWith('fontUrls'))?.[1]} disabled={!canEdit} />
          <Field label="Base CSS" value={d.baseCss} onChange={(v) => edit({ baseCss: v })} multiline rows={8} mono error={errors.baseCss} disabled={!canEdit} />
        </Stack>
      </Card>
      <SaveBar busy={busy} canEdit={canEdit} problem={problem} saved={saved} label="Save design system" />
    </Stack>
  );
}

function CodeForm({ site, code, canEdit, onSaved }: Readonly<{ site: string; code: SiteCode; canEdit: boolean; onSaved: () => void }>) {
  const { org } = useSite();
  const [c, setC] = useState<SiteCode>(code);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = (key: keyof SiteCode, label: string, help: ReactNode) => (
    <Field label={label} value={c[key]} onChange={(v) => { setSaved(false); setC((x) => ({ ...x, [key]: v })); }} multiline rows={5} mono help={help as string} error={errors[key]} disabled={!canEdit} />
  );
  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await put(org, `sites/${encodeURIComponent(site)}/code`, c);
      setSaved(true);
      onSaved();
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack component="form" spacing={2} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <Card title="Code on every page">
        <Stack spacing={1.5}>
          {field('headHtml', 'In the head', 'Meta tags, analytics')}
          {field('bodyEndHtml', 'At the end of the body', 'Chat widgets and the like')}
          {field('css', 'CSS', 'Added after the design system')}
          {field('js', 'Script', 'Runs on every page of the site')}
        </Stack>
      </Card>
      <SaveBar busy={busy} canEdit={canEdit} problem={problem} saved={saved} label="Save code" />
    </Stack>
  );
}

function Revisions({ site, answer, section, onRestored }: Readonly<{ site: string; answer: SiteDesignAnswer; section: Section; onRestored: () => void }>) {
  const { org } = useSite();
  const [problem, setProblem] = useState<string | null>(null);
  const list = answer.revisions.filter((r) => r.section === section);
  const restore = async (n: number) => {
    setProblem(null);
    try {
      await post(org, `sites/${encodeURIComponent(site)}/revisions/${n}/restore`);
      onRestored();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };
  return (
    <Card title="Earlier saves">
      {problem && <Alert severity="error">{problem}</Alert>}
      {list.length === 0 ? <Typography variant="body2" color="text.secondary">Nothing saved yet.</Typography> : (
        <List dense disablePadding>
          {list.map((r, i) => (
            <ListItem key={r.revision} disableGutters secondaryAction={answer.canEdit && i > 0 ? <Button size="small" onClick={() => void restore(r.revision)}>Restore</Button> : undefined}>
              <ListItemText primary={`Revision ${r.revision}${i === 0 ? ' (current)' : ''}${r.restoredFrom ? `, restored from ${r.restoredFrom}` : ''}`} secondary={`${day(r.savedAt)} by ${r.savedBy}`} />
            </ListItem>
          ))}
        </List>
      )}
    </Card>
  );
}
