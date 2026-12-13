/**
 * The design screen of a page or component: blocks to build it with, its own CSS (and script, for owners and admins),
 * a live preview drawn with the site's design system, and save, publish and earlier versions.
 */
import { ApiError, errorMessage, FormDialog, StatusChip, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { documentPath, post, put, siteApi, txt, type DesignDocument, type DesignKind, type Draft, type PlacedComponent } from '../api.ts';
import { Choice, day, Field, Loaded, useSite } from '../common.tsx';
import { BLOCK_TYPES, move, newBlock, parseBlocks, previewDocument, toHtml, type Block, type BlockType } from './blocks.ts';

type Props = Readonly<{ kind: DesignKind; id: string; onClose: () => void }>;

export function Designer({ kind, id, onClose }: Props) {
  const { org } = useSite();
  const state = useApi<DesignDocument>(siteApi(org, documentPath(kind, id)));
  return (
    <Loaded state={state}>
      {(doc) => <Editor key={`${doc.updatedAt ?? ''}:${doc.record.version}`} kind={kind} id={id} doc={doc} onClose={onClose} onReload={state.reload} />}
    </Loaded>
  );
}

const BLOCK_NAMES = Object.fromEntries(BLOCK_TYPES) as Record<BlockType, string>;

function blockSummary(b: Block): string {
  switch (b.type) {
    case 'image': return b.alt || b.src || 'No image yet';
    case 'button': return b.text ?? '';
    case 'html': return (b.html ?? '').slice(0, 40);
    case 'component': return b.key || 'Choose a component';
    case 'spacer': return `${b.size ?? 32}px`;
    case 'divider': return '';
    default: return (b.text ?? '').split('\n')[0]!.slice(0, 40);
  }
}

function Editor({ kind, id, doc, onClose, onReload }: Readonly<{ kind: DesignKind; id: string; doc: DesignDocument; onClose: () => void; onReload: () => void }>) {
  const { org } = useSite();
  const [blocks, setBlocks] = useState<Block[]>(() => parseBlocks(doc.draft.blocks, doc.draft.html));
  const [css, setCss] = useState(doc.draft.css);
  const [js, setJs] = useState(doc.draft.js);
  const [base, setBase] = useState(doc.updatedAt);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'blocks' | 'css' | 'js'>('blocks');
  const [adding, setAdding] = useState<BlockType>('heading');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const html = useMemo(() => toHtml(blocks), [blocks]);
  const preview = useMemo(() => previewDocument({ html, css, siteCss: doc.site.css, fontsHref: doc.site.fontsHref, fontUrls: doc.site.fontUrls, components: doc.components }), [html, css, doc]);
  const current = blocks.find((b) => b.id === selected) ?? null;
  const status = txt(doc.record, 'status');
  const name = txt(doc.record, kind === 'pages' ? 'title' : 'name');

  const change = (next: Block[]) => { setBlocks(next); setDirty(true); };
  const patch = (b: Block, values: Partial<Block>) => change(blocks.map((x) => (x.id === b.id ? { ...x, ...values } : x)));

  const draft = (): Partial<Draft> & { baseUpdatedAt: string | null } => ({
    blocks: JSON.stringify(blocks), html, css, ...(doc.canEditCode ? { js } : {}), baseUpdatedAt: base,
  });

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setNotice(null);
    try {
      await work();
    } catch (error) {
      setNotice({ tone: error instanceof ApiError && error.status === 409 ? 'warning' : 'error', text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    const answer = await put<{ updatedAt: string }>(org, `${documentPath(kind, id)}/draft`, draft());
    setBase(answer.updatedAt);
    setDirty(false);
  };

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Button color="inherit" onClick={onClose}>← Back</Button>
        <Typography variant="h2" sx={{ flexGrow: 1 }}>{name}</Typography>
        <StatusChip label={status === 'published' ? `Published${doc.published ? ` v${doc.published.version}` : ''}` : status === 'archived' ? 'Archived' : 'Draft'} tone={status === 'published' ? 'good' : 'neutral'} />
        {dirty && <Typography variant="caption" color="text.secondary">Unsaved changes</Typography>}
        <Button onClick={() => setVersionsOpen(true)} disabled={!!busy}>Versions ({doc.versions.length})</Button>
        <Button variant="outlined" disabled={!!busy || !dirty} onClick={() => void run('save', async () => { await save(); setNotice({ tone: 'success', text: 'Draft saved.' }); })}>{busy === 'save' ? 'Saving…' : 'Save draft'}</Button>
        <Button variant="contained" disabled={!!busy} onClick={() => void run('publish', async () => {
          if (dirty) await save();
          await post(org, `${documentPath(kind, id)}/publish`);
          setNotice({ tone: 'success', text: 'Published. The site shows this design now.' });
          onReload();
        })}>{busy === 'publish' ? 'Publishing…' : 'Publish'}</Button>
        {status === 'published' && (
          <Button color="inherit" disabled={!!busy} onClick={() => void run('unpublish', async () => { await post(org, `${documentPath(kind, id)}/unpublish`); onReload(); })}>Unpublish</Button>
        )}
      </Stack>
      {notice && <Alert severity={notice.tone} action={notice.tone === 'warning' ? <Button color="inherit" size="small" onClick={onReload}>Reload</Button> : undefined}>{notice.text}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '380px 1fr' }, gap: 1.5, alignItems: 'start' }}>
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Tabs value={tab} onChange={(_, v: typeof tab) => setTab(v)} sx={{ mb: 1 }}>
            <Tab value="blocks" label="Blocks" />
            <Tab value="css" label="CSS" />
            <Tab value="js" label="Script" />
          </Tabs>
          {tab === 'blocks' && (
            <Stack spacing={1}>
              <Stack direction="row" spacing={1}>
                <Choice label="New block" value={adding} onChange={(v) => setAdding(v as BlockType)} options={BLOCK_TYPES} />
                <Button variant="outlined" onClick={() => { const b = newBlock(adding); change([...blocks, b]); setSelected(b.id); }}>Add</Button>
              </Stack>
              {blocks.length === 0 ? <Typography variant="body2" color="text.secondary">Nothing here yet. Add a block to start.</Typography> : (
                <List dense disablePadding aria-label="Blocks">
                  {blocks.map((b, i) => (
                    <Stack key={b.id} direction="row" sx={{ alignItems: 'center' }}>
                      <ListItemButton selected={b.id === selected} onClick={() => setSelected(b.id)} sx={{ borderRadius: 1 }}>
                        <ListItemText primary={BLOCK_NAMES[b.type]} secondary={blockSummary(b)} />
                      </ListItemButton>
                      <IconButton size="small" aria-label={`Move block ${i + 1} up`} disabled={i === 0} onClick={() => change(move(blocks, i, -1))}>↑</IconButton>
                      <IconButton size="small" aria-label={`Move block ${i + 1} down`} disabled={i === blocks.length - 1} onClick={() => change(move(blocks, i, 1))}>↓</IconButton>
                      <IconButton size="small" aria-label={`Remove block ${i + 1}`} onClick={() => { change(blocks.filter((x) => x.id !== b.id)); if (selected === b.id) setSelected(null); }}>×</IconButton>
                    </Stack>
                  ))}
                </List>
              )}
              {current && <BlockFields block={current} components={doc.components} onChange={(v) => patch(current, v)} />}
            </Stack>
          )}
          {tab === 'css' && <Field label="CSS of this design" value={css} onChange={(v) => { setCss(v); setDirty(true); }} multiline rows={14} mono help="Added after the site's design system" />}
          {tab === 'js' && (doc.canEditCode
            ? <Field label="Script" value={js} onChange={(v) => { setJs(v); setDirty(true); }} multiline rows={14} mono help="Runs on the live page only, never in this preview" />
            : <Alert severity="info">Only the organization's owners and admins can change a design's script.{js ? ' This design has a script.' : ''}</Alert>)}
        </Paper>
        <Paper variant="outlined" sx={{ overflow: 'hidden', minHeight: 480 }}>
          <iframe title="Preview" sandbox="" srcDoc={preview} style={{ width: '100%', height: 640, border: 0, background: '#fff' }} />
        </Paper>
      </Box>
      {versionsOpen && (
        <VersionsDialog doc={doc} onClose={() => setVersionsOpen(false)} onRestore={async (n) => {
          const answer = await post<{ draft: Draft; updatedAt: string }>(org, `${documentPath(kind, id)}/versions/${n}/restore`);
          setBlocks(parseBlocks(answer.draft.blocks, answer.draft.html));
          setCss(answer.draft.css);
          setJs(answer.draft.js);
          setBase(answer.updatedAt);
          setDirty(false);
          setVersionsOpen(false);
          setNotice({ tone: 'success', text: `Version ${n} is back in the draft. Publish to make it live.` });
        }} />
      )}
    </Stack>
  );
}

function BlockFields({ block: b, components, onChange }: Readonly<{ block: Block; components: PlacedComponent[]; onChange: (v: Partial<Block>) => void }>) {
  const text = (label: string, key: 'text' | 'src' | 'alt' | 'href' | 'cite' | 'className', extra: { multiline?: boolean; help?: string } = {}) => (
    <Field label={label} value={(b[key] as string | undefined) ?? ''} onChange={(v) => onChange({ [key]: v })} {...extra} />
  );
  return (
    <Stack spacing={1.25} sx={{ pt: 1, borderTop: 1, borderColor: 'divider' }}>
      <Typography variant="subtitle2">{BLOCK_NAMES[b.type]}</Typography>
      {b.type === 'heading' && <>{text('Text', 'text')}<Choice label="Level" value={String(b.level ?? 2)} onChange={(v) => onChange({ level: Number(v) as 1 | 2 | 3 })} options={[['1', 'Title (H1)'], ['2', 'Section (H2)'], ['3', 'Sub-section (H3)']]} /></>}
      {b.type === 'text' && text('Text', 'text', { multiline: true })}
      {b.type === 'list' && text('Items', 'text', { multiline: true, help: 'One item per line' })}
      {b.type === 'quote' && <>{text('Quote', 'text', { multiline: true })}{text('Who said it', 'cite')}</>}
      {b.type === 'image' && <>{text('Image address', 'src', { help: 'https:// or a site path like /images/team.jpg' })}{text('Description for screen readers', 'alt')}</>}
      {b.type === 'button' && <>{text('Label', 'text')}{text('Link', 'href', { help: '/contact, https://…, mailto: or tel:' })}</>}
      {b.type === 'spacer' && <Field label="Height (px)" type="number" value={String(b.size ?? 32)} onChange={(v) => onChange({ size: Number(v) || 0 })} />}
      {b.type === 'html' && <Field label="HTML" value={b.html ?? ''} onChange={(v) => onChange({ html: v })} multiline rows={6} mono />}
      {b.type === 'component' && (
        components.length
          ? <Choice label="Component" value={b.key ?? ''} onChange={(v) => onChange({ key: v })} options={components.map((c) => [c.key, c.name] as const)} allowEmpty="Choose a component" />
          : <Alert severity="info">Publish a section component of this site to place it here.</Alert>
      )}
      {b.type !== 'html' && b.type !== 'component' && text('CSS class', 'className')}
    </Stack>
  );
}

function VersionsDialog({ doc, onClose, onRestore }: Readonly<{ doc: DesignDocument; onClose: () => void; onRestore: (n: number) => Promise<void> }>) {
  const [chosen, setChosen] = useState<number | null>(doc.versions[0]?.version ?? null);
  return (
    <FormDialog title="Published versions" description="Bring an earlier version back into the draft." submitLabel="Restore" onClose={onClose} disabled={chosen === null}
      onSubmit={() => onRestore(chosen as number /* Restore stays disabled until a version is chosen */)}>
      {doc.versions.length === 0 ? <Typography color="text.secondary">Nothing has been published yet.</Typography> : (
        <List dense>
          {doc.versions.map((v) => (
            <ListItemButton key={v.version} selected={v.version === chosen} onClick={() => setChosen(v.version)}>
              <ListItemText primary={`Version ${v.version}${doc.published?.version === v.version ? ' (live)' : ''}`} secondary={`${day(v.publishedAt)} by ${v.publishedBy}`} />
            </ListItemButton>
          ))}
        </List>
      )}
    </FormDialog>
  );
}
