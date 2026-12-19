import { Box, Button, Stack, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import { useCallback, useState, type ReactNode } from 'react';
import type { DayDetail, DayShot } from '../../shared/api.ts';
import { t } from '../../shared/texts.ts';
import { clockTime } from '../../shared/time.ts';
import { useAction, useApp, useCall, useLoad } from '../bridge.tsx';
import { longDay, numberOf, timeOf } from '../format.ts';
import { ConfirmDialog } from '../kit/ConfirmDialog.tsx';
import { Columns, Empty, ErrorLine, Loading, Section } from '../kit/layout.tsx';

const list = { m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1.5 } as const;

/** One day: its sessions, its apps and its screenshots. */
export function DaySection({ day }: Readonly<{ day: string }>) {
  const call = useCall();
  const detail = useLoad(useCallback(() => call('time.day', { day }), [call, day]));
  return (
    <Section title={longDay(day)}>
      <Loading from={detail}>
        {({ sessions, apps, screenshots }) => (
          <Stack spacing={4}>
            <Columns min={280}>
              <Part title={t('time.sessions')}>{sessions.length > 0 ? <Sessions sessions={sessions} /> : <Empty text={t('time.noSessions')} />}</Part>
              {apps.length > 0 && <Part title={t('time.apps')}><Apps apps={apps} /></Part>}
            </Columns>
            <Part title={t('time.screenshots')}>{screenshots.length > 0 ? <Shots shots={screenshots} onDeleted={detail.reload} /> : <Empty text={t('time.noShots')} />}</Part>
          </Stack>
        )}
      </Loading>
    </Section>
  );
}

const Part = ({ title, children }: Readonly<{ title: string; children: ReactNode }>) => (
  <Box sx={{ minWidth: 0 }}>
    <Typography variant="h3" sx={{ mb: 1.5 }}>{title}</Typography>
    {children}
  </Box>
);

function Sessions({ sessions }: Readonly<{ sessions: DayDetail['sessions'] }>) {
  const zone = useApp().account!.person.timeZone;
  return (
    <Box component="ul" sx={list}>
      {sessions.map(({ id, startedAt, endedAt, project, task, note, activeMs, keys, clicks }) => (
        <Box component="li" key={id} sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.5 }}>
          <Typography sx={{ fontWeight: 600 }}>{t('time.sessionRange', { from: timeOf(startedAt, zone), to: endedAt === null ? t('time.running') : timeOf(endedAt, zone) })} · {clockTime(activeMs)}</Typography>
          <Typography variant="body2">{[project ?? t('record.noProject'), task, note].filter(Boolean).join(' · ')}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('time.sessionCounts', { keys: numberOf(keys), clicks: numberOf(clicks) })}</Typography>
        </Box>
      ))}
    </Box>
  );
}

const Apps = ({ apps }: Readonly<{ apps: DayDetail['apps'] }>) => (
  <Box component="ul" sx={list}>
    {apps.map(({ name, ms }) => (
      <Stack component="li" key={name} direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
        <Typography variant="body2">{name}</Typography>
        <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{clockTime(ms)}</Typography>
      </Stack>
    ))}
  </Box>
);

const extra = ({ blurred, webcam }: DayShot) => [blurred && t('time.shotBlurred'), webcam && t('time.shotWebcam')].filter(Boolean).join(', ');

function Shots({ shots, onDeleted }: Readonly<{ shots: readonly DayShot[]; onDeleted: () => void }>) {
  const { account, settings, now, serverOffsetMs } = useApp();
  const call = useCall();
  const { error, run } = useAction();
  const [asked, setAsked] = useState<DayShot | null>(null);
  const values = ({ screen, takenAt }: DayShot) => ({ screen, time: timeOf(takenAt, account!.person.timeZone) });
  return (
    <Stack spacing={2}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('time.shotHint')}</Typography>
      <ErrorLine text={error} />
      <Box><Button onClick={() => void run(() => call('open', { what: 'myTime' }))}>{t('time.shotOpen')}</Button></Box>
      <Box component="ul" sx={{ ...list, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}>
        {shots.map((shot) => (
          <Stack component="li" key={shot.id} direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center', justifyContent: 'space-between', border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('time.shot', values(shot))}</Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>{extra(shot)}</Typography>
            </Box>
            {settings!.deleteScreenshots.allowed && shot.deletableUntil > now + serverOffsetMs
              ? <Button size="small" startIcon={<DeleteIcon />} aria-label={t('time.shotDelete', values(shot))} onClick={() => setAsked(shot)}>{t('app.delete')}</Button>
              : <Typography variant="caption">{t('time.shotLocked')}</Typography>}
          </Stack>
        ))}
      </Box>
      {asked && (
        <ConfirmDialog
          title={t('time.shotAsk')} text={t('time.shotAskText')} action={t('app.delete')} onClose={() => setAsked(null)}
          onConfirm={async () => {
            await call('shot.delete', { id: asked.id });
            onDeleted();
          }}
        />
      )}
    </Stack>
  );
}
