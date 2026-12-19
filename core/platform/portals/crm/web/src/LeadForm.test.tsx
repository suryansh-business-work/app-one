import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CustomField, FormGroup, GroupId } from './api.ts';
import { CustomFields } from './CustomFields.tsx';
import { CRM, definition, member, owner, pick, usualGroups } from './fixtures.ts';
import { pickTypes, shownFor } from './LeadForm.tsx';

vi.setConfig({ testTimeout: 30_000 });

const F = `${CRM}/settings/fields`;
const G = `${CRM}/settings/lead-form`;
const L = `${CRM}/option-lists`;
const leadTypes = [{ value: 'patient', label: 'Patient' }, { value: 'creator', label: 'Creator' }, { value: 'community', label: 'Community' }];
const amenity: CustomField = {
  key: 'amenity', label: 'Amenity', kind: 'select', options: [{ value: 'Parking', label: 'Parking' }], optionList: 'amenities', multi: false, placeholder: '', defaultValue: '',
  hint: '', leadTypes: ['patient'], required: false, active: true,
};
const fields = { fields: [amenity], revision: 1, leadTypes, canManage: true };
const group = (id: GroupId, label: string, details: string[]): FormGroup => ({ id, label, details, ...usualGroups[id] });
const form = { groups: [group('online', 'Platform and handle', ['Primary platform', 'Handle']), group('creator', 'Reach and collaboration', ['Followers', 'Rate card']), group('services', 'Services offered', ['Services'])], revision: 2 };
const lists = { items: [{ id: 'a', version: 1, key: 'amenities', name: 'Amenities', itemName: 'amenity', description: '', createdAt: '', updatedAt: '' }, { id: 'b', version: 1, key: 'areas', name: 'Areas', itemName: 'area', description: '', createdAt: '', updatedAt: '' }] };

describe('lead types something shows for', () => {
  it('names them, and knows every type and none', () => {
    expect(shownFor({ every: true, leadTypes: [] }, leadTypes)).toBe('Every lead type');
    expect(shownFor({ every: false, leadTypes: ['community', 'patient', 'gone'] }, leadTypes)).toBe('Patient, Community');
    expect(shownFor({ every: false, leadTypes: ['gone'] }, leadTypes)).toBe('Hidden');
  });

  it('swaps "every lead type" and single types', () => {
    const every = { every: true, leadTypes: [] };
    expect(pickTypes({ every: false, leadTypes: ['patient'] }, ['patient', '*'])).toEqual(every);
    expect(pickTypes(every, ['*', 'patient'])).toEqual({ every: false, leadTypes: ['patient'] });
    expect(pickTypes(every, [])).toEqual({ every: false, leadTypes: [] });
  });
});

describe('Built-in details of the lead form', () => {
  it('saves where a group shows', async () => {
    const api = mockApi({ [`GET ${F}`]: fields, [`GET ${G}`]: form, [`PUT ${G}`]: { ...form, revision: 3 } });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    const table = await screen.findByRole('table', { name: 'Built-in details' });
    expect(within(table).getByText('Followers, Rate card')).toBeInTheDocument();
    const picker = () => screen.getByRole('combobox', { name: 'Reach and collaboration shown for' });
    expect(picker()).toHaveTextContent('Creator');
    expect(screen.getByRole('combobox', { name: 'Services offered shown for' })).toHaveTextContent('Every lead type');
    await pick('Reach and collaboration shown for', 'Patient');
    await waitFor(() => expect(api.to(`PUT ${G}`)).toHaveLength(1));
    expect(api.to(`PUT ${G}`)[0]!.body).toEqual({ groups: { creator: { every: false, leadTypes: ['creator', 'patient'] } }, revision: 2 });
    expect(await screen.findByText('Reach and collaboration: Patient, Creator')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${G}`)).toHaveLength(2));
  });

  it.each([
    ['what the server says', { status: 409, body: { error: 'Someone else saved these settings a moment ago.' } }, 'Someone else saved these settings a moment ago.'],
    ['a plain message for anything else', () => { throw 'offline'; }, 'Saving failed'],
  ])('shows %s when saving fails, and loads the form again', async (_, answer, message) => {
    const api = mockApi({ [`GET ${F}`]: fields, [`GET ${G}`]: form, [`PUT ${G}`]: answer });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    await screen.findByRole('table', { name: 'Built-in details' });
    await pick('Reach and collaboration shown for', 'Every lead type');
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${G}`)).toHaveLength(2));
  });

  it('is read only for members, and shows a failed load', async () => {
    const api = mockApi({ [`GET ${F}`]: { ...fields, canManage: false }, [`GET ${G}`]: form });
    const page = renderPage(<CustomFields title="Dynamic fields" />, { session: member, definition });
    expect(await screen.findByRole('combobox', { name: 'Platform and handle shown for' })).toHaveAttribute('aria-disabled', 'true');
    page.unmount();
    api.set(`GET ${G}`, { status: 500, body: { error: 'The form is down' } });
    renderPage(<CustomFields title="Dynamic fields" />, { session: member, definition });
    expect(await screen.findByText('The form is down')).toBeInTheDocument();
  });
});

describe('A dynamic field for some lead types, on an option list', () => {
  it('shows what it applies to, and saves the list and the types', async () => {
    const api = mockApi({ [`GET ${F}`]: fields, [`GET ${G}`]: form, [`GET ${L}`]: lists, [`PUT ${F}/amenity`]: { field: amenity, revision: 2 } });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    const table = await screen.findByRole('table', { name: 'Dynamic fields' });
    expect(within(table).getByText('Patient')).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Amenity' });
    expect(await within(dialog).findByText('The field follows the list: change the list and every form has it.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Add option' })).not.toBeInTheDocument();
    await pick('Choices from', 'List: Areas', dialog);
    // No type at all would hide the field: that is what the switch is for.
    await pick('Shown for', 'Patient', dialog);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Pick at least one lead type, or switch the field off.')).toBeInTheDocument();
    await pick('Shown for', 'Community', dialog);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${F}/amenity`)).toHaveLength(1));
    expect(api.to(`PUT ${F}/amenity`)[0]!.body).toMatchObject({ optionList: 'areas', options: [], leadTypes: ['community'] });
  });

  it('keeps the list\'s names as a start for options of its own, and shows a server error on the list', async () => {
    const api = mockApi({
      [`GET ${F}`]: fields, [`GET ${G}`]: form, [`GET ${L}`]: { status: 500, body: { error: 'The lists are down' } },
      [`PUT ${F}/amenity`]: { status: 422, body: { error: 'Pick one of your option lists.', fields: { '0.optionList': 'Pick one of your option lists.' } } },
    });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    await userEvent.click(within(await screen.findByRole('table', { name: 'Dynamic fields' })).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Amenity' });
    expect(await within(dialog).findByText('The lists are down')).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Choices from' })).toHaveTextContent('amenities');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findAllByText('Pick one of your option lists.')).not.toHaveLength(0);
    await pick('Choices from', 'Options of its own', dialog);
    expect(within(dialog).getByLabelText('Option 1 label')).toHaveValue('Parking');
    api.set(`PUT ${F}/amenity`, { field: amenity, revision: 2 });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${F}/amenity`)).toHaveLength(2));
    expect(api.to(`PUT ${F}/amenity`)[1]!.body).toMatchObject({ optionList: '', options: [{ value: 'Parking', label: 'Parking' }], leadTypes: ['patient'] });
  });
});
