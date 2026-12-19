/**
 * Categories: three levels, super categories at the top, categories under them and sub-categories under those. Add a
 * child with the + on a card; select a card to edit it or delete it with everything under it. An owner may lock one:
 * then nobody renames, hides or deletes it.
 */
import { ActionButton, Card, check, errorMessage, fileUrl, FormDialog, KeyValues, notifyError, notifySuccess, SectionHeader, StatusChip, TreeEditor, uploadFile, useApi, usePortal, type FileValue, type PortalRecord, type TreeNode } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { allPath, bool, createCategory, deleteCategory, files, lockCategory, num, str, updateCategory, type CategoryLevel, type Page } from './api.ts';
import { Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
import { IconField, IconOf } from './icons.tsx';
import { categorySchema } from './schemas.ts';

export const LEVEL_LABEL: Record<CategoryLevel, string> = { super: 'Super category', category: 'Category', sub: 'Sub-category' };
const CHILD: Record<CategoryLevel, CategoryLevel | null> = { super: 'category', category: 'sub', sub: null };
const levelOf = (r: PortalRecord | undefined): CategoryLevel | null => {
  const l = str(r?.values.level);
  return l === 'super' || l === 'category' || l === 'sub' ? l : null;
};

/** The tree's cards from the records: a card's parent is its `parent` ref. */
export function toNodes(items: PortalRecord[]): TreeNode[] {
  return items.map((r) => ({
    id: r.id,
    parentId: str(r.values.parent) || null,
    title: str(r.values.name),
    subtitle: LEVEL_LABEL[levelOf(r) ?? 'super'],
    badge: [!bool(r.values.active) && 'Hidden', bool(r.values.locked) && 'Locked'].filter(Boolean).join(' · ') || undefined,
    muted: !bool(r.values.active),
    order: num(r.values.sortOrder) ?? 0,
  }));
}

const LOCKED = 'This category is locked. An owner has to unlock it first.';

export function Categories({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const locks = session.user.admin || org.role === 'owner';
  const manager = useManager();
  const list = useApi<Page>(allPath(org.slug, 'categories', 'sortOrder'));
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ parent: PortalRecord | null; level: CategoryLevel } | null>(null);
  const [editing, setEditing] = useState<PortalRecord | null>(null);
  const [deleting, setDeleting] = useState<PortalRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (list.loading && !list.data) return <Loading />;
  if (list.error && !list.data) return <Problem error={list.error} retry={list.reload} />;
  const items = list.data?.items ?? [];
  const byId = new Map(items.map((r) => [r.id, r]));
  const current = selected ? byId.get(selected) : undefined;
  const under = (id: string): number => items.filter((r) => str(r.values.parent) === id).reduce((n, r) => n + 1 + under(r.id), 0);

  const add = (parentId: string | null) => {
    setNotice(null);
    if (parentId === null) return setAdding({ parent: null, level: 'super' });
    const parent = byId.get(parentId);
    const level = CHILD[levelOf(parent) ?? 'sub'];
    if (!parent || !level) return setNotice('A sub-category is the last level: it cannot have children.');
    setAdding({ parent, level });
  };
  const lock = async (r: PortalRecord, on: boolean) => {
    try {
      await lockCategory(org.slug, r, on);
      notifySuccess(on ? 'Category locked.' : 'Category unlocked.');
      list.reload();
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };
  const done = (r: PortalRecord) => {
    setAdding(null);
    setEditing(null);
    setSelected(r.id);
    list.reload();
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How the organization groups what it offers: super categories, categories and sub-categories." />
      {!manager && <ReadOnly />}
      {notice && <Alert severity="info" onClose={() => setNotice(null)}>{notice}</Alert>}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { xs: 'stretch', md: 'flex-start' } }}>
        <Card title="Tree">
          <TreeEditor
            nodes={toNodes(items)}
            selected={selected}
            onSelect={(n) => setSelected(n.id)}
            onAdd={manager ? add : undefined}
            empty="No categories yet. Add a super category to start."
          />
        </Card>
        {current && (
          <Card
            title={str(current.values.name)}
            action={manager && (
              <Stack direction="row" spacing={1}>
                {locks && <Button size="small" color="inherit" onClick={() => void lock(current, !bool(current.values.locked))}>{bool(current.values.locked) ? 'Unlock' : 'Lock'}</Button>}
                <Button size="small" color="inherit" onClick={() => setEditing(current)}>Edit</Button>
                <ActionButton label="Delete" variant="text" onClick={() => setDeleting(current)} disabledReason={bool(current.values.locked) ? LOCKED : null} />
              </Stack>
            )}
          >
            <Stack spacing={1}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <IconOf name={str(current.values.icon)} />
                <StatusChip label={LEVEL_LABEL[levelOf(current) ?? 'super']} tone="info" />
                {!bool(current.values.active) && <StatusChip label="Hidden" />}
                {bool(current.values.locked) && <StatusChip label="Locked" tone="warn" />}
              </Stack>
              <KeyValues items={[
                ['Slug', str(current.values.slug)],
                ['Parent', (current.refs?.parent?.title ?? str(byId.get(str(current.values.parent))?.values.name)) || '—'],
                ['Order', String(num(current.values.sortOrder) ?? 0)],
                ['Under it', String(under(current.id))],
              ]} />
              {str(current.values.description) && <Typography variant="body2">{str(current.values.description)}</Typography>}
              {files(current.values.image)[0] && <img src={fileUrl(org.slug, files(current.values.image)[0]!.id)} alt={str(current.values.name)} style={{ maxWidth: 160, borderRadius: 8 }} />}
              {files(current.values.gallery).length > 0 && (
                <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }} role="group" aria-label="Gallery">
                  {files(current.values.gallery).map((f) => <img key={f.id} src={fileUrl(org.slug, f.id)} alt={f.name} width={72} height={72} style={{ objectFit: 'cover', borderRadius: 8 }} />)}
                </Stack>
              )}
            </Stack>
          </Card>
        )}
      </Stack>
      {adding && <CategoryDialog level={adding.level} parent={adding.parent} category={null} onClose={() => setAdding(null)} onDone={done} />}
      {editing && <CategoryDialog level={levelOf(editing) ?? 'super'} parent={byId.get(str(editing.values.parent)) ?? null} category={editing} onClose={() => setEditing(null)} onDone={done} />}
      {deleting && (
        <FormDialog
          title="Delete category"
          description={under(deleting.id) > 0
            ? `Delete “${str(deleting.values.name)}” and the ${under(deleting.id)} under it? This cannot be undone.`
            : `Delete “${str(deleting.values.name)}”? This cannot be undone.`}
          submitLabel="Delete"
          busyLabel="Deleting…"
          danger
          onClose={() => setDeleting(null)}
          onSubmit={async () => {
            await deleteCategory(org.slug, deleting);
            setDeleting(null);
            setSelected(null);
            list.reload();
          }}
        >
          <span />
        </FormDialog>
      )}
    </Stack>
  );
}

const GALLERY_MAX = 10;
type Draft = { name: string; description: string; icon: string; iconDark: string; sortOrder: string; active: boolean };

export function CategoryDialog({ level, parent, category, onClose, onDone }: Readonly<{
  level: CategoryLevel;
  parent: PortalRecord | null;
  category: PortalRecord | null;
  onClose: () => void;
  onDone: (r: PortalRecord) => void;
}>) {
  const { org } = usePortal();
  const v = category?.values ?? {};
  const [draft, setDraft] = useState<Draft>({
    name: str(v.name),
    description: str(v.description),
    icon: str(v.icon),
    iconDark: str(v.iconDark),
    sortOrder: String(num(v.sortOrder) ?? 0),
    active: category ? bool(v.active) : true,
  });
  const locked = bool(v.locked);
  const [image, setImage] = useState<FileValue | null>(files(v.image)[0] ?? null);
  const [gallery, setGallery] = useState<FileValue[]>(files(v.gallery));
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => text((value) => setDraft((d) => ({ ...d, [key]: value })));
  const what = LEVEL_LABEL[level].toLowerCase();

  const upload = async (field: 'image' | 'gallery', picked: FileList | null) => {
    const chosen = [...picked!];
    const say = (message: string) => setErrors((e) => ({ ...e, [field]: message }));
    if (chosen.some((f) => !f.type.startsWith('image/'))) return say('Upload an image');
    if (field === 'gallery' && gallery.length + chosen.length > GALLERY_MAX) return say(`Use at most ${GALLERY_MAX} images`);
    say('');
    setUploading(true);
    try {
      for (const file of chosen) {
        const value = await uploadFile(org.slug, file, { module: 'categories', field });
        if (field === 'image') setImage(value);
        else setGallery((g) => [...g, value]);
      }
    } catch (error) {
      say(errorMessage(error));
    } finally {
      setUploading(false);
    }
  };

  return (
    <FormDialog
      title={category ? `Edit ${what}` : `New ${what}`}
      description={parent ? `Under ${str(parent.values.name)}` : undefined}
      submitLabel={category ? 'Save' : 'Add'}
      disabled={uploading}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const order = draft.sortOrder.trim() === '' ? 0 : Number(draft.sortOrder);
        const checked = check(categorySchema, { ...draft, sortOrder: order });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const values = { ...checked.value, image, gallery };
        const saved = category
          ? await updateCategory(org.slug, category, values)
          : await createCategory(org.slug, { ...values, level, parent: parent?.id ?? null });
        onDone(saved);
      }}
    >
      {locked && <Alert severity="info">This category is locked: its name and whether it is shown stay as they are.</Alert>}
      <TextField label="Name" value={draft.name} onChange={set('name')} error={Boolean(errors.name)} helperText={errors.name} size="small" fullWidth disabled={locked} />
      <TextField label="Description" value={draft.description} onChange={set('description')} error={Boolean(errors.description)} helperText={errors.description} size="small" fullWidth multiline minRows={2} />
      <IconField label="Icon" value={draft.icon} onChange={(icon) => setDraft((d) => ({ ...d, icon }))} error={errors.icon} help="Type to find one, or paste the address of an image." />
      <IconField label="Icon on dark" value={draft.iconDark} onChange={(iconDark) => setDraft((d) => ({ ...d, iconDark }))} error={errors.iconDark} help="Left empty, the same icon is used." />
      <TextField label="Order" value={draft.sortOrder} onChange={set('sortOrder')} error={Boolean(errors.sortOrder)} helperText={errors.sortOrder} size="small" fullWidth slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
      <FormControlLabel control={<Switch checked={draft.active} disabled={locked} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />} label="Shown to members" />
      <Stack spacing={0.5}>
        <Button component="label" variant="outlined" color="inherit">
          {uploading ? 'Uploading…' : image ? `Image: ${image.name}` : 'Upload image'}
          <input hidden type="file" accept="image/*" aria-label="Image" onChange={(e) => void upload('image', e.target.files)} />
        </Button>
        {errors.image && <Typography variant="caption" color="error">{errors.image}</Typography>}
      </Stack>
      <Stack spacing={0.5}>
        <Button component="label" variant="outlined" color="inherit">
          Add to the gallery
          <input hidden multiple type="file" accept="image/*" aria-label="Gallery" onChange={(e) => void upload('gallery', e.target.files)} />
        </Button>
        {gallery.map((f) => <Chip key={f.id} label={f.name} onDelete={() => setGallery((g) => g.filter((x) => x.id !== f.id))} sx={{ alignSelf: 'flex-start' }} />)}
        {errors.gallery && <Typography variant="caption" color="error">{errors.gallery}</Typography>}
      </Stack>
    </FormDialog>
  );
}
