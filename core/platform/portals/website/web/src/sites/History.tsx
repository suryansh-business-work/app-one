/** A design's published versions (look at one, bring it back) and the links that show it to people without a login. */
import { FormDialog, FormSelect, HtmlPreview, useApi, useSchemaForm, y } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { documentPath, post, siteApi, type DesignDocument, type DesignKind, type Draft, type OldVersion, type PreviewLink } from '../api.ts';
import { choices, CopyField, day, Loaded, useAct, useSite } from '../common.tsx';
import { previewDocument } from './blocks.ts';
import { useLive } from './live.ts';

export type Restored = { version: number; draft: Draft; updatedAt: string; published: boolean };
type Doc = Readonly<{ kind: DesignKind; id: string }>;

/** Every published version: one is shown as it was, and can go back into the draft or straight live. */
export function VersionsDialog({ kind, id, onClose, onRestored }: Doc & Readonly<{ onClose: () => void; onRestored: (r: Restored) => void }>) {
  const { org } = useSite();
  const state = useApi<DesignDocument>(siteApi(org, documentPath(kind, id)));
  const [picked, setPicked] = useState<number | null>(null);
  const [live, setLive] = useState(false);
  const chosen = picked ?? state.data?.versions[0]?.version ?? null;
  return (
    <FormDialog title="Published versions" description="Look at an earlier version and bring it back." submitLabel="Restore" busyLabel="Restoring…" maxWidth="md" onClose={onClose} disabled={chosen === null}
      onSubmit={async () => {
        const version = chosen!; // Restore is off until there is a version.
        const answer = await post<{ draft: Draft; updatedAt: string }>(org, `${documentPath(kind, id)}/versions/${version}/restore${live ? '?publish=true' : ''}`);
        onRestored({ version, draft: answer.draft, updatedAt: answer.updatedAt, published: live });
      }}>
      <Loaded state={state}>
        {(doc) => chosen === null ? <Typography color="text.secondary">Nothing has been published yet.</Typography> : (
          <>
            <List dense disablePadding aria-label="Versions" sx={{ maxHeight: 220, overflowY: 'auto' }}>
              {doc.versions.map((v) => (
                <ListItem key={v.version} disablePadding>
                  <ListItemButton selected={v.version === chosen} aria-current={v.version === chosen} onClick={() => setPicked(v.version)}>
                    <ListItemText primary={`Version ${v.version}${doc.published?.version === v.version ? ' (live)' : ''}`} secondary={`${day(v.publishedAt)} by ${v.publishedBy}`} />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
            <VersionView kind={kind} id={id} doc={doc} version={chosen} />
            <FormControlLabel control={<Checkbox checked={live} onChange={(e) => setLive(e.target.checked)} />} label="Put it live straight away" />
          </>
        )}
      </Loaded>
    </FormDialog>
  );
}

function VersionView({ kind, id, doc, version }: Doc & Readonly<{ doc: DesignDocument; version: number }>) {
  const { org } = useSite();
  const { data, error, loading } = useApi<OldVersion>(siteApi(org, `${documentPath(kind, id)}/versions/${version}`));
  const live = useLive(data?.html ?? '', doc.site.id ?? null, doc.record);
  const html = useMemo(
    () => (data ? previewDocument({ html: data.html, css: data.css, siteCss: doc.site.css, fontsHref: doc.site.fontsHref, fontUrls: doc.site.fontUrls, components: doc.components, live: live.drawn }) : ''),
    [data, doc, live.drawn],
  );
  return <HtmlPreview title={`Version ${version}`} html={html} loading={loading} error={error?.message} height={320} />;
}

const HOURS = [['24', '1 day'], ['72', '3 days'], ['168', '7 days'], ['720', '30 days']] as const;
const LINK = y.object({ version: y.number(), hours: y.number() });

/** Links that show the draft or a kept version until they run out; anyone with the link can open it. */
export function PreviewLinksDialog({ kind, id, name, onClose }: Doc & Readonly<{ name: string; onClose: () => void }>) {
  const { org } = useSite();
  const act = useAct();
  const links = useApi<{ items: PreviewLink[] }>(siteApi(org, `${documentPath(kind, id)}/previews`));
  const doc = useApi<DesignDocument>(siteApi(org, documentPath(kind, id)));
  const [made, setMade] = useState<string | null>(null);
  const versions = (doc.data?.versions ?? []).map((v) => ({ value: String(v.version), label: `Version ${v.version}` }));
  const form = useSchemaForm(LINK, {
    defaultValues: { version: '', hours: '168' },
    onSubmit: async (values) => {
      const link = await post<PreviewLink>(org, `${documentPath(kind, id)}/previews`, values);
      setMade(link.url!); // A new link always comes with its address.
      links.reload();
    },
  });
  return (
    <FormDialog title={`Share ${name}`} description="Anyone with the link can look at it, without signing in, until the link ends. Search engines never see it." submitLabel="Create link" busyLabel="Creating…" onClose={onClose} form={form}>
      <FormSelect name="version" label="What to show" options={versions} none="The draft, as it is now" />
      <FormSelect name="hours" label="Works for" options={choices(HOURS)} />
      {made && <CopyField label="Preview link" value={made} help="Copy it now: it is not shown again." />}
      <Typography variant="subtitle2" component="h3">Links that still work</Typography>
      <Loaded state={links}>
        {({ items }) => items.length === 0 ? <Typography variant="body2" color="text.secondary">None yet.</Typography> : (
          <List dense disablePadding aria-label="Preview links">
            {items.map((l) => (
              <ListItem key={l.id} disableGutters secondaryAction={(
                <Button color="error" aria-label={`Stop the link made on ${day(l.createdAt)}`}
                  onClick={() => void act(() => post(org, `previews/${encodeURIComponent(l.id)}/revoke`), { done: 'The link no longer works' }).then(links.reload)}>Stop</Button>
              )}>
                <ListItemText primary={l.version === null ? 'Draft' : `Version ${l.version}`} secondary={`Until ${day(l.expiresAt)}, made by ${l.createdBy}`} />
              </ListItem>
            ))}
          </List>
        )}
      </Loaded>
    </FormDialog>
  );
}
