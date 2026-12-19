/** The people who work for each partner, and whether they can sign in here. */
import { Card, Empty, FormDialog, FormRows, FormText, Loading, notifySuccess, Problem, sectionPath, useApi, usePortal, useSchemaForm, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { allPath, contactsOf, membersPath, savePartnerPeople, str, type Contact, type Page, type Person } from './api.ts';
import { useManager } from './common.tsx';
import { AccessDialog } from './MemberDialogs.tsx';
import { Lines, PersonChip } from './people.tsx';
import { partnerPeopleSchema } from './schemas.ts';

type Open = { partner: PortalRecord } | { invite: Contact };

export function PartnerPeople() {
  const { org } = usePortal();
  const manager = useManager();
  const partners = useApi<Page>(allPath(org.slug, 'partners', 'name'));
  const members = useApi<{ items: Person[] }>(membersPath(org.slug));
  const [open, setOpen] = useState<Open | null>(null);
  const error = partners.error ?? members.error;
  const reload = () => {
    partners.reload();
    members.reload();
  };
  if (error) return <Problem error={error} retry={reload} />;
  if (!partners.data || !members.data) return <Loading />;
  const known = new Map(members.data.items.map((p) => [p.email, p]));
  const close = () => setOpen(null);
  const done = () => {
    close();
    reload();
  };

  const signsIn = (c: Contact) => {
    const person = known.get(c.email);
    if (person) {
      return (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <PersonChip status={person.status} />
          <Link component={RouterLink} to={`${sectionPath(org.slug, 'members')}/${encodeURIComponent(c.email)}`}>{`Open ${c.name}`}</Link>
        </Stack>
      );
    }
    if (!c.email) return 'No email yet';
    return manager ? <Button size="small" color="inherit" onClick={() => setOpen({ invite: c })} aria-label={`Invite ${c.name}`}>Invite</Button> : 'No';
  };

  if (partners.data.items.length === 0) return <Empty>No partners yet. Add a company first.</Empty>;
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">Invite someone to give them their own sign-in here, with only the portals you choose.</Typography>
      {partners.data.items.map((partner) => {
        const people = contactsOf(partner.values.people);
        const name = str(partner.values.name);
        return (
          <Card key={partner.id} title={name} action={manager && <Button size="small" color="inherit" onClick={() => setOpen({ partner })} aria-label={`Change people: ${name}`}>Change people</Button>}>
            {people.length === 0 ? <Empty>Nobody is named yet.</Empty> : (
              <Lines
                label={`People of ${name}`}
                heads={['Name', 'What they do', 'Email', 'Phone', 'Signs in here']}
                rows={people.map((c) => ({ id: `${c.name} ${c.email}`, cells: [c.name, c.role || '—', c.email || '—', c.phone || '—', signsIn(c)] }))}
              />
            )}
          </Card>
        );
      })}
      {open && ('partner' in open ? <PeopleDialog partner={open.partner} onClose={close} onDone={done} /> : <AccessDialog invite={open.invite} onClose={close} onDone={done} />)}
    </Stack>
  );
}

function PeopleDialog({ partner, onClose, onDone }: Readonly<{ partner: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(partnerPeopleSchema, {
    defaultValues: { people: contactsOf(partner.values.people) },
    onSubmit: async ({ people }) => {
      await savePartnerPeople(org.slug, partner, people);
      notifySuccess('People saved.');
      onDone();
    },
  });
  return (
    <FormDialog title={`People of ${str(partner.values.name)}`} submitLabel="Save people" maxWidth="md" form={form} onClose={onClose}>
      <FormRows<Contact> name="people" label="People" newRow={() => ({ name: '', email: '', phone: '', role: '' })} max={100} addLabel="Add a person" rowTitle={(_, i) => `Person ${i + 1}`}>
        {(nameOf) => (
          <Stack spacing={1}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <FormText name={nameOf('name')} label="Name" />
              <FormText name={nameOf('role')} label="What they do" />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <FormText name={nameOf('email')} label="Email" type="email" />
              <FormText name={nameOf('phone')} label="Phone" type="tel" />
            </Stack>
          </Stack>
        )}
      </FormRows>
    </FormDialog>
  );
}
