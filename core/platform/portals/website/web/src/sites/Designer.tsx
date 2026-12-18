/**
 * The design screen of a page or component: blocks to build it with (sections and columns hold others, live blocks fill
 * themselves), its own CSS (and script, for owners and admins), a preview drawn with the site's design system at three
 * widths, and save, publish and earlier versions.
 */
import { ApiError, errorMessage, StatusChip, useApi, useConfirm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { documentPath, post, put, siteApi, txt, type DesignDocument, type DesignKind, type Draft, type Rec } from '../api.ts';
import { Choice, Loaded, useSite } from '../common.tsx';
import { BlockFields } from './BlockFields.tsx';
import { BLOCK_TYPES, canMove, copyOf, duplicate, insert, ITEM_BLOCKS, LIST_BLOCKS, moveBlock, newBlock, parseBlocks, previewDocument, rowsOf, toHtml, update, type Block, type BlockType } from './blocks.ts';
import { BlockTree } from './BlockTree.tsx';
import { CodeField } from './CodeField.tsx';
import { colourTokens } from './Colour.tsx';
import { PreviewLinksDialog, VersionsDialog } from './History.tsx';
import { useLive } from './live.ts';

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

/** What can be added: a collection's own pages also take the parts that show its items. */
function blockTypes(page: Rec): typeof BLOCK_TYPES {
  switch (txt(page, 'kind')) {
    case 'collection-list': return [...LIST_BLOCKS, ...BLOCK_TYPES];
    case 'collection-detail': return [...ITEM_BLOCKS, ...BLOCK_TYPES];
    default: return BLOCK_TYPES;
  }
}

const DEVICES = [['desktop', 'Wide', '100%'], ['tablet', 'Tablet', 768], ['phone', 'Phone', 390]] as const;

function Editor({ kind, id, doc, onClose, onReload }: Readonly<{ kind: DesignKind; id: string; doc: DesignDocument; onClose: () => void; onReload: () => void }>) {
  const { org } = useSite();
  const [blocks, setBlocks] = useState<Block[]>(() => parseBlocks(doc.draft.blocks, doc.draft.html));
  const [css, setCss] = useState(doc.draft.css);
  const [js, setJs] = useState(doc.draft.js);
  const [base, setBase] = useState(doc.updatedAt);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'blocks' | 'css' | 'js'>('blocks');
  const types = blockTypes(doc.record);
  const [adding, setAdding] = useState<BlockType>(types[0]![0]);
  const [device, setDevice] = useState<(typeof DEVICES)[number][0]>('desktop');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [dialog, setDialog] = useState<'versions' | 'share' | null>(null);
  const confirm = useConfirm();
  const html = useMemo(() => toHtml(blocks), [blocks]);
  const live = useLive(html, doc.site.id ?? null, doc.record);
  const preview = useMemo(
    () => previewDocument({ html, css, siteCss: doc.site.css, fontsHref: doc.site.fontsHref, fontUrls: doc.site.fontUrls, components: doc.components, live: live.drawn }),
    [html, css, doc, live.drawn],
  );
  const tokens = useMemo(() => colourTokens(doc.site.css), [doc]);
  const current = rowsOf(blocks).find((r) => r.block.id === selected)?.block;
  const status = txt(doc.record, 'status');
  const name = txt(doc.record, kind === 'pages' ? 'title' : 'name');

  const change = (next: Block[]) => { setBlocks(next); setDirty(true); };
  const add = (b: Block, next: Block[]) => { change(next); setSelected(b.id); };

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

  const leave = async () => {
    if (!dirty || await confirm({ title: 'Leave without saving?', message: 'Your changes since the last save are lost.', confirmLabel: 'Leave', destructive: true })) onClose();
  };
  const unpublish = async () => {
    if (!(await confirm({ title: `Take ${name} off the site?`, message: 'Visitors stop seeing it. The draft stays.', confirmLabel: 'Take it off' }))) return;
    await run('unpublish', async () => { await post(org, `${documentPath(kind, id)}/unpublish`); onReload(); });
  };

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Button color="inherit" onClick={() => void leave()}>← Back</Button>
        <Typography variant="h2" component="h1" sx={{ flexGrow: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{name}</Typography>
        <StatusChip label={status === 'published' ? `Published${doc.published ? ` v${doc.published.version}` : ''}` : status === 'archived' ? 'Archived' : 'Draft'} tone={status === 'published' ? 'good' : 'neutral'} />
        {dirty && <Typography variant="caption" color="text.secondary">Unsaved changes</Typography>}
        <Button onClick={() => setDialog('share')} disabled={!!busy}>Share a preview</Button>
        <Button onClick={() => setDialog('versions')} disabled={!!busy}>Versions ({doc.versions.length})</Button>
        <Button variant="outlined" disabled={!!busy || !dirty} onClick={() => void run('save', async () => { await save(); setNotice({ tone: 'success', text: 'Draft saved.' }); })}>{busy === 'save' ? 'Saving…' : 'Save draft'}</Button>
        <Button variant="contained" disabled={!!busy} onClick={() => void run('publish', async () => {
          if (dirty) await save();
          await post(org, `${documentPath(kind, id)}/publish`);
          setNotice({ tone: 'success', text: 'Published. The site shows this design now.' });
          onReload();
        })}>{busy === 'publish' ? 'Publishing…' : 'Publish'}</Button>
        {status === 'published' && (
          <Button color="inherit" disabled={!!busy} onClick={() => void unpublish()}>Unpublish</Button>
        )}
      </Stack>
      {notice && <Alert severity={notice.tone} action={notice.tone === 'warning' ? <Button color="inherit" size="small" onClick={onReload}>Reload</Button> : undefined}>{notice.text}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '380px minmax(0, 1fr)' }, gap: 1.5, alignItems: 'start' }}>
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Tabs value={tab} onChange={(_, v: typeof tab) => setTab(v)} sx={{ mb: 1 }} aria-label="Parts of the design">
            <Tab value="blocks" label="Blocks" />
            <Tab value="css" label="CSS" />
            <Tab value="js" label="Script" />
          </Tabs>
          {tab === 'blocks' && (
            <Stack spacing={1}>
              <Stack direction="row" spacing={1}>
                <Choice label="New block" value={adding} onChange={(v) => setAdding(v as BlockType)} options={types} />
                <Button variant="outlined" onClick={() => { const b = newBlock(adding); add(b, insert(blocks, b, selected)); }}>Add</Button>
              </Stack>
              <BlockTree blocks={blocks} selected={selected} onSelect={setSelected} onChange={change} />
              {current && (
                <BlockFields block={current} components={doc.components} tokens={tokens} canMove={(way) => canMove(blocks, current.id, way)} onMove={(way) => change(moveBlock(blocks, current.id, way))}
                  onCopy={() => { const copy = copyOf(current); add(copy, duplicate(blocks, current.id, copy)); }} onChange={(values) => change(update(blocks, current.id, (b) => ({ ...b, ...values })))} />
              )}
            </Stack>
          )}
          {tab === 'css' && <CodeField label="CSS of this design" value={css} onChange={(v) => { setCss(v); setDirty(true); }} code="css" height={420} help="Added after the site's design system" />}
          {tab === 'js' && (doc.canEditCode
            ? <CodeField label="Script" value={js} onChange={(v) => { setJs(v); setDirty(true); }} code="script" height={420} help="Runs on the live page only, never in this preview" />
            : <Alert severity="info">Only the organization's owners and admins can change a design's script.{js ? ' This design has a script.' : ''}</Alert>)}
        </Paper>
        <Paper variant="outlined" sx={{ overflow: 'hidden', minHeight: 480 }}>
          <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, p: 1, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>{live.problem ? `The live parts could not be drawn: ${live.problem}` : 'How it looks now'}</Typography>
            <ToggleButtonGroup exclusive size="small" value={device} onChange={(_, v: typeof device | null) => v && setDevice(v)} aria-label="Width of the preview">
              {DEVICES.map(([value, label]) => <ToggleButton key={value} value={value}>{label}</ToggleButton>)}
            </ToggleButtonGroup>
          </Stack>
          <Box sx={{ overflowX: 'auto', bgcolor: 'action.hover' }}>
            <iframe title="Preview" sandbox="" srcDoc={preview} style={{ display: 'block', margin: '0 auto', width: DEVICES.find(([value]) => value === device)![2], height: 640, border: 0, background: '#fff' }} />
          </Box>
        </Paper>
      </Box>
      {dialog === 'share' && <PreviewLinksDialog kind={kind} id={id} name={name} onClose={() => setDialog(null)} />}
      {dialog === 'versions' && (
        <VersionsDialog kind={kind} id={id} onClose={() => setDialog(null)} onRestored={(r) => {
          setBlocks(parseBlocks(r.draft.blocks, r.draft.html));
          setCss(r.draft.css);
          setJs(r.draft.js);
          setBase(r.updatedAt);
          setDirty(false);
          setDialog(null);
          setNotice({ tone: 'success', text: r.published ? `Version ${r.version} is live again.` : `Version ${r.version} is back in the draft. Publish to make it live.` });
          if (r.published) onReload();
        }} />
      )}
    </Stack>
  );
}
