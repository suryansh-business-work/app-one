import ArrowBack from '@mui/icons-material/ArrowBack';
import { Alert, Button, Chip, Link as MuiLink, Skeleton, Typography } from '@mui/material';
import { Link, useParams } from 'react-router-dom';
import type { LoginPageView } from '../../server/platform/loginPages.ts';
import { useApi } from '../api.ts';
import { Page } from '../components/Page.tsx';
import { LoginPageForm } from '../components/platform/loginPage/LoginPageForm.tsx';
import { OrgLogo } from '../components/platform/shared.tsx';
import { formatDateTime } from '../dates.tsx';

/** The setup of an organization's own login page, for its owners and admins and for platform admins. */
export function LoginPageSetupPage({ back }: Readonly<{ back: string }>) {
  const { slug = '' } = useParams();
  const { data, error, reload, setData } = useApi<LoginPageView>(`/platform/orgs/${encodeURIComponent(slug)}/login-page`);

  return (
    <Page
      width="wide" title="Login page"
      back={(
        <MuiLink component={Link} to={`${back}/${slug}`} variant="body2" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minHeight: 32 }}>
          <ArrowBack sx={{ fontSize: 18 }} />{data?.org.name ?? 'Back'}
        </MuiLink>
      )}
      icon={data && <OrgLogo name={data.org.name} logoUrl={data.org.logoUrl} size={52} />}
      actions={<Button component={Link} to={`${back}/${slug}/login-page/portals`} variant="outlined">Look for each portal</Button>}
      badge={data && <Chip label={data.settings.enabled ? 'On' : 'Off'} color={data.settings.enabled ? 'success' : 'default'} variant="outlined" />}
      description={<>
        A sign-in page with your own image, words, logo and colour, on its own link.
        {data?.updatedAt && <Typography variant="body2">Last changed {formatDateTime(data.updatedAt)} by {data.updatedBy}</Typography>}
      </>}
    >
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={420} />}
      {data && <LoginPageForm key={data.org.slug} view={data} onView={setData} />}
    </Page>
  );
}
