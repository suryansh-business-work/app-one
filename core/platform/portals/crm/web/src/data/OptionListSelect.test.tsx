import { jsonResponse, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { definition, member } from '../fixtures.ts';
import { choicesWith, OptionListSelect, useOptionListNames } from './OptionListSelect.tsx';

vi.setConfig({ testTimeout: 30_000 });

const L = '/api/o/acme/crm/option-lists';

describe('option list select', () => {
  it('keeps values no longer offered', () => {
    expect(choicesWith(['Wifi', 'Other'], ['Parking', ''])).toEqual(['Wifi', 'Other', 'Parking']);
    expect(choicesWith(['Wifi', 'Other'], ['Wifi'])).toEqual(['Wifi', 'Other']);
  });

  it('offers the list names with Other last and keeps an old value', async () => {
    const api = mockApi({ [`GET ${L}/amenities/names`]: { names: ['Wifi', 'Parking', 'Other'] } });
    const seen = vi.fn();
    function Form() {
      const [v, setV] = useState<string | string[]>('Projector');
      return <OptionListSelect listKey="amenities" label="Amenity" value={v} onChange={(x) => { setV(x); seen(x); }} />;
    }
    renderPage(<Form />, { session: member, definition });
    const select = await screen.findByRole('combobox', { name: 'Amenity' });
    await waitFor(() => expect(select).not.toHaveAttribute('aria-disabled', 'true'));
    expect(select).toHaveTextContent('Projector (no longer offered)');
    await userEvent.click(select);
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['None', 'Wifi', 'Parking', 'Other', 'Projector (no longer offered)']);
    await userEvent.click(within(list).getByRole('option', { name: 'Parking' }));
    expect(seen).toHaveBeenCalledWith('Parking');
    expect(api.to(`GET ${L}/amenities/names`)).toHaveLength(1);
  });

  it('shows why the options did not load', async () => {
    mockApi({ [`GET ${L}/gone/names`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<OptionListSelect listKey="gone" label="Category" value="" onChange={vi.fn()} />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('picks several values from a required list, with no None entry', async () => {
    mockApi({ [`GET ${L}/tags/names`]: { names: ['Wifi', 'Parking', 'Other'] } });
    const onChange = vi.fn();
    renderPage(<OptionListSelect listKey="tags" label="Tags" value={['Wifi', 'Old']} onChange={onChange} multiple required helperText="Pick any" />, { session: member, definition });
    const select = await screen.findByRole('combobox', { name: /Tags/ });
    await waitFor(() => expect(select).not.toHaveAttribute('aria-disabled', 'true'));
    expect(screen.getByText('Pick any')).toBeInTheDocument();
    fireEvent.mouseDown(select);
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Wifi', 'Parking', 'Other', 'Old (no longer offered)']);
    fireEvent.click(within(list).getByRole('option', { name: 'Parking' }));
    expect(onChange).toHaveBeenCalledWith(['Wifi', 'Old', 'Parking']);
  });

  it('shows its own error and stays disabled when told to', async () => {
    mockApi({ [`GET ${L}/tags/names`]: { names: ['Wifi', 'Other'] } });
    renderPage(<OptionListSelect listKey="tags" label="Tag" value="Wifi" onChange={vi.fn()} disabled error="Pick a tag" />, { session: member, definition });
    expect(await screen.findByText('Pick a tag')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Tag' })).toHaveTextContent('Wifi'));
    expect(screen.getByRole('combobox', { name: 'Tag' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('loads nothing without a list, says when the request itself failed, and ignores answers after closing', async () => {
    function Names({ listKey }: Readonly<{ listKey: string | null }>) {
      const { names, error } = useOptionListNames(listKey);
      return <output>{error ?? (names ? names.join(',') : 'none')}</output>;
    }
    const fetchMock = vi.fn(() => Promise.reject('offline'));
    vi.stubGlobal('fetch', fetchMock);
    const view = renderPage(<Names listKey={null} />, { session: member, definition });
    expect(screen.getByRole('status')).toHaveTextContent('none');
    expect(fetchMock).not.toHaveBeenCalled();
    view.unmount();

    renderPage(<Names listKey="tags" />, { session: member, definition });
    expect(await screen.findByText('The options could not be loaded.')).toBeInTheDocument();

    let answer: (r: Response) => void = () => undefined;
    let fail: (e: unknown) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve as unknown as (r: Response) => void; }));
    const late = renderPage(<Names listKey="a" />, { session: member, definition });
    fetchMock.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    const lateFail = renderPage(<Names listKey="b" />, { session: member, definition });
    late.unmount();
    lateFail.unmount();
    await act(async () => {
      answer(jsonResponse({ names: ['Wifi'] }));
      fail(new Error('gone'));
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
