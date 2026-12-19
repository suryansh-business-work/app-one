import { FormScope, useSchemaForm } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomField } from '../api.ts';
import { CRM, member, pick } from '../fixtures.ts';
import { DynamicFieldsRenderer, DynamicValuesView, shownValue, valueText } from './DynamicFields.tsx';
import { blankLead, formOf, leadSchema } from './model.ts';
import { locate, NearbyDialog } from './Nearby.tsx';

vi.setConfig({ testTimeout: 30_000 });

const base: CustomField = { key: 'k', label: 'K', kind: 'text', options: [], optionList: '', multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true };
const opts = [{ value: 'calm', label: 'Calm' }, { value: 'loud', label: 'Loud' }];

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The fields inside a form; `seen` is what it holds. */
let seen: Record<string, unknown> = {};
function Fields({ fields, values }: Readonly<{ fields: CustomField[]; values: Record<string, unknown> }>) {
  const form = useSchemaForm(leadSchema(), { defaultValues: formOf({ ...blankLead(), customValues: values }) });
  seen = form.watch('custom');
  return (
    <FormScope value={form}>
      <DynamicFieldsRenderer fields={fields} leadType="business" />
    </FormScope>
  );
}

describe('Dynamic fields, every kind', () => {
  const fields: CustomField[] = [
    { ...base, key: 'mood', label: 'Mood', kind: 'select', options: opts, defaultValue: 'calm', placeholder: 'Pick a mood' },
    { ...base, key: 'tier', label: 'Tier', kind: 'select', options: opts, required: true },
    { ...base, key: 'tags', label: 'Tags', kind: 'select', options: opts, multi: true },
    { ...base, key: 'seats', label: 'Seats', kind: 'number' },
    { ...base, key: 'opened', label: 'Opened', kind: 'date' },
    { ...base, key: 'about', label: 'About', kind: 'textarea' },
    { ...base, key: 'code', label: 'Code', kind: 'text', defaultValue: 'X1' },
  ];

  it('shows saved values over defaults, and sends every change', async () => {
    renderPage(<Fields fields={fields} values={{ tags: 'odd', seats: null, opened: null, about: null, tier: null }} />);
    expect(screen.getByDisplayValue('X1')).toBeInTheDocument();
    expect(screen.getByLabelText('Seats')).toHaveValue(null);
    expect(screen.getByText('Calm')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'Y2' } });
    expect(seen).toMatchObject({ code: 'Y2' });
    fireEvent.change(screen.getByLabelText('Seats'), { target: { value: '12' } });
    expect(seen).toMatchObject({ seats: 12 });
    await userEvent.click(screen.getByRole('combobox', { name: 'Mood' }));
    expect(screen.getByRole('option', { name: 'None' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'Loud' }));
    expect(seen).toMatchObject({ mood: 'loud' });
    await userEvent.click(screen.getByRole('combobox', { name: /Tier/ }));
    expect(screen.queryByRole('option', { name: 'None' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
  });

  it('shows multi-select chips, unknown values by their key', () => {
    renderPage(<Fields fields={fields} values={{ tags: ['calm', 'odd'], code: null }} />);
    const tags = screen.getByRole('combobox', { name: 'Tags' });
    expect(within(tags).getByText('Calm')).toBeInTheDocument();
    expect(within(tags).getByText('odd')).toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toHaveValue('');
  });

  it('reads defaults and values as text', () => {
    expect(shownValue(fields[0]!)).toBe('calm');
    expect(shownValue(fields[6]!)).toBe('X1');
    expect(shownValue({ ...fields[2]!, defaultValue: 'calm, loud' })).toEqual(['calm', 'loud']);
    expect(shownValue(fields[3]!, 4)).toBe(4);
    expect(valueText(fields[0]!, 'loud')).toBe('Loud');
    expect(valueText(fields[0]!, 'odd')).toBe('odd');
  });

  it('lists unknown multi-select values by their key', () => {
    renderPage(<DynamicValuesView fields={fields} values={{ tags: ['loud', 'odd'], mood: 'calm' }} />);
    expect(screen.getByText('Loud')).toBeInTheDocument();
    expect(screen.getByText('odd')).toBeInTheDocument();
    expect(screen.getByText('Calm')).toBeInTheDocument();
  });
});

describe('Nearby search', () => {
  const places = { [`GET ${CRM}/places`]: { items: [{ name: 'Lucknow', lat: 26.85, lng: 80.95 }] } };

  it('says when the browser has no location at all', async () => {
    await expect(locate()).rejects.toThrow('This browser cannot share its location.');
  });

  it('searches around you with the chosen radius', async () => {
    mockApi(places);
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: 26.8, longitude: 80.9 } }) } });
    const onSearch = vi.fn();
    const onClose = vi.fn();
    renderPage(<NearbyDialog open onClose={onClose} onSearch={onSearch} />, { session: member });
    fireEvent.change(screen.getByRole('slider'), { target: { value: 10 } });
    expect(screen.getByText('Radius: 10 km')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(onSearch).toHaveBeenCalledWith({ lat: 26.8, lng: 80.9, label: 'you', radiusKm: 10 }), { timeout: 4000 });
    expect(onClose).toHaveBeenCalled();
  });

  it('shows when the location could not be found, or the search broke', async () => {
    mockApi(places);
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (_ok: unknown, no: (e: { code: number }) => void) => no({ code: 3 }) } });
    renderPage(<NearbyDialog open onClose={() => undefined} onSearch={() => undefined} />, { session: member });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Your location could not be found. Try again or pick a city.', {}, { timeout: 4000 })).toBeInTheDocument();
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: () => { throw 'blocked'; } } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Something went wrong', {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it('asks for a city again when the picked one is no longer offered', async () => {
    const api = mockApi(places);
    const onSearch = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return <><button type="button" onClick={() => setOpen((o) => !o)}>toggle</button><NearbyDialog open={open} onClose={() => undefined} onSearch={onSearch} /></>;
    }
    renderPage(<Harness />, { session: member });
    fireEvent.click(screen.getByRole('button', { name: 'Near a place' }));
    await pick('City', 'Lucknow', screen.getByRole('dialog'));
    api.set(`GET ${CRM}/places`, { items: [] });
    fireEvent.click(screen.getByText('toggle'));
    fireEvent.click(screen.getByText('toggle'));
    await waitFor(() => expect(api.to(`GET ${CRM}/places`)).toHaveLength(2));
    fireEvent.click(await screen.findByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Pick a city', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('offers no cities while the places cannot load', async () => {
    mockApi({});
    renderPage(<NearbyDialog open onClose={() => undefined} onSearch={() => undefined} />, { session: member });
    fireEvent.click(screen.getByRole('button', { name: 'Near a place' }));
    await userEvent.click(screen.getByRole('combobox', { name: /City/ }));
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });
});
