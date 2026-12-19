/** The person's own chats beside the conversation: search, pin, rename, archive and delete. */
import { Empty, FormDialog, FormText, Problem, rules, type useApi, useConfirm, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import MoreVert from '@mui/icons-material/MoreVert';
import PushPin from '@mui/icons-material/PushPin';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { changeChat, deleteChat, type Chat } from './api.ts';
import { useAct, when } from './common.tsx';

type Props = Readonly<{
  chats: ReturnType<typeof useApi<Chat[]>>;
  open: string;
  onOpen: (chat: string) => void;
  q: string;
  onSearch: (q: string) => void;
  archived: boolean;
  onArchived: (archived: boolean) => void;
}>;

export function Chats({ chats, open, onOpen, q, onSearch, archived, onArchived }: Props) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const { act } = useAct();
  const [menu, setMenu] = useState<{ chat: Chat; anchor: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<Chat | null>(null);

  const change = async (chat: Chat, body: Partial<Pick<Chat, 'pinned' | 'archived'>>, done: string) => {
    setMenu(null);
    if (await act(() => changeChat(org.slug, chat.id, body), done)) chats.reload();
  };
  const remove = async (chat: Chat) => {
    setMenu(null);
    const yes = await confirm({ title: `Delete “${chat.title}”?`, message: 'Its questions and answers are gone for good, saved answers too.', confirmLabel: 'Delete', destructive: true });
    if (yes && await act(() => deleteChat(org.slug, chat.id), 'Chat deleted.')) {
      if (chat.id === open) onOpen('');
      chats.reload();
    }
  };

  return (
    <Stack spacing={1} component="nav" aria-label="Chats">
      <Button variant="contained" color="inherit" size="small" onClick={() => onOpen('')}>New chat</Button>
      <TextField size="small" type="search" label="Search chats" value={q} onChange={(e) => onSearch(e.target.value)} />
      {chats.error && <Problem error={chats.error} retry={chats.reload} />}
      {chats.data?.length === 0 && <Empty>{q ? 'No chat fits.' : archived ? 'No archived chats.' : 'Your chats appear here. Only you see them.'}</Empty>}
      <List dense disablePadding sx={{ overflowY: 'auto', maxHeight: { md: '60vh' } }}>
        {chats.data?.map((chat) => (
          <ListItem
            key={chat.id} disablePadding
            secondaryAction={<IconButton size="small" edge="end" aria-label={`Actions for ${chat.title}`} onClick={(e) => setMenu({ chat, anchor: e.currentTarget })}><MoreVert fontSize="small" /></IconButton>}
          >
            <ListItemButton selected={chat.id === open} onClick={() => onOpen(chat.id)}>
              <ListItemText
                primary={<>{chat.pinned && <PushPin titleAccess="Pinned" sx={{ fontSize: 14, mr: 0.5, verticalAlign: 'text-bottom' }} />}{chat.title}</>}
                secondary={when(chat.updatedAt)} slotProps={{ primary: { noWrap: true } }}
              />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
      <Button size="small" color="inherit" onClick={() => onArchived(!archived)}>{archived ? 'Back to chats' : 'Archived chats'}</Button>
      {menu && (
        <Menu open anchorEl={menu.anchor} onClose={() => setMenu(null)}>
          <MenuItem onClick={() => void change(menu.chat, { pinned: !menu.chat.pinned }, menu.chat.pinned ? 'Chat unpinned.' : 'Chat pinned.')}>{menu.chat.pinned ? 'Unpin' : 'Pin'}</MenuItem>
          <MenuItem onClick={() => { setRenaming(menu.chat); setMenu(null); }}>Rename</MenuItem>
          <MenuItem onClick={() => void change(menu.chat, { archived: !archived }, archived ? 'Chat restored.' : 'Chat archived.')}>{archived ? 'Restore' : 'Archive'}</MenuItem>
          <MenuItem onClick={() => void remove(menu.chat)}>Delete</MenuItem>
        </Menu>
      )}
      {renaming && <Rename chat={renaming} onClose={() => setRenaming(null)} onDone={() => { setRenaming(null); chats.reload(); }} />}
    </Stack>
  );
}

function Rename({ chat, onClose, onDone }: Readonly<{ chat: Chat; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(y.object({ title: rules.text(120).required('Enter a name.') }), {
    defaultValues: { title: chat.title },
    onSubmit: async (body) => { await changeChat(org.slug, chat.id, body); onDone(); },
  });
  return (
    <FormDialog title="Rename chat" maxWidth="xs" onClose={onClose} form={form}>
      <FormText name="title" label="Name" autoFocus slotProps={{ htmlInput: { maxLength: 120 } }} />
    </FormDialog>
  );
}
