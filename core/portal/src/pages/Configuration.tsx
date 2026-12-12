import { Stack, Tab, Tabs, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { useApi, type FileEntry } from '../api.ts';
import { FileBrowser } from '../components/FileBrowser.tsx';
import { SettingsForm } from '../components/SettingsForm.tsx';

export function ConfigurationPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'settings' ? 'settings' : 'files';
  const { data, error, reload } = useApi<FileEntry[]>('/files');
  const configFiles = data ? data.filter((file) => file.group !== 'Standards') : null;

  return (
    <Stack spacing={2}>
      <Typography variant="h4" component="h2" sx={{ fontWeight: 600 }}>Configuration</Typography>
      <Tabs value={tab} onChange={(_, value: string) => setParams(value === 'settings' ? { tab: 'settings' } : {})}>
        <Tab value="files" label="Files" />
        <Tab value="settings" label="Portal settings" />
      </Tabs>
      {tab === 'files' ? (
        <FileBrowser files={configFiles} error={error} emptyMessage="No configuration files match the filter." onSaved={() => void reload()} />
      ) : (
        <SettingsForm />
      )}
    </Stack>
  );
}
