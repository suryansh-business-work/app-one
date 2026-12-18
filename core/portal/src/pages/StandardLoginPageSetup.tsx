import ArrowBack from '@mui/icons-material/ArrowBack';
import { Alert, Button, Link as MuiLink, Skeleton, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import type { StandardPageView } from '../../server/platform/standardLoginPage.ts';
import { useApi } from '../api.ts';
import { Page } from '../components/Page.tsx';
import { StandardPageForm } from '../components/platform/loginPage/StandardPageForm.tsx';
import { formatDateTime } from '../dates.tsx';

/** The picture and words of /signin, for super-admins. */
export function StandardLoginPageSetupPage() {
  const { data, error, reload, setData } = useApi<StandardPageView>('/platform/login-page');
  return (
    <Page
      width="wide" title="Standard login page"
      back={(
        <MuiLink component={Link} to="/config?tab=settings" variant="body2" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minHeight: 32 }}>
          <ArrowBack sx={{ fontSize: 18 }} />Portal settings
        </MuiLink>
      )}
      description={<>
        What everyone sees who does not come through an organization’s own link.
        {data?.updatedAt && <Typography variant="body2">Last changed {formatDateTime(data.updatedAt)} by {data.updatedBy}</Typography>}
      </>}
    >
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={420} />}
      {data && <StandardPageForm view={data} onView={setData} />}
    </Page>
  );
}
