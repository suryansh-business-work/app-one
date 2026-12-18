import { Alert, Button, Skeleton } from '@mui/material';
import type { Profile } from '../../server/profile.ts';
import { useApi, type PublicUser } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { CardGrid, Page } from '../components/Page.tsx';
import { EmailForm } from '../components/profile/EmailForm.tsx';
import { PasswordForm } from '../components/profile/PasswordForm.tsx';
import { LoginHistory } from '../components/profile/LoginHistory.tsx';
import { PersonalDetailsForm } from '../components/profile/PersonalDetailsForm.tsx';
import { ProfileHeader } from '../components/profile/ProfileHeader.tsx';

export function ProfilePage() {
  const { data, error, reload, setData } = useApi<Profile>('/profile');
  const { setUser } = useAuth();

  const onUserChanged = (user: PublicUser) => {
    setUser(user);
    setData((current) => (current ? { ...current, user } : current));
  };

  if (error) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={480} />;

  return (
    <Page title="Profile" description="Manage your name, email, photo and sign-in activity.">
      <ProfileHeader user={data.user} onChanged={onUserChanged} />
      <CardGrid from="lg" sx={{ alignItems: 'start' }}>
        <PersonalDetailsForm user={data.user} onSaved={onUserChanged} />
        <EmailForm user={data.user} onSaved={onUserChanged} />
        <PasswordForm onChanged={() => void reload()} />
      </CardGrid>
      <LoginHistory items={data.loginHistory} activeSessions={data.activeSessions} onChanged={() => void reload()} />
    </Page>
  );
}
