import TextField from '@mui/material/TextField';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentProps, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api.ts';
import { ColorModeProvider } from '../colorMode.tsx';
import type { StaffMember } from '../engine/staff.ts';
import { mockApi, renderPage } from '../testing.tsx';
import { COUNTRY_DIALS, PhoneInput, joinPhone, phoneKey, splitPhone } from './PhoneInput.tsx';
import { RepeatingRows, duplicateRowErrors, rowErrorsOf, validateRows } from './RepeatingRows.tsx';
import { SectionedForm, coversKey, sectionErrorCount, type FormSection } from './SectionedForm.tsx';
import { StaffPicker } from './StaffPicker.tsx';
import { ColorField, HEX_COLOR, SliderField, longHex } from './ThemeInputs.tsx';

const themed = (ui: ReactElement) => render(<ColorModeProvider initial="light">{ui}</ColorModeProvider>);

const sections: FormSection[] = [
  { id: 'basics', title: 'Basics', fields: ['name'], content: <TextField label="Name" name="name" /> },
  { id: 'contacts', title: 'Contacts', description: 'People to reach', fields: ['contacts'], content: <TextField label="Email" name="contacts.0.email" /> },
  { id: 'notes', title: 'Notes', content: <TextField label="Notes" id="notes" /> },
];

describe('SectionedForm helpers', () => {
  it('matches error keys to fields and counts them per section', () => {
    expect(coversKey('contacts', 'contacts')).toBe(true);
    expect(coversKey('contacts', 'contacts.0.email')).toBe(true);
    expect(coversKey('contacts', 'contacts[0]')).toBe(true);
    expect(coversKey('contacts', 'contactsx')).toBe(false);
    expect(sectionErrorCount({ fields: ['name', 'contacts'] }, { name: 'a', 'contacts.1.phone': 'b', other: 'c' })).toBe(2);
    expect(sectionErrorCount({}, { name: 'a' })).toBe(0);
  });
});

describe('SectionedForm', () => {
  it('blocks a save with errors, opens their sections and links each error to its field', async () => {
    const onSubmit = vi.fn();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const errors = { name: 'Required', 'contacts.0.email': 'Bad email', 'contacts.1.phone': 'Too short', orphan: 'Odd' };
    themed(<SectionedForm sections={sections} errors={errors} onSubmit={onSubmit} labelOf={(key) => (key === 'name' ? 'Lead name' : key)} />);
    expect(screen.queryByText(/Fix \d/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Contacts/ })).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).not.toHaveBeenCalled();
    const summary = screen.getByRole('alert');
    expect(summary).toHaveTextContent('Fix 4 things before saving');
    await waitFor(() => expect(summary).toHaveFocus());
    expect(screen.getByRole('button', { name: /Contacts/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('2 errors')).toBeInTheDocument();
    expect(screen.getByText('1 error')).toBeInTheDocument();

    await userEvent.click(within(summary).getByRole('button', { name: 'contacts.0.email: Bad email' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Email' })).toHaveFocus());
    expect(scroll).toHaveBeenCalled();
    await userEvent.click(within(summary).getByRole('button', { name: 'contacts.1.phone: Too short' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Contacts/ })).toHaveFocus());
    await userEvent.click(within(summary).getByRole('button', { name: 'Lead name: Required' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus());
    await userEvent.click(within(summary).getByRole('button', { name: 'orphan: Odd' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('focuses a field without scrolling where the browser cannot, and stops when the form is gone', async () => {
    const view = themed(<SectionedForm sections={sections} errors={{ name: 'Required' }} onSubmit={() => {}} showErrors />);
    expect(screen.getByRole('alert')).toHaveTextContent('Fix 1 thing before saving');
    await userEvent.click(screen.getByRole('button', { name: 'name: Required' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus());
    await userEvent.click(screen.getByRole('button', { name: 'name: Required' }));
    view.unmount();
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
  });

  it('expands and collapses every section, and one at a time', async () => {
    themed(<SectionedForm sections={sections} errors={{}} onSubmit={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    for (const name of [/Basics/, /Contacts/, /Notes/]) expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.getByRole('button', { name: /Basics/ })).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByRole('button', { name: /Notes/ }));
    expect(screen.getByRole('button', { name: /Notes/ })).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: /Notes/ }));
    expect(screen.getByRole('button', { name: /Notes/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('saves, shows the busy label, and saves and continues', async () => {
    let finish: () => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const onCancel = vi.fn();
    themed(<SectionedForm sections={[sections[0]!]} errors={{}} onSubmit={onSubmit} onCancel={onCancel} status={<span>Unsaved changes</span>} />);
    expect(screen.queryByRole('button', { name: 'Expand all' })).not.toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledWith('save');
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await act(async () => finish());
    await userEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));
    expect(onSubmit).toHaveBeenLastCalledWith('continue');
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeInTheDocument();
    await act(async () => finish());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('puts server field errors on the page and shows any failure', async () => {
    const onFieldErrors = vi.fn();
    const onSubmit = vi.fn()
      .mockRejectedValueOnce(new ApiError(422, 'Fix the highlighted fields', { 'contacts.0.email': 'Taken', unknown: 'x' }))
      .mockRejectedValueOnce(new ApiError(500, 'Server down'))
      .mockRejectedValueOnce(new Error('Offline'))
      .mockRejectedValueOnce(new ApiError(422, 'Again', { name: 'Taken' }));
    const view = themed(<SectionedForm sections={sections} errors={{}} onSubmit={onSubmit} onFieldErrors={onFieldErrors} continueLabel={null} saveLabel="Create" />);
    expect(screen.queryByRole('button', { name: 'Save & Continue' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Fix the highlighted fields')).toBeInTheDocument();
    expect(onFieldErrors).toHaveBeenCalledWith({ 'contacts.0.email': 'Taken', unknown: 'x' });
    expect(screen.getByRole('button', { name: /Contacts/ })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.submit(screen.getByRole('button', { name: 'Create' }).closest('form')!);
    expect(await screen.findByText('Server down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Offline')).toBeInTheDocument();
    view.unmount();
    themed(<SectionedForm sections={sections} errors={{}} onSubmit={onSubmit} disabled />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save & Continue' })).toBeDisabled();
  });

  it('accepts server field errors without a handler', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new ApiError(422, 'Name taken', { name: 'Taken' }));
    themed(<SectionedForm sections={sections.map((s) => ({ ...s, defaultExpanded: s.id === 'notes' }))} errors={{}} onSubmit={onSubmit} />);
    expect(screen.getByRole('button', { name: /Notes/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Basics/ })).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name taken')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Basics/ })).toHaveAttribute('aria-expanded', 'true');
  });
});

type Contact = { name: string; email: string };

function ContactRows({ initial, max, min, disabled, reorderable = true }: Readonly<{ initial: Contact[]; max?: number; min?: number; disabled?: boolean; reorderable?: boolean }>) {
  const [rows, setRows] = useState<Contact[]>(initial);
  const errors = { ...validateRows(rows, 'contacts', (row) => ({ email: row.email.includes('@') ? null : 'Enter an email', name: undefined })), ...duplicateRowErrors(rows, 'contacts', 'email', (row) => row.email.trim().toLowerCase(), 'Already added') };
  return (
    <ColorModeProvider initial="light">
      <RepeatingRows<Contact>
        label="Contacts"
        rows={rows}
        onChange={setRows}
        newRow={() => ({ name: '', email: '' })}
        prefix="contacts"
        errors={errors}
        rowTitle={max === 1 ? (row) => row.name || 'Unnamed' : undefined}
        max={max}
        min={min}
        reorderable={reorderable}
        disabled={disabled}
        error={rows.length === 0 ? 'Add at least one contact' : undefined}
        addLabel="Add contact"
        renderRow={(row, { set, update, nameOf, errors: rowErrors, index }) => (
          <>
            <TextField label={`Name ${index + 1}`} name={nameOf('name')} value={row.name} onChange={(e) => set('name', e.target.value)} />
            <TextField label={`Email ${index + 1}`} name={nameOf('email')} value={row.email} onChange={(e) => update({ ...row, email: e.target.value })} helperText={rowErrors.email} />
          </>
        )}
      />
    </ColorModeProvider>
  );
}

describe('RepeatingRows', () => {
  it('reads, checks and de-duplicates row errors', () => {
    expect(rowErrorsOf({ 'contacts.1.email': 'Bad', 'contacts.0.name': 'x', other: 'y' }, 'contacts', 1)).toEqual({ email: 'Bad' });
    expect(validateRows([{ a: '' }, { a: 'ok' }], 'rows', (row) => ({ a: row.a ? null : 'Required' }))).toEqual({ 'rows.0.a': 'Required' });
    expect(duplicateRowErrors([{ p: '1' }, { p: '' }, { p: '1' }, { p: '' }], 'rows', 'p', (row) => row.p, 'Twice')).toEqual({ 'rows.2.p': 'Twice' });
  });

  it('adds, edits, moves and removes rows, keeping each row its errors', async () => {
    render(<ContactRows initial={[{ name: 'Asha', email: 'asha@x.com' }, { name: 'Ravi', email: 'bad' }]} />);
    const group = screen.getByRole('group', { name: 'Contacts' });
    expect(within(group).getByRole('group', { name: 'Contacts 2' })).toHaveTextContent('Enter an email');
    expect(screen.getByRole('button', { name: 'Move Contacts 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Contacts 2 down' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Move Contacts 1 down' }));
    expect(screen.getByRole('textbox', { name: 'Name 1' })).toHaveValue('Ravi');
    await userEvent.click(screen.getByRole('button', { name: 'Move Contacts 2 up' }));
    expect(screen.getByRole('textbox', { name: 'Name 1' })).toHaveValue('Asha');
    await userEvent.type(screen.getByRole('textbox', { name: 'Name 1' }), '!');
    expect(screen.getByRole('textbox', { name: 'Name 1' })).toHaveValue('Asha!');
    expect(screen.getByRole('textbox', { name: 'Name 1' })).toHaveFocus();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Email 2' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Email 2' }), 'asha@x.com');
    expect(screen.getByText('Already added')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add contact' }));
    expect(screen.getByRole('textbox', { name: 'Name 3' })).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Contacts 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Contacts 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Contacts 1' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one contact');
  });

  it('stops at the most rows, keeps the fewest and can be disabled', async () => {
    const view = render(<ContactRows initial={[{ name: '', email: 'a@x' }]} max={1} min={1} reorderable={false} />);
    expect(screen.getByRole('group', { name: 'Unnamed' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add contact' })).toBeDisabled();
    expect(screen.getByText('At most 1.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move/ })).not.toBeInTheDocument();
    view.unmount();
    render(<ContactRows initial={[{ name: 'A', email: 'a@x' }, { name: 'B', email: 'b@x' }]} disabled />);
    expect(screen.getByRole('button', { name: 'Add contact' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove Contacts 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Contacts 1 down' })).toBeDisabled();
  });
});

describe('phone numbers', () => {
  it('keys, splits and joins numbers', () => {
    expect(phoneKey('+91 98765-43210')).toBe('9876543210');
    expect(phoneKey('+91 98765-43210', 12)).toBe('919876543210');
    expect(phoneKey('12345')).toBe('');
    expect(splitPhone(' 98765 43210 ')).toEqual({ dial: '+91', number: '98765 43210' });
    expect(splitPhone('98765', '+1')).toEqual({ dial: '+1', number: '98765' });
    expect(splitPhone('+91 98765 43210')).toEqual({ dial: '+91', number: '98765 43210' });
    expect(splitPhone('+1 (415) 555-0100')).toEqual({ dial: '+1', number: '(415) 555-0100' });
    expect(splitPhone('+9 71-50 123')).toEqual({ dial: '+971', number: '50 123' });
    expect(splitPhone('+999 123')).toEqual({ dial: '+91', number: '+999 123' });
    expect(joinPhone('+91', ' 98765 ')).toBe('+91 98765');
    expect(joinPhone('+91', '  ')).toBe('');
    expect(COUNTRY_DIALS[0]!.dial).toBe('+91');
  });

  function Phone({ initialDial, helperText }: Readonly<{ initialDial?: string; helperText?: string }>) {
    const [state, setState] = useState({ number: '', dial: initialDial });
    return (
      <ColorModeProvider initial="light">
        <PhoneInput label="Phone" value={state.number} dial={state.dial} name="phone" helperText={helperText} onChange={(number, dial) => setState({ number, dial })} />
        <output aria-label="stored">{joinPhone(state.dial ?? '+91', state.number)}</output>
      </ColorModeProvider>
    );
  }

  it('limits typing and changes the country code', async () => {
    render(<Phone />);
    const input = screen.getByRole('textbox', { name: 'Phone' });
    await userEvent.type(input, '98a765');
    expect(input).toHaveValue('98765');
    const code = screen.getByRole('combobox', { name: 'Phone country code' });
    expect(code).toHaveTextContent('IN +91');
    await userEvent.click(code);
    await userEvent.click(screen.getByRole('option', { name: 'United Kingdom (+44)' }));
    expect(screen.getByLabelText('stored')).toHaveTextContent('+44 98765');
    expect(screen.getByRole('combobox', { name: 'Phone country code' })).toHaveTextContent('GB +44');
  });

  it('keeps a dial code it does not list', async () => {
    render(<Phone initialDial="+7" helperText="Mobile preferred" />);
    expect(screen.getByText('Mobile preferred')).toBeInTheDocument();
    const code = screen.getByRole('combobox', { name: 'Phone country code' });
    expect(code).toHaveTextContent('+7');
    await userEvent.click(code);
    expect(screen.getByRole('option', { name: '+7' })).toBeInTheDocument();
  });
});

describe('theme inputs', () => {
  it('reads hex colours', () => {
    expect(HEX_COLOR.test('#abc')).toBe(true);
    expect(HEX_COLOR.test('#abcd')).toBe(false);
    expect(longHex('#AbC')).toBe('#aabbcc');
    expect(longHex('#D10F49')).toBe('#d10f49');
  });

  it('edits a colour by swatch or code', async () => {
    const onChange = vi.fn();
    const view = themed(<ColorField label="Brand" value="#abc" onChange={onChange} hint="Buttons and links" name="brand" />);
    expect(screen.getByLabelText('Brand swatch')).toHaveValue('#aabbcc');
    expect(screen.getByText('Buttons and links')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Brand swatch'), { target: { value: '#123456' } });
    expect(onChange).toHaveBeenCalledWith('#123456');
    await userEvent.type(screen.getByRole('textbox', { name: 'Brand' }), ' ');
    expect(onChange).toHaveBeenLastCalledWith('#abc');
    view.unmount();
    themed(<><ColorField label="Bad" value="red" onChange={onChange} disabled /><ColorField label="Plain" value="#fff" onChange={onChange} /></>);
    expect(screen.getByLabelText('Bad swatch')).toHaveValue('#000000');
    expect(screen.getByText('Must be a hex colour, like #d10f49')).toBeInTheDocument();
  });

  it('edits a number on a slider', () => {
    const onChange = vi.fn();
    themed(<><SliderField label="Radius" value={8} min={0} max={24} onChange={onChange} hint="Corners" /><SliderField label="Scale" value={2} min={1} max={4} step={0.5} unit="x" onChange={onChange} disabled /></>);
    const slider = screen.getByRole('slider', { name: 'Radius' });
    expect(slider).toHaveAttribute('aria-valuetext', '8px');
    expect(screen.getByText('Corners')).toBeInTheDocument();
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(9);
    expect(screen.getByText('2x')).toBeInTheDocument();
  });
});

const asha: StaffMember = { email: 'asha@acme.com', name: 'Asha Rao', role: 'admin' };
// Someone who never signed in here: the directory names them by their email.
const ravi: StaffMember = { email: 'ravi@acme.com', name: 'ravi@acme.com', role: 'member' };

function Picker(props: Readonly<Partial<ComponentProps<typeof StaffPicker>> & { start?: string | null }>) {
  const [value, setValue] = useState<string | null>(props.start ?? null);
  return (
    <>
      <StaffPicker label="Owner" {...props} value={value} onChange={(member) => { props.onChange?.(member); setValue(member?.email ?? null); }} />
      <button type="button" onClick={() => setValue('kiran@acme.com')}>Pick Kiran</button>
    </>
  );
}

describe('StaffPicker', () => {
  it('picks from a fixed list, searching by name or email', async () => {
    const onChange = vi.fn();
    renderPage(<Picker options={[asha, ravi]} onChange={onChange} legacy="Asha" name="owner" />);
    expect(screen.getByText('Previously: Asha')).toBeInTheDocument();
    const input = screen.getByRole('combobox', { name: 'Owner' });
    await userEvent.click(input);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['ARAsha Raoasha@acme.com', 'Rravi@acme.com']);
    await userEvent.type(input, 'RAVI');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await userEvent.type(input, 'zzz');
    expect(screen.getByText('Nobody matches')).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.click(screen.getByRole('option', { name: /Asha Rao/ }));
    expect(onChange).toHaveBeenCalledWith(asha);
    expect(input).toHaveValue('Asha Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('matches a saved email in any case', async () => {
    renderPage(<Picker options={[asha, ravi]} start="ASHA@acme.com" helperText="Who follows up" required error />);
    expect(screen.getByText('Who follows up')).toBeInTheDocument();
    const input = screen.getByRole('combobox', { name: /Owner/ });
    expect(input).toHaveValue('Asha Rao');
    await userEvent.click(input);
    expect(screen.getByRole('option', { name: /Asha Rao/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('says when there is no staff and keeps an unknown saved id', async () => {
    renderPage(<Picker options={[]} start="old@acme.com" disabled={false} />);
    const input = screen.getByRole('combobox', { name: 'Owner' });
    expect(input).toHaveValue('old@acme.com');
    await userEvent.clear(input);
    await userEvent.click(input);
    expect(screen.getByText('No staff yet')).toBeInTheDocument();
  });

  it('searches the staff directory and looks up a saved member it has not loaded', async () => {
    const api = mockApi({
      'GET /api/o/acme/staff': (call: { query: URLSearchParams }) => {
        const emails = call.query.get('emails');
        if (emails === 'ravi@acme.com') return { items: [{ ...ravi, name: 'Ravi Kumar' }] };
        if (emails) return { status: 500, body: { error: 'down' } };
        return { items: [asha, ravi] };
      },
    });
    renderPage(<Picker start="ravi@acme.com" />);
    const input = screen.getByRole('combobox', { name: 'Owner' });
    expect(input).toHaveValue('ravi@acme.com');
    await waitFor(() => expect(input).toHaveValue('Ravi Kumar'));
    expect(api.to('GET /api/o/acme/staff')[0]!.query.get('emails')).toBe('ravi@acme.com');
    await userEvent.click(input);
    await userEvent.type(input, 'a');
    expect(screen.getByLabelText('Searching staff')).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: /Asha Rao/ })).toBeInTheDocument();
    // The directory's own copy of Ravi replaces the looked-up one.
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Pick Kiran' }));
    await waitFor(() => expect(input).toHaveValue('kiran@acme.com'));
    expect(api.to('GET /api/o/acme/staff').some((c) => c.query.get('emails') === 'kiran@acme.com')).toBe(true);
  });

  it('shows a removed member the directory does not return, and ignores a lookup that was replaced', async () => {
    mockApi({ 'GET /api/o/acme/staff': { items: [] } });
    const view = renderPage(<Picker start="old@acme.com" />);
    const input = screen.getByRole('combobox', { name: 'Owner' });
    await waitFor(() => expect(input).toHaveValue('old@acme.com'));
    await userEvent.click(input);
    expect(await screen.findByRole('option', { name: /old@acme\.com \(removed\)/ })).toBeInTheDocument();
    view.unmount();
    const api = mockApi({ 'GET /api/o/acme/staff': (call: { query: URLSearchParams }) => ({ items: call.query.get('emails') === 'first@acme.com' ? [{ ...asha, email: 'first@acme.com', name: 'First' }] : [] }) });
    renderPage(<Picker start="first@acme.com" />);
    fireEvent.click(screen.getByRole('button', { name: 'Pick Kiran' }));
    await waitFor(() => expect(api.calls).toHaveLength(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByRole('combobox', { name: 'Owner' })).toHaveValue('kiran@acme.com');
  });

  it('says when the directory cannot be loaded', async () => {
    mockApi({ 'GET /api/o/acme/staff': { status: 500, body: { error: 'Directory down' } } });
    renderPage(<Picker />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Owner' }));
    expect(await screen.findByText(/Staff could not be loaded/)).toBeInTheDocument();
  });

  it('does nothing without an organization', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    themed(<Picker start="x@acme.com" />);
    expect(screen.getByRole('combobox', { name: 'Owner' })).toHaveValue('x@acme.com');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
