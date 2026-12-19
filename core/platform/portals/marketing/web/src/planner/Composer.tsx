/** Writing a post once for several networks: its own words for each, a picture, hashtags, the AI, and when it goes out. */
import { fileUrl, formatDateTime, formatValue, FormDialog, ImageLibrary, listQuery, moduleApi, useApi, usePortal, withQuery, type LibraryImage } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { list, str, type Page } from '../api.ts';
import { localInput, RecordSelect, useRun } from '../common.tsx';
import { compose, editPost, mediaAddress, timesPath, writeCaptions, type Compose, type NetworkRule, type Planner, type PostRow } from './api.ts';
import { FORMATS, formatOf, mediaOf, nextAt, places, staysOut, stillNeeds, WEEKDAYS, withTags } from './rules.ts';

/** What the composer starts with: a post to change, or the first words of a new one. */
export type Start = { post?: PostRow; title?: string; text?: string; brief?: string; at?: string };

const row = { display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' } as const;
const two = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } } as const;

type Form = { title: string; text: string; captions: Record<string, string>; picked: string[]; media: string; more: string; formats: Record<string, string>; comment: string; link: string; campaign: string; labels: string[]; action: string; at: string };

export function formOf({ post, title = '', text = '', at = '' }: Start, options: ReturnType<typeof places>): Form {
  const v = post?.values ?? {};
  const network = str(v.network);
  const place = options.find((o) => o.network === network && o.account === str(v.account)) ?? options.find((o) => o.network === network);
  return {
    title: post ? str(v.title) : title,
    text: text || str(v.text),
    captions: {},
    picked: place ? [place.key] : [],
    media: str(v.mediaUrl),
    more: str(v.mediaUrls),
    formats: network ? { [network]: str(v.format) } : {},
    comment: str(v.firstComment),
    link: str(v.link),
    campaign: str(v.campaign),
    labels: list(v.labels),
    action: post ? '' : 'draft',
    at: localInput(post ? str(v.scheduledAt) : at),
  };
}

export function Composer({ planner, start, onClose, onDone }: Readonly<{ planner: Planner; start: Start; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const { post } = start;
  const options = places(planner);
  const [form, setForm] = useState(() => formOf(start, options));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const put = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const picked = options.filter((o) => form.picked.includes(o.key));
  const rules = planner.rules.filter((r) => picked.some((p) => p.network === r.id));
  const pick = (key: string, on: boolean) => {
    const others = picked.map((p) => p.key).filter((k) => k !== key);
    put({ picked: on ? [...(post ? [] : others), key] : others });
  };
  const text = (name: 'title' | 'text' | 'media' | 'more' | 'comment' | 'link') => ({ value: form[name], onChange: (e: { target: { value: string } }) => put({ [name]: e.target.value }), fullWidth: true });
  const direct = planner.manager || !planner.settings.approvalRequired;

  return (
    <FormDialog
      title={post ? 'Change post' : 'New post'}
      description="Write it once. Each network takes the same text, or its own."
      submitLabel={post ? 'Save post' : 'Create post'}
      maxWidth="lg"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const captions = Object.fromEntries(Object.entries(form.captions).filter(([n, t]) => t.trim() && rules.some((r) => r.id === n)));
        const formats = Object.fromEntries(rules.flatMap((r) => (form.formats[r.id] ? [[r.id, form.formats[r.id]!]] : [])));
        const body: Compose = {
          title: form.title, text: form.text, captions, targets: picked.map(({ network, account }) => ({ network, account })), media_url: form.media.trim(),
          media_urls: mediaOf('', form.more), formats, first_comment: form.comment.trim(),
          link: form.link.trim(), campaign: form.campaign, labels: form.labels, action: form.action, at: form.at ? new Date(form.at).toISOString() : '',
        };
        await (post ? editPost(org.slug, post.id, body) : compose(org.slug, body));
        onDone();
      }}
    >
      <TextField label="Title" {...text('title')} error={Boolean(errors.title)} helperText={errors.title ?? 'For your own list. YouTube shows it as the video title.'} />
      <FormControl component="fieldset" error={Boolean(errors.targets)}>
        <FormLabel component="legend">Where it goes</FormLabel>
        <Box sx={row}>
          {options.map((o) => (
            <FormControlLabel key={o.key} control={<Checkbox checked={picked.includes(o)} onChange={(e) => pick(o.key, e.target.checked)} />} label={o.label} />
          ))}
        </Box>
        {errors.targets && <FormHelperText>{errors.targets}</FormHelperText>}
      </FormControl>
      <Writer
        networks={rules.map((r) => r.id)}
        brief={start.brief ?? ''}
        onWritten={(captions) => put({ captions: { ...form.captions, ...captions }, ...(form.text ? {} : { text: Object.values(captions)[0]! }) })}
      />
      <TextField label="Text" {...text('text')} multiline minRows={4} helperText={`${[...form.text].length} characters`} />
      {planner.settings.hashtagGroups.length > 0 && (
        <Box sx={row} role="group" aria-label="Hashtag groups">
          <Typography variant="body2" color="text.secondary">Add hashtags:</Typography>
          {planner.settings.hashtagGroups.map((g) => <Button key={g.name} onClick={() => put({ text: withTags(form.text, g.tags) })}>{g.name}</Button>)}
        </Box>
      )}
      <Picture address={form.media} field={<TextField label="Image or video address" {...text('media')} helperText="A public address the network can read." />} onPicked={(media) => put({ media })} />
      <Picture
        pick="Add one from the media library"
        address={form.more}
        field={<TextField label="More images and videos" {...text('more')} multiline minRows={2} helperText="One address a line. Several make a carousel where the network takes one." />}
        onPicked={(address) => put({ more: address && [form.more.trimEnd(), address].filter(Boolean).join('\n') })}
      />
      <TextField label="First comment" {...text('comment')} multiline helperText="Written under the post once it is out, for example with a link or hashtags." />
      <Box sx={two}>
        <TextField label="Link" {...text('link')} />
        <RecordSelect module="campaigns" label="Campaign" none="No campaign" value={form.campaign} onChange={(campaign) => put({ campaign })} />
      </Box>
      <Autocomplete<string, true, false, true>
        multiple
        freeSolo
        options={planner.settings.labels}
        value={form.labels}
        onChange={(_, labels) => put({ labels })}
        renderInput={(params) => <TextField {...params} label="Labels" error={Boolean(errors.labels)} helperText={errors.labels ?? 'Pick one, or type a new one and press Enter.'} />}
      />
      {rules.length > 0 && (
        <Box component="section" aria-label="How it looks on each network" sx={two}>
          {rules.map((r) => (
            <Preview
              key={r.id}
              rule={r}
              form={form}
              problem={['text', 'mediaUrl', 'mediaUrls', 'firstComment'].map((k) => errors[`${r.id}.${k}`]).find(Boolean)}
              wrongFormat={errors[`${r.id}.format`]}
              onFormat={(format) => put({ formats: { ...form.formats, [r.id]: format } })}
              onWords={(words) => put({ captions: { ...form.captions, [r.id]: words } })}
            />
          ))}
        </Box>
      )}
      <Box sx={two}>
        <TextField select label="What happens next" value={form.action} onChange={(e) => put({ action: e.target.value })} error={Boolean(errors.action)} helperText={errors.action ?? (direct ? undefined : 'Posts need approval here.')} fullWidth slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          {post && <MenuItem value="">Keep its status</MenuItem>}
          <MenuItem value="draft">Keep it as a draft</MenuItem>
          <MenuItem value="approval">Send it for approval</MenuItem>
          {direct && <MenuItem value="schedule">Schedule it</MenuItem>}
          {direct && <MenuItem value="now">Publish it now</MenuItem>}
        </TextField>
        {form.action !== 'now' && (
          <TextField label="Day and time" type="datetime-local" value={form.at} onChange={(e) => put({ at: e.target.value })} error={Boolean(errors.at)} helperText={errors.at} fullWidth slotProps={{ inputLabel: { shrink: true } }} />
        )}
      </Box>
      {form.action !== 'now' && <Times planner={planner} network={rules.length === 1 ? rules[0]!.id : ''} onPick={(at) => put({ at: localInput(at) })} />}
    </FormDialog>
  );
}

/** The AI writes a caption for each network that was picked. */
function Writer({ networks, brief: first, onWritten }: Readonly<{ networks: string[]; brief: string; onWritten: (captions: Record<string, string>) => void }>) {
  const { org } = usePortal();
  const [brief, setBrief] = useState(first);
  const [busy, run] = useRun();
  const write = () => run(async () => {
    const { captions } = await writeCaptions(org.slug, brief, networks);
    onWritten(Object.fromEntries(captions.map((c) => [c.network, withTags(c.text, c.hashtags)])));
  }, 'Captions are ready. Read them before they go out.');
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1}>
        <TextField label="What is the post about?" value={brief} onChange={(e) => setBrief(e.target.value)} multiline helperText="The AI writes a caption for every network you picked, in your own voice." fullWidth />
        <div><Button variant="outlined" onClick={() => void write()} disabled={busy || networks.length === 0 || brief.trim() === ''}>{busy ? 'Writing…' : 'Write captions with AI'}</Button></div>
      </Stack>
    </Paper>
  );
}

/** The post as one network gets it, with room for that network's own words. */
function Preview({ rule, form, problem, wrongFormat, onFormat, onWords }: Readonly<{
  rule: NetworkRule;
  form: Form;
  problem?: string;
  wrongFormat?: string;
  onFormat: (format: string) => void;
  onWords: (words: string) => void;
}>) {
  const own = form.captions[rule.id] ?? '';
  const words = own.trim() || form.text.trim();
  const format = form.formats[rule.id] ?? '';
  const media = mediaOf(form.media, form.more);
  const draft = { text: words, media, link: form.link.trim(), format, comment: form.comment.trim() };
  const needs = stillNeeds(rule, draft);
  const out = staysOut(rule, draft);
  const automatic = formatOf(rule, { ...draft, format: '' });
  const length = [...words].length;
  return (
    <Paper variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Stack spacing={1.5}>
        <Box sx={row}>
          <Typography variant="h3" component="h3" sx={{ flexGrow: 1 }}>{rule.name}</Typography>
          <Typography variant="body2" color={length > rule.max ? 'error' : 'text.secondary'}>{formatValue(length, 'number')} of {formatValue(rule.max, 'number')}</Typography>
        </Box>
        {rule.formats.length > 1 && (
          <TextField select label={`Format on ${rule.name}`} value={format} onChange={(e) => onFormat(e.target.value)} error={Boolean(wrongFormat)} helperText={wrongFormat} fullWidth slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">By itself: {FORMATS[automatic]}</MenuItem>
            {rule.formats.map((f) => <MenuItem key={f} value={f}>{FORMATS[f]}</MenuItem>)}
          </TextField>
        )}
        {media.map((m, n) => <Shown key={m} address={m} name={media.length > 1 ? `Picture or video ${n + 1}` : undefined} />)}
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{words || 'Nothing written yet.'}</Typography>
        {form.link.trim() && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{form.link.trim()}</Typography>}
        {form.comment.trim() && !out.includes('the first comment') && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>First comment: {form.comment.trim()}</Typography>}
        {out.length > 0 && <Typography variant="body2" color="text.secondary">{rule.name} takes this without {out.join(' and ')}.</Typography>}
        {needs.length > 0 && <Typography variant="body2" color="error">Before it can go out: {needs.join(', ')}.</Typography>}
        <TextField label={`Own text for ${rule.name}`} value={own} onChange={(e) => onWords(e.target.value)} error={Boolean(problem)} helperText={problem ?? 'Empty takes the text above.'} multiline fullWidth />
      </Stack>
    </Paper>
  );
}

/** A picture of this portal, or a link: pages may not load pictures from other sites. */
export function Shown({ address, name }: Readonly<{ address: string; name?: string }>) {
  if (!address) return null;
  if (address.startsWith(`${window.location.origin}/`)) return <Box component="img" src={address} alt={name ?? 'The post\'s picture'} sx={{ maxWidth: '100%', maxHeight: 240, objectFit: 'contain' }} />;
  return <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}><Link href={address} target="_blank" rel="noreferrer" variant="body2">{name ? `Open ${name.toLowerCase()}` : 'Open the picture or video'}</Link></Typography>;
}

function Picture({ address, field, pick = 'Pick from the media library', onPicked }: Readonly<{ address: string; field: ReactNode; pick?: string; onPicked: (address: string) => void }>) {
  const { org } = usePortal();
  const [open, setOpen] = useState(false);
  const [, run] = useRun();
  const use = (image: LibraryImage) => run(async () => {
    onPicked((await mediaAddress(org.slug, image.id)).url);
    setOpen(false);
  });
  return (
    <Stack spacing={1}>
      {field}
      <Box sx={row}>
        <Button onClick={() => setOpen(true)}>{pick}</Button>
        {address && <Button onClick={() => onPicked('')}>{address.includes('\n') ? 'Take them all off' : 'Take it off'}</Button>}
      </Box>
      {open && (
        <Dialog open onClose={() => setOpen(false)} maxWidth="md" fullWidth aria-labelledby="library-title">
          <DialogTitle id="library-title">Media library</DialogTitle>
          <DialogContent dividers><Library onSelect={(image) => void use(image)} /></DialogContent>
          <DialogActions><Button onClick={() => setOpen(false)}>Close</Button></DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}

function Library({ onSelect }: Readonly<{ onSelect: (image: LibraryImage) => void }>) {
  const { org } = usePortal();
  const media = useApi<Page>(withQuery(moduleApi(org.slug, 'media'), listQuery({ pageSize: 100, sort: { field: 'createdAt', dir: 'desc' } })));
  const images = (media.data?.items ?? []).flatMap<LibraryImage>((m) => {
    const file = m.values.file as unknown as { id: string; mime: string } | null;
    return file?.mime.startsWith('image/') ? [{ id: m.id, url: fileUrl(org.slug, file.id), name: str(m.values.name) }] : [];
  });
  return <ImageLibrary images={images} loading={media.loading} error={media.error?.message} onSelect={onSelect} />;
}

/** The next free posting times, and the times that worked best so far. */
function Times({ planner, network, onPick }: Readonly<{ planner: Planner; network: string; onPick: (at: string) => void }>) {
  const { org } = usePortal();
  const free = useApi<{ times: string[] }>(planner.settings.times.length > 0 ? timesPath(org.slug, network) : null);
  const times = free.data?.times ?? [];
  if (times.length === 0 && planner.best.length === 0) return null;
  return (
    <Stack spacing={1} role="group" aria-label="Times to pick">
      {times.length > 0 && (
        <Box sx={row}>
          <Typography variant="body2" color="text.secondary">Next free times:</Typography>
          {times.map((t) => <Chip key={t} label={formatDateTime(t)} onClick={() => onPick(t)} />)}
        </Box>
      )}
      {planner.best.length > 0 && (
        <Box sx={row}>
          <Typography variant="body2" color="text.secondary">Worked best so far:</Typography>
          {planner.best.map((b) => <Chip key={`${b.weekday} ${b.time}`} variant="outlined" label={`${WEEKDAYS[b.weekday - 1]} ${b.time}`} onClick={() => onPick(nextAt(b.weekday, b.time, planner.offset))} />)}
        </Box>
      )}
    </Stack>
  );
}
