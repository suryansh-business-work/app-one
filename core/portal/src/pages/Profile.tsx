import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import type { Profile } from '../../server/profile.ts';
import { useApi, type PublicUser } from '../api.ts';
import { useAuth } from '../auth.tsx';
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
    <Stack spacing={2} sx={{ maxWidth: 1100 }}>
      <Box>
        <Typography variant="h4" component="h2">Profile</Typography>
        <Typography color="text.secondary">Manage your name, email, photo and sign-in activity.</Typography>
      </Box>
      <ProfileHeader user={data.user} onChanged={onUserChanged} />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2, alignItems: 'start' }}>
        <PersonalDetailsForm user={data.user} onSaved={onUserChanged} />
        <EmailForm user={data.user} onSaved={onUserChanged} />
        <PasswordForm onChanged={() => void reload()} />
      </Box>
      <LoginHistory items={data.loginHistory} activeSessions={data.activeSessions} onChanged={() => void reload()} />
    </Stack>
  );
}
