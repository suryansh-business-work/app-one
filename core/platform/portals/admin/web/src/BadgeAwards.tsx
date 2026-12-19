/**
 * The badges people hold: everything that was given or taken back, and on someone's own page how far they are with
 * each badge. Badges with a rule are given by themselves; owners and admins give the others, and take any back.
 */
import { Card, Empty, fileUrl, formatDateTime, Loading, ModuleDataTable, Problem, SectionHeader, StatusChip, useApi, usePortal, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useCallback, useRef, useState } from 'react';
import { progressPath, revokeBadge, str, type BadgeProgress } from './api.ts';
import { useManager } from './common.tsx';
import { drawn } from './AccessChanges.tsx';
import { WhyDialog } from './MemberDialogs.tsx';
import { useModule } from './people.tsx';

type Column = DataColumn<PortalRecord>;

function HeldChip({ status }: Readonly<{ status: string }>) {
  return status === 'held' ? <StatusChip label="Held" tone="good" /> : <StatusChip label="Taken back" tone="bad" />;
}

export function RevokeDialog({ award, badge, email, ...rest }: Readonly<{ award: string; badge: string; email: string; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  return (
    <WhyDialog
      title="Take back a badge"
      description={`${email} loses “${badge}”. Its rule does not give it to them again; you still can.`}
      submitLabel="Take it back"
      danger
      done="Badge taken back."
      onSubmit={(reason) => revokeBadge(org.slug, award, reason)}
      {...rest}
    />
  );
}

export function BadgeAwards({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const reload = useRef<(() => void) | null>(null);
  const [taking, setTaking] = useState<PortalRecord | null>(null);
  const columns = useCallback((all: Column[]): Column[] => [
    ...drawn(all, { status: (r) => <HeldChip status={str(r.values.status)} /> }),
    ...(manager ? [{ field: 'back', header: 'Actions', type: 'actions' as const, render: (r: PortalRecord) => r.values.status === 'held' && <Button size="small" color="inherit" onClick={() => setTaking(r)}>Take it back</Button> }] : []),
  ], [manager]);
  const close = () => setTaking(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={manager ? 'Who got which badge, what gave it to them, and the ones taken back. Give one by hand under Badges.' : 'The badges you got.'} />
      <ModuleDataTable module={useModule('badge-awards')} tableId="admin-badge-awards" columns={columns} refetchRef={reload} emptyText="No badge was given yet." />
      {taking && (
        <RevokeDialog
          award={taking.id}
          badge={taking.refs?.badge?.title ?? 'this badge'}
          email={str(taking.values.email)}
          onClose={close}
          onDone={() => {
            close();
            reload.current!();
          }}
        />
      )}
    </Stack>
  );
}

/** Every badge and how far one person is with it. */
export function PersonBadges({ email }: Readonly<{ email: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const badges = useApi<{ items: BadgeProgress[] }>(progressPath(org.slug, email));
  const [taking, setTaking] = useState<BadgeProgress | null>(null);
  if (badges.error) return <Problem error={badges.error} retry={badges.reload} />;
  if (!badges.data) return <Loading />;
  const { items } = badges.data;
  const close = () => setTaking(null);
  return (
    <Card>
      {items.length === 0 ? <Empty>The organization has no badges yet.</Empty> : (
        <Stack spacing={2}>
          {items.map((b) => (
            <Stack key={b.badge.id} direction="row" spacing={2} sx={{ alignItems: 'center' }} role="group" aria-label={b.badge.title}>
              {b.badge.image && <img src={fileUrl(org.slug, b.badge.image.id)} alt="" width={48} height={48} style={{ objectFit: 'cover', borderRadius: 12 }} />}
              <Stack spacing={0.5} sx={{ flexGrow: 1 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="subtitle2">{b.badge.title}</Typography>
                  {(b.held || b.revoked) && <HeldChip status={b.held ? 'held' : 'revoked'} />}
                </Stack>
                {b.badge.description && <Typography variant="caption" color="text.secondary">{b.badge.description}</Typography>}
                <Progress badge={b} />
              </Stack>
              {manager && b.held && <Button size="small" color="inherit" onClick={() => setTaking(b)} aria-label={`Take it back: ${b.badge.title}`}>Take it back</Button>}
            </Stack>
          ))}
        </Stack>
      )}
      {taking && (
        <RevokeDialog
          award={taking.award!.id}
          badge={taking.badge.title}
          email={email}
          onClose={close}
          onDone={() => {
            close();
            badges.reload();
          }}
        />
      )}
    </Card>
  );
}

/** When it was given, or how much is missing; a badge only a person can give has no measure. */
function Progress({ badge }: Readonly<{ badge: BadgeProgress }>) {
  const { held, award, has, needs } = badge;
  if (held) return <Typography variant="body2">{[`Since ${formatDateTime(award!.at)}`, award!.reason].filter(Boolean).join(' · ')}</Typography>;
  if (has === null) return <Typography variant="body2">An owner or admin gives this one.</Typography>;
  return (
    <>
      <LinearProgress variant="determinate" value={Math.round((has / needs!) * 100)} aria-label={`Progress of ${badge.badge.title}`} />
      <Typography variant="body2">{`${has} of ${needs}`}</Typography>
    </>
  );
}
