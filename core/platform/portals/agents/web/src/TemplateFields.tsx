/** Which WhatsApp template to send: one of those Integrations knows, with a field for each value it needs, or any name. */
import { useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { paths, type Template } from './api.ts';

export type TemplateChoice = { template: string; params: string; url: string };

const BAD: Record<string, string> = {
  pending: 'WhatsApp has not approved it yet.', rejected: 'WhatsApp rejected it.', paused: 'WhatsApp paused it.', disabled: 'WhatsApp switched it off.',
};

/** What a template says, and why it may not go out. */
function About({ template }: Readonly<{ template: Template }>) {
  return (
    <>
      {!template.sendable && <Alert severity="warning">{[BAD[template.status], template.reason].filter(Boolean).join(' ')}</Alert>}
      <Typography variant="caption" component="p" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', m: 0 }}>
        {[template.headerText, template.body, template.footer].filter(Boolean).join('\n')}
      </Typography>
    </>
  );
}

type Props = Readonly<{ value: TemplateChoice; onChange: (value: TemplateChoice) => void; disabled?: boolean; help?: string }>;

export function TemplateFields({ value, onChange, disabled, help }: Props) {
  const { org } = usePortal();
  const all = useApi<{ items: Template[] }>(paths.templates(org.slug)).data?.items ?? [];
  // A template in several languages is one choice: the number's own language goes out.
  const names = [...new Set(all.map((t) => t.name))];
  const of = (name: string) => all.find((t) => t.name === name || t.templateId === name);
  const known = value.template ? of(value.template) : undefined;
  const params = value.params.split('\n');
  const setParam = (at: number, text: string) =>
    onChange({ ...value, params: Array.from({ length: known!.variables }, (_, i) => (i === at ? text : params[i] ?? '')).join('\n') });
  return (
    <Stack spacing={1.25} sx={{ flexGrow: 1 }}>
      <Autocomplete
        freeSolo options={names} inputValue={value.template} value={value.template} disabled={disabled}
        onInputChange={(_, template) => onChange({ ...value, template })}
        renderOption={({ key, ...props }, name) => (
          <li key={key} {...props}>
            <span>
              {name}
              <Typography variant="caption" component="span" color="text.secondary" sx={{ display: 'block' }}>
                {[of(name)!.status, ...all.filter((t) => t.name === name).map((t) => t.language)].filter(Boolean).join(' · ')}
              </Typography>
            </span>
          </li>
        )}
        renderInput={(props) => <TextField {...props} size="small" label="Template name" helperText={known ? undefined : 'As it is approved at the WhatsApp provider.'} />}
      />
      {known && <About template={known} />}
      {known
        ? Array.from({ length: known.variables }, (_, i) => (
          <TextField
            key={i} size="small" label={known.variableNames[i] ?? `Value of {{${i + 1}}}`} value={params[i] ?? ''} disabled={disabled} helperText={i === 0 ? help : undefined}
            onChange={(e) => setParam(i, e.target.value)}
          />
        ))
        : (
          <TextField
            size="small" multiline minRows={2} maxRows={8} label="Values of its parameters, one a line" value={value.params} disabled={disabled}
            helperText={help ?? 'In the order of {{1}}, {{2}}… in the template.'} onChange={(e) => onChange({ ...value, params: e.target.value })}
          />
        )}
      {(known?.file || value.url) && (
        <TextField
          size="small" label="Address of the file it opens with" placeholder="https://" value={value.url} disabled={disabled} onChange={(e) => onChange({ ...value, url: e.target.value })}
        />
      )}
    </Stack>
  );
}
