/** What a site's settings were before each change, how they differ from now, and a way back to them. */
import { FormDialog, useApi, usePortal, type Field } from '@dashapp/platform-ui';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { siteApi, updateRecord, type Rec } from '../api.ts';
import { day, Loaded, useSite } from '../common.tsx';

type Values = Record<string, unknown>;
type Earlier = { version: number; savedBy: string; savedAt: string; values: Values };
type Answer = { current: Rec; items: Earlier[] };

/** A setting's value in a few words. */
export function said(value: unknown): string {
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return 'blank';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  const text = Array.isArray(value) ? value.join(', ') : String(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

/** What differs from now: "Name: Main, now Acme". */
export function changes(fields: readonly Field[], then: Values, now: Values): string[] {
  return fields.filter((f) => said(then[f.key]) !== said(now[f.key])).map((f) => `${f.label}: ${said(then[f.key])}, now ${said(now[f.key])}`);
}

export function SettingsHistory({ site, onClose, onRestored }: Readonly<{ site: Rec; onClose: () => void; onRestored: () => void }>) {
  const { org } = useSite();
  const { definition } = usePortal();
  const fields = definition.modules.find((m) => m.id === 'sites')!.fields;
  const state = useApi<Answer>(siteApi(org, `sites/${encodeURIComponent(site.id)}/settings-history`));
  const [picked, setPicked] = useState(0);
  const items = state.data?.items ?? [];
  return (
    <FormDialog title="Earlier settings" description="The name, domains, collections, header, footer and search words of the site as they were." submitLabel="Bring these back" busyLabel="Saving…" maxWidth="md" onClose={onClose} disabled={!items.length}
      onSubmit={async () => {
        await updateRecord(org, 'sites', state.data!.current, items[picked]!.values);
        onRestored();
      }}>
      <Loaded state={state}>
        {({ current }) => items.length === 0 ? <Typography color="text.secondary">The settings have not changed yet.</Typography> : (
          <List dense disablePadding aria-label="Earlier settings">
            {items.map((item, i) => (
              <ListItem key={item.version} disablePadding>
                <ListItemButton selected={i === picked} aria-current={i === picked} onClick={() => setPicked(i)}>
                  <ListItemText primary={`Saved ${day(item.savedAt)} by ${item.savedBy}`} slotProps={{ secondary: { sx: { whiteSpace: 'pre-line', overflowWrap: 'anywhere' } } }}
                    secondary={changes(fields, item.values, current.values).join('\n') || 'The same as now'} />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        )}
      </Loaded>
    </FormDialog>
  );
}
