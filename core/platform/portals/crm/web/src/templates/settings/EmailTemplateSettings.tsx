/**
 * CRM › Settings › Email: the brand images, theme and AI instructions every CRM email uses, the sender, and incoming emails, as tabs
 * kept in `?selectedtab=`.
 */
import { Loading, Problem, SectionHeader, sectionPath, UrlTabs, usePortal } from '@dashapp/platform-ui';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmailSettings } from '../../EmailSettings.tsx';
import { getSettings, type EmailSettingsView } from '../api.ts';
import { BrandAssets } from './BrandAssets.tsx';
import { IncomingMail } from './IncomingMail.tsx';
import { PromptsPanel } from './PromptsPanel.tsx';
import { ThemePanel } from './ThemePanel.tsx';

export function EmailTemplateSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const [view, setView] = useState<EmailSettingsView | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setView(await getSettings(org.slug));
    } catch (e) {
      setError(e instanceof Error ? e : new Error('Email settings could not be loaded.'));
    }
  }, [org.slug]);
  useEffect(() => { void load(); }, [load]);

  const body = () => {
    if (error) return <Problem error={error} retry={() => void load()} />;
    if (!view) return <Loading label="Loading email settings" />;
    return (
      <UrlTabs
        label="Email settings"
        items={[
          { value: 'assets', label: 'Logos & Images', count: view.assets.length || null, content: <BrandAssets view={view} onChange={setView} reload={load} /> },
          { value: 'theme', label: 'Theme Configuration', content: <ThemePanel view={view} onSaved={load} /> },
          { value: 'prompts', label: 'Prompt Injection', content: <PromptsPanel /> },
          { value: 'sender', label: 'Sender', content: <EmailSettings title="Sender" /> },
          { value: 'incoming', label: 'Incoming', content: <IncomingMail /> },
        ]}
      />
    );
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title === 'Email' ? 'Email settings' : title}
        description="The brand images, theme and AI instructions every CRM email uses."
        actions={<Button startIcon={<ArrowBackIcon />} color="inherit" onClick={() => navigate(sectionPath(org.slug, 'email-templates'))}>Email templates</Button>}
      />
      {view && !view.canManage && <Alert severity="info">Only owners and admins can change the email settings.</Alert>}
      {body()}
    </Stack>
  );
}
