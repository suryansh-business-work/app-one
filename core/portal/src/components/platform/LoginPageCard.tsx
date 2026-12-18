import { Box, Button, Card, CardContent, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import type { Org } from './shared.tsx';

function SetupCard({ title, text, to, action }: Readonly<{ title: string; text: string; to: string; action: string }>) {
  return (
    <Card>
      <CardContent sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
        <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
          <Typography variant="h6" component="h3">{title}</Typography>
          <Typography variant="body2" color="text.secondary">{text}</Typography>
        </Box>
        <Button variant="outlined" component={Link} to={to}>{action}</Button>
      </CardContent>
    </Card>
  );
}

/** The way from an organization to the setup of its own login page. */
export function LoginPageCard({ org }: Readonly<{ org: Org }>) {
  return (
    <SetupCard
      title="Login page" to={`/organizations/${org.slug}/login-page`} action="Set up login page"
      text="A sign-in page with its own link, pictures, words, logo and colour. Its owners and admins can change it too, from My organizations."
    />
  );
}

/** The same for the page everyone else sees. */
export function StandardLoginPageCard() {
  return (
    <SetupCard
      title="Standard login page" to="/config/login-page" action="Set up login page"
      text="The picture, for light and dark mode, and the words on it, for everyone who signs in without an organization’s own link."
    />
  );
}
