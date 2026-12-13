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

const photo = record({ name: 'Team photo', kind: 'photo', file: { id: 'f3', name: 'team.jpg', mime: 'image/jpeg', size: 9000 } }, { id: 'm3' });
const broken = record({ name: 'Old backdrop', kind: 'photo', file: { id: 'bad', name: 'old.jpg', mime: 'image/jpeg', size: 9000 } }, { id: 'm4' });
const photo2 = record({ name: 'Shop front', kind: 'photo', file: { id: 'f6', name: 'shop.jpg', mime: 'image/jpeg', size: 9000 } }, { id: 'm6' });
const noFile = record({ name: 'Empty', kind: 'photo' }, { id: 'm5' });

class FakeImage {
  width = 400;
  height = 200;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(v: string) {
    setTimeout(() => (v.endsWith('/bad') ? this.onerror?.() : this.onload?.()), 0);
  }
}

class FakeXhr {
  status = 200;
  responseText = JSON.stringify({ id: 'f10', name: 'Spring sale.png', mime: 'image/png', size: 100 });
  upload = { onprogress: null };
  onload: (() => void) | null = null;
  url = '';
  static sent: FakeXhr[] = [];
  open(_m: string, url: string) { this.url = url; }
  setRequestHeader() { /* headers are not checked here */ }
  send() { FakeXhr.sent.push(this); setTimeout(() => this.onload?.(), 0); }
}

function fakeContext() {
  return {
    fillStyle: '', font: '', textAlign: '', textBaseline: '',
    fillRect: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(),
    measureText: (s: string) => ({ width: s.length * 40 }),
  };
}

describe('Banners, drawing and managing', () => {
  it('draws the banner, uploads the PNG and saves it with the picture', async () => {
    const ctx = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png'], { type: 'image/png' })); });
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const api = mockApi({ [`GET ${API}/m/banners`]: page([]), [`GET ${API}/m/media`]: page([logo, photo, photo2, noFile]), [`POST ${API}/m/banners`]: sale });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'New banner' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Spring sale');
    await userEvent.type(within(dialog).getByLabelText(/^Headline/), 'Spring sale is on now');
    await userEvent.type(within(dialog).getByLabelText(/^Button text/), 'Shop now');
    const choose = async (label: string, option: string) => {
      await userEvent.click(within(dialog).getByLabelText(label));
      await userEvent.click(await screen.findByRole('option', { name: option }));
    };
    await choose('Size', 'Landscape 1200×628');
    expect(within(dialog).getByText('Link previews, LinkedIn and X')).toBeInTheDocument();
    await choose('Look', 'Calm');
    await choose('Status', 'Ready');
    await choose('Background picture', 'Shop front');
    await choose('Photo', 'Team photo');
    await choose('Logo', 'Brand logo');
    const preview = within(dialog).getByRole('img', { name: 'Banner preview: Spring sale is on now' });
    expect(preview.querySelectorAll('img')).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save banner' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/m/banners`)).toHaveLength(1));
    expect(FakeXhr.sent[0]?.url).toBe(`${API}/files?module=banners&field=image`);
    const values = (api.to(`POST ${API}/m/banners`)[0]?.body as { values: Record<string, unknown> }).values;
    expect(values).toMatchObject({ size: 'landscape', style: 'calm', status: 'ready', background: 'm6', photo: 'm3', logo: 'm1', image: { id: 'f10' } });
    expect(ctx.drawImage).toHaveBeenCalledTimes(3);
    expect(ctx.fillText).toHaveBeenCalledWith('Shop now', expect.any(Number), expect.any(Number));
    expect(ctx.roundRect).toHaveBeenCalled();
  });

  it('draws a plain banner without pictures or a button', async () => {
    const ctx = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(null); });
    vi.stubGlobal('Image', FakeImage);
    const api = mockApi({ [`GET ${API}/m/banners`]: page([]), [`GET ${API}/m/media`]: page([broken]), [`POST ${API}/m/banners`]: sale });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'New banner' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Background picture'));
    await userEvent.click(await screen.findByRole('option', { name: 'Old backdrop' }));
    expect(within(dialog).getByRole('img', { name: 'Banner preview: no headline yet' })).toHaveTextContent('Your headline');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Plain');
    await userEvent.type(within(dialog).getByLabelText(/^Headline/), 'Hello');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save banner' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/m/banners`)).toHaveLength(1));
    const values = (api.to(`POST ${API}/m/banners`)[0]?.body as { values: Record<string, unknown> }).values;
    expect(values).toMatchObject({ ctaText: null, background: 'm4', photo: null, logo: null, campaign: null });
    expect(values).not.toHaveProperty('image');
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(ctx.roundRect).not.toHaveBeenCalled();
  });

  it('saves without a picture where the browser cannot draw, and keeps unknown settings safe', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw new Error('no canvas'); });
    const odd = record({ name: '', size: 'poster', style: 'neon', headline: '', photo: 'gone', status: '' }, { id: 'b2' });
    const api = mockApi({ [`GET ${API}/m/banners`]: page([odd]), [`GET ${API}/m/media`]: { status: 500, body: { error: 'Media is down' } }, [`PUT ${API}/m/banners/b2`]: odd });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    expect(await screen.findByText('No picture yet')).toBeInTheDocument();
    expect(screen.getByText('Portrait 1080×1350')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Download' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Could not load the media library: Media is down')).toBeInTheDocument();
    expect(within(dialog).getByText('A picture no longer in the library')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Fixed');
    await userEvent.type(within(dialog).getByLabelText(/^Headline/), 'Back');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save banner' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/m/banners/b2`)).toHaveLength(1));
    expect(api.to(`PUT ${API}/m/banners/b2`)[0]?.body).toMatchObject({ values: { size: 'portrait', style: 'bold', status: 'draft', photo: 'gone' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names pictures and downloads after the banner, closes the editor and deletes a banner', async () => {
    const unnamed = record({ name: '', headline: '', size: 'story', image: { id: 'f8', name: 'x.png', mime: 'image/png', size: 1 } }, { id: 'b3' });
    const api = mockApi({ [`GET ${API}/m/banners`]: page([unnamed]), [`GET ${API}/m/media`]: page([]), [`DELETE ${API}/m/banners/b3`]: {} });
    renderPage(<Banners title="Banners" />, { definition, session: member });
    expect(await screen.findByRole('link', { name: 'Download' })).toHaveAttribute('download', 'banner.png');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(api.to(`DELETE ${API}/m/banners/b3`)).toHaveLength(1));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.to(`GET ${API}/m/banners`).length).toBeGreaterThanOrEqual(2);
  });
});
