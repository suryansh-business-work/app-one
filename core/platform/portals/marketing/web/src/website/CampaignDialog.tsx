/** The form of a website campaign: what it says, where and when it shows, and what it asks. */
import { ColorField, FormDialog, RepeatingRows, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { localInput } from '../common.tsx';
import { DEVICES, KINDS, newCampaign, newVariant, saveCampaign, TRIGGERS, type CampaignInput, type Variant, type WebCampaign } from './api.ts';
import { Preview } from './Preview.tsx';

const options = (all: Record<string, string>) => Object.entries(all).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>);
const instant = (local: string) => (local ? new Date(local).toISOString() : '');
const two = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } };

/** Only what the server takes: without the id, state and figures. */
export function inputOf(c: WebCampaign): CampaignInput {
  const { name, kind, startsAt, endsAt, yearly, pages, exceptPages, device, trigger, triggerValue, againHours, priority, variants, form, accent, winner } = c;
  return { name, kind, startsAt, endsAt, yearly, pages, exceptPages, device, trigger, triggerValue, againHours, priority, variants, form, accent, winner };
}

export function CampaignDialog({ campaign, kind, onClose, onDone }: Readonly<{ campaign: WebCampaign | null; kind: string; onClose: () => void; onDone: (c: WebCampaign) => void }>) {
  const { org } = usePortal();
  const [c, setC] = useState<CampaignInput>(() => (campaign ? inputOf(campaign) : newCampaign(kind)));
  const [pages, setPages] = useState({ pages: c.pages.join('\n'), exceptPages: c.exceptPages.join('\n') });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const put = (more: Partial<CampaignInput>) => setC({ ...c, ...more });
  const look = c.kind === 'look';
  const asks = c.kind === 'popup' || c.kind === 'card';

  const text = (k: 'name', label: string) => <TextField label={label} value={c[k]} onChange={(e) => put({ [k]: e.target.value })} error={Boolean(errors[k])} helperText={errors[k] ?? 'For your team; visitors do not see it'} />;
  const when = (k: 'startsAt' | 'endsAt', label: string) => (
    <TextField type="datetime-local" label={label} value={localInput(c[k])} onChange={(e) => put({ [k]: instant(e.target.value) })} error={Boolean(errors[k])} helperText={errors[k] ?? 'Empty: no limit'} slotProps={{ inputLabel: { shrink: true } }} />
  );
  const number = (k: 'triggerValue' | 'againHours' | 'priority', label: string, hint: string) => (
    <TextField type="number" label={label} value={c[k]} onChange={(e) => put({ [k]: Math.trunc(Number(e.target.value)) })} error={Boolean(errors[k])} helperText={errors[k] ?? hint} />
  );
  const paths = (k: 'pages' | 'exceptPages', label: string, hint: string) => (
    <TextField multiline minRows={2} label={label} value={pages[k]} onChange={(e) => setPages({ ...pages, [k]: e.target.value })} error={Boolean(errors[k])} helperText={errors[k] ?? hint} />
  );
  const toggle = (label: string, on: boolean, change: (on: boolean) => void) => <FormControlLabel control={<Switch checked={on} onChange={(e) => change(e.target.checked)} />} label={label} />;
  const heading = (title: string) => <Typography variant="subtitle2" component="h3">{title}</Typography>;

  return (
    <FormDialog
      title={campaign ? `Edit ${campaign.name}` : 'New website campaign'}
      description={campaign ? 'What it was stays as a version; you can put it back.' : 'It starts as a draft. Nothing shows on the website until you start it.'}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        onDone(await saveCampaign(org.slug, campaign, { ...c, pages: pages.pages.split('\n'), exceptPages: pages.exceptPages.split('\n') }));
      }}
    >
      {text('name', 'Name')}
      <TextField select label="What it is" value={c.kind} disabled={Boolean(campaign)} onChange={(e) => put({ ...newCampaign(e.target.value), name: c.name })} error={Boolean(errors.kind)} helperText={errors.kind}>{options(KINDS)}</TextField>
      {look && <ColorField label="Accent colour" value={c.accent} onChange={(accent) => put({ accent })} hint="The website reads it as --brand-accent; the ribbon uses it too" />}

      {heading(look ? 'Ribbon' : 'What it says')}
      <Typography variant="body2" color="text.secondary">
        {look ? 'A thin ribbon at the top of every page. Leave it empty to change the colour only.' : 'With more than one version, each visitor keeps seeing the same one and the results say which does better.'}
      </Typography>
      <RepeatingRows<Variant>
        label="Version"
        prefix="variants"
        rows={c.variants}
        onChange={(variants) => put({ variants })}
        newRow={newVariant}
        min={1}
        max={look ? 1 : 4}
        addLabel="Add a version to test"
        error={errors.variants}
        renderRow={(v, row) => <VariantFields campaign={c} variant={v} many={c.variants.length > 1} update={(more) => row.update({ ...v, ...more })} />}
      />

      {asks && (
        <>
          {heading('Form')}
          {toggle('Ask for an email address', c.form.on, (on) => put({ form: { ...c.form, on } }))}
          {c.form.on && (
            <>
              {toggle('Ask for the name', c.form.askName, (askName) => put({ form: { ...c.form, askName } }))}
              {toggle('Ask for the phone number', c.form.askPhone, (askPhone) => put({ form: { ...c.form, askPhone } }))}
              {toggle('Offer a text box for a message', c.form.askMessage, (askMessage) => put({ form: { ...c.form, askMessage } }))}
              <TextField label="What people agree to" multiline value={c.form.consent} onChange={(e) => put({ form: { ...c.form, consent: e.target.value } })} error={Boolean(errors.form)} helperText={errors.form ?? 'They tick it themselves; it is kept with the lead'} />
              <TextField label="Thanks" value={c.form.thanks} onChange={(e) => put({ form: { ...c.form, thanks: e.target.value } })} />
            </>
          )}
        </>
      )}

      {heading('When and where')}
      <Box sx={two}>{when('startsAt', 'Starts')}{when('endsAt', 'Ends')}</Box>
      {toggle('The same days every year', c.yearly, (yearly) => put({ yearly }))}
      {errors.yearly && <Typography variant="body2" color="error">{errors.yearly}</Typography>}
      <Box sx={two}>
        {paths('pages', 'Show on these pages', 'One per line, like /sale or /shop/*. Empty: every page')}
        {paths('exceptPages', 'Never on these pages', 'For example /checkout*')}
      </Box>
      <Box sx={two}>
        <TextField select label="Devices" value={c.device} onChange={(e) => put({ device: e.target.value })}>{options(DEVICES)}</TextField>
        {!look && <TextField select label="When it shows" value={c.trigger} onChange={(e) => put({ trigger: e.target.value, triggerValue: e.target.value === 'scroll' ? 50 : 5 })}>{options(TRIGGERS)}</TextField>}
        {c.trigger === 'delay' && number('triggerValue', 'Seconds', 'From 1 to 600')}
        {c.trigger === 'scroll' && number('triggerValue', 'Percent of the page', 'From 1 to 100')}
        {number('againHours', 'Hours until it comes back', 'After somebody closed it. 0: never again')}
        {number('priority', 'Priority', 'Of several for the same place, the highest shows')}
      </Box>
    </FormDialog>
  );
}

function VariantFields({ campaign, variant: v, many, update }: Readonly<{ campaign: CampaignInput; variant: Variant; many: boolean; update: (more: Partial<Variant>) => void }>) {
  const text = (k: 'title' | 'text' | 'buttonLabel' | 'buttonLink' | 'image', label: string, hint?: string) => (
    <TextField size="small" label={label} value={v[k]} onChange={(e) => update({ [k]: e.target.value })} helperText={hint} multiline={k === 'text'} fullWidth />
  );
  const own = Boolean(v.background);
  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 360px' } }}>
      <Stack spacing={1.5}>
        {text('title', 'Title')}
        {text('text', 'Text')}
        {text('buttonLabel', 'Button')}
        {!campaign.form.on && text('buttonLink', 'Button goes to', 'https://… or a path like /sale')}
        {text('image', 'Picture address', 'https://…')}
        {many && <TextField size="small" type="number" label="Share" value={v.weight} onChange={(e) => update({ weight: Math.trunc(Number(e.target.value)) })} helperText="How often it shows next to the others, 1 to 100" />}
        <FormControlLabel control={<Switch checked={own} onChange={(e) => update(e.target.checked ? { background: '#ffffff', color: '#111111' } : { background: '', color: '' })} />} label="Own colours" />
        {own && <ColorField label="Background" value={v.background} onChange={(background) => update({ background })} />}
        {own && <ColorField label="Text colour" value={v.color} onChange={(color) => update({ color })} />}
      </Stack>
      <Box><Preview campaign={campaign} variant={v} /></Box>
    </Box>
  );
}
