/** One setup list as a table: open an entry to change it, add one, or remove one nobody uses. */
import { DataTable, errorMessage, formatMoney, notifyError, notifySuccess, StatusChip, useConfirm, type DataColumn } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { EntryDialog } from './EntryDialog.tsx';
import { isNamed, labelIn, removeEntry, type Entry, type Field, type List, type Sources } from './lists.ts';

const TYPE = { money: 'number', whole: 'number', days: 'number', switch: 'boolean' } as const;

function columnOf(f: Field, choices: Sources): DataColumn<Entry> {
  const value = (e: Entry) => (f.holds === 'pick' ? labelIn(choices(f.from!, String(e.values[f.key])), e.values[f.key]) : e.values[f.key]);
  return { field: f.key, header: f.label, type: TYPE[f.holds as keyof typeof TYPE] ?? 'text', hidden: f.extra, value, render: f.holds === 'money' ? (e) => formatMoney(e.values[f.key] as number | null) : undefined };
}

type Props = Readonly<{ org: string; list: List; entries: Entry[]; choices: Sources; reload: () => void }>;

export function ListTable({ org, list, entries, choices, reload }: Props) {
  const confirm = useConfirm();
  const [open, setOpen] = useState<Entry | 'new' | null>(null);
  const named = isNamed(list.kind);
  const fixed = list.kind === 'employment-type';
  const titleOf = (e: Entry) => (list.kind === 'leave-terms' ? list.fields.slice(0, 2).map((f) => labelIn(choices(f.from!), e.values[f.key])).join(', ') : e.name);

  const remove = async (entry: Entry) => {
    const title = titleOf(entry);
    if (!(await confirm({ title: `Remove “${title}”?`, message: 'It is no longer offered. Nothing that already happened changes.', confirmLabel: 'Remove', destructive: true }))) return;
    try {
      await removeEntry(org, list.kind, entry.id);
      notifySuccess(`“${title}” is removed.`);
      reload();
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };

  const columns: DataColumn<Entry>[] = [
    ...(named || fixed ? [{ field: 'name', header: 'Name', hideable: false }] : []),
    ...list.fields.map((f) => columnOf(f, choices)),
    ...(list.kind === 'leave-terms' ? [] : [{ field: 'people', header: 'People', type: 'number' as const }]),
    ...(fixed ? [] : [{ field: 'active', header: 'In use', type: 'boolean' as const, render: (e: Entry) => <StatusChip label={e.active ? 'In use' : 'Off'} tone={e.active ? 'good' : 'neutral'} /> }]),
    {
      field: 'actions', header: 'Actions', type: 'actions', render: (e) => (
        <Stack direction="row" spacing={1}>
          <Button size="small" color="inherit" variant="outlined" aria-label={`Edit ${titleOf(e)}`} onClick={() => setOpen(e)}>Edit</Button>
          {!fixed && <Button size="small" color="error" aria-label={`Remove ${titleOf(e)}`} onClick={() => void remove(e)}>Remove</Button>}
        </Stack>
      ),
    },
  ];
  return (
    <Stack spacing={1.5}>
      <Typography color="text.secondary">{list.about}</Typography>
      <DataTable
        tableId={`hr-setup-${list.kind}`} ariaLabel={list.title} columns={columns} rows={entries} getRowId={(e) => e.id} rowLabel={titleOf} savedViews={false}
        emptyText={`No ${list.one} yet.`} toolbarActions={fixed ? undefined : <Button variant="contained" color="inherit" onClick={() => setOpen('new')}>{`New ${list.one}`}</Button>}
      />
      {open && (
        <EntryDialog
          org={org} list={list} entry={open === 'new' ? null : { ...open, name: titleOf(open) }} choices={choices} onClose={() => setOpen(null)}
          onDone={() => { setOpen(null); notifySuccess('Saved.'); reload(); }}
        />
      )}
    </Stack>
  );
}
