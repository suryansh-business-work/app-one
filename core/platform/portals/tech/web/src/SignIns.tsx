/**
 * The sign-in log of the organization's own apps, for owners and admins: what the apps report with an API key. Lists
 * show shortened addresses; opening one shows the whole address and place, and that look is written down for all to see.
 */
import { Card, DetailDrawer, formatDateTime, KeyValues, PanelSection, SectionHeader, useDebounced, useParam, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Pagination from '@mui/material/Pagination';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { signInLooksPath, signInPath, signInsPath, str, type Line, type SignInDetail, type SignInPage } from './api.ts';
import { History, Loaded, Rows, Stats, Status } from './common.tsx';

const LIVE = ['login-verifications'];
const START = { q: '', outcome: '', method: '', from: '', to: '' };

/** The words of a choice field of the sign-in module. */
function useWords(key: 'method' | 'outcome') {
  const { definition } = usePortal();
  const options = definition.modules.find((m) => m.id === 'login-verifications')!.fields.find((f) => f.key === key)!.options!;
  return { options, word: (v: unknown) => options.find((o) => o.value === v)?.label ?? '—' };
}

const time = (r: PortalRecord) => (str(r.values.attemptedAt) ? formatDateTime(str(r.values.attemptedAt)) : '—');
const from = (r: PortalRecord) => [str(r.values.location), str(r.values.ip)].filter(Boolean).join(' · ') || '—';

export function SignIns({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const outcomes = useWords('outcome');
  const methods = useWords('method');
  const [filter, setFilter] = useState({ ...START, page: 1 });
  const [opened, setOpened] = useParam('sign-in');
  const [looks, setLooks] = useState(false);
  const q = useDebounced(filter.q.trim());
  const set = (change: Partial<typeof filter>) => setFilter((f) => ({ ...f, page: 1, ...change }));
  const input = (key: keyof typeof START, label: string) => ({ label, value: filter[key], onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }) });
  const choice = (key: 'outcome' | 'method', label: string, options: typeof outcomes.options) => (
    <TextField {...input(key, label)} select sx={{ minWidth: 150 }}>
      <MenuItem value="">All</MenuItem>
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Sign-ins your apps report with an API key. Addresses are shortened here; whoever opens the list or one sign-in is written down."
        actions={<Button variant="outlined" color="inherit" onClick={() => setLooks(true)}>Who looked</Button>}
      />
      <Card>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          <TextField {...input('q', 'Find')} type="search" helperText="A person, app, place or device, or a whole IP address." sx={{ flexGrow: 1, minWidth: 220 }} />
          {choice('outcome', 'Outcome', outcomes.options)}
          {choice('method', 'Check', methods.options)}
          <TextField {...input('from', 'From')} type="date" slotProps={{ inputLabel: { shrink: true } }} />
          <TextField {...input('to', 'To')} type="date" slotProps={{ inputLabel: { shrink: true } }} />
        </Stack>
      </Card>
      <Loaded<SignInPage> path={signInsPath(org.slug, { ...filter, q, page: String(filter.page) })} live={LIVE}>
        {(d) => (
          <>
            <Stats items={[['Today', d.stats.today], ['Failed today', d.stats.failedToday], ['People in 7 days', d.stats.people], ['Exceptions waiting', d.stats.waiting]]} />
            <Card>
              <Rows
                label="Sign-ins" head={['When', 'Person', 'App', 'Check', 'Outcome', 'From', 'Open']} empty="No sign-in fits. Apps report them with an API key: see API keys."
                rows={d.items.map((r) => ({
                  key: r.id,
                  cells: [
                    time(r), str(r.values.email), str(r.values.app) || '—', methods.word(r.values.method), <Status key="o" value={r.values.outcome} />, from(r),
                    <Button key="b" color="inherit" aria-label={`Open the sign-in of ${str(r.values.email)}, ${time(r)}`} onClick={() => setOpened(r.id)}>Open</Button>,
                  ],
                }))}
              />
              {d.total > d.pageSize && <Pagination aria-label="Pages of sign-ins" count={Math.ceil(d.total / d.pageSize)} page={d.page} onChange={(_, page) => set({ page })} sx={{ mt: 1 }} />}
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>{d.total} sign-ins. Each is deleted after {d.keepDays} days; change that under Settings.</Typography>
            </Card>
          </>
        )}
      </Loaded>
      <DetailDrawer open={looks} onClose={() => setLooks(false)} title="Who looked at the sign-in log">
        {looks && <Loaded<{ items: Line[] }> path={signInLooksPath(org.slug)}>{(d) => <History lines={d.items} empty="Nobody looked yet." />}</Loaded>}
      </DetailDrawer>
      <DetailDrawer open={opened !== null} onClose={() => setOpened(null)} title="Sign-in" width="md">
        {opened && <Loaded<SignInDetail> path={signInPath(org.slug, opened)}>{(d) => <SignIn detail={d} method={methods.word(d.signIn.values.method)} open={setOpened} />}</Loaded>}
      </DetailDrawer>
    </Stack>
  );
}


function SignIn({ detail: d, method, open }: Readonly<{ detail: SignInDetail; method: string; open: (id: string) => void }>) {
  const v = d.signIn.values;
  const point = d.latitude === null ? null : `${d.latitude}, ${d.longitude}${d.accuracy === null ? '' : ` (within ${Math.round(d.accuracy)} m)`}`;
  return (
    <>
      <PanelSection title="Details">
        <KeyValues
          items={[
            ['Person', str(v.email)], ['Name', str(v.name)], ['When', time(d.signIn)], ['Outcome', <Status key="o" value={v.outcome} />],
            ['Check', method], ['App', str(v.app)], ['IP address', d.ip], ['Device', str(v.device)],
            ['Place', str(v.location)], ['Point on the map', point], ['Why it failed', str(v.locationError)],
            ['Exception', v.exceptionStatus === 'none' ? null : <Status key="e" value={v.exceptionStatus} />],
          ]}
        />
      </PanelSection>
      <PanelSection title="Other sign-ins of this person">
        <Rows
          label="Other sign-ins" head={['When', 'Outcome', 'From', 'Open']} empty="No other sign-in is kept."
          rows={d.others.map((r) => ({
            key: r.id,
            cells: [time(r), <Status key="o" value={r.values.outcome} />, from(r), <Button key="b" color="inherit" aria-label={`Open the sign-in of ${time(r)}`} onClick={() => open(r.id)}>Open</Button>],
          }))}
        />
      </PanelSection>
      <PanelSection title="Who looked at this sign-in"><History lines={d.seen} empty="Nobody looked yet." /></PanelSection>
    </>
  );
}
