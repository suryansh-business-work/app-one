/**
 * Badges: what members earn, and what earns each one (given by an admin, a completed profile, days as a member,
 * records created, a role, or activity in a category). Each condition asks only for what it needs. Owners and admins
 * give a badge by hand here; the ones with a rule are given by themselves, or at once with "Check now".
 */
import { Card, check, errorMessage, fileUrl, FormDialog, notifyError, notifySuccess, SectionHeader, StaffPicker, StatusChip, uploadFile, useApi, usePortal, type FileValue, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { allPath, bool, checkBadges, createRecord, deleteRecord, files, giveBadge, num, str, updateRecord, type Page } from './api.ts';
import { Empty, Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
import { Reason } from './people.tsx';
import { badgeSchema, CONDITIONS, giveSchema } from './schemas.ts';

/** "Days as a member: 365". */
export function ruleText(v: PortalRecord['values'], names: { role?: string | null; category?: string | null } = {}): string {
  const c = CONDITIONS[str(v.condition)];
  if (!c) return str(v.condition);
  const parts = [c.label];
  if (c.needs === 'role' && names.role) parts.push(names.role);
  if (c.needs === 'category' && names.category) parts.push(names.category);
  if (c.threshold && num(v.threshold) !== null) parts.push(`${num(v.threshold)} ${c.threshold.toLowerCase()}`);
  return parts.join(': ');
}

export function Badges({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const badges = useApi<Page>(allPath(org.slug, 'badges', 'title'));
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PortalRecord | null>(null);
  const [giving, setGiving] = useState(false);
  const [looking, setLooking] = useState(false);
  const look = async () => {
    setLooking(true);
    try {
      const { given } = await checkBadges(org.slug);
      notifySuccess(given === 0 ? 'Nobody earned a new badge.' : `Badges given: ${given}.`);
    } catch (error) {
      notifyError(errorMessage(error));
    } finally {
      setLooking(false);
    }
  };

  if (badges.loading && !badges.data) return <Loading />;
  if (badges.error && !badges.data) return <Problem error={badges.error} retry={badges.reload} />;
  const items = badges.data?.items ?? [];

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Badges members earn, and the rule that gives each one."
        actions={manager && (
          <Stack direction="row" spacing={1}>
            <Button color="inherit" disabled={looking} onClick={() => void look()}>Check now</Button>
            <Button variant="outlined" color="inherit" onClick={() => setGiving(true)}>Give a badge</Button>
            <Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New badge</Button>
          </Stack>
        )}
      />
      {!manager && <ReadOnly />}
      {items.length === 0 ? <Card><Empty>No badges yet.</Empty></Card> : (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' } }}>
          {items.map((b) => {
            const image = files(b.values.image)[0];
            return (
              <Card
                key={b.id}
                title={str(b.values.title)}
                action={manager && (
                  <Stack direction="row" spacing={0.5}>
                    <Button size="small" color="inherit" onClick={() => setEditing(b)} aria-label={`Edit ${str(b.values.title)}`}>Edit</Button>
                    <Button size="small" color="error" onClick={() => setDeleting(b)} aria-label={`Delete ${str(b.values.title)}`}>Delete</Button>
                  </Stack>
                )}
              >
                <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                  {image && <img src={fileUrl(org.slug, image.id)} alt="" width={56} height={56} style={{ objectFit: 'cover', borderRadius: 12 }} />}
                  <Stack spacing={0.5}>
                    <Typography variant="body2">{ruleText(b.values, { role: b.refs?.role?.title, category: b.refs?.category?.title })}</Typography>
                    {str(b.values.description) && <Typography variant="caption" color="text.secondary">{str(b.values.description)}</Typography>}
                    {!bool(b.values.active) && <StatusChip label="Off" />}
                  </Stack>
                </Stack>
              </Card>
            );
          })}
        </Box>
      )}
      {editing && (
        <BadgeDialog
          badge={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            badges.reload();
          }}
        />
      )}
      {giving && <GiveDialog badges={items.filter((b) => bool(b.values.active))} onClose={() => setGiving(false)} />}
      {deleting && (
        <FormDialog
          title="Delete badge"
          description={`Delete “${str(deleting.values.title)}”? Members stop earning it.`}
          submitLabel="Delete"
          busyLabel="Deleting…"
          danger
          onClose={() => setDeleting(null)}
          onSubmit={async () => {
            await deleteRecord(org.slug, 'badges', deleting);
            setDeleting(null);
            badges.reload();
          }}
        >
          <span />
        </FormDialog>
      )}
    </Stack>
  );
}

/** Gives a badge by hand, with the reason. Nobody gives one to themselves. */
function GiveDialog({ badges, onClose }: Readonly<{ badges: PortalRecord[]; onClose: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ badge: '', email: '', reason: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <FormDialog
      title="Give a badge"
      submitLabel="Give badge"
      busyLabel="Giving…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(giveSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await giveBadge(org.slug, checked.value);
        notifySuccess('Badge given.');
        onClose();
      }}
    >
      <TextField select label="Badge" value={draft.badge} onChange={text((badge) => change({ badge }))} error={Boolean(errors.badge)} helperText={errors.badge} size="small" fullWidth>
        {badges.map((b) => <MenuItem key={b.id} value={b.id}>{str(b.values.title)}</MenuItem>)}
      </TextField>
      <StaffPicker label="Who gets it" value={draft.email || null} onChange={(m) => change({ email: m ? m.email : '' })} error={Boolean(errors.email)} helperText={errors.email} />
      <Reason value={draft.reason} onChange={(reason) => change({ reason })} error={errors.reason} help="They see it next to the badge." />
    </FormDialog>
  );
}

export function BadgeDialog({ badge, onClose, onDone }: Readonly<{ badge: PortalRecord | null; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const roles = useApi<Page>(allPath(org.slug, 'roles', 'name'));
  const categories = useApi<Page>(allPath(org.slug, 'categories', 'name'));
  const v = badge?.values ?? {};
  const [title, setTitle] = useState(str(v.title));
  const [description, setDescription] = useState(str(v.description));
  const [condition, setCondition] = useState(str(v.condition) || 'manual');
  const [threshold, setThreshold] = useState(num(v.threshold) === null ? '' : String(num(v.threshold)));
  const [role, setRole] = useState(str(v.role));
  const [category, setCategory] = useState(str(v.category));
  const [active, setActive] = useState(badge ? bool(v.active) : true);
  const [image, setImage] = useState<FileValue | null>(files(v.image)[0] ?? null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const rule = CONDITIONS[condition];

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setErrors((e) => ({ ...e, image: 'Upload an image' }));
    setUploading(true);
    try {
      setImage(await uploadFile(org.slug, file, { module: 'badges', field: 'image' }));
      setErrors((e) => ({ ...e, image: '' }));
    } catch (error) {
      setErrors((e) => ({ ...e, image: error instanceof Error ? error.message : 'The upload failed' }));
    } finally {
      setUploading(false);
    }
  };

  return (
    <FormDialog
      title={badge ? 'Edit badge' : 'New badge'}
      submitLabel={badge ? 'Save' : 'Add badge'}
      disabled={uploading}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(badgeSchema, {
          title,
          description,
          condition,
          threshold: rule?.threshold && threshold.trim() !== '' ? Number(threshold) : null,
          role: rule?.needs === 'role' ? role || null : null,
          category: rule?.needs === 'category' ? category || null : null,
          active,
        });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const values = { ...checked.value, image };
        if (badge) await updateRecord(org.slug, 'badges', badge, values);
        else await createRecord(org.slug, 'badges', values);
        onDone();
      }}
    >
      <TextField label="Title" value={title} onChange={text(setTitle)} error={Boolean(errors.title)} helperText={errors.title} size="small" fullWidth />
      <TextField label="Description" value={description} onChange={text(setDescription)} error={Boolean(errors.description)} helperText={errors.description} size="small" fullWidth multiline minRows={2} />
      <TextField select label="Earned by" value={condition} onChange={text(setCondition)} size="small" fullWidth>
        {Object.entries(CONDITIONS).map(([value, c]) => <MenuItem key={value} value={value}>{c.label}</MenuItem>)}
      </TextField>
      {rule?.threshold && (
        <TextField label={rule.threshold} value={threshold} onChange={text(setThreshold)} error={Boolean(errors.threshold)} helperText={errors.threshold} size="small" fullWidth slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
      )}
      {rule?.needs === 'role' && (
        <TextField select label="Role" value={role} onChange={text(setRole)} error={Boolean(errors.role)} helperText={errors.role} size="small" fullWidth>
          {(roles.data?.items ?? []).map((r) => <MenuItem key={r.id} value={r.id}>{str(r.values.name)}</MenuItem>)}
        </TextField>
      )}
      {rule?.needs === 'category' && (
        <TextField select label="Category" value={category} onChange={text(setCategory)} error={Boolean(errors.category)} helperText={errors.category} size="small" fullWidth>
          {(categories.data?.items ?? []).map((c) => <MenuItem key={c.id} value={c.id}>{str(c.values.name)}</MenuItem>)}
        </TextField>
      )}
      <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label="Members can earn it" />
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
