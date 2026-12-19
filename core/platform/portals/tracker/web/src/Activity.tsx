/** The days of one person of my team. */
import { Card, Empty, t, useApi, useParam, usePortal } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { api, type Me, type Roster } from './api.ts';
import { Frame, Loaded, PersonPick } from './common.tsx';
import { MonthHours } from './MonthHours.tsx';

function Person({ me }: Readonly<{ me: Me }>) {
  const { org } = usePortal();
  const state = useApi<Roster>(api(org.slug, 'people'));
  const [asked, setAsked] = useParam('person');
  return (
    <Loaded state={state}>{({ people }) => {
      const chosen = people.find((p) => p.email === asked) ?? people[0];
      if (!chosen) return <Card><Empty>{t('Nobody has tracking access yet. An owner or admin gives it on the People page.')}</Empty></Card>;
      return (
        <Stack spacing={2}>
          <PersonPick people={people} value={chosen.email} onChange={setAsked} />
          <MonthHours key={chosen.email} person={chosen.email} own={chosen.email === me.email} />
        </Stack>
      );
    }}</Loaded>
  );
}

export function Activity({ title }: Readonly<{ title: string }>) {
  return (
    <Frame title={title} need="lead" description={t('The days of the people whose time you manage. They can see that you looked at their screenshots.')}>
      {(me) => <Person me={me} />}
    </Frame>
  );
}
