/**
 * Where the upload settings went: the Uploads portal owns the rules for sizes, formats and crops, and really applies
 * them. What was saved here before is still shown, so it can be set again there; nothing reads it any more.
 */
import { ActionButton, Card, KeyValues, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { allPath, list, num, str, type Page } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';

const SURFACES: Record<string, string> = { portals: 'Portals', mobile: 'Mobile app', web: 'Web app' };
const mb = (v: unknown) => (num(v) === null ? '—' : `${num(v)} MB`);
const names = (v: unknown) => list(v).join(', ') || '—';

export function UploadSettings({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const old = useApi<Page>(allPath(org.slug, 'upload-settings'));
  const uploads = session.apps.find((a) => a.id === 'uploads');
  const link = (label: string, section: string) => (
    <ActionButton
      label={label}
      href={uploads && `${uploads.url.replace(/\/+$/, '')}/o/${encodeURIComponent(org.slug)}/${section}`}
      disabledReason={uploads ? null : 'The Uploads portal is not available here'}
    />
  );
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The rules for files moved to the Uploads portal, which checks every upload against them." />
      <Card title="Set them in Uploads">
        <Typography variant="body2" sx={{ mb: 1.5 }}>Allowed sizes and formats are under Upload rules, the crops people choose from under Crop presets.</Typography>
        <Stack direction="row" spacing={1}>
          {link('Open upload rules', 'rules')}
          {link('Open crop presets', 'presets')}
        </Stack>
      </Card>
      <Card title="Saved here before">
        {old.error ? <Problem error={old.error} retry={old.reload} /> : !old.data ? <Loading /> : old.data.items.length === 0 ? <Empty>Nothing was saved here.</Empty> : (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">Nothing uses these values any more. Set the ones you still want in Uploads.</Typography>
            {old.data.items.map(({ id, values: v }) => (
              <Stack key={id} spacing={1}>
                <Typography variant="subtitle2">{SURFACES[str(v.surface)] ?? str(v.surface)}</Typography>
                <KeyValues items={[['Largest image', mb(v.maxImageMb)], ['Largest video', mb(v.maxVideoMb)], ['Image formats', names(v.imageFormats)], ['Video formats', names(v.videoFormats)]]} />
              </Stack>
            ))}
          </Stack>
        )}
      </Card>
    </Stack>
  );
}
