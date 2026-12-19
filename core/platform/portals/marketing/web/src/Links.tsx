/** Short and external links: the list, a new link, a link's click statistics, and the click privacy settings. */
import {
  canManage, check, errorMessage, formatDateTime, FormDialog, listQuery, moduleApi, OpenRow, ScrollBox, SectionHeader, Stat, TrendChart, useApi, useDebounced, usePortal, useConfirm, withQuery, type PortalRecord,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import {
  createLink, deleteRecord, eraseClicks, linkStatsPath, num, policyPath, rotateSalt, savePolicy, str, sweepNow, updateLink, updateRecord,
  type LinkDetail, type LinkPolicy, type Page,
} from './api.ts';
import { Empty, Loading, Problem, RecordSelect, Status } from './common.tsx';
import { Journeys } from './Journeys.tsx';
import { qrSvg } from './qr.ts';
import { linkSchema, MEDIUMS, policySchema, SOURCES } from './schemas.ts';

const label = (options: Array<[string, string]>, v: unknown) => options.find(([k]) => k === v)?.[1] ?? str(v);

export function Links({ title }: Readonly<{ title: string }>) {
  const [tab, setTab] = useState<'short' | 'external' | 'privacy'>('short');
  const [open, setOpen] = useState<string | null>(null);

  if (open) return <LinkDetailView id={open} onBack={() => setOpen(null)} />;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Track every channel with its own link: clicks, where they came from and on which device." />
      <Tabs value={tab} onChange={(_, v: 'short' | 'external' | 'privacy') => setTab(v)} aria-label="Links">
        <Tab value="short" label="Short links" />
        <Tab value="external" label="External links" />
        <Tab value="privacy" label="Privacy" />
      </Tabs>
      {tab === 'privacy' ? <Privacy /> : <LinkList kind={tab} onOpen={setOpen} />}
    </Stack>
  );
}

function LinkList({ kind, onOpen }: Readonly<{ kind: 'short' | 'external'; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const [q, setQ] = useState('');
  const search = useDebounced(q, 300);
  const links = useApi<Page>(withQuery(moduleApi(org.slug, 'links'), listQuery({ q: search, filters: { kind }, pageSize: 100, sort: { field: 'createdAt', dir: 'desc' } })));
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<string | null>(null);

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <TextField label="Search by label, code or destination" value={q} onChange={(e) => setQ(e.target.value)} size="small" sx={{ flex: 1 }} />
        <Button variant="contained" onClick={() => setCreating(true)}>New short link</Button>
      </Stack>
      {made && <Alert severity="success" onClose={() => setMade(null)}>Link ready: {made}</Alert>}
      {links.loading && !links.data && <Loading />}
      {links.error && !links.data && <Problem error={links.error} retry={links.reload} />}
      {links.data && links.data.items.length === 0 && (
        <Empty>{kind === 'short' ? 'No short links yet. Create one to start tracking a channel.' : 'No external links yet. Links that lead to other sites appear here.'}</Empty>
      )}
      {links.data && links.data.items.length > 0 && (
        <Paper variant="outlined">
          <ScrollBox label="Links">
            <Table size="small" aria-label="Links">
              <TableHead>
                <TableRow>
                  <TableCell>Link</TableCell>
                  <TableCell>Where it lands</TableCell>
                  <TableCell>Created for</TableCell>
                  <TableCell>Medium</TableCell>
                  <TableCell>Campaign</TableCell>
                  <TableCell align="right">Clicks</TableCell>
                  <TableCell>Last click</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {links.data.items.map((l) => {
                  const v = l.values;
                  return (
                    <OpenRow key={l.id} onOpen={() => onOpen(l.id)}>
                      <TableCell>
                        <Typography variant="body2">{str(v.label)}</Typography>
                        <Typography variant="caption" color="text.secondary">/{str(v.code)}</Typography>
                      </TableCell>
                      <TableCell sx={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{str(v.destination)}</TableCell>
                      <TableCell>{v.channel === 'other' ? str(v.channelOther) : label(SOURCES, v.channel)}</TableCell>
                      <TableCell>{v.medium === 'other' ? str(v.mediumOther) : label(MEDIUMS, v.medium)}</TableCell>
                      <TableCell>{str(v.utmCampaign) || '—'}</TableCell>
                      <TableCell align="right">{num(v.clicks) ?? 0}</TableCell>
                      <TableCell>{str(v.lastClickAt) ? formatDateTime(str(v.lastClickAt)) : '—'}</TableCell>
                      <TableCell><Status value={v.active === false ? 'retired' : 'active'} /></TableCell>
                    </OpenRow>
                  );
                })}
              </TableBody>
            </Table>
          </ScrollBox>
        </Paper>
      )}
      {creating && (
        <LinkDialog
          onClose={() => setCreating(false)}
          onDone={(url) => {
            setCreating(false);
            setMade(url);
            links.reload();
          }}
        />
      )}
    </Stack>
  );
}

/** A new link, or another destination and name for one in use: its short address never changes. */
export function LinkDialog({ link, onClose, onDone }: Readonly<{ link?: PortalRecord; onClose: () => void; onDone: (shortUrl: string) => void }>) {
  const { org } = usePortal();
  const old = (k: string) => str(link?.values[k]);
  const [form, setForm] = useState({
    label: old('label'), destination: old('destination'), channel: old('channel'), channelOther: old('channelOther'), medium: old('medium'), mediumOther: old('mediumOther'), campaign: old('campaign'), code: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: set(k), error: Boolean(errors[k]), helperText: errors[k], size: 'small' as const, fullWidth: true });

  return (
    <FormDialog
      title={link ? 'Change link' : 'New short link'}
      description={link ? 'What was shared or printed keeps working: only where it leads changes.' : 'One link per channel, so every click says where it came from.'}
      submitLabel={link ? 'Save link' : 'Create link'}
      busyLabel={link ? 'Saving…' : 'Creating…'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(linkSchema, form);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const v = checked.value;
        const body = {
          label: v.label, destination: v.destination, channel: v.channel, medium: v.medium,
          ...(v.channelOther ? { channelOther: v.channelOther } : {}),
          ...(v.mediumOther ? { mediumOther: v.mediumOther } : {}),
          ...(v.code ? { code: v.code } : {}),
          ...(form.campaign ? { campaign: form.campaign } : {}),
        };
        if (link) {
          await updateLink(org.slug, link.id, body);
          onDone('');
          return;
        }
        const made = await createLink(org.slug, body);
        onDone(made.shortUrl);
      }}
    >
      <TextField label="Label" {...field('label')} />
      <TextField label="Destination" placeholder="https://" {...field('destination')} />
      <TextField select label="Created for" {...field('channel')}>
        {SOURCES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
      </TextField>
      {form.channel === 'other' && <TextField label="Which channel" {...field('channelOther')} />}
      <TextField select label="Medium" {...field('medium')}>
        {MEDIUMS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
      </TextField>
      {form.medium === 'other' && <TextField label="Which medium" {...field('mediumOther')} />}
      <RecordSelect module="campaigns" label="Campaign" none="No campaign" value={form.campaign} onChange={(campaign) => setForm({ ...form, campaign })} error={errors.campaign} helperText="Adds its name to the address as utm_campaign." />
      {!link && <TextField label="Custom path (optional)" {...field('code')} helperText={errors.code ?? 'Leave empty for a random 8-character path.'} />}
    </FormDialog>
  );
}

const BREAKDOWNS: Array<[string, string]> = [
  ['platform', 'Came from'], ['referrer', 'Referrer'], ['country', 'Country'], ['city', 'City'], ['device', 'Device'], ['os', 'Operating system'], ['browser', 'Browser'],
];

function LinkDetailView({ id, onBack }: Readonly<{ id: string; onBack: () => void }>) {
  const { org, session } = usePortal();
  const [days, setDays] = useState(0);
  const detail = useApi<LinkDetail>(linkStatsPath(org.slug, id, days));
  const [dialog, setDialog] = useState<'erase' | 'edit' | 'qr' | null>(null);
  const confirm = useConfirm();
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const manager = canManage(session, org);

  if (detail.loading && !detail.data) return <Loading />;
  if (detail.error && !detail.data) return <Problem error={detail.error} retry={detail.reload} />;
  if (!detail.data) return null;
  const { link, stats } = detail.data;
  const v = link.values;
  const active = v.active !== false;
  const { shortUrl } = detail.data;
  const run = async (what: () => Promise<void>) => {
    try {
      await what();
    } catch (e) {
      setProblem(errorMessage(e));
    }
  };
  const toggle = () => run(async () => {
    await updateRecord(org.slug, 'links', link, { active: !active });
    detail.reload();
  });
  const copy = () => run(async () => {
    await navigator.clipboard.writeText(shortUrl);
    setNote('Link copied');
  });
  const remove = () => run(async () => {
    if (!(await confirm({ title: 'Delete this link?', message: 'Whoever opens it lands nowhere. To keep its figures, retire it instead.', confirmLabel: 'Delete', destructive: true }))) return;
    await deleteRecord(org.slug, 'links', link);
    onBack();
  });

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={str(v.label)}
        description={shortUrl}
        actions={
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <Button onClick={onBack}>Back to links</Button>
            <Button onClick={() => void copy()}>Copy link</Button>
            <Button onClick={() => setDialog('qr')}>QR code</Button>
            <Button onClick={() => setDialog('edit')}>Edit</Button>
            <Button onClick={() => void toggle()}>{active ? 'Retire' : 'Reactivate'}</Button>
            {manager && <Button color="error" onClick={() => setDialog('erase')}>Erase click data</Button>}
            <Button color="error" onClick={() => void remove()}>Delete link</Button>
          </Stack>
        }
      />
      {note && <Alert severity="success" onClose={() => setNote(null)}>{note}</Alert>}
      {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
      <Typography variant="body2" color="text.secondary">Lands on {detail.data.tagged}</Typography>
      <TextField select label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} size="small" sx={{ width: 180 }}>
        <MenuItem value={0}>All time</MenuItem>
        <MenuItem value={7}>Last 7 days</MenuItem>
        <MenuItem value={30}>Last 30 days</MenuItem>
        <MenuItem value={90}>Last 90 days</MenuItem>
      </TextField>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, 1fr)' } }}>
        <Stat label="Total clicks" value={stats.totalClicks} />
        <Stat label="Unique visitors" value={stats.uniqueVisitors} />
        <Stat label="Countries" value={stats.countries} />
        <Stat label="Last click" value={stats.lastClick ? formatDateTime(new Date(stats.lastClick).toISOString()) : '—'} />
        <Stat label="Privacy-minimised" value={stats.minimised} hint="Clicks that asked not to be tracked" />
      </Box>
      {stats.totalClicks === 0 ? (
        <Empty>No clicks recorded yet.</Empty>
      ) : (
        <>
          <TrendChart title="Clicks per day" labels={stats.daily.map(([d]) => d)} series={[{ key: 'clicks', label: 'Clicks', data: stats.daily.map(([, n]) => n) }]} />
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
            {BREAKDOWNS.map(([key, name]) => {
              const rows = stats.breakdowns[key] ?? [];
              return (
                <Paper key={key} variant="outlined" sx={{ p: 2 }}>
                  <Typography variant="h3" component="h3" gutterBottom>{name}</Typography>
                  {rows.length === 0 ? <Empty>Not recorded.</Empty> : (
                    <ScrollBox label={name}>
                      <Table size="small" aria-label={name}>
                        <TableBody>
                          {rows.map(([k, n]) => (
                            <TableRow key={k}><TableCell>{k}</TableCell><TableCell align="right">{n}</TableCell></TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </ScrollBox>
                  )}
                </Paper>
              );
            })}
          </Box>
          <Journeys link={id} days={days} />
        </>
      )}
      {dialog === 'qr' && <QrDialog address={shortUrl} name={str(v.code)} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && (
        <LinkDialog
          link={link}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setNote('Link saved');
            detail.reload();
          }}
        />
      )}
      {dialog === 'erase' && (
        <FormDialog
          title="Erase every click on this link?"
          description="The click history of this link is deleted for good. The link itself keeps working."
          submitLabel="Erase clicks"
          busyLabel="Erasing…"
          danger
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const r = await eraseClicks(org.slug, id);
            setDialog(null);
            setNote(`${r.erased} clicks erased`);
            detail.reload();
          }}
        >
          <Typography variant="body2">{str(v.label)}</Typography>
        </FormDialog>
      )}
    </Stack>
  );
}

/** The link as a QR code for print: made here in the browser and downloaded as a drawing that stays sharp at any size. */
function QrDialog({ address, name, onClose }: Readonly<{ address: string; name: string; onClose: () => void }>) {
  const picture = `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg(address))}`;
  return (
    <Dialog open onClose={onClose} aria-labelledby="qr-title">
      <DialogTitle id="qr-title">QR code</DialogTitle>
      <DialogContent>
        <Box component="img" src={picture} alt={`QR code for ${address}`} sx={{ display: 'block', width: 260, maxWidth: '100%', mx: 'auto' }} />
        <Typography variant="body2" sx={{ mt: 1, overflowWrap: 'anywhere' }}>{address}</Typography>
      </DialogContent>
      <DialogActions>
        <Button component="a" href={picture} download={`${name}.svg`}>Download</Button>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

export function Privacy() {
  const { org, session } = usePortal();
  const pol = useApi<LinkPolicy>(policyPath(org.slug));
  const manager = canManage(session, org);
  const [form, setForm] = useState({ retentionDays: '', honourConsent: true, blockedDomains: '', ownDomains: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (pol.data) {
      setForm({
        retentionDays: String(pol.data.retentionDays),
        honourConsent: pol.data.honourConsent,
        blockedDomains: pol.data.blockedDomains.join('\n'),
        ownDomains: pol.data.ownDomains.join('\n'),
      });
    }
  }, [pol.data]);

  if (pol.loading && !pol.data) return <Loading />;
  if (pol.error && !pol.data) return <Problem error={pol.error} retry={pol.reload} />;
  const p = pol.data;
  const run = async (what: () => Promise<string>) => {
    setProblem(null);
    try {
      setNote(await what());
      pol.reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  const save = () =>
    run(async () => {
      const checked = check(policySchema, { ...form, retentionDays: form.retentionDays.trim() === '' ? Number.NaN : Number(form.retentionDays) });
      if (!checked.ok) {
        setErrors(checked.errors);
        throw new Error('Check the highlighted fields.');
      }
      setErrors({});
      await savePolicy(org.slug, checked.value);
      return 'Privacy settings saved';
    });

  return (
    <Stack spacing={2}>
      {note && <Alert severity="success" onClose={() => setNote(null)}>{note}</Alert>}
      {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
      {p && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
          <Stat label="Clicks stored" value={p.stored} />
          <Stat label="Past retention" value={p.pastRetention} hint="Deleted at the next sweep" />
          <Stat label="Minimised" value={p.minimised} />
          <Stat label="Address salt rotated" value={p.saltRotatedAt ? formatDateTime(p.saltRotatedAt) : '—'} />
        </Box>
      )}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <TextField label="Keep clicks for (days)" type="number" value={form.retentionDays} onChange={(e) => setForm({ ...form, retentionDays: e.target.value })} error={Boolean(errors.retentionDays)} helperText={errors.retentionDays ?? 'From 30 to 1095 days.'} size="small" disabled={!manager} sx={{ maxWidth: 260 }} />
          <FormControlLabel control={<Switch checked={form.honourConsent} onChange={(e) => setForm({ ...form, honourConsent: e.target.checked })} disabled={!manager} />} label="Honour Do Not Track and Global Privacy Control" />
          <TextField label="Blocked domains" value={form.blockedDomains} onChange={(e) => setForm({ ...form, blockedDomains: e.target.value })} error={Boolean(errors.blockedDomains)} helperText={errors.blockedDomains ?? 'One domain per line. Links to them are refused.'} size="small" multiline minRows={2} disabled={!manager} />
          <TextField label="Own domains" value={form.ownDomains} onChange={(e) => setForm({ ...form, ownDomains: e.target.value })} error={Boolean(errors.ownDomains)} helperText={errors.ownDomains ?? 'One domain per line. Links to them count as your own site.'} size="small" multiline minRows={2} disabled={!manager} />
          {manager ? (
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
              <Button variant="contained" onClick={save}>Save privacy settings</Button>
              <Button onClick={() => run(async () => `${(await sweepNow(org.slug)).deleted} clicks deleted`)}>Run retention sweep now</Button>
              <Button onClick={() => run(async () => { await rotateSalt(org.slug); return 'Address salt rotated'; })}>Rotate address salt</Button>
            </Stack>
          ) : (
            <Typography variant="body2" color="text.secondary">Only an owner or admin can change these settings.</Typography>
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}
