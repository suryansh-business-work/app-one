import { Tab, Tabs } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { useApi, type FileEntry } from '../api.ts';
import { Page } from '../components/Page.tsx';
import { FileBrowser } from '../components/FileBrowser.tsx';
import { AccountRulesCard, StandardLoginPageCard } from '../components/platform/LoginPageCard.tsx';
import { SettingsForm } from '../components/SettingsForm.tsx';

export function ConfigurationPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'settings' ? 'settings' : 'files';
  const { data, error, reload } = useApi<FileEntry[]>('/files');
  const configFiles = data ? data.filter((file) => file.group !== 'Standards') : null;

  return (
    <Page title="Configuration" description="The files and settings the create-app skill works with, and how this app looks to people who sign in.">
      <Tabs value={tab} onChange={(_, value: string) => setParams(value === 'settings' ? { tab: 'settings' } : {})}>
        <Tab value="files" label="Files" />
        <Tab value="settings" label="Portal settings" />
      </Tabs>
      {tab === 'files' ? (
        <FileBrowser files={configFiles} error={error} emptyMessage="No configuration files match the filter." onSaved={() => void reload()} />
      ) : (
        <>
          <StandardLoginPageCard />
          <AccountRulesCard />
          <SettingsForm />
        </>
      )}
    </Page>
  );
}
