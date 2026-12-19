/** For people who were not given tracking access (yet). */
import { Card, sectionPath, t, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { Link } from 'react-router-dom';
import type { Me } from './api.ts';

export function NoAccess({ me }: Readonly<{ me: Me }>) {
  const { org } = usePortal();
  return (
    <Card title={t('You do not track time')}>
      <Typography variant="body2" sx={{ mb: me.manages ? 2 : 0 }}>
        {me.manages
          ? t('Nothing is recorded about you. Give yourself access on the People page if you want to track your own time too.')
          : t('Nothing is recorded about you. Ask an owner or admin of {{org}} for access if you should track your time.', { org: org.name })}
      </Typography>
      {me.manages && <Button component={Link} to={sectionPath(org.slug, 'people')} variant="outlined" color="inherit">{t('Open People')}</Button>}
    </Card>
  );
}
