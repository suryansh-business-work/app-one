/**
 * The library's folders: pick one to see its files, and create, rename, move or delete folders. Under them, the other
 * portals with the lists their files hang on.
 */
import { errorMessage, FormDialog, notifyError, notifySuccess, request, useConfirm } from '@dashapp/platform-ui';
import CreateNewFolder from '@mui/icons-material/CreateNewFolder';
import FolderIcon from '@mui/icons-material/Folder';
import MoreVert from '@mui/icons-material/MoreVert';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { libraryApi, listName, portalName, useLibrary, type Folder, type Folders } from './api.ts';
import { FolderSelect, treeRows } from './FormBits.tsx';

type Asked = { folder: Folder | null; name: string; parent: string };
/** A place in another portal: all of its files, or those of one list (`none`: no record holds them). */
export type Spot = { portal: string; module: string };
type Props = Readonly<{ folders: Folders; value: string; onPick: (id: string) => void; spot: Spot; onSpot: (spot: Spot) => void; onChanged: () => void }>;

function FolderDialog({ asked, folders, onClose, onDone }: Readonly<{ asked: Asked; folders: Folder[]; onClose: () => void; onDone: () => void }>) {
  const { org } = useLibrary();
  const [name, setName] = useState(asked.name);
  const [parent, setParent] = useState(asked.parent);
  const [problem, setProblem] = useState('');
  const old = asked.folder;
  return (
    <FormDialog
      title={old ? `Change “${old.name}”` : 'New folder'}
      submitLabel={old ? 'Save' : 'Create'}
      maxWidth="xs"
      onClose={onClose}
      onFieldErrors={(f) => setProblem(f.name ?? '')}
      onSubmit={async () => {
        if (!name.trim()) return setProblem('Enter a name.');
        const body = { name: name.trim(), parent: parent || null };
        await (old ? request(libraryApi(org, `/folders/${old.id}`), { method: 'PUT', body }) : request(libraryApi(org, '/folders'), { method: 'POST', body }));
        notifySuccess(old ? 'Folder saved.' : 'Folder created.');
        onDone();
      }}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} error={Boolean(problem)} helperText={problem} required autoFocus slotProps={{ htmlInput: { maxLength: 80 } }} />
      <FolderSelect label="Inside" folders={folders} value={parent} onChange={setParent} without={old?.id} />
    </FormDialog>
  );
}

export function FolderTree({ folders, value, onPick, spot, onSpot, onChanged }: Props) {
  const { org, session } = useLibrary();
  const confirm = useConfirm();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [menu, setMenu] = useState<{ folder: Folder; at: HTMLElement } | null>(null);

  const ask = (next: Asked) => {
    setMenu(null);
    setAsked(next);
  };
  const remove = async (folder: Folder) => {
    setMenu(null);
    const yes = await confirm({ title: `Delete “${folder.name}”?`, message: 'Only the folder goes away. What is in it moves one level up.', confirmLabel: 'Delete folder', destructive: true });
    if (!yes) return;
    try {
      await request(libraryApi(org, `/folders/${folder.id}`), { method: 'DELETE' });
      notifySuccess('Folder deleted.');
      onPick(folder.parent ?? '');
      onChanged();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  const away = spot.portal !== '';
  const row = (key: string, label: string, selected: boolean, onClick: () => void, deep = false) => (
    <ListItem disablePadding key={key}>
      <ListItemButton dense selected={selected} onClick={onClick} sx={{ pl: deep ? 4 : 2 }}>
        <ListItemText primary={label} slotProps={{ primary: { noWrap: true } }} />
      </ListItemButton>
    </ListItem>
  );

  return (
    <Box component="nav" aria-label="Folders">
      <Stack direction="row" sx={{ alignItems: 'center', px: 1 }}>
        <Typography variant="h2" sx={{ flexGrow: 1 }}>Folders</Typography>
        <Tooltip title="New folder">
          <IconButton size="small" aria-label="New folder" onClick={() => ask({ folder: null, name: '', parent: value === 'top' ? '' : value })}><CreateNewFolder fontSize="small" /></IconButton>
        </Tooltip>
      </Stack>
      <List dense disablePadding>
        {row('', 'All files', !away && value === '', () => onPick(''))}
        {row('top', `Not in a folder (${folders.top})`, !away && value === 'top', () => onPick('top'))}
        {treeRows(folders.items).map(({ folder, depth }) => (
          <ListItem
            key={folder.id}
            disablePadding
            secondaryAction={folder.canChange && <IconButton size="small" edge="end" aria-label={`Actions for ${folder.name}`} onClick={(e) => setMenu({ folder, at: e.currentTarget })}><MoreVert fontSize="small" /></IconButton>}
          >
            <ListItemButton dense selected={!away && value === folder.id} onClick={() => onPick(folder.id)} sx={{ pl: 2 + depth * 1.5 }}>
              <FolderIcon fontSize="small" color="disabled" sx={{ mr: 1 }} />
              <ListItemText primary={`${folder.name} (${folder.files})`} slotProps={{ primary: { noWrap: true } }} />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
      {folders.portals.length > 0 && (
        <>
          <Typography variant="h2" id="uploads-places" sx={{ px: 1, mt: 2 }}>Other portals</Typography>
          <List dense disablePadding aria-labelledby="uploads-places">
            {folders.portals.flatMap((p) => [
              row(p.portal, `${portalName(session, p.portal)} (${p.files})`, spot.portal === p.portal && !spot.module, () => onSpot({ portal: p.portal, module: '' })),
              ...p.modules.map((m) => {
                const module = m.module ?? 'none';
                const label = m.module ? listName(m.module) : 'Not linked to a record';
                return row(`${p.portal}/${module}`, `${label} (${m.files})`, spot.portal === p.portal && spot.module === module, () => onSpot({ portal: p.portal, module }), true);
              }),
            ])}
          </List>
        </>
      )}
      {menu && (
        <Menu open anchorEl={menu.at} onClose={() => setMenu(null)}>
          <MenuItem onClick={() => ask({ folder: null, name: '', parent: menu.folder.id })}>New folder inside</MenuItem>
          <MenuItem onClick={() => ask({ folder: menu.folder, name: menu.folder.name, parent: menu.folder.parent ?? '' })}>Rename or move</MenuItem>
          <MenuItem onClick={() => void remove(menu.folder)}>Delete</MenuItem>
        </Menu>
      )}
      {asked && <FolderDialog asked={asked} folders={folders.items} onClose={() => setAsked(null)} onDone={() => { setAsked(null); onChanged(); }} />}
    </Box>
  );
}
