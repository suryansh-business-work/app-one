/**
 * A template's variables: those found in it, those available to it, their default values and the declared list.
 * Duncit's `PreviewVariablesPane` parts 2 to 4 and `VariableChips`.
 */
import { notifySuccess } from '@dashapp/platform-ui';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { BRAND_VARS, type Variable } from './api.ts';

type Props = Readonly<{
  detected: readonly string[];
  available: readonly Variable[];
  declared: readonly Variable[];
  values: Record<string, string>;
  onDeclared: (list: Variable[]) => void;
}>;

function Part({ title, hint, action, children }: Readonly<{ title: string; hint?: string; action?: ReactNode; children: ReactNode }>) {
  return (
    <Box component="section" aria-label={title} sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 0.5 }}>
        <Typography variant="subtitle2" component="h3" sx={{ flexGrow: 1 }}>{title}</Typography>
        {action}
      </Stack>
      {hint && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{hint}</Typography>}
      {children}
    </Box>
  );
}

const copy = (key: string) => {
  void navigator.clipboard?.writeText(`{{ ${key} }}`);
  notifySuccess(`Copied {{ ${key} }}`);
};

export function VariablesPanel({ detected, available, declared, values, onDeclared }: Props) {
  const availableKeys = new Set(available.map((v) => v.key));
  const declaredKeys = new Set(declared.map((v) => v.key));
  const own = detected.filter((k) => !BRAND_VARS.includes(k));
  const foreign = own.filter((k) => !availableKeys.has(k) && !declaredKeys.has(k));
  const declare = (keys: readonly string[]) => {
    const fresh = keys.filter((k) => !declaredKeys.has(k)).map((key) => ({ key, description: available.find((v) => v.key === key)?.description ?? '', sample: values[key] ?? '' }));
    if (fresh.length) onDeclared([...declared, ...fresh]);
  };
  const change = (index: number, patch: Partial<Variable>) => onDeclared(declared.map((v, i) => (i === index ? { ...v, ...patch } : v)));
  const toggle = (key: string) => (declaredKeys.has(key) ? onDeclared(declared.filter((d) => d.key !== key)) : declare([key]));

  return (
    <Box>
      <Part
        title="Detected in template"
        hint="Every {{ placeholder }} the MJML uses. Click one to declare it."
        action={foreign.length > 0 ? <Button size="small" onClick={() => declare(foreign)}>Sync all</Button> : undefined}
      >
        {own.length === 0 ? (
          <Typography variant="body2" color="text.secondary">No {'{{ var }}'} placeholders found.</Typography>
        ) : (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
            {own.map((k) => {
              const isForeign = foreign.includes(k);
              return (
                <Tooltip key={k} title={isForeign ? 'Not a lead variable and not declared: declare it so it has a value.' : declaredKeys.has(k) ? 'Declared' : 'A lead variable'}>
                  <Chip size="small" label={k} color={isForeign ? 'warning' : 'default'} variant={declaredKeys.has(k) ? 'filled' : 'outlined'} onClick={() => declare([k])} sx={{ fontFamily: 'monospace' }} />
                </Tooltip>
              );
            })}
          </Stack>
        )}
        {foreign.length > 0 && (
          <Typography variant="caption" color="warning.main" sx={{ display: 'block', mt: 1 }}>
            {foreign.length} placeholder(s) are neither lead variables nor declared; they stay as written unless they have a value.
          </Typography>
        )}
      </Part>

      <Part title="Available for Lead emails" hint={available.length ? 'Click one to declare or undeclare it; the copy button copies its placeholder.' : undefined}>
        {available.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Static template: no lead variables detected or available.</Typography>
        ) : (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
            {available.map((v) => {
              const used = own.includes(v.key);
              return (
                <Stack key={v.key} direction="row" sx={{ alignItems: 'center' }}>
                  <Tooltip title={`${v.description}. ${used ? 'In the template.' : 'Not in the template yet.'} ${declaredKeys.has(v.key) ? 'Declared.' : 'Click to declare it.'}`}>
                    <Chip size="small" label={`{{ ${v.key} }}`} color={used ? 'primary' : 'default'} variant={declaredKeys.has(v.key) ? 'filled' : 'outlined'} onClick={() => toggle(v.key)} aria-label={`{{ ${v.key} }}`} aria-pressed={declaredKeys.has(v.key)} sx={{ fontFamily: 'monospace' }} />
                  </Tooltip>
                  <IconButton size="small" aria-label={`Copy {{ ${v.key} }}`} onClick={() => copy(v.key)}><ContentCopyIcon sx={{ fontSize: 14 }} /></IconButton>
                </Stack>
              );
            })}
          </Stack>
        )}
      </Part>

      <Part title="Default values" hint="Used for the preview and as the test email's values.">
        {declared.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Add variables first.</Typography>
        ) : (
          <Stack spacing={1}>
            {declared.map((v, i) => (
              // eslint-disable-next-line react/no-array-index-key -- the key itself is editable
              <TextField key={i} size="small" label={`Value for ${v.key}`} value={v.sample} onChange={(e) => change(i, { sample: e.target.value })} />
            ))}
          </Stack>
        )}
      </Part>

      <Part title="Declared variables">
        {declared.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Add from the chips above.</Typography>
        ) : (
          <Stack spacing={1}>
            {declared.map((v, i) => (
              // eslint-disable-next-line react/no-array-index-key -- the key itself is editable
              <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <TextField size="small" placeholder="key" sx={{ width: 160, flexShrink: 0 }} slotProps={{ htmlInput: { 'aria-label': `Key of variable ${i + 1}`, style: { fontFamily: 'monospace' } } }} value={v.key} onChange={(e) => change(i, { key: e.target.value.trim() })} />
                <TextField size="small" fullWidth placeholder="description" slotProps={{ htmlInput: { 'aria-label': `Description of ${v.key}` } }} value={v.description} onChange={(e) => change(i, { description: e.target.value })} />
                <IconButton size="small" aria-label={`Copy {{ ${v.key} }} placeholder`} onClick={() => copy(v.key)}><ContentCopyIcon fontSize="small" /></IconButton>
                <IconButton size="small" aria-label={`Remove ${v.key}`} onClick={() => onDeclared(declared.filter((_, j) => j !== i))}><DeleteOutlineIcon fontSize="small" /></IconButton>
              </Stack>
            ))}
          </Stack>
        )}
      </Part>
    </Box>
  );
}
