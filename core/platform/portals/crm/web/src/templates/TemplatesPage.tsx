/**
 * CRM › Email templates: the list (`/o/:org/email-templates`) and one template's editor
 * (`/o/:org/email-templates/:id`). Duncit's `pages/email-templates`.
 */
import {
  DataTable, formatDateTime, notifyError, notifySuccess, SectionHeader, sectionPath, StatusChip, useConfirm, usePortal, type DataColumn, type TableQuery,
} from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AUDIENCE_LABEL, audienceLabel, deleteTemplate, listTemplates, type TemplateRow } from './api.ts';
import { CreateTemplateDialog } from './CreateTemplateDialog.tsx';
import { EmailTemplateSettings } from './settings/EmailTemplateSettings.tsx';
import { TemplateEditor } from './TemplateEditor.tsx';

const SECTION = 'email-templates';

/** The template id in the path, if the editor is open. */
export function templateIdOf(pathname: string, org: string): string | null {
  const base = `${sectionPath(org, SECTION)}/`;
  if (!pathname.startsWith(base)) return null;
  const rest = decodeURIComponent(pathname.slice(base.length).split('/')[0] ?? '');
  return rest || null;
}

export function TemplatesPage({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { pathname } = useLocation();
  const id = templateIdOf(pathname, org.slug);
  // Duncit's /email-templates/settings path also opens the settings.
  if (id === 'settings') return <EmailTemplateSettings title="Email settings" />;
  return id ? <TemplateEditor key={id} id={id} /> : <TemplatesList title={title} />;
}

const options = Object.entries(AUDIENCE_LABEL).map(([value, label]) => ({ value, label }));

export function TemplatesList({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const refetch = useRef<(() => void) | null>(null);
  const [creating, setCreating] = useState(false);
  const open = useCallback((id: string) => navigate(`${sectionPath(org.slug, SECTION)}/${encodeURIComponent(id)}`), [navigate, org.slug]);

  const remove = useCallback(async (row: TemplateRow) => {
    const yes = await confirm({ title: 'Delete template', message: `Delete "${row.name}"? This cannot be undone.`, confirmLabel: 'Delete', destructive: true });
    if (!yes) return;
    try {
      await deleteTemplate(org.slug, row);
      notifySuccess('Template deleted');
      refetch.current?.();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Deleting failed');
    }
  }, [confirm, org.slug]);

  const columns = useMemo<DataColumn<TemplateRow>[]>(() => [
    {
      field: 'name', header: 'Name', hideable: false, minWidth: 200,
      render: (r) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.name}</Typography>
          {r.description && <Typography variant="caption" color="text.secondary">{r.description}</Typography>}
        </Box>
      ),
    },
    { field: 'slug', header: 'Slug', render: (r) => <Box component="code" sx={{ fontSize: 12 }}>{r.slug}</Box> },
    { field: 'audience', header: 'For', type: 'enum', options, render: (r) => <StatusChip label={audienceLabel(r.audience)} tone={r.audience === 'static' ? 'neutral' : 'info'} /> },
    { field: 'subject', header: 'Subject', minWidth: 220 },
    { field: 'active', header: 'Active', type: 'boolean', render: (r) => <StatusChip label={r.active ? 'Active' : 'Off'} tone={r.active ? 'good' : 'neutral'} /> },
    { field: 'updatedAt', header: 'Updated', type: 'datetime', render: (r) => formatDateTime(r.updatedAt) },
    { field: 'createdAt', header: 'Created', type: 'datetime', hidden: true, render: (r) => formatDateTime(r.createdAt) },
    {
      field: 'actions', header: 'Actions', type: 'actions', align: 'right',
      render: (r) => (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Tooltip title="Edit"><IconButton size="small" aria-label={`Edit ${r.name}`} onClick={(e) => { e.stopPropagation(); open(r.id); }}><EditOutlinedIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete ${r.name}`} onClick={(e) => { e.stopPropagation(); void remove(r); }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
        </Stack>
      ),
    },
  ], [open, remove]);

  const fetchRows = useCallback((query: TableQuery, signal: AbortSignal) => listTemplates(org.slug, query, signal), [org.slug]);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="CRM outreach templates in MJML, with lead variables. Open one to edit and preview it."
        actions={(
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" color="inherit" startIcon={<SettingsOutlinedIcon />} onClick={() => navigate(sectionPath(org.slug, 'email-settings'))}>Settings</Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>New template</Button>
          </Stack>
        )}
      />
      <DataTable<TemplateRow>
        tableId="crm-email-templates"
        ariaLabel="Email templates"
        columns={columns}
        fetchRows={fetchRows}
        getRowId={(r) => r.id}
        rowLabel={(r) => r.name}
        onRowClick={(r) => open(r.id)}
        defaultSort={{ field: 'name', dir: 'asc' }}
        searchPlaceholder="Search name, slug or subject"
        emptyText={'No templates yet. Click "New template" to create your first one.'}
        refetchRef={refetch}
      />
      {creating && <CreateTemplateDialog onClose={() => setCreating(false)} onCreated={(t) => { setCreating(false); notifySuccess('Template created'); open(t.id); }} />}
    </Stack>
  );
}
