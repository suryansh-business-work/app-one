import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api.ts';
import { FormDialog } from '../kit/FormDialog.tsx';
import { Wizard } from '../kit/Wizard.tsx';
import { mockApi, renderPage } from '../testing.tsx';
import { rules, y } from '../yup.ts';
import { Form, FormField, FormSubmit, useFormScope } from './Form.tsx';
import {
  FormAutocomplete, FormCheckbox, FormCheckboxes, FormColor, FormDate, FormDateTime, FormFile, FormMoney, FormNumber, FormPassword, FormPhone, FormRadio, FormRecordInput, FormSelect,
  FormStaff, FormSwitch, FormTags, FormText, FormTime,
} from './FormFields.tsx';
import { FormRows } from './RepeatingRows.tsx';
import { SectionedForm } from './SectionedForm.tsx';
import { flatErrors, useSchemaForm } from './useSchemaForm.ts';

const box = (name: string | RegExp) => screen.getByRole('textbox', { name });
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

const PERSON = y.object({ name: rules.text().required('Give a name.'), email: rules.email(), age: y.number().min(18) });
type Person = { name: string; email?: string; age?: number };

function PersonDialog({ onSubmit, onClose = () => {} }: Readonly<{ onSubmit: (values: Person) => unknown; onClose?: () => void }>) {
  const form = useSchemaForm(PERSON, { defaultValues: { name: '', email: '', age: '' }, onSubmit });
  return (
    <FormDialog title="Add a person" form={form} onClose={onClose}>
      <FormText name="name" label="Name" hint="As on the passport" required />
      <FormText name="email" label="Email" />
      <FormNumber name="age" label="Age" />
      <p>{form.changed ? 'changed' : 'as it was'}</p>
    </FormDialog>
  );
}

describe('useSchemaForm in a FormDialog', () => {
  it('checks a field when it is left, then with every change, and says it at the field', async () => {
    renderPage(<PersonDialog onSubmit={vi.fn()} />);
    const name = box(/^Name/);
    expect(name).toHaveAccessibleDescription('As on the passport');
    expect(screen.getByText('as it was')).toBeInTheDocument();
    await userEvent.click(name);
    expect(screen.queryByText('Give a name.')).not.toBeInTheDocument();
    fireEvent.blur(name);
    expect(await screen.findByText('Give a name.')).toBeInTheDocument();
    expect(name).toHaveAccessibleDescription('Give a name.');
    expect(name).toBeInvalid();
    await userEvent.type(name, 'A');
    expect(name).toHaveAccessibleDescription('As on the passport');
    expect(screen.getByText('changed')).toBeInTheDocument();
    await userEvent.tab();
    expect(box('Email')).toHaveFocus();
    await userEvent.keyboard('nope');
    expect(box('Email')).toBeValid();
    await userEvent.tab();
    expect(box('Email')).toHaveAccessibleDescription('Enter a valid email address');
  });

  it('goes to the first wrong field, then sends what the schema makes of the values, once', async () => {
    let finish: () => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    renderPage(<PersonDialog onSubmit={onSubmit} />);
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Age' }), '7');
    await press('Save');
    expect(box(/^Name/)).toHaveFocus();
    expect(screen.getByText('Enter 18 or more')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.type(box(/^Name/), '  Asha ');
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Age' }), '0');
    const form = box(/^Name/).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Asha', email: '', age: 70 }, 'save');
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('puts the messages of the server at their fields, and the others in one line', async () => {
    const answers = [
      new ApiError(422, 'Check the highlighted fields.', { email: 'Somebody has this email.', team: 'The team is full.' }),
      new Error('Network down'),
    ];
    renderPage(<PersonDialog onSubmit={() => { throw answers.shift(); }} />);
    await userEvent.type(box(/^Name/), 'Asha');
    await press('Save');
    expect(box('Email')).toHaveAccessibleDescription('Somebody has this email.');
    expect(box('Email')).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('Check the highlighted fields. The team is full.');
    await press('Save');
    expect(screen.getByRole('alert')).toHaveTextContent('Network down');
    expect(box('Email')).toBeValid();
  });

  it('does not put a message under a person who goes to a button', async () => {
    const onClose = vi.fn();
    renderPage(<PersonDialog onSubmit={vi.fn()} onClose={onClose} />);
    await userEvent.click(box(/^Name/));
    await press('Cancel');
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByText('Give a name.')).not.toBeInTheDocument();
  });
});

describe('flatErrors', () => {
  it('names each message by its path, a list by its own name', () => {
    expect(flatErrors({ name: { message: 'A' }, rows: Object.assign([undefined, { email: { message: 'B' }, message: { message: 'D' } }], { root: { message: 'C' } }), other: { ref: null } }))
      .toEqual({ name: 'A', 'rows.1.email': 'B', 'rows.1.message': 'D', rows: 'C' });
  });
});

describe('a form on a page', () => {
  const schema = y.object({ rows: y.array().of(y.object({ email: rules.email().required('Give an email.') })).min(1, 'Add somebody.'), body: rules.text().required('Write something.') });
  function Page({ onSubmit }: Readonly<{ onSubmit: (values: unknown) => void }>) {
    const form = useSchemaForm(schema, { defaultValues: { rows: [{ email: 'a@x.co' }, { email: 'b@x.co' }], body: '' }, onSubmit });
    return (
      <Form form={form} label="Invite">
        <FormRows name="rows" label="Person" newRow={() => ({ email: '' })} rowTitle={(row: { email: string }, i) => `${i + 1}: ${row.email || 'new'}`} reorderable>
          {(nameOf) => <FormText name={nameOf('email')} label="Email" />}
        </FormRows>
        <FormField<string> name="body">
          {({ value, onChange, onBlur, inputRef, error }) => <><input aria-label="Body" ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} /><em>{error}</em></>}
        </FormField>
        <FormSubmit>Invite</FormSubmit>
      </Form>
    );
  }

  it('keeps a list of rows: add, move, remove, with the errors of each row and of the list', async () => {
    const onSubmit = vi.fn();
    renderPage(<Page onSubmit={onSubmit} />);
    expect(screen.getByRole('form', { name: 'Invite' })).toBeInTheDocument();
    await press('Move 2: b@x.co up');
    expect(screen.getByRole('group', { name: '1: b@x.co' })).toBeInTheDocument();
    await press('Add another');
    await userEvent.type(box('Body'), 'Hello');
    await press('Invite');
    const added = within(screen.getByRole('group', { name: '3: new' })).getByRole('textbox');
    expect(added).toHaveAccessibleDescription('Give an email.');
    expect(added).toHaveFocus();
    await userEvent.type(added, 'c@x.co');
    await press('Invite');
    expect(onSubmit).toHaveBeenCalledWith({ rows: [{ email: 'b@x.co' }, { email: 'a@x.co' }, { email: 'c@x.co' }], body: 'Hello' }, 'save');
    for (const left of ['b@x.co', 'a@x.co', 'c@x.co']) await press(`Remove 1: ${left}`);
    await press('Invite');
    expect(await screen.findByText('Add somebody.')).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('names rows by the list when they have no title of their own, and shows an input of the page wrong', async () => {
    function Plain() {
      const form = useSchemaForm(schema, { defaultValues: { rows: [{ email: 'a@x.co' }], body: '' }, onSubmit: () => {} });
      return (
        <Form form={form}>
          <FormRows name="rows" label="Person" newRow={() => ({ email: '' })}>{(nameOf, index) => <FormText name={nameOf('email')} label={`Email ${index + 1}`} />}</FormRows>
          <FormField<string> name="body">{({ error }) => <em>{error}</em>}</FormField>
          <FormSubmit disabled />
        </Form>
      );
    }
    renderPage(<Plain />);
    expect(screen.getByRole('group', { name: 'Person 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.submit(box('Email 1').closest('form')!);
    expect(await screen.findByText('Write something.')).toBeInTheDocument();
  });

  it('says what to do with a field outside a form', () => {
    const Lost = () => <>{useFormScope().problem}</>;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderPage(<Lost />)).toThrow('Put this field inside a Form');
  });
});

describe('the fields', () => {
  const options = [{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }, { value: 'c', label: 'Cherry', disabled: true }];
  const say = 'Not this one.';
  const DEFAULTS = {
    text: null as string | null, money: '', password: '', date: '', datetime: '', time: '', select: '', fruit: '', free: '', many: [] as string[], tags: [] as string[], on: false, agree: false,
    kinds: ['a'], size: 'a', phone: '', colour: '#fff', owner: '', file: [], record: undefined as string | undefined, flag: false, names: [] as string[], long: '',
  };
  function All({ onSubmit, refuse = false, heard = () => {} }: Readonly<{ onSubmit?: (values: unknown) => void; refuse?: boolean; heard?: (value: unknown) => void }>) {
    const any = y.object(Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, y.mixed().nullable().test('no', say, () => !refuse)])));
    const form = useSchemaForm(any, { defaultValues: DEFAULTS, onSubmit: (values) => onSubmit?.(values) });
    return (
      <Form form={form}>
        <FormText name="text" label="Text" onChange={heard} />
        <FormMoney name="money" label="Price" currency="EUR" />
        <FormPassword name="password" label="Password" />
        <FormDate name="date" label="Day" min="2026-01-01" />
        <FormDateTime name="datetime" label="Moment" />
        <FormTime name="time" label="Time" />
        <FormSelect name="select" label="Fruit" options={options} none="No fruit" />
        <FormAutocomplete name="fruit" label="One fruit" options={options} hint="Type to search" />
        <FormAutocomplete name="free" label="Any fruit" options={options} freeSolo />
        <FormAutocomplete name="many" label="Fruits" options={options} multiple />
        <FormTags name="tags" label="Tags" />
        <FormSwitch name="on" label="On" onChange={heard} />
        <FormCheckbox name="agree" label="I agree" hint="You must" />
        <FormCheckboxes name="kinds" label="Kinds" options={options} hint="Any of them" required />
        <FormRadio name="size" label="Size" options={options} onChange={heard} />
        <FormPhone name="phone" label="Phone" hint="With its country" />
        <FormColor name="colour" label="Colour" />
        <FormStaff name="owner" label="Owner" />
        <FormFile name="file" label="Proof" accept={['image/png']} />
        <FormRecordInput field={{ key: 'record', label: 'Note', type: 'text' }} />
        <FormRecordInput name="flag" field={{ key: 'x', label: 'Flag', type: 'boolean' }} />
        <FormRecordInput name="names" field={{ key: 'y', label: 'Names', type: 'tags' }} />
        <FormSelect name="long" label="Children"><option value="">…</option></FormSelect>
        <FormSubmit />
      </Form>
    );
  }
  const staff = { 'GET /api/o/acme/staff': { items: [{ email: 'ravi@acme.com', name: 'Ravi', role: 'member' }] } };

  it('hold what a person gives', async () => {
    mockApi(staff);
    const [onSubmit, heard] = [vi.fn(), vi.fn()];
    renderPage(<All onSubmit={onSubmit} heard={heard} />);
    const pick = async (name: string | RegExp, option: string | RegExp) => {
      await userEvent.click(screen.getByRole('combobox', { name }));
      await userEvent.click(await screen.findByRole('option', { name: option }));
    };
    await userEvent.type(box('Text'), 'x');
    await userEvent.type(box('Price'), '12.5');
    expect(screen.getByText('€')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-02-03' } });
    fireEvent.change(screen.getByLabelText('Moment'), { target: { value: '2026-02-03T10:00' } });
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '10:30' } });
    expect(screen.getByRole('combobox', { name: 'Fruit' })).toHaveTextContent('No fruit');
    await pick('Fruit', 'Banana');
    await pick('One fruit', 'Apple');
    await userEvent.click(screen.getByRole('combobox', { name: 'One fruit' }));
    expect(screen.getByRole('option', { name: 'Cherry' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.type(screen.getByRole('combobox', { name: 'Any fruit' }), 'Durian');
    await pick('Fruits', 'Apple');
    await userEvent.type(screen.getByRole('combobox', { name: 'Tags' }), 'one{Enter}two');
    await userEvent.click(screen.getByRole('switch', { name: 'On' }));
    expect(screen.getByRole('checkbox', { name: 'I agree' })).toHaveAccessibleDescription('You must');
    await userEvent.click(screen.getByRole('checkbox', { name: 'I agree' }));
    const kinds = within(screen.getByRole('group', { name: /^Kinds/ }));
    await userEvent.click(kinds.getByRole('checkbox', { name: 'Banana' }));
    await userEvent.click(kinds.getByRole('checkbox', { name: 'Apple' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Banana' }));
    await pick('Phone country code', 'United Kingdom (+44)');
    expect(screen.getByRole('combobox', { name: 'Phone country code' })).toHaveTextContent('GB +44');
    await userEvent.type(box('Phone'), '20 7946');
    await userEvent.clear(box('Colour'));
    await userEvent.type(box('Colour'), '#000');
    await pick('Owner', /Ravi/);
    await userEvent.type(box('Note (optional)'), 'n');
    await userEvent.click(screen.getByRole('switch', { name: 'Flag' }));
    await press('Save');
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0]).toEqual({
      text: 'x', money: '12.5', password: 'secret', date: '2026-02-03', datetime: '2026-02-03T10:00', time: '10:30', select: 'b', fruit: 'a', free: 'Durian', many: ['a'], tags: ['one', 'two'],
      on: true, agree: true, kinds: ['b'], size: 'b', phone: '+44 20 7946', colour: '#000', owner: 'ravi@acme.com', file: [], record: 'n', flag: true, names: [], long: '',
    });
    expect(heard.mock.calls.flat()).toEqual(['x', true, 'b']);
    // Emptied again.
    await userEvent.clear(screen.getByRole('combobox', { name: 'Owner' }));
    await userEvent.clear(screen.getByRole('combobox', { name: 'One fruit' }));
    await press('Save');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit.mock.calls[1]![0]).toMatchObject({ owner: '', fruit: '' });
  });

  it('follow a value the page sets, and take an option or words of their own', async () => {
    function Filled() {
      const form = useSchemaForm(y.object({ phone: rules.phone(), fruit: rules.text() }), { defaultValues: { phone: '+91 98', fruit: '' } });
      return (
        <Form form={form}>
          <FormPhone name="phone" label="Phone" />
          <FormAutocomplete name="fruit" label="Fruit" options={options} freeSolo />
          <button type="button" onClick={() => form.setValue('phone', '+44 20 7946')}>Fill in</button>
          <output aria-label="Chosen">{form.watch('fruit')}</output>
        </Form>
      );
    }
    renderPage(<Filled />);
    fireEvent.submit(box('Phone').closest('form')!);
    expect(await screen.findByText('Enter a valid phone number, like +91 98765 43210')).toBeInTheDocument();
    expect(box('Phone')).toHaveValue('98');
    await press('Fill in');
    expect(box('Phone')).toHaveValue('20 7946');
    await act(async () => void fireEvent.submit(box('Phone').closest('form')!));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole('combobox', { name: 'Fruit' }), 'Ban');
    expect(screen.getByRole('status', { name: 'Chosen' })).toHaveTextContent('Ban');
    await userEvent.click(screen.getByRole('option', { name: 'Banana' }));
    expect(screen.getByRole('status', { name: 'Chosen' })).toHaveTextContent('b');
  });

  it('say what is wrong under themselves', async () => {
    mockApi(staff);
    renderPage(<All refuse />);
    await press('Save');
    expect(screen.getAllByText(say)).toHaveLength(Object.keys(DEFAULTS).length);
    expect(box('Text')).toHaveFocus();
    for (const name of ['Phone', 'Colour']) expect(box(name)).toHaveAccessibleDescription(say);
    for (const name of ['One fruit', 'Tags', 'Owner', 'Names (optional)']) expect(screen.getByRole('combobox', { name })).toHaveAccessibleDescription(say);
    expect(screen.getByRole('switch', { name: 'On' })).toHaveAccessibleDescription(say);
    expect(screen.getByRole('switch', { name: 'Flag' })).toHaveAccessibleDescription(say);
    expect(screen.getByRole('group', { name: /^Kinds/ })).toHaveAccessibleDescription(say);
    expect(screen.getByRole('group', { name: 'Size' })).toHaveAccessibleDescription(say);
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveAccessibleDescription(say);
  });
});

describe('Wizard with a form', () => {
  const schema = y.object({ name: rules.text().required('Give a name.'), people: y.array().of(y.object({ email: rules.email().required('Give an email.') })), code: rules.text() });
  function Steps({ onSubmit }: Readonly<{ onSubmit: (values: unknown) => void }>) {
    const form = useSchemaForm(schema, { defaultValues: { name: '', people: [{ email: '' }], code: '' }, onSubmit });
    return (
      <Wizard
        form={form} submitLabel="Finish"
        steps={[
          { label: 'One', fields: ['name'], content: <FormText name="name" label="Name" /> },
          { label: 'Note', content: <p>Read this</p> },
          { label: 'Two', fields: ['people'], content: <FormText name="people.0.email" label="Email" /> },
          { label: 'Three', content: <FormText name="code" label="Code" /> },
        ]}
      />
    );
  }

  it('checks the fields of a step before Next, and returns to the step the server refuses', async () => {
    const refusals: Error[] = [new ApiError(422, 'Look again.', { name: 'This name is taken.' }), new Error('Network down')];
    const onSubmit = vi.fn(() => { const refusal = refusals.shift(); if (refusal) throw refusal; });
    renderPage(<Steps onSubmit={onSubmit} />);
    await press('Next');
    expect(box('Name')).toHaveAccessibleDescription('Give a name.');
    await userEvent.type(box('Name'), 'Plan');
    await press('Next');
    await press('Next');
    await press('Next');
    expect(box('Email')).toHaveAccessibleDescription('Give an email.');
    await userEvent.type(box('Email'), 'a@x.co');
    await press('Next');
    await press('Finish');
    expect(await screen.findByRole('group', { name: 'One' })).toBeInTheDocument();
    expect(box('Name')).toHaveAccessibleDescription('This name is taken.');
    expect(screen.getByRole('alert')).toHaveTextContent('Look again.');
    for (let i = 0; i < 3; i += 1) await press('Next');
    await press('Finish');
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    await press('Finish');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('SectionedForm with a form', () => {
  it('opens the sections that are wrong, lists what to fix and sends the intent', async () => {
    const schema = y.object({ name: rules.text().required('Give a name.'), city: rules.text().required('Give a city.') });
    const onSubmit = vi.fn();
    function Page() {
      const [saved, setSaved] = useState('');
      const form = useSchemaForm(schema, { defaultValues: { name: '', city: '' }, onSubmit: (values, intent) => { onSubmit(values, intent); setSaved(intent); } });
      return (
        <SectionedForm
          form={form} labelOf={(key) => ({ name: 'Name', city: 'City' })[key]!} status={saved}
          sections={[{ id: 'a', title: 'Basics', fields: ['name'], content: <FormText name="name" label="Name" /> }, { id: 'b', title: 'Place', fields: ['city'], content: <FormText name="city" label="City" /> }]}
        />
      );
    }
    renderPage(<Page />);
    expect(screen.getByRole('button', { name: /Place/ })).toHaveAttribute('aria-expanded', 'false');
    await press('Save');
    const summary = await screen.findByText('Fix 2 things before saving');
    expect(summary.closest('[role="alert"]')).toHaveFocus();
    expect(screen.getByRole('button', { name: /Place/ })).toHaveAttribute('aria-expanded', 'true');
    await press('City: Give a city.');
    await waitFor(() => expect(box('City')).toHaveFocus());
    await userEvent.type(box('City'), 'Pune');
    expect(screen.getByText('Fix 1 thing before saving')).toBeInTheDocument();
    await userEvent.type(box('Name'), 'Asha');
    await press('Save & Continue');
    expect(await screen.findByText('continue')).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Asha', city: 'Pune' }, 'continue');
  });
});
