/** What can be set on the chosen block: its words and links, a live block's options, and how it looks. */
import { usePortal } from '@dashapp/platform-ui';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { PlacedComponent } from '../api.ts';
import { Choice, Field, Row, Toggle } from '../common.tsx';
import { ImageField } from '../images/Images.tsx';
import { BLOCK_NAMES, isLive, kids, withColumns, type Block, type BlockStyle, type Way } from './blocks.ts';
import { CodeField } from './CodeField.tsx';
import { Colour } from './Colour.tsx';
import { shownFields, type LiveKind, type OptionField, type Options } from './live.ts';

type Change = (values: Partial<Block>) => void;
/** The list a category is picked from, by what the block shows. */
const LISTS: Record<string, readonly [string, string]> = {
  blog: ['posts', 'category'], products: ['products', 'category'], solutions: ['solutions', 'category'], topic: ['videos', 'topic'],
};

/** A whole number, or undefined while the box is empty. */
const whole = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Math.max(0, Math.round(Number(v))));

function LiveOptions({ kind, options, onChange }: Readonly<{ kind: LiveKind; options: Options; onChange: (options: Options) => void }>) {
  const { definition } = usePortal();
  const set = (key: string, value: string | number | boolean | undefined) => {
    const next = { ...options };
    if (value === undefined || value === '') delete next[key];
    else next[key] = value;
    // A category belongs to one list: another source starts without one.
    if (key === 'source') delete next.category;
    onChange(next);
  };
  const input = (f: OptionField) => {
    const value = options[f.key] ?? f.normal;
    switch (f.type) {
      case 'switch': return <Toggle key={f.key} label={f.label} checked={value === true} onChange={(v) => set(f.key, v)} />;
      case 'number': return <Field key={f.key} label={f.label} type="number" value={String(value)} onChange={(v) => set(f.key, Math.min(f.max!, Math.max(1, whole(v) ?? 1)))} help={`1 to ${f.max}`} />;
      case 'choice': return <Choice key={f.key} label={f.label} value={String(value)} onChange={(v) => set(f.key, v)} options={f.options!} help={f.help} />;
      case 'picture': return <ImageField key={f.key} label={f.label} value={String(value ?? '')} onChange={(v) => set(f.key, v)} help={f.help} />;
      case 'category': {
        const [module, key] = LISTS[f.key === 'topic' ? 'topic' : String(options.source ?? 'blog')]!;
        const list = definition.modules.find((m) => m.id === module)!.fields.find((x) => x.key === key)!.options;
        if (!list) return <Field key={f.key} label={f.label} value={String(value ?? '')} onChange={(v) => set(f.key, v)} help="As written on the items" />;
        return <Choice key={f.key} label={f.label} value={String(value ?? '')} onChange={(v) => set(f.key, v)} options={list.map((o) => [o.value, o.label] as const)} allowEmpty="All" />;
      }
      default: return <Field key={f.key} label={f.label} value={String(value ?? '')} onChange={(v) => set(f.key, v)} help={f.help} />;
    }
  };
  const fields = shownFields(kind, options);
  if (!fields.length) return <Typography variant="body2" color="text.secondary">It fills itself; there is nothing to set.</Typography>;
  return <>{fields.map(input)}</>;
}

const WIDTHS = [['narrow', 'Narrow, for reading'], ['full', 'The whole width']] as const;
const RATIOS = [['left', 'The first one is wider'], ['right', 'The last one is wider']] as const;
const ALIGNS = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']] as const;
const HIDES = [['phone', 'Not on phones'], ['desktop', 'Only on phones']] as const;

function Look({ block, tokens, onChange }: Readonly<{ block: Block; tokens: ReadonlyArray<readonly [string, string]>; onChange: Change }>) {
  const s = block.style ?? {};
  const set = (values: BlockStyle) => {
    const next = Object.fromEntries(Object.entries({ ...s, ...values }).filter(([, v]) => v !== undefined && v !== '')) as BlockStyle;
    onChange({ style: Object.keys(next).length ? next : undefined });
  };
  const size = (label: string, key: 'padding' | 'width' | 'radius') => (
    <Field label={label} type="number" value={s[key] === undefined ? '' : String(s[key])} onChange={(v) => set({ [key]: whole(v) })} />
  );
  return (
    <Accordion disableGutters variant="outlined" defaultExpanded={!!block.style}>
      <AccordionSummary expandIcon={<span aria-hidden>▾</span>}><Typography variant="subtitle2" component="span">Look</Typography></AccordionSummary>
      <AccordionDetails>
        <Stack spacing={1.25}>
          <Colour label="Text colour" value={s.color} tokens={tokens} onChange={(color) => set({ color })} />
          <Colour label="Background" value={s.background} tokens={tokens} onChange={(background) => set({ background })} />
          <Row>
            <Choice label="Text side" value={s.align ?? ''} onChange={(v) => set({ align: (v || undefined) as BlockStyle['align'] })} options={ALIGNS} allowEmpty="As the site" />
            <Choice label="Where it shows" value={s.hide ?? ''} onChange={(v) => set({ hide: (v || undefined) as BlockStyle['hide'] })} options={HIDES} allowEmpty="Everywhere" />
          </Row>
          <Row>
            {size('Space inside (px)', 'padding')}
            {size('Round corners (px)', 'radius')}
          </Row>
          {size('Widest (px)', 'width')}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}

export function BlockFields({ block: b, components, tokens, canMove, onMove, onCopy, onChange }: Readonly<{
  block: Block; components: PlacedComponent[]; tokens: ReadonlyArray<readonly [string, string]>; canMove: (way: Way) => boolean; onMove: (way: Way) => void; onCopy: () => void; onChange: Change;
}>) {
  const text = (label: string, key: 'text' | 'src' | 'alt' | 'href' | 'cite' | 'className', extra: { multiline?: boolean; help?: string } = {}) => (
    <Field label={label} value={(b[key] as string | undefined) ?? ''} onChange={(v) => onChange({ [key]: v })} {...extra} />
  );
  const plain = b.type !== 'html' && b.type !== 'component';
  return (
    <Stack spacing={1.25} sx={{ pt: 1, borderTop: 1, borderColor: 'divider' }}>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }}>
        <Typography variant="subtitle2" component="h2" sx={{ flexGrow: 1 }}>{BLOCK_NAMES[b.type]}</Typography>
        {canMove('in') && <Button size="small" onClick={() => onMove('in')}>Into the box above</Button>}
        {canMove('out') && <Button size="small" onClick={() => onMove('out')}>Out of the box</Button>}
        <Button size="small" onClick={onCopy}>Duplicate</Button>
      </Stack>
      {b.type === 'heading' && <>{text('Text', 'text')}<Choice label="Level" value={String(b.level ?? 2)} onChange={(v) => onChange({ level: Number(v) as 1 | 2 | 3 })} options={[['1', 'Title (H1)'], ['2', 'Section (H2)'], ['3', 'Sub-section (H3)']]} /></>}
      {b.type === 'text' && text('Text', 'text', { multiline: true })}
      {b.type === 'list' && text('Items', 'text', { multiline: true, help: 'One item per line' })}
      {b.type === 'quote' && <>{text('Quote', 'text', { multiline: true })}{text('Who said it', 'cite')}</>}
      {b.type === 'image' && <><ImageField label="Image address" value={b.src ?? ''} onChange={(src) => onChange({ src })} onPick={(i) => onChange({ src: i.url, alt: b.alt || i.name })} help="https:// or a site path like /images/team.jpg" />{text('Description for screen readers', 'alt')}</>}
      {b.type === 'button' && <>{text('Label', 'text')}{text('Link', 'href', { help: '/contact, https://…, mailto: or tel:' })}</>}
      {b.type === 'spacer' && <Field label="Height (px)" type="number" value={String(b.size ?? 32)} onChange={(v) => onChange({ size: Number(v) || 0 })} />}
      {b.type === 'html' && <CodeField label="HTML" value={b.html ?? ''} onChange={(v) => onChange({ html: v })} code="html" height={200} />}
      {b.type === 'component' && (
        components.length
          ? <Choice label="Component" value={b.key ?? ''} onChange={(v) => onChange({ key: v })} options={components.map((c) => [c.key, c.name] as const)} allowEmpty="Choose a component" />
          : <Alert severity="info">Publish a section component of this site to place it here.</Alert>
      )}
      {b.type === 'section' && <Choice label="Width of the content" value={b.wide ?? ''} onChange={(v) => onChange({ wide: (v || undefined) as Block['wide'] })} options={WIDTHS} allowEmpty="Normal" />}
      {b.type === 'columns' && (
        <>
          <Choice label="Columns" value={String(kids(b).length)} onChange={(v) => onChange(withColumns(b, Number(v)))} options={[['2', '2'], ['3', '3'], ['4', '4']]} help="On a phone they stand below each other" />
          <Choice label="Widths" value={b.ratio ?? ''} onChange={(v) => onChange({ ratio: (v || undefined) as Block['ratio'] })} options={RATIOS} allowEmpty="All the same" help="For two columns" />
          <Toggle label="Content in the middle of the height" checked={!!b.middle} onChange={(middle) => onChange({ middle: middle || undefined })} />
        </>
      )}
      {isLive(b.type) && <LiveOptions kind={b.type} options={b.options ?? {}} onChange={(options) => onChange({ options })} />}
      {plain && <Look key={b.id} block={b} tokens={tokens} onChange={onChange} />}
      {plain && text('CSS class', 'className')}
    </Stack>
  );
}
