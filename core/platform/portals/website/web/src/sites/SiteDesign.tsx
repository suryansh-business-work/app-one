/** A site's design system (tokens with their colours, fonts, base CSS and a sample of it all) and its code (head, body end, CSS, script), with revisions. */
import { Card, errorMessage, Form, FormField, FormSelect, FormSubmit, FormSwitch, FormText, notifySuccess, useApi, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { post, put, siteApi, type Design, type SiteCode, type SiteDesign as SiteDesignAnswer, type Token } from '../api.ts';
import { choices, day, Loaded, MONO, useSite } from '../common.tsx';
import { designSchema, siteCodeSchema } from '../schemas.ts';
import { FormCode } from './CodeField.tsx';
import { isColour } from './Colour.tsx';
import { DesignPreview } from './DesignPreview.tsx';
import { FamilyField, OwnFonts } from './Fonts.tsx';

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

/** The button that saves, for who may. */
const SaveBar = ({ canEdit, children }: Readonly<{ canEdit: boolean; children: string }>) => (canEdit ? <FormSubmit sx={{ alignSelf: 'flex-start' }}>{children}</FormSubmit> : null);
const SAVED = 'Saved. Pages pick it up straight away.';

const emptyToken: Token = { name: '--', value: '', group: '' };
const emptyColour: Token = { name: '--color-', value: '#4f46e5', group: 'color' };
const emptyFont = { family: '', source: 'google', weights: '400, 700', italic: false, role: 'body', fallback: 'sans-serif', url: '' };

function DesignForm({ site, design, canEdit, onSaved }: Readonly<{ site: string; design: Design; canEdit: boolean; onSaved: () => void }>) {
  const { org } = useSite();
  const form = useSchemaForm(designSchema, {
    defaultValues: { ...design, fonts: design.fonts.map((f) => ({ ...f, weights: f.weights.join(', ') })), fontUrls: design.fontUrls.join('\n') },
    onSubmit: async (values) => {
      await put(org, `sites/${encodeURIComponent(site)}/design`, values);
      notifySuccess(SAVED);
      onSaved();
    },
  });
  const typed = form.watch();
  const { tokens, fonts } = typed;
  const rows = (name: 'tokens' | 'fonts', next: unknown) => form.setValue(name, next as never, { shouldValidate: form.formState.isSubmitted });

  return (
    <Form form={form}>
      <Card title="Tokens" action={canEdit && (
        <>
          <Button size="small" onClick={() => rows('tokens', [...tokens, emptyColour])}>Add colour</Button>
          <Button size="small" onClick={() => rows('tokens', [...tokens, emptyToken])}>Add token</Button>
        </>
      )}>
        {tokens.length === 0 ? <Typography variant="body2" color="text.secondary">No tokens. A token is a CSS variable every page can use, like --color-primary.</Typography> : (
          <Stack spacing={1}>
            {tokens.map((token, i) => (
              <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                <Swatch name={token.name} value={token.value} disabled={!canEdit} onChange={(v) => form.setValue(`tokens.${i}.value`, v)} />
                <FormText name={`tokens.${i}.name`} label="Name" disabled={!canEdit} slotProps={MONO} />
                <FormText name={`tokens.${i}.value`} label="Value" disabled={!canEdit} slotProps={MONO} />
                <FormText name={`tokens.${i}.group`} label="Group" disabled={!canEdit} />
                {canEdit && <IconButton aria-label={`Remove token ${i + 1}`} onClick={() => rows('tokens', tokens.filter((_, j) => j !== i))}>×</IconButton>}
              </Stack>
            ))}
          </Stack>
        )}
      </Card>
      <Card title="Fonts" action={canEdit && <Button size="small" onClick={() => rows('fonts', [...fonts, emptyFont])}>Add font</Button>}>
        {fonts.length === 0 ? <Typography variant="body2" color="text.secondary">No fonts. The browser's fonts are used.</Typography> : (
          <Stack spacing={1.5}>
            {fonts.map((font, i) => (
              <Stack key={i} spacing={1}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                  {font.source === 'google' ? (
                    <FormField<string> name={`fonts.${i}.family`}>
                      {({ value, onChange, error }) => (
                        <FamilyField value={value} error={error} disabled={!canEdit} onChange={(family, fallback) => {
                          onChange(family);
                          if (fallback) form.setValue(`fonts.${i}.fallback`, fallback);
                        }} />
                      )}
                    </FormField>
                  ) : <FormText name={`fonts.${i}.family`} label="Family" disabled={!canEdit} />}
                  <FormSelect name={`fonts.${i}.source`} label="From" options={choices([['google', 'Google Fonts'], ['custom', 'Own file']])} disabled={!canEdit} />
                  <FormSelect name={`fonts.${i}.role`} label="Used for" options={choices([['heading', 'Headings'], ['body', 'Body'], ['accent', 'Accent'], ['none', 'Nothing yet']])} disabled={!canEdit} />
                  {canEdit && <IconButton aria-label={`Remove font ${i + 1}`} onClick={() => rows('fonts', fonts.filter((_, j) => j !== i))}>×</IconButton>}
                </Stack>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <FormText name={`fonts.${i}.weights`} label="Weights" hint="100 to 900" disabled={!canEdit} />
                  <FormText name={`fonts.${i}.fallback`} label="Fallback" disabled={!canEdit} />
                  {font.source === 'custom' && <FormText name={`fonts.${i}.url`} label="File address" disabled={!canEdit} />}
                  <FormSwitch name={`fonts.${i}.italic`} label="Italic" disabled={!canEdit} />
                </Stack>
              </Stack>
            ))}
          </Stack>
        )}
        <Box sx={{ mt: 2 }}>
          <OwnFonts canEdit={canEdit} onUse={(f) => rows('fonts', [...fonts, { ...emptyFont, family: f.name.replace(/\.\w+$/, '').replace(/[^A-Za-z0-9 -]+/g, ' ').trim(), source: 'custom', weights: '400', url: f.url }])} />
        </Box>
      </Card>
      <Card title="How it looks"><DesignPreview design={designSchema.cast(typed, { assert: false }) as Design} /></Card>
      <Card title="Stylesheets and base CSS">
        <Stack spacing={1.5}>
          <FormText name="fontUrls" label="Stylesheet links" multiline minRows={2} hint="One https link per line" disabled={!canEdit} />
          <FormCode name="baseCss" label="Base CSS" code="css" disabled={!canEdit} />
        </Stack>
      </Card>
      <SaveBar canEdit={canEdit}>Save design system</SaveBar>
    </Form>
  );
}

/** The colour a token holds: a hex colour can be picked from here, any other is only shown. */
function Swatch({ name, value, disabled, onChange }: Readonly<{ name: string; value: string; disabled: boolean; onChange: (hex: string) => void }>) {
  const look = { width: 40, height: 40, flexShrink: 0, border: 1, borderColor: 'divider', borderRadius: 1 };
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    return <Box component="input" type="color" aria-label={`Colour of ${name}`} value={value.toLowerCase()} disabled={disabled} onChange={(e) => onChange((e.target as HTMLInputElement).value)} sx={{ ...look, p: 0.25, bgcolor: 'background.paper', cursor: 'pointer' }} />;
  }
  return isColour(value) ? <Box aria-hidden="true" sx={{ ...look, background: value }} /> : null;
}

function CodeForm({ site, code, canEdit, onSaved }: Readonly<{ site: string; code: SiteCode; canEdit: boolean; onSaved: () => void }>) {
  const { org } = useSite();
  const form = useSchemaForm(siteCodeSchema, {
    defaultValues: code,
    onSubmit: async (values) => {
      await put(org, `sites/${encodeURIComponent(site)}/code`, values);
      notifySuccess(SAVED);
      onSaved();
    },
  });
  const field = { height: 180, disabled: !canEdit };
  return (
    <Form form={form}>
      <Card title="Code on every page">
        <Stack spacing={1.5}>
          <FormCode name="headHtml" label="In the head" code="html" help="Meta tags, analytics" {...field} />
          <FormCode name="bodyEndHtml" label="At the end of the body" code="html" help="Chat widgets and the like" {...field} />
          <FormCode name="css" label="CSS" code="css" help="Added after the design system" {...field} />
          <FormCode name="js" label="Script" code="script" help="Runs on every page of the site" {...field} />
        </Stack>
      </Card>
      <SaveBar canEdit={canEdit}>Save code</SaveBar>
    </Form>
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
