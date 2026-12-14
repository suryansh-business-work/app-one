import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRM, definition, member } from '../fixtures.ts';
import type { LocationList, Place } from './api.ts';
import { locationErrors, LocationsPage } from './LocationsPage.tsx';

const PATH = `${CRM}/settings/locations`;
const jobs = { 'GET /api/o/acme/jobs': { items: [], total: 0, page: 1, pageSize: 20 } };
const lucknow: Place = { name: 'Lucknow', lat: 26.85, lng: 80.95, areas: [{ name: 'Gomti Nagar', lat: 26.86, lng: 81.0 }] };
const list = (cities: Place[], revision = 3): LocationList => ({ cities, revision });

const textbox = (name: RegExp | string) => screen.getByRole('textbox', { name });
const numbers = (label: string) => screen.getAllByRole('spinbutton', { name: label });
const set = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const cities = () => screen.getByRole('list', { name: 'Cities' });
/** Reads a toast and closes it, so the next one in the queue shows. */
async function toast(text: string) {
  const alert = (await screen.findByText(text)).closest('[role="alert"]') as HTMLElement;
  fireEvent.click(within(alert).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByText(text)).not.toBeInTheDocument());
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('locationErrors', () => {
  it('words every problem the way the server does, and reads a city without areas', () => {
    const bad: Place[] = [
      { name: ' ', lat: 0, lng: 0 },
      { name: 'Pune', lat: 91, lng: 0, areas: [{ name: '', lat: 0, lng: 181 }, { name: 'Baner', lat: 0, lng: 0 }, { name: 'baner ', lat: Number.NaN, lng: 0 }] },
      { name: 'pune', lat: 0, lng: Number.NaN },
    ];
    expect(locationErrors(bad)).toEqual({
      'cities.0.name': 'City name is required',
      'cities.1.lat': 'Enter a latitude from -90 to 90 and a longitude from -180 to 180',
      'cities.1.areas.0.name': 'Area name is required',
      'cities.1.areas.0.lat': 'Enter a latitude from -90 to 90 and a longitude from -180 to 180',
      'cities.1.areas.2.name': 'This area is already in the city',
      'cities.1.areas.2.lat': 'Enter a latitude from -90 to 90 and a longitude from -180 to 180',
      'cities.2.name': 'This city is already on the list',
      'cities.2.lat': 'Enter a latitude from -90 to 90 and a longitude from -180 to 180',
    });
    expect(locationErrors([lucknow, { name: 'Pune', lat: 18.5, lng: 73.8 }])).toEqual({});
  });
});

describe('Settings › Lead locations', () => {
  it('edits cities and areas and saves the list, which places every lead again', async () => {
    const api = mockApi({ ...jobs, [`GET ${PATH}`]: list([lucknow, { name: 'Pune', lat: 18.5, lng: 73.8 }]), [`PUT ${PATH}`]: { ...list([], 4), job: { id: 'j1' } } });
    renderPage(<LocationsPage title="Lead locations" />, { session: member, definition });
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Lead locations' })).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Lucknow')).toBeInTheDocument();
    expect(within(cities()).getByText('1 areas')).toBeInTheDocument();

    // Pune has no areas yet.
    fireEvent.click(within(cities()).getByText('Pune'));
    expect(textbox(/^City/)).toHaveValue('Pune');
    expect(screen.getByText(/No areas yet/)).toBeInTheDocument();
    fireEvent.click(within(cities()).getByText('Lucknow'));

    // The city and its centre.
    set(textbox(/^City/), 'Lucknow City');
    set(numbers('Latitude')[0]!, '26.9');
    set(numbers('Longitude')[0]!, '81');
    // Its area.
    set(textbox(/^Area/), 'Hazratganj');
    set(numbers('Latitude')[1]!, '26.85');
    set(numbers('Longitude')[1]!, '80.94');
    // A new area starts on the city's centre; a blank one can be removed.
    fireEvent.click(screen.getByRole('button', { name: 'Add area' }));
    expect(numbers('Latitude')[2]).toHaveValue(26.9);
    fireEvent.click(screen.getByRole('button', { name: 'Remove this area' }));
    expect(screen.getAllByRole('textbox', { name: /^Area/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Add area' }));
    set(screen.getAllByRole('textbox', { name: /^Area/ })[1]!, 'Aliganj');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Aliganj' }));

    // A new city is selected; removing it goes back to the one before.
    fireEvent.click(screen.getByRole('button', { name: 'Add city' }));
    expect(within(cities()).getByText('New city')).toBeInTheDocument();
    expect(textbox(/^City/)).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Remove this city' }));
    expect(textbox(/^City/)).toHaveValue('Pune');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Pune' }));
    expect(textbox(/^City/)).toHaveValue('Lucknow City');

    fireEvent.click(screen.getByRole('button', { name: 'Save locations' }));
    await waitFor(() => expect(api.to(`PUT ${PATH}`)).toHaveLength(1));
    expect(api.to(`PUT ${PATH}`)[0]!.body).toEqual({
      cities: [{ name: 'Lucknow City', lat: 26.9, lng: 81, areas: [{ name: 'Hazratganj', lat: 26.85, lng: 80.94 }] }],
      revision: 3,
    });
    expect(await screen.findByText('Locations saved. Every lead is being placed again.')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${PATH}`)).toHaveLength(2));
  });

  it('shows what is wrong before saving and sends nothing', async () => {
    const api = mockApi({ ...jobs, [`GET ${PATH}`]: list([lucknow]), [`PUT ${PATH}`]: list([], 4) });
    renderPage(<LocationsPage title="Lead locations" />, { session: member, definition });
    await screen.findByDisplayValue('Lucknow');
    fireEvent.click(screen.getByRole('button', { name: 'Add area' }));
    set(numbers('Latitude')[0]!, '');
    expect(numbers('Latitude')[0]).toHaveValue(null);
    set(screen.getAllByRole('textbox', { name: /^Area/ })[1]!, 'gomti nagar');
    set(numbers('Longitude')[1]!, '');
    fireEvent.click(screen.getByRole('button', { name: 'Add city' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save locations' }));

    expect(await screen.findByText('Fix the highlighted cities and areas.')).toBeInTheDocument();
    expect(screen.getByText('City name is required')).toBeInTheDocument();
    fireEvent.click(within(cities()).getByText('Lucknow'));
    expect(screen.getByText('This area is already in the city')).toBeInTheDocument();
    expect(screen.getAllByText('Enter a latitude from -90 to 90 and a longitude from -180 to 180')).toHaveLength(2);
    set(textbox(/^City/), 'Pune');
    fireEvent.click(within(cities()).getByText('New city'));
    set(textbox(/^City/), 'pune');
    expect(screen.getByText('This city is already on the list')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)).toHaveLength(0);
  });

  it('shows the server\'s field problems until the list changes, and says why saving failed', async () => {
    const api = mockApi({
      ...jobs,
      [`GET ${PATH}`]: list([lucknow]),
      [`PUT ${PATH}`]: { status: 422, body: { error: 'Check the list.', fields: { 'cities.0.name': 'Someone else has this city' } } },
    });
    // Hold the save so its busy state shows.
    let release: () => void = () => undefined;
    let hold = true;
    const mocked = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (init?.method === 'PUT' && hold) {
        hold = false;
        await new Promise<void>((r) => { release = r; });
      }
      return mocked(input, init);
    });
    renderPage(<LocationsPage title="Lead locations" />, { session: member, definition });
    await screen.findByDisplayValue('Lucknow');
    fireEvent.click(screen.getByRole('button', { name: 'Save locations' }));
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
    release();
    expect(await screen.findByText('Someone else has this city')).toBeInTheDocument();
    await toast('Check the list.');
    expect(screen.getByText('Fix the highlighted cities and areas.')).toBeInTheDocument();
    set(textbox(/^City/), 'Lucknow ');
    expect(screen.queryByText('Someone else has this city')).not.toBeInTheDocument();

    api.set(`PUT ${PATH}`, { status: 409, body: { error: 'The list changed. Reload it.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save locations' }));
    await waitFor(() => expect(api.to(`PUT ${PATH}`)).toHaveLength(2));
    await toast('The list changed. Reload it.');
    expect(screen.queryByText('Fix the highlighted cities and areas.')).not.toBeInTheDocument();

    api.set(`PUT ${PATH}`, () => { throw 'offline'; });
    fireEvent.click(await screen.findByRole('button', { name: 'Save locations' }));
    await waitFor(() => expect(api.to(`PUT ${PATH}`)).toHaveLength(3));
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
  });

  it('retries a failed load, and starts an empty list with a city', async () => {
    const api = mockApi({ ...jobs, [`GET ${PATH}`]: { status: 500, body: { error: 'Locations are down' } } });
    renderPage(<LocationsPage title="Lead locations" />, { session: member, definition });
    expect(await screen.findByText('Locations are down')).toBeInTheDocument();
    api.set(`GET ${PATH}`, list([], 1));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Add a city to start.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add city' }));
    expect(textbox(/^City/)).toHaveValue('');
    expect(screen.queryByText('Add a city to start.')).not.toBeInTheDocument();
  });
});
