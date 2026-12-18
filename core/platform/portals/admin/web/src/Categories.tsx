/**
 * Categories: three levels, super categories at the top, categories under them and sub-categories under those. Add a
 * child with the + on a card; select a card to edit it or delete it with everything under it.
 */
import { Card, check, fileUrl, FormDialog, KeyValues, SectionHeader, StatusChip, TreeEditor, uploadFile, useApi, usePortal, type FileValue, type PortalRecord, type TreeNode } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { allPath, bool, createCategory, deleteCategory, files, num, str, updateCategory, type CategoryLevel, type Page } from './api.ts';
import { Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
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
    badge: bool(r.values.active) ? undefined : 'Hidden',
    muted: !bool(r.values.active),
    order: num(r.values.sortOrder) ?? 0,
  }));
}

export function Categories({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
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
                <Button size="small" color="inherit" onClick={() => setEditing(current)}>Edit</Button>
                <Button size="small" color="error" onClick={() => setDeleting(current)}>Delete</Button>
              </Stack>
            )}
          >
            <Stack spacing={1}>
              <Stack direction="row" spacing={1}>
                <StatusChip label={LEVEL_LABEL[levelOf(current) ?? 'super']} tone="info" />
                {!bool(current.values.active) && <StatusChip label="Hidden" />}
              </Stack>
              <KeyValues items={[
                ['Slug', str(current.values.slug)],
                ['Parent', (current.refs?.parent?.title ?? str(byId.get(str(current.values.parent))?.values.name)) || '—'],
                ['Order', String(num(current.values.sortOrder) ?? 0)],
                ['Under it', String(under(current.id))],
              ]} />
              {str(current.values.description) && <Typography variant="body2">{str(current.values.description)}</Typography>}
              {files(current.values.image)[0] && <img src={fileUrl(org.slug, files(current.values.image)[0]!.id)} alt={str(current.values.name)} style={{ maxWidth: 160, borderRadius: 8 }} />}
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
            ? `Delete “${str(deleting.values.name)}” and the ${under(deleting.id)} under it? You can restore them from the deleted records.`
            : `Delete “${str(deleting.values.name)}”? You can restore it from the deleted records.`}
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

type Draft = { name: string; description: string; icon: string; sortOrder: string; active: boolean };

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
    sortOrder: String(num(v.sortOrder) ?? 0),
    active: category ? bool(v.active) : true,
  });
  const [image, setImage] = useState<FileValue | null>(files(v.image)[0] ?? null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => text((value) => setDraft((d) => ({ ...d, [key]: value })));
  const what = LEVEL_LABEL[level].toLowerCase();

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setErrors((e) => ({ ...e, image: 'Upload an image' }));
    setUploading(true);
    try {
      setImage(await uploadFile(org.slug, file, { module: 'categories', field: 'image' }));
      setErrors((e) => ({ ...e, image: '' }));
    } catch (error) {
      setErrors((e) => ({ ...e, image: error instanceof Error ? error.message : 'The upload failed' }));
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
        const values = { ...checked.value, image };
        const saved = category
          ? await updateCategory(org.slug, category, values)
          : await createCategory(org.slug, { ...values, level, parent: parent?.id ?? null });
        onDone(saved);
      }}
    >
      <TextField label="Name" value={draft.name} onChange={set('name')} error={Boolean(errors.name)} helperText={errors.name} size="small" fullWidth />
      <TextField label="Description" value={draft.description} onChange={set('description')} error={Boolean(errors.description)} helperText={errors.description} size="small" fullWidth multiline minRows={2} />
      <TextField label="Icon" value={draft.icon} onChange={set('icon')} error={Boolean(errors.icon)} helperText={errors.icon ?? 'An icon name or an image address'} size="small" fullWidth />
      <TextField label="Order" value={draft.sortOrder} onChange={set('sortOrder')} error={Boolean(errors.sortOrder)} helperText={errors.sortOrder} size="small" fullWidth slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
      <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} />} label="Shown to members" />
      <Stack spacing={0.5}>
        <Button component="label" variant="outlined" color="inherit">
          {uploading ? 'Uploading…' : image ? `Image: ${image.name}` : 'Upload image'}
          <input hidden type="file" accept="image/*" aria-label="Image" onChange={(e) => void upload(e.target.files?.[0])} />
        </Button>
        {errors.image && <Typography variant="caption" color="error">{errors.image}</Typography>}
      </Stack>
    </FormDialog>
  );
}
