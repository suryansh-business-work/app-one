/**
 * The block editor of an email template: headings, texts, buttons, pictures, lines, spaces and columns, dragged or moved
 * with the arrows. It only changes the design; the server writes the HTML, which the preview next to it shows.
 */
import { Card, ColorField } from '@dashapp/platform-ui';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import ContentCopy from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Empty } from './common.tsx';
import { columnsOf, KINDS, moved, newBlock, type Align, type Block, type Design, type Kind } from './design.ts';

const ALL = Object.keys(KINDS) as Kind[];
const INSIDE = ALL.filter((k) => k !== 'columns');
const FORMAT = 'An empty line starts a paragraph, "- " a list. **bold**, [words](https://…). {{variables}} work everywhere.';

function Text({ label, value, onChange, multiline, help }: Readonly<{ label: string; value: string; onChange: (v: string) => void; multiline?: boolean; help?: string }>) {
  return <TextField size="small" fullWidth label={label} value={value} onChange={(e) => onChange(e.target.value)} multiline={multiline} minRows={multiline ? 3 : undefined} helperText={help} />;
}

function Pixels({ label, value, onChange, help }: Readonly<{ label: string; value: number | null; onChange: (v: number | null) => void; help: string }>) {
  return <TextField size="small" fullWidth type="number" label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} helperText={help} />;
}

function Side({ value, onChange }: Readonly<{ value: Align; onChange: (v: Align) => void }>) {
  return (
    <TextField size="small" select label="Side" value={value} onChange={(e) => onChange(e.target.value as Align)} sx={{ minWidth: 110 }}>
      <MenuItem value="left">Left</MenuItem>
      <MenuItem value="center">Middle</MenuItem>
      <MenuItem value="right">Right</MenuItem>
    </TextField>
  );
}

function Fields({ block: b, name, onChange }: Readonly<{ block: Block; name: string; onChange: (b: Block) => void }>) {
  switch (b.type) {
    case 'heading':
    case 'text':
      return (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Text label="Text" value={b.text} multiline={b.type === 'text'} help={b.type === 'text' ? FORMAT : undefined} onChange={(text) => onChange({ ...b, text })} />
          <Side value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </Stack>
      );
    case 'button':
      return (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Text label="Text on it" value={b.label} onChange={(label) => onChange({ ...b, label })} />
          <Text label="Link" value={b.url} onChange={(url) => onChange({ ...b, url })} />
          <Side value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </Stack>
      );
    case 'image':
      return (
        <Stack spacing={1}>
          <Text label="Picture address" value={b.url} help="A public https address." onChange={(url) => onChange({ ...b, url })} />
          <Text label="What it shows" value={b.alt} help="Read aloud, and shown when pictures are blocked." onChange={(alt) => onChange({ ...b, alt })} />
          <Text label="Link" value={b.link} help="Where a click goes; empty for nowhere." onChange={(link) => onChange({ ...b, link })} />
          <Stack direction="row" spacing={1}>
            <Pixels label="Width" value={b.width} help="20 to 600 pixels; empty for the whole width." onChange={(width) => onChange({ ...b, width })} />
            <Side value={b.align} onChange={(align) => onChange({ ...b, align })} />
          </Stack>
        </Stack>
      );
    case 'divider':
      return null;
    case 'spacer':
      return <Pixels label="Height" value={b.height} help="4 to 120 pixels." onChange={(height) => onChange({ ...b, height })} />;
    case 'columns':
      return (
        <Stack spacing={1}>
          <TextField size="small" select label="How many" value={b.columns.length} onChange={(e) => onChange({ ...b, columns: columnsOf(b.columns, Number(e.target.value)) })} sx={{ maxWidth: 140 }}>
            <MenuItem value={2}>2 columns</MenuItem>
            <MenuItem value={3}>3 columns</MenuItem>
          </TextField>
          {b.columns.map((c, i) => (
            <Box key={i} sx={{ pl: 1, borderLeft: 2, borderColor: 'divider' }}>
              <Typography variant="caption" color="text.secondary">Column {i + 1}</Typography>
              <Blocks where={`${name}, column ${i + 1}, `} kinds={INSIDE} blocks={c.blocks} onChange={(blocks) => onChange({ ...b, columns: b.columns.map((x, n) => (n === i ? { blocks } : x)) })} />
            </Box>
          ))}
        </Stack>
      );
  }
}

/** A list of blocks; `where` says which column it is, for people who hear the page. */
function Blocks({ where, kinds, blocks, onChange }: Readonly<{ where: string; kinds: Kind[]; blocks: Block[]; onChange: (b: Block[]) => void }>) {
  const [dragging, setDragging] = useState<number | null>(null);
  return (
    <Stack spacing={1}>
      {blocks.length === 0 && <Empty>Nothing here yet.</Empty>}
      {blocks.map((b, i) => {
        const name = `${where}block ${i + 1}`;
        return (
          <Paper
            key={i} variant="outlined" role="group" aria-label={name} sx={{ p: 1, opacity: dragging === i ? 0.5 : 1 }}
            onDragOver={(e) => { if (dragging !== null) e.preventDefault(); }}
            onDrop={() => { if (dragging !== null) onChange(moved(blocks, dragging, i)); setDragging(null); }}
          >
            <Stack direction="row" sx={{ alignItems: 'center', mb: b.type === 'divider' ? 0 : 1 }}>
              <Box
                component="span" aria-hidden draggable data-testid={`drag ${name}`} sx={{ cursor: 'grab', px: 0.5, color: 'text.secondary' }}
                onDragStart={(e) => { e.stopPropagation(); setDragging(i); }} onDragEnd={() => setDragging(null)}
              >
                ⠿
              </Box>
              <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{KINDS[b.type]}</Typography>
              <IconButton size="small" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => onChange(moved(blocks, i, i - 1))}><ArrowUpward fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Move ${name} down`} disabled={i === blocks.length - 1} onClick={() => onChange(moved(blocks, i, i + 1))}><ArrowDownward fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Copy ${name}`} onClick={() => onChange([...blocks.slice(0, i + 1), b, ...blocks.slice(i + 1)])}><ContentCopy fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Remove ${name}`} onClick={() => onChange(blocks.filter((_, n) => n !== i))}><DeleteOutline fontSize="small" /></IconButton>
            </Stack>
            <Fields block={b} name={name} onChange={(next) => onChange(blocks.map((x, n) => (n === i ? next : x)))} />
          </Paper>
        );
      })}
      <Stack direction="row" role="group" aria-label={`Add to ${where || 'the email'}`} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
        {kinds.map((k) => <Button key={k} size="small" variant="outlined" color="inherit" onClick={() => onChange([...blocks, newBlock(k)])}>+ {KINDS[k]}</Button>)}
      </Stack>
    </Stack>
  );
}

export function EmailDesigner({ design, onChange, onHtml }: Readonly<{ design: Design; onChange: (d: Design) => void; onHtml: () => void }>) {
  const [behind, setBehind] = useState(design.background !== '');
  const paint = (on: boolean) => {
    setBehind(on);
    onChange({ ...design, background: on ? '#f4f5f7' : '' });
  };
  return (
    <Card title="Blocks" action={<Button size="small" onClick={onHtml}>Go on in HTML</Button>}>
      <Stack spacing={1.5}>
        <ColorField label="Buttons and links" value={design.color} onChange={(color) => onChange({ ...design, color })} />
        <FormControlLabel
          label="Colour behind the email"
          control={<Switch checked={behind} onChange={(e) => paint(e.target.checked)} />}
        />
        {behind && <ColorField label="Behind the email" value={design.background} onChange={(background) => onChange({ ...design, background })} />}
        <Blocks where="" kinds={ALL} blocks={design.blocks} onChange={(blocks) => onChange({ ...design, blocks })} />
      </Stack>
    </Card>
  );
}
