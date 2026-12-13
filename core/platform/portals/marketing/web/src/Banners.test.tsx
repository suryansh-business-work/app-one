import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Banners, layout, wrap } from './Banners.tsx';
import { API, definition, member } from './fixtures.ts';

const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const logo = record({ name: 'Brand logo', kind: 'logo', file: { id: 'f1', name: 'logo.png', mime: 'image/png', size: 2000 } }, { id: 'm1' });
const pdf = record({ name: 'Price list', kind: 'document', file: { id: 'f2', name: 'prices.pdf', mime: 'application/pdf', size: 9000 } }, { id: 'm2' });
const sale = record({ name: 'Spring sale', size: 'square', style: 'night', headline: 'Spring sale', ctaText: 'Shop now', status: 'ready', image: { id: 'f9', name: 'spring.png', mime: 'image/png', size: 40000 } }, { id: 'b1' });

beforeEach(() => {
  // jsdom has no canvas; the editor saves without a picture then.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

describe('banner layout', () => {
  it('keeps everything inside the banner and shrinks long headlines', () => {
    const short = layout('portrait', 'Sale', { button: true, photo: false, logo: false });
    const long = layout('portrait', 'A very long headline that keeps on going well past three lines of text', { button: true, photo: false, logo: false });
    expect(short.width).toBe(1080);
    expect(short.height).toBe(1350);
    expect(long.headline.size).toBeLessThan(short.headline.size);
    expect(long.headline.size).toBeGreaterThanOrEqual(Math.round(short.headline.size * 0.5));
    expect(short.button!.y + short.button!.h).toBeLessThanOrEqual(short.height - short.pad);
  });

  it('puts the photo on top of tall banners and to the right of wide ones', () => {
    const story = layout('story', 'Hi', { button: false, photo: true, logo: false });
    expect(story.photo).toEqual({ x: 0, y: 0, w: 1080, h: 960 });
    expect(story.headline.y).toBeGreaterThan(960);
    expect(story.button).toBeNull();
    const wide = layout('landscape', 'Hi', { button: false, photo: true, logo: true });
    expect(wide.photo!.x).toBe(660);
    expect(wide.headline.maxWidth).toBeLessThan(660);
    expect(wide.logo!.x).toBe(wide.pad);
  });

  it('wraps words to the width', () => {
    expect(wrap('one two three four', 9, (s) => s.length)).toEqual(['one two', 'three', 'four']);
    expect(wrap('  ', 10, (s) => s.length)).toEqual([]);
  });
});

describe('Banners', () => {
  it('says when there are no banners', async () => {
    mockApi({ [`GET ${API}/m/banners`]: page([]), [`GET ${API}/m/media`]: page([]) });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    expect(await screen.findByText('No banners yet. Press New banner to make the first one.')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    mockApi({ [`GET ${API}/m/banners`]: { status: 500, body: { error: 'Banners are not available' } }, [`GET ${API}/m/media`]: page([]) });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    expect(await screen.findByText('Banners are not available')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('lists banners with their picture and size', async () => {
    mockApi({ [`GET ${API}/m/banners`]: page([sale]), [`GET ${API}/m/media`]: page([]) });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    expect(await screen.findByRole('img', { name: 'Spring sale' })).toHaveAttribute('src', `${API}/files/f9`);
    expect(screen.getByText('Square 1080×1080')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', `${API}/files/f9`);
  });

  it('checks the banner, previews it and saves it with its layout', async () => {
    const api = mockApi({ [`GET ${API}/m/banners`]: page([]), [`GET ${API}/m/media`]: page([logo, pdf]), [`POST ${API}/m/banners`]: sale });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'New banner' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save banner' }));
    expect(await within(dialog).findByText('Give the banner a name.')).toBeInTheDocument();
    expect(within(dialog).getByText('Write the headline.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Spring sale');
    await userEvent.type(within(dialog).getByLabelText(/^Headline/), 'Spring sale is on');
    await userEvent.type(within(dialog).getByLabelText(/^Button text/), 'Shop now');
    expect(within(dialog).getByRole('img', { name: 'Banner preview: Spring sale is on' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Logo'));
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['None', 'Brand logo']);
    await userEvent.click(screen.getByRole('option', { name: 'Brand logo' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save banner' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/m/banners`)).toHaveLength(1));
    const values = (api.to(`POST ${API}/m/banners`)[0]?.body as { values: Record<string, unknown> }).values;
    expect(values).toMatchObject({ name: 'Spring sale', size: 'portrait', style: 'bold', headline: 'Spring sale is on', ctaText: 'Shop now', logo: 'm1', status: 'draft' });
    expect(JSON.parse(values.design as string)).toMatchObject({ version: 1, size: 'portrait', logo: 'm1' });
  });

  it('edits a banner keeping its version', async () => {
    const api = mockApi({ [`GET ${API}/m/banners`]: page([sale]), [`GET ${API}/m/media`]: page([]), [`PUT ${API}/m/banners/b1`]: sale });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    const headline = within(dialog).getByLabelText(/^Headline/);
    await userEvent.clear(headline);
    await userEvent.type(headline, 'Last days');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save banner' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/m/banners/b1`)).toHaveLength(1));
    expect(api.to(`PUT ${API}/m/banners/b1`)[0]?.body).toMatchObject({ version: 1, values: { headline: 'Last days', size: 'square', style: 'night' } });
  });
});
