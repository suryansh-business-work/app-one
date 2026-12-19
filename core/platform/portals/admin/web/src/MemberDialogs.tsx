/**
 * The dialogs of the people pages. A change of access is asked for here and waits until DashApp has applied it; the
 * details and the custom roles are saved at once. The server checks every rule again.
 */
import { check, FieldInput, FormDialog, notifySuccess, StaffPicker, useApi, usePortal, type FileValue, type RecordValues } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState, type ReactNode } from 'react';
import {
  allPath, askChange, askPortals, cancelChange, files, saveMemberRoles, saveProfile, str, type Change, type Page, type Person, type PersonDetail,
} from './api.ts';
import { text } from './common.tsx';
import { Choices, nameOf, Reason, ROLE, useModule } from './people.tsx';
import { accessSchema, askPortalsSchema, profileSchema, reasonSchema } from './schemas.ts';

type Errors = Record<string, string>;
type Done = Readonly<{ onClose: () => void; onDone: () => void }>;

/** Invites someone, or gives a member another role or other portals. */
export function AccessDialog({ person, onClose, onDone }: Done & Readonly<{ person?: Person }>) {
  const { org, session } = usePortal();
  const [draft, setDraft] = useState({ email: '', name: '', role: 'member', portals: [] as string[], ...(person && { email: person.email, role: person.role, portals: person.portals! }), reason: '' });
  const [errors, setErrors] = useState<Errors>({});
  const change = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  const overOwners = session.user.admin || org.role === 'owner';
  return (
    <FormDialog
      title={person ? `Change the access of ${nameOf(person)}` : 'Invite someone'}
      description="The change waits until DashApp has applied it. You see it under Access changes."
      submitLabel={person ? 'Ask for this change' : 'Send invitation'}
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(accessSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const ask = checked.value;
        await askChange(org.slug, { ...ask, action: person ? 'access' : 'invite', portals: ask.role === 'member' ? ask.portals : [] });
        notifySuccess(person ? 'Change of access sent.' : 'Invitation sent.');
        onDone();
      }}
    >
      {!person && (
        <>
          <TextField label="Email" type="email" value={draft.email} onChange={text((email) => change({ email }))} error={Boolean(errors.email)} helperText={errors.email ?? 'They sign in with this address.'} size="small" fullWidth />
          <TextField label="Name (optional)" value={draft.name} onChange={text((name) => change({ name }))} error={Boolean(errors.name)} helperText={errors.name} size="small" fullWidth />
        </>
      )}
      <TextField select label="Role" value={draft.role} onChange={text((role) => change({ role }))} error={Boolean(errors.role)} helperText={errors.role ?? 'Owners and admins open every portal and manage people. Members open the portals you choose.'} size="small" fullWidth>
        {Object.entries(ROLE).filter(([value]) => value !== 'owner' || overOwners).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      {draft.role === 'member' && (
        <Choices label="Portals" options={session.apps.map((a) => ({ value: a.id, label: a.name }))} value={draft.portals} onChange={(portals) => change({ portals })} error={errors.portals} help="What they can open." />
      )}
      <Reason value={draft.reason} onChange={(reason) => change({ reason })} error={errors.reason} />
    </FormDialog>
  );
}

/** A dialog that only needs the reason (and, for custom roles, what `children` hold). */
export function WhyDialog({ title, description, submitLabel, danger, done, onClose, onDone, onErrors, onSubmit, children }: Done & Readonly<{
  title: string; description: string; submitLabel: string; danger?: boolean; done: string;
  onErrors?: (errors: Errors) => void; onSubmit: (reason: string) => Promise<unknown>; children?: ReactNode;
}>) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const show = (next: Errors) => {
    setErrors(next);
    onErrors?.(next);
  };
  return (
    <FormDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      busyLabel="Sending…"
      danger={danger}
      onClose={onClose}
      onFieldErrors={show}
      onSubmit={async () => {
        const checked = check(reasonSchema, { reason });
        if (!checked.ok) return { fields: checked.errors };
        show({});
        await onSubmit(checked.value.reason);
        notifySuccess(done);
        onDone();
      }}
    >
      {children}
      <Reason value={reason} onChange={setReason} error={errors.reason} />
    </FormDialog>
  );
}

const TAKE = {
  suspend: { title: 'Suspend', text: 'They can no longer open the organization. Their role and portals are kept, so you can restore them later.', submit: 'Suspend member', danger: true, done: 'Suspension sent.' },
  restore: { title: 'Restore', text: 'They get back the role and the portals they had before.', submit: 'Restore access', danger: false, done: 'Restoring sent.' },
  remove: { title: 'Remove', text: 'They leave the organization. Their details and their history stay here.', submit: 'Remove member', danger: true, done: 'Removal sent.' },
};
export type Take = keyof typeof TAKE;

/** Suspends, restores or removes someone, with the reason. */
export function TakeDialog({ person, action, ...rest }: Done & Readonly<{ person: Person; action: Take }>) {
  const { org } = usePortal();
  const words = TAKE[action];
  return (
    <WhyDialog
      title={`${words.title} ${nameOf(person)}`}
      description={words.text}
      submitLabel={words.submit}
      danger={words.danger}
      done={words.done}
      onSubmit={(reason) => askChange(org.slug, { action, email: person.email, reason })}
      {...rest}
    />
  );
}

/** Takes back a change that still waits. */
export function CancelDialog({ change, ...rest }: Done & Readonly<{ change: Pick<Change, 'id' | 'email'> }>) {
  const { org } = usePortal();
  return (
    <WhyDialog
      title="Take back this change"
      description={`The access of ${change.email} stays as it is.`}
      submitLabel="Take it back"
      danger
      done="Change taken back."
      onSubmit={(reason) => cancelChange(org.slug, change.id, reason)}
      {...rest}
    />
  );
}

/** The organization's own roles someone holds. They are saved at once. */
export function RolesDialog({ person, ...rest }: Done & Readonly<{ person: PersonDetail }>) {
  const { org } = usePortal();
  const all = useApi<Page>(allPath(org.slug, 'roles', 'name'));
  const [roles, setRoles] = useState(person.roles!);
  const [errors, setErrors] = useState<Errors>({});
  const options = (all.data?.items ?? []).filter((r) => r.values.status !== 'archived').map((r) => ({ value: str(r.values.key), label: str(r.values.name) }));
  return (
    <WhyDialog
      title={`Custom roles of ${nameOf(person)}`}
      description="What each role opens is set under Roles and permissions."
      submitLabel="Save"
      done="Custom roles saved."
      onErrors={setErrors}
      onSubmit={(reason) => saveMemberRoles(org.slug, person.email, roles, reason)}
      {...rest}
    >
      <Choices label="Custom roles" options={options} value={roles} onChange={setRoles} error={errors.roles ?? all.error?.message} help="Leave empty for none." />
    </WhyDialog>
  );
}

/** A plain member asks for more portals; an owner or admin answers under Approvals. */
export function AskPortalsDialog({ onClose, onDone }: Done) {
  const { org, session } = usePortal();
  const [draft, setDraft] = useState({ portals: [] as string[], reason: '' });
  const [errors, setErrors] = useState<Errors>({});
  const closed = session.apps.filter((a) => !org.portals.includes(a.id));
  return (
    <FormDialog
      title="Ask for portals"
      description="An owner or admin answers. You see the request under Approvals."
      submitLabel="Send request"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(askPortalsSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await askPortals(org.slug, checked.value.portals, checked.value.reason);
        notifySuccess('Request sent.');
        onDone();
      }}
    >
      <Choices label="Portals" options={closed.map((a) => ({ value: a.id, label: a.name }))} value={draft.portals} onChange={(portals) => setDraft((d) => ({ ...d, portals }))} error={errors.portals} help="The ones you cannot open today." />
      <Reason value={draft.reason} onChange={(reason) => setDraft((d) => ({ ...d, reason }))} error={errors.reason} help="What you need them for." />
    </FormDialog>
  );
}

const CONTACT = ['name', 'phone', 'whatsapp', 'dateOfBirth', 'city', 'address', 'bio', 'photo'];
const WORK = ['jobTitle', 'department', 'location', 'joinedOn'];
type Form = Record<string, string | FileValue[]>;

/** Someone's details: the contact part, and for owners and admins also the work part. */
export function ProfileDialog({ person, onClose, onDone }: Done & Readonly<{ person: PersonDetail }>) {
  const { org } = usePortal();
  const work = person.can!.work;
  const keys = work ? [...CONTACT, ...WORK] : CONTACT;
  const fields = useModule('member-profiles').fields.filter((f) => keys.includes(f.key));
  const profile = person.profile ?? null;
  const stored: RecordValues = profile ? profile.values : { name: person.name };
  const [form, setForm] = useState<Form>(() => Object.fromEntries(fields.map((f) => [f.key, f.type === 'file' ? files(stored[f.key]) : str(stored[f.key])])));
  const [manager, setManager] = useState<string | null>(str(stored.manager) || null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  return (
    <FormDialog
      title={`Details of ${nameOf(person)}`}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(profileSchema, form);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const values: RecordValues = Object.fromEntries(Object.entries(form).map(([key, v]) => [key, (typeof v === 'string' ? v.trim() : v[0]) || null]));
        if (work) values.manager = manager;
        await saveProfile(org.slug, person.email, values, profile?.version, reason.trim());
        notifySuccess('Details saved.');
        onDone();
      }}
    >
      {fields.map((f) => (
        <FieldInput
          key={f.key}
          field={f}
          value={form[f.key]!}
          onChange={(v) => setForm((d) => ({ ...d, [f.key]: v as string | FileValue[] }))}
          error={errors[f.key]}
          module="member-profiles"
          link={profile?.refs?.[f.key]}
        />
      ))}
      {work && <StaffPicker label="Manager (optional)" value={manager} onChange={(m) => setManager(m ? m.email : null)} error={Boolean(errors.manager)} helperText={errors.manager} />}
      <Reason label="Reason (optional)" value={reason} onChange={setReason} error={errors.reason} />
    </FormDialog>
  );
}
