/** The HR desk: head counts, what needs a decision, people by department, who joins or leaves soon, holidays and this month's payroll. */
import { Card, SectionHeader, Stat, StatusChip, dates, formatDate, formatMoney, sectionPath, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router-dom';
import { hrApi, type Overview, type Person } from '../api.ts';
import { Loaded, NoAccess, useHr } from '../common.tsx';
import { RUN_STATUS, RUN_TONE, label } from '../labels.ts';

function People({ title, people, empty, org }: Readonly<{ title: string; people: Person[]; empty: string; org: string }>) {
  return (
    <Card title={title}>
      {people.length === 0 ? <Typography variant="body2" color="text.secondary">{empty}</Typography> : (
        <List dense disablePadding>
          {people.map((p) => (
            <ListItem key={p.id} disableGutters>
              <ListItemText
                primary={<Link variant="body2" component={RouterLink} to={`${sectionPath(org, 'people')}?employee=${encodeURIComponent(p.id)}`}>{p.name}</Link>}
                secondary={[p.jobTitle, formatDate(p.date)].filter(Boolean).join(' · ')}
              />
            </ListItem>
          ))}
        </List>
      )}
    </Card>
  );
}

/** Members who use the Employee portal without an employee record, each with a way to hire them. */
function Unrecorded({ emails, org }: Readonly<{ emails: string[]; org: string }>) {
  const shown = emails.slice(0, 5);
  return (
    <Alert severity="warning">
      {emails.length === 1 ? 'A member uses' : `${emails.length} members use`} the Employee portal without an employee record. Add {emails.length === 1 ? 'one' : 'them'}:{' '}
      {shown.map((email, i) => (
        <span key={email}>
          {i > 0 && ', '}
          <Link color="inherit" component={RouterLink} to={`${sectionPath(org, 'people')}?hire=1&email=${encodeURIComponent(email)}`}>{email}</Link>
        </span>
      ))}
      {emails.length > shown.length && ` and ${emails.length - shown.length} more`}
    </Alert>
  );
}

export function Desk({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const state = useApi<Overview>(canAct ? hrApi(org, 'overview') : null);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What needs HR today: decisions, people joining and leaving, and this month’s payroll." />
      <Loaded state={state}>
        {(o) => (
          <Stack spacing={2}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}>
              <Stat label="Head count" value={o.counts.headcount} hint={`${o.counts.active} active, ${o.counts.onboarding} onboarding`} />
              <Stat label="On notice" value={o.counts.onNotice} />
              <Stat label="Joined this month" value={o.counts.joinedThisMonth} />
              <Stat label="Left this month" value={o.counts.exitedThisMonth} />
              <Stat label="Leave to decide" value={o.counts.pendingLeave} />
              <Stat label="Bank changes to decide" value={o.counts.pendingBank} />
            </Box>
            {(o.counts.pendingLeave > 0 || o.counts.pendingBank > 0) && (
              <Alert severity="warning" action={
                <Stack direction="row" spacing={1}>
                  {o.counts.pendingLeave > 0 && <Button color="inherit" size="small" component={RouterLink} to={`${sectionPath(org, 'leave')}?status=pending`}>Leave</Button>}
                  {o.counts.pendingBank > 0 && <Button color="inherit" size="small" component={RouterLink} to={`${sectionPath(org, 'bank-requests')}?status=pending`}>Bank changes</Button>}
                </Stack>
              }>
                Requests are waiting for a decision.
              </Alert>
            )}
            {o.unrecorded.length > 0 && <Unrecorded emails={o.unrecorded} org={org} />}
            <Card title="Payroll" action={<Button size="small" color="inherit" component={RouterLink} to={sectionPath(org, 'payroll')}>All runs</Button>}>
              {o.payroll ? (
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Link component={RouterLink} to={`${sectionPath(org, 'payroll')}?run=${encodeURIComponent(o.payroll.id)}`}>{dates.formatMonth(o.payroll.month)}</Link>
                  <StatusChip label={label(RUN_STATUS, o.payroll.status)} tone={RUN_TONE[o.payroll.status]} />
                  <Typography variant="body2">Net pay {formatMoney(o.payroll.net)}</Typography>
                  {o.payroll.payOn && <Typography variant="body2" color="text.secondary">Pay date {formatDate(o.payroll.payOn)}</Typography>}
                  {o.payroll.blocking > 0 && <StatusChip tone="bad" label={`${o.payroll.blocking} blocking`} />}
                </Stack>
              ) : <Typography variant="body2" color="text.secondary">No payroll has been prepared yet.</Typography>}
              {o.dueMonths.length > 0 && (
                <Alert severity="info" sx={{ mt: 1 }}>Time to prepare payroll for {o.dueMonths.map(dates.formatMonth).join(', ')}.</Alert>
              )}
            </Card>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
              <People org={org} title="Joining soon" people={o.upcomingJoiners} empty="Nobody joins in the next 30 days." />
              <People org={org} title="Leaving soon" people={o.upcomingExits} empty="Nobody leaves in the next 30 days." />
              <People org={org} title="Probation ending" people={o.probationEnding} empty="No probation ends in the next 30 days." />
              <Card title="People by department">
                {o.departments.length === 0 ? <Typography variant="body2" color="text.secondary">Nobody works here yet.</Typography> : (
                  <List dense disablePadding aria-label="People by department">
                    {o.departments.map((d) => (
                      <ListItem key={d.name} disableGutters secondaryAction={<Typography variant="body2">{d.count}</Typography>}>
                        <ListItemText primary={d.name || 'No department'} />
                      </ListItem>
                    ))}
                  </List>
                )}
              </Card>
              <Card title="Holidays">
                {o.holidays.length === 0 ? <Typography variant="body2" color="text.secondary">No holidays coming up.</Typography> : (
                  <List dense disablePadding>
                    {o.holidays.map((h) => (
                      <ListItem key={h.id} disableGutters>
                        <ListItemText primary={h.name} secondary={`${formatDate(h.date)}${h.optional ? ' · Optional' : ''}`} />
                      </ListItem>
                    ))}
                  </List>
                )}
              </Card>
            </Box>
          </Stack>
        )}
      </Loaded>
    </Stack>
  );
}
