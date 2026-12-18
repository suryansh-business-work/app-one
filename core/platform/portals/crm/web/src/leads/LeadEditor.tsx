/**
 * The lead form (Duncit's lead editor, one form for every lead type): up to eight sections (Profile, Contacts, Reach
 * and details, Website, Social, Services offered, Photo / tags / dynamic fields, Tracking; the groups of built-in
 * details show for the lead types an admin picked), checked as you type, with a
 * live duplicate check, Cancel / Save & Continue / Save and an error summary after a failed save. The Category is
 * required and picked from the organization's "lead-categories" option list; the services are picked from the
 * Services Offered catalogue titles of the lead's type and category; the photo is cropped to a circle.
 */
import {
  ApiError, joinPhone, notifySuccess, PhoneInput, RepeatingRows, SectionedForm, splitPhone, StaffPicker, useApi, useDebounced, usePortal,
  type FileValue, type FormSection, type SubmitIntent,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Loading, Problem } from '../common.tsx';
import { CirclePhotoField } from '../shared/CirclePhoto.tsx';
import { stagesFor, type GroupId } from '../api.ts';
import { checkDuplicates, createLead, formPath, metaPath, serviceTitles, updateLead, type Contact, type DuplicateMatch, type FormMeta, type LeadValues, type Profile, type Service, type SocialLink } from './api.ts';
import { DynamicFieldsRenderer } from './DynamicFields.tsx';
import { blankContact, carryOver, errorLabel, groupOn, leadErrors, newLead, OTHER_SERVICE, toPayload, valuesOf } from './model.ts';

/** The Services Offered catalogue titles for a lead type and category (Duncit `ServicesOfferedPicker`). */
export function useServiceTitles(leadType: string, category: string): { titles: string[]; loading: boolean } {
  const { org } = usePortal();
  const [state, setState] = useState<{ key: string; titles: string[] }>({ key: '', titles: [] });
  const key = `${leadType}|${category.trim()}`;
  useEffect(() => {
    if (!category.trim()) return;
    const ctl = new AbortController();
    serviceTitles(org.slug, leadType, category.trim(), ctl.signal).then((a) => setState({ key, titles: a.titles }), () => setState({ key, titles: [] }));
    return () => ctl.abort();
  }, [org.slug, leadType, category, key]);
  if (!category.trim()) return { titles: [], loading: false };
  return { titles: state.key === key ? state.titles : [], loading: state.key !== key };
}

/** A service's name as a chip shows it: an "Other" row by its custom name. */
export const serviceLabel = (s: Service) => (s.service === OTHER_SERVICE && s.customName.trim() ? s.customName.trim() : s.service);

/** Duncit `crmPickServices`: the picked titles as rows, keeping the description of rows already there. */
export function pickServices(current: readonly Service[], picked: readonly string[]): Service[] {
  return picked.map((title) => current.find((s) => serviceLabel(s) === title) ?? { service: title, customName: '', description: '' });
}

/** The services picker: catalogue titles of the lead's type and category (anything else can be typed too). */
export function ServicesPicker({ leadType, category, value, onChange }: Readonly<{ leadType: string; category: string; value: Service[]; onChange: (v: Service[]) => void }>) {
  const { titles, loading } = useServiceTitles(leadType, category);
  const selected = value.map(serviceLabel).filter(Boolean);
  if (!category.trim()) {
    return <TextField size="small" fullWidth disabled label="Services offered" helperText="Pick a category first; the services list loads from it." />;
  }
  return (
    <Autocomplete
      multiple
      freeSolo
      size="small"
      loading={loading}
      options={titles}
      value={selected}
      onChange={(_, picked) => onChange(pickServices(value, picked.map(String)))}
      renderValue={(vals, getItemProps) => vals.map((v, i) => <Chip size="small" label={v} {...getItemProps({ index: i })} key={v} />)}
      renderInput={(p) => (
        <TextField
          {...p}
          label="Services offered"
          name="profile.services"
          placeholder={selected.length ? '' : 'Loaded from your category selection'}
          helperText={titles.length === 0 && !loading ? 'No catalogue services for this category — add them under Data → Services Offered, or type your own.' : 'Auto-loaded from the Services Offered catalogue'}
        />
      )}
    />
  );
}

const isFile = (v: unknown): v is FileValue => typeof v === 'object' && v !== null && typeof (v as FileValue).id === 'string';

/** One service row's title: the catalogue titles, "Other" and the current one. */
function ServiceTitleSelect({ leadType, category, value, name, error, onChange }: Readonly<{ leadType: string; category: string; value: string; name: string; error?: string; onChange: (v: string) => void }>) {
  const { titles } = useServiceTitles(leadType, category);
  const options = [...new Set([...titles, OTHER_SERVICE, ...(value ? [value] : [])])];
  return (
    <TextField select size="small" label="Service" name={name} value={value} onChange={(e) => onChange(e.target.value)} error={Boolean(error)} helperText={error}>
      {options.map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
    </TextField>
  );
}

const grid = { display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 } as const;
const numberOrNull = (s: string): number | null => (s.trim() === '' ? null : Number(s));

/** A free-text list (niches, tags): type and press Enter. */
function TagsInput({ label, value, onChange, name, error }: Readonly<{ label: string; value: string[]; onChange: (v: string[]) => void; name: string; error?: string }>) {
  return (
    <Autocomplete
      multiple
      freeSolo
      options={[] as string[]}
      value={value}
      onChange={(_, v) => onChange(v.map((x) => String(x)))}
      renderValue={(vals, getItemProps) => vals.map((v, i) => <Chip size="small" label={v} {...getItemProps({ index: i })} key={v} />)}
      renderInput={(params) => <TextField {...params} size="small" label={label} name={name} error={Boolean(error)} helperText={error ?? 'Press Enter after each one'} />}
    />
  );
}

type Choices = ReadonlyArray<{ value: string; label: string }>;

/** The choices to show: the ones offered, and what the lead already has. */
const withCurrent = (options: Choices, current: readonly string[]): Choices =>
  [...options, ...current.filter((x) => x && !options.some((o) => o.value === x)).map((x) => ({ value: x, label: `${x} (no longer offered)` }))];

function OnePick({ label, name, options, value, onChange }: Readonly<{ label: string; name: string; options: Choices; value: string; onChange: (v: string) => void }>) {
  return (
    <TextField select size="small" fullWidth label={label} name={name} value={value} onChange={(e) => onChange(e.target.value)}>
      <MenuItem value="">None</MenuItem>
      {withCurrent(options, [value]).map((x) => <MenuItem key={x.value} value={x.value}>{x.label}</MenuItem>)}
    </TextField>
  );
}

function MultiPick({ label, options, value, onChange }: Readonly<{ label: string; options: Choices; value: string[]; onChange: (v: string[]) => void }>) {
  return (
    <TextField select size="small" fullWidth label={label} value={value} onChange={(e) => onChange(e.target.value as unknown as string[])} slotProps={{ select: { multiple: true, renderValue: (picked) => (picked as string[]).join(', ') } }}>
      {withCurrent(options, value).map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

/** A phone kept as "+91 98765 43210": the typed number stays as typed (spaces included) while the stored value follows. */
export function StoredPhone({ label, name, value, onChange, error }: Readonly<{ label: string; name: string; value: string; onChange: (v: string) => void; error?: string }>) {
  const [typed, setTyped] = useState(() => splitPhone(value));
  const shown = joinPhone(typed.dial, typed.number) === value.trim() ? typed : splitPhone(value);
  return (
    <PhoneInput
      label={label}
      name={name}
      dial={shown.dial}
      value={shown.number}
      onChange={(number, dial) => {
        setTyped({ dial, number });
        onChange(joinPhone(dial, number));
      }}
      error={Boolean(error)}
      helperText={error}
    />
  );
}

/** Leads that already hold one of these numbers, emails or the website (500 ms after typing stops). */
export function DuplicateCheck({ contacts, website, exclude, sectionPath }: Readonly<{ contacts: Contact[]; website: string; exclude?: string; sectionPath: string }>) {
  const { org } = usePortal();
  const key = JSON.stringify([contacts.map((c) => [c.phone, c.whatsapp, c.email]), website]);
  const debounced = useDebounced(key, 500);
  const [items, setItems] = useState<DuplicateMatch[]>([]);
  useEffect(() => {
    const [rows, site] = JSON.parse(debounced) as [string[][], string];
    const looked = rows.map(([phone = '', whatsapp = '', email = '']) => ({ ...blankContact(), phone: phone.replace(/\D/g, '').length >= 7 ? phone : '', whatsapp: whatsapp.replace(/\D/g, '').length >= 7 ? whatsapp : '', email }));
    if (!looked.some((c) => c.phone || c.whatsapp || c.email) && !site.trim()) {
      setItems([]);
      return;
    }
    let live = true;
    checkDuplicates(org.slug, looked, site, exclude).then((a) => live && setItems(a.items), () => live && setItems([]));
    return () => {
      live = false;
    };
  }, [debounced, org.slug, exclude]);
  if (items.length === 0) return null;
  return (
    <Alert severity="warning" role="status">
      <Typography variant="subtitle2">Possible duplicates</Typography>
      <Stack component="ul" sx={{ m: 0, pl: 2 }}>
        {items.map((d) => (
          <li key={`${d.id}-${d.value}`}>
            <Link href={`${sectionPath}/${d.id}`}>{d.name}</Link> ({d.typeLabel}) has {d.matched === 'website' ? 'this website' : `this ${d.matched}`}: {d.value}
          </li>
        ))}
      </Stack>
    </Alert>
  );
}

export type LeadEditorProps = Readonly<{
  id?: string;
  /** `/o/acme/leads`: links and where to go after saving. */
  sectionPath: string;
  onCancel: () => void;
  /** After Save: to the lead's page (or back). */
  onSaved: (id: string) => void;
  /** After Save & Continue on a new lead: its address becomes `/:id/edit`. */
  onCreated?: (id: string) => void;
}>;

export function LeadEditor({ id, sectionPath, onCancel, onSaved, onCreated }: LeadEditorProps) {
  const { org } = usePortal();
  const meta = useApi<FormMeta>(id ? formPath(org.slug, id) : metaPath(org.slug));
  if (meta.loading && !meta.data) return <Loading />;
  if (meta.error && !meta.data) return <Problem error={meta.error} retry={meta.reload} />;
  return <EditorForm key={meta.data!.lead?.version ?? 'new'} meta={meta.data!} id={id} sectionPath={sectionPath} onCancel={onCancel} onSaved={onSaved} onCreated={onCreated} />;
}

function EditorForm({ meta, id, sectionPath, onCancel, onSaved, onCreated }: LeadEditorProps & Readonly<{ meta: FormMeta }>) {
  const { org } = usePortal();
  const [v, setV] = useState<LeadValues>(() => (meta.lead ? valuesOf(meta.lead) : newLead(meta)));
  const [version, setVersion] = useState(meta.lead?.version);
  const [leadId, setLeadId] = useState(id);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const saved = useMemo(() => (meta.lead ? valuesOf(meta.lead) : null), [meta.lead]);
  const found = useMemo(() => ({ ...serverErrors, ...leadErrors(v, meta.fields, saved?.customValues) }), [v, meta.fields, saved, serverErrors]);
  // An empty form does not open in red: a new lead shows what is missing once someone tries to save it.
  const [tried, setTried] = useState(Boolean(id));
  const errors: typeof found = tried ? found : {};
  const set = (patch: Partial<LeadValues>) => {
    setServerErrors({});
    setV((old) => ({ ...old, ...patch }));
  };
  const stages = stagesFor(meta, v.leadType);
  /** Another lead type can have other stages: the lead keeps its stage, or gets the nearest one before it. */
  const setLeadType = (leadType: string) => {
    const next = stagesFor(meta, leadType);
    const base = meta.lead ? valuesOf(meta.lead) : v;
    const keeps = next.some((s) => s.key === v.pipelineStage && s.allowed);
    set({ leadType, pipelineStage: keeps ? v.pipelineStage : carryOver(stagesFor(meta, base.leadType), next, base.pipelineStage) });
  };
  const setProfile = (patch: Partial<Profile>) => set({ profile: { ...v.profile, ...patch } });
  const o = meta.options;
  const text = (key: keyof LeadValues, label: string, extra: { required?: boolean; multiline?: boolean; helper?: string } = {}) => (
    <TextField
      size="small"
      fullWidth
      name={key}
      id={key}
      label={label}
      required={extra.required}
      multiline={extra.multiline}
      minRows={extra.multiline ? 3 : undefined}
      value={String(v[key])}
      onChange={(e) => set({ [key]: e.target.value } as Partial<LeadValues>)}
      error={Boolean(errors[key])}
      helperText={errors[key] ?? extra.helper}
    />
  );
  const select = (key: keyof LeadValues, label: string, options: Array<{ value: string; label: string; disabled?: boolean }>, extra: { required?: boolean; none?: boolean; onPick?: (value: string) => void } = {}) => (
    <TextField select size="small" fullWidth name={key} id={key} label={label} required={extra.required} value={String(v[key])} onChange={(e) => (extra.onPick ? extra.onPick(e.target.value) : set({ [key]: e.target.value } as Partial<LeadValues>))} error={Boolean(errors[key])} helperText={errors[key]}>
      {extra.none && <MenuItem value="">None</MenuItem>}
      {options.map((x) => <MenuItem key={x.value} value={x.value} disabled={x.disabled}>{x.label}</MenuItem>)}
    </TextField>
  );
  const pText = (key: 'handle' | 'rateCard' | 'communityLink', label: string, multiline = false) => (
    <TextField size="small" fullWidth name={`profile.${key}`} id={`profile.${key}`} label={label} multiline={multiline} minRows={multiline ? 3 : undefined} value={v.profile[key]} onChange={(e) => setProfile({ [key]: e.target.value })} error={Boolean(errors[`profile.${key}`])} helperText={errors[`profile.${key}`]} />
  );
  const pNumber = (key: 'followers' | 'members' | 'engagementRate', label: string) => (
    <TextField size="small" fullWidth type="number" name={`profile.${key}`} id={`profile.${key}`} label={label} value={v.profile[key] ?? ''} onChange={(e) => setProfile({ [key]: numberOrNull(e.target.value) })} error={Boolean(errors[`profile.${key}`])} helperText={errors[`profile.${key}`]} />
  );
  const categories = [...new Set([...(meta.categories ?? []), ...(v.category ? [v.category] : [])])];
  /** A group shows for its lead types, and while the lead has (or was saved with) something in it. */
  const on = (group: GroupId) => groupOn(meta.groups, group, v) || (saved !== null && groupOn(meta.groups, group, { ...saved, leadType: v.leadType }));
  const areas = meta.areas?.[meta.cities.find((c) => c.toLowerCase() === v.city.trim().toLowerCase()) ?? ''] ?? [];

  const sections: FormSection[] = [
    {
      id: 'profile', title: 'Profile', fields: ['name', 'company', 'leadType', 'category', 'platform', 'profile.handle', 'profile.communityType', 'profile.communityLink', 'city', 'area', 'mapLink'],
      content: (
        <Box sx={grid}>
          {text('name', 'Lead name', { required: true })}
          {text('company', 'Company')}
          {select('leadType', 'Lead type', o.leadTypes, { onPick: setLeadType })}
          <Autocomplete
            options={categories}
            value={v.category || null}
            freeSolo={(meta.categories ?? []).length === 0}
            onChange={(_, category) => set({ category: category ?? '' })}
            onInputChange={(_, typed, reason) => { if ((meta.categories ?? []).length === 0 && reason === 'input') set({ category: typed }); }}
            renderInput={(p) => (
              <TextField
                {...p} size="small" required label="Category" name="category" id="category"
                error={Boolean(errors.category)}
                helperText={errors.category ?? (categories.length <= 1 ? 'Add your categories under Data › Option lists › Lead categories.' : undefined)}
              />
            )}
          />
          {on('online') && select('platform', 'Primary platform', o.platforms, { none: true })}
          {on('online') && pText('handle', 'Handle')}
          {on('community') && <OnePick label="Community type" name="profile.communityType" options={o.communityTypes} value={v.profile.communityType} onChange={(communityType) => setProfile({ communityType })} />}
          {on('community') && pText('communityLink', 'Community link')}
          <Autocomplete freeSolo options={meta.cities} value={v.city} onInputChange={(_, city) => set({ city })} renderInput={(p) => <TextField {...p} size="small" label="City" name="city" />} />
          <Autocomplete freeSolo options={areas} value={v.area} onInputChange={(_, area) => set({ area })} renderInput={(p) => <TextField {...p} size="small" label="Area" name="area" helperText={areas.length ? 'An area from the location list puts the lead on the map more exactly.' : undefined} />} />
          {text('mapLink', 'Map link', { helper: 'A Google Maps link puts the lead on the map for Nearby.' })}
        </Box>
      ),
    },
    {
      id: 'contacts', title: 'Contacts', fields: ['contacts'],
      content: (
        <RepeatingRows<Contact>
          label="Contacts"
          prefix="contacts"
          rows={v.contacts}
          onChange={(contacts) => set({ contacts })}
          newRow={blankContact}
          min={1}
          max={20}
          errors={errors}
          error={errors.contacts}
          addLabel="Add Another Contact"
          rowTitle={(_, i) => (i === 0 ? 'Primary Contact' : `Contact ${i + 1}`)}
          renderRow={(c, h) => (
            <Box sx={grid}>
              <TextField size="small" label="Name" name={h.nameOf('name')} value={c.name} onChange={(e) => h.set('name', e.target.value)} error={Boolean(h.errors.name)} helperText={h.errors.name} />
              <TextField size="small" label="Role" name={h.nameOf('role')} value={c.role} onChange={(e) => h.set('role', e.target.value)} error={Boolean(h.errors.role)} helperText={h.errors.role} />
              <StoredPhone label="Mobile" name={h.nameOf('phone')} value={c.phone} onChange={(v) => h.set('phone', v)} error={h.errors.phone} />
              <StoredPhone label="WhatsApp" name={h.nameOf('whatsapp')} value={c.whatsapp} onChange={(v) => h.set('whatsapp', v)} error={h.errors.whatsapp} />
              <TextField size="small" label="Email" name={h.nameOf('email')} value={c.email} onChange={(e) => h.set('email', e.target.value)} error={Boolean(h.errors.email)} helperText={h.errors.email} />
            </Box>
          )}
        />
      ),
    },
    ...(on('creator') || on('community') ? [{
      id: 'reach', title: 'Reach and details', fields: ['profile.followers', 'profile.engagementRate', 'profile.profileLinks', 'profile.rateCard', 'profile.members'],
      content: (
        <Box sx={grid}>
          {on('creator') && (
            <>
              {pNumber('followers', 'Followers')}
              {pNumber('engagementRate', 'Engagement rate %')}
              <TagsInput label="Niches" name="profile.niches" value={v.profile.niches} onChange={(niches) => setProfile({ niches })} />
              <TagsInput label="Profile links" name="profile.profileLinks" value={v.profile.profileLinks} onChange={(profileLinks) => setProfile({ profileLinks })} />
              <MultiPick label="Collaboration types" options={o.collaborationTypes} value={v.profile.collaborationTypes} onChange={(collaborationTypes) => setProfile({ collaborationTypes })} />
              {pText('rateCard', 'Rate card', true)}
            </>
          )}
          {on('community') && (
            <>
              {pNumber('members', 'Members')}
              <OnePick label="Meetup frequency" name="profile.meetupFrequency" options={o.meetupFrequencies} value={v.profile.meetupFrequency} onChange={(meetupFrequency) => setProfile({ meetupFrequency })} />
              <TagsInput label="Interests" name="profile.interests" value={v.profile.interests} onChange={(interests) => setProfile({ interests })} />
              <TagsInput label="Partnership interests" name="profile.partnershipInterests" value={v.profile.partnershipInterests} onChange={(partnershipInterests) => setProfile({ partnershipInterests })} />
            </>
          )}
        </Box>
      ),
    }] : []),
    { id: 'website', title: 'Website', fields: ['website'], content: text('website', 'Website', { helper: 'https://… or www.…' }) },
    {
      id: 'social', title: 'Social', fields: ['socialProfile', 'profile.socialLinks'],
      content: (
        <Stack spacing={2}>
          {text('socialProfile', 'Instagram link')}
          <RepeatingRows<SocialLink>
            label="Other links"
            prefix="profile.socialLinks"
            rows={v.profile.socialLinks}
            onChange={(socialLinks) => setProfile({ socialLinks })}
            newRow={() => ({ name: '', url: '' })}
            max={20}
            errors={errors}
            addLabel="Add link"
            rowTitle={(_, i) => `Link ${i + 1}`}
            renderRow={(l, h) => (
              <Box sx={grid}>
                <TextField size="small" label="Name" name={h.nameOf('name')} value={l.name} onChange={(e) => h.set('name', e.target.value)} error={Boolean(h.errors.name)} helperText={h.errors.name} />
                <TextField size="small" label="URL" name={h.nameOf('url')} value={l.url} onChange={(e) => h.set('url', e.target.value)} error={Boolean(h.errors.url)} helperText={h.errors.url} />
              </Box>
            )}
          />
        </Stack>
      ),
    },
    ...(on('services') ? [{
      id: 'services', title: 'Services offered', fields: ['profile.services'],
      content: (
        <Stack spacing={2}>
        <ServicesPicker leadType={v.leadType} category={v.category} value={v.profile.services} onChange={(services) => setProfile({ services })} />
        <RepeatingRows<Service>
          label="Services"
          prefix="profile.services"
          rows={v.profile.services}
          onChange={(services) => setProfile({ services })}
          newRow={() => ({ service: '', customName: '', description: '' })}
          errors={errors}
          addLabel="Add service"
          rowTitle={(s, i) => s.service || `Service ${i + 1}`}
          renderRow={(s, h) => (
            <Box sx={grid}>
              <ServiceTitleSelect leadType={v.leadType} category={v.category} value={s.service} name={h.nameOf('service')} error={h.errors.service} onChange={(x) => h.set('service', x)} />
              {s.service === OTHER_SERVICE && <TextField size="small" label="Custom service name" name={h.nameOf('customName')} value={s.customName} onChange={(e) => h.set('customName', e.target.value)} error={Boolean(h.errors.customName)} helperText={h.errors.customName} />}
              <TextField size="small" label="Description" multiline minRows={2} name={h.nameOf('description')} value={s.description} onChange={(e) => h.set('description', e.target.value)} error={Boolean(h.errors.description)} helperText={h.errors.description} sx={{ gridColumn: '1 / -1' }} />
            </Box>
          )}
        />
        </Stack>
      ),
    }] : []),
    {
      id: 'extras', title: 'Photo, tags and dynamic fields', fields: ['photo', 'tags', 'custom'],
      content: (
        <Stack spacing={2}>
          <CirclePhotoField org={org.slug} label="Profile photo" value={isFile(v.photo) ? v.photo : null} onChange={(photo) => set({ photo })} error={errors.photo} />
          <TagsInput label="Tags" name="tags" value={v.tags} onChange={(tags) => set({ tags })} />
          <DynamicFieldsRenderer fields={meta.fields} leadType={v.leadType} values={v.customValues} onChange={(customValues) => set({ customValues })} errors={errors} />
        </Stack>
      ),
    },
    {
      id: 'tracking', title: 'Tracking', fields: ['leadSource', 'assignee', 'pipelineStage', 'priority', 'nextFollowUp', 'value', 'notes', 'lostReason', 'doNotContact'],
      content: (
        <Box sx={grid}>
          {select('leadSource', 'Lead source', o.sources, { none: true })}
          <StaffPicker
            label="Assigned to"
            name="assignee"
            value={v.assignee || null}
            legacy={!v.assignee && v.owner ? v.owner : null}
            onChange={(m) => set({ assignee: m?.email ?? '', owner: m?.name ?? '' })}
            error={Boolean(errors.assignee)}
            helperText={errors.assignee}
          />
          {select('pipelineStage', 'Status', stages.map((s) => ({ value: s.key, label: s.name, disabled: !s.allowed })), { required: true })}
          {select('priority', 'Priority', o.priorities, { required: true })}
          <TextField size="small" fullWidth type="date" label="Next follow-up" name="nextFollowUp" value={v.nextFollowUp} onChange={(e) => set({ nextFollowUp: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField size="small" fullWidth type="number" label="Value" name="value" value={v.value ?? ''} onChange={(e) => set({ value: numberOrNull(e.target.value) })} error={Boolean(errors.value)} helperText={errors.value} />
          {stages.find((s) => s.key === v.pipelineStage)?.outcome === 'lost' && select('lostReason', 'Lost reason', o.lostReasons, { none: true })}
          <FormControlLabel label="Do not contact" control={<Checkbox name="doNotContact" checked={v.doNotContact} onChange={(e) => set({ doNotContact: e.target.checked })} />} />
          <Box sx={{ gridColumn: '1 / -1' }}>{text('notes', 'Notes', { multiline: true })}</Box>
        </Box>
      ),
    },
  ];

  const submit = async (intent: SubmitIntent) => {
    const payload = toPayload(v);
    try {
      if (leadId) {
        const { lead } = await updateLead(org.slug, leadId, payload, version);
        setVersion(lead.version);
        notifySuccess('Lead updated');
        if (intent === 'save') onSaved(lead.id);
      } else {
        const { lead } = await createLead(org.slug, payload);
        notifySuccess('Lead created');
        setLeadId(lead.id);
        setVersion(lead.version);
        if (intent === 'save') onSaved(lead.id);
        else onCreated?.(lead.id);
      }
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setServerErrors(e.fields);
      throw e;
    }
  };

  const status: ReactNode = <DuplicateCheck contacts={v.contacts} website={v.website} exclude={leadId} sectionPath={sectionPath} />;
  return (
    <Stack spacing={2}>
      {status}
      <SectionedForm sections={sections} errors={found} labelOf={errorLabel} onSubmit={submit} onFieldErrors={setServerErrors} onAttempt={() => setTried(true)} onCancel={onCancel} showErrors={Boolean(id)} />
    </Stack>
  );
}
