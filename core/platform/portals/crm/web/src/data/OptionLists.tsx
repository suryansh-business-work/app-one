/**
 * CRM › Data › Option lists: the organization's managed picklists (amenities, event types, …), one tab each, that
 * lead select fields read their options from ("Other" is always offered last).
 */
import { Empty, FormDialog, FormText, Loading, notifyError, notifySuccess, Problem, UrlTabs, useConfirm, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { optionListSchema } from '../schemas.ts';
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
            The choices your lead form offers. A dynamic field can take its choices from any list here. Order entries or switch them off; "Other" is always offered last.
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
            const list = lists.find((l) => l.key === key)!;
            return (
              <Stack spacing={1.5} sx={{ pt: 2 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
                    {list.description || `Key: ${list.key}`}
                  </Typography>
                  <Button size="small" startIcon={<EditOutlinedIcon />} onClick={() => setDialog({ list })}>Edit list</Button>
                  {!list.builtIn && <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} onClick={() => void remove(list)}>Delete list</Button>}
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
  const form = useSchemaForm(optionListSchema, {
    defaultValues: { name: list?.name ?? '', key: '', itemName: list?.itemName ?? '', description: list?.description ?? '', starter: '' },
    onSubmit: async ({ key, starter, ...values }) => {
      if (list) await updateOptionList(org.slug, list.key, values);
      else await createOptionList(org.slug, { ...values, key: key || undefined, starter });
      onSaved();
    },
  });
  return (
    <FormDialog title={list ? 'Edit list' : 'New list'} submitLabel={list ? 'Save' : 'Create'} form={form} onClose={onClose}>
      <FormText name="name" label="Name" required autoFocus hint="e.g. Amenities" />
      {!list && (
        <FormText
          name="key" label="Key" placeholder={slugify(form.watch('name')) || 'amenities'}
          hint="How lead fields name the list. Made from the name when left blank; it cannot change later."
        />
      )}
      <FormText name="itemName" label="One entry is called" placeholder="option" hint='For "Add <entry>", e.g. amenity' />
      <FormText name="description" label="Description" />
      {!list && <FormText name="starter" label="Starter entries" multiline minRows={4} hint='One per line, saved in this order. "Other" is always offered, so it need not be listed.' />}
    </FormDialog>
  );
}
