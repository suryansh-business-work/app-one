/**
 * CRM › Data › Option lists: the organization's managed picklists (amenities, event types, …), one tab each, that
 * lead select fields read their options from ("Other" is always offered last). Duncit's Data › Venues pages, with
 * their venue lists made generic: any list, created here, optionally filled from starter entries.
 */
import { Empty, Loading, notifyError, notifySuccess, Problem, UrlTabs, useConfirm, usePortal } from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { createOptionList, deleteOptionList, listOptionLists, slugify, updateOptionList, type OptionList } from './api.ts';
import { ManagedOptionList } from './ManagedOptionList.tsx';

export function OptionLists({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [lists, setLists] = useState<OptionList[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ list: OptionList | null } | null>(null);

  const reload = useCallback(async () => {
    try {
      setLists((await listOptionLists(org.slug)).items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Loading failed');
    }
  }, [org.slug]);

  useEffect(() => { void reload(); }, [reload]);

  const remove = async (list: OptionList) => {
    const yes = await confirm({
      title: `Delete the list "${list.name}"?`,
      message: 'Its entries go with it. Existing leads keep their entries; lead forms stop offering them.',
      confirmLabel: 'Delete', destructive: true,
    });
    if (!yes) return;
    try {
      await deleteOptionList(org.slug, list.key);
      notifySuccess('List deleted');
      await reload();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Deleting failed');
    }
  };

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <ListAltOutlinedIcon color="primary" />
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography component="h1" variant="h1">{title}</Typography>
          <Typography variant="body2" color="text.secondary">
            Picklists the lead forms offer as checkboxes and selects (e.g. amenities, event types). Order and switch entries off here; "Other" is always offered last.
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ list: null })}>New list</Button>
      </Stack>
      {error && <Problem error={new Error(error)} retry={() => void reload()} />}
      {!lists && !error && <Loading />}
      {lists?.length === 0 && <Empty>No option lists yet. Click "New list" to create your first one.</Empty>}
      {lists && lists.length > 0 && (
        <UrlTabs
          label="Option lists"
          param="list"
          items={lists.map((l) => ({ value: l.key, label: l.name, count: l.count }))}
        >
          {(key) => {
            const list = lists.find((l) => l.key === key);
            if (!list) return null;
            return (
              <Stack spacing={1.5} sx={{ pt: 2 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
                    {list.description || `Key: ${list.key}`}
                  </Typography>
                  <Button size="small" startIcon={<EditOutlinedIcon />} onClick={() => setDialog({ list })}>Edit list</Button>
                  <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} onClick={() => void remove(list)}>Delete list</Button>
                </Stack>
                <ManagedOptionList key={list.key} list={list} onChanged={() => void reload()} />
              </Stack>
            );
          }}
        </UrlTabs>
      )}
      {dialog && (
        <OptionListDialog
          list={dialog.list}
          onClose={() => setDialog(null)}
          onSaved={() => { setDialog(null); notifySuccess(dialog.list ? 'List saved' : 'List created'); void reload(); }}
        />
      )}
    </Stack>
  );
}

/** Create a list (name, key, the word for one entry, description, starter entries) or edit one (the key stays). */
export function OptionListDialog({ list, onClose, onSaved }: Readonly<{ list: OptionList | null; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const [name, setName] = useState(list?.name ?? '');
  const [key, setKey] = useState('');
  const [itemName, setItemName] = useState(list?.itemName ?? '');
  const [description, setDescription] = useState(list?.description ?? '');
  const [starter, setStarter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (list) await updateOptionList(org.slug, list.key, { name: name.trim(), itemName: itemName.trim(), description: description.trim() });
      else {
        await createOptionList(org.slug, {
          name: name.trim(), key: key.trim() || undefined, itemName: itemName.trim(), description: description.trim(),
          starter: starter.split('\n').map((s) => s.trim()).filter(Boolean),
        });
      }
      onSaved();
    } catch (e) {
      setFields((e as { fields?: Record<string, string> }).fields ?? {});
      setError(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="option-list-title">
      <DialogTitle id="option-list-title">{list ? 'Edit list' : 'New list'}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        <Stack spacing={2} sx={{ mt: 0.5 }}>
          <TextField size="small" label="Name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} error={Boolean(fields.name)} helperText={fields.name ?? 'e.g. Amenities'} />
          {!list && (
            <TextField
              size="small" label="Key" value={key} onChange={(e) => setKey(e.target.value)} placeholder={slugify(name) || 'amenities'}
              error={Boolean(fields.key)} helperText={fields.key ?? 'How lead fields name the list. Made from the name when left blank; it cannot change later.'}
            />
          )}
          <TextField size="small" label="One entry is called" value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="option" helperText='For "Add <entry>", e.g. amenity' />
          <TextField size="small" label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
          {!list && (
            <TextField
              label="Starter entries" multiline minRows={4} value={starter} onChange={(e) => setStarter(e.target.value)}
              helperText='One per line, saved in this order. "Other" is always offered, so it need not be listed.'
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy || !name.trim()}>{busy ? 'Saving…' : list ? 'Save' : 'Create'}</Button>
      </DialogActions>
    </Dialog>
  );
}
