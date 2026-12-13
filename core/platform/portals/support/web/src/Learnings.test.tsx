import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { uploadFile } from '@dashapp/platform-ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...await original<typeof import('@dashapp/platform-ui')>(), uploadFile: vi.fn() }));
import { agent, API, M, page } from './fixtures.ts';
import { Learnings } from './Learnings.tsx';

const topic = record({ label: 'Basics', key: 'basics', active: true }, { id: 'tp1' });
const learning = record(
  { title: 'Getting started', topic: 'tp1', language: 'en', videoUrl: 'https://cdn.example.com/start.mp4', durationSec: 120, status: 'published', sortOrder: 0, views: 12, plays: 9, likes: 3, helpful: 2 },
  { id: 'l1', version: 7 },
);
const render = () => renderPage(<Learnings title="Learnings" />, { session: agent });

describe('Learnings', () => {
  beforeEach(() => vi.mocked(uploadFile).mockReset());

  it('lists learnings with their topic and counts', async () => {
    mockApi({ [`GET ${M('learning-topics')}`]: page([topic]), [`GET ${M('learnings')}`]: page([learning]) });
    render();
    expect(await screen.findByText('Getting started')).toBeInTheDocument();
    expect(screen.getAllByText('Basics').length).toBeGreaterThan(0);
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('asks for a topic before the first learning', async () => {
    mockApi({ [`GET ${M('learning-topics')}`]: page([]), [`GET ${M('learnings')}`]: page([]) });
    render();
    expect(await screen.findByText('Add a topic under Learning topics first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New learning' })).toBeDisabled();
    expect(screen.getByText('No learnings yet.')).toBeInTheDocument();
  });

  it('checks a new learning, then shows what the server refuses', async () => {
    const api = mockApi({
      [`GET ${M('learning-topics')}`]: page([topic]),
      [`GET ${M('learnings')}`]: page([]),
      [`POST ${API}/learnings`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { videoUrl: 'Video format not allowed (allowed: mp4)' } } },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'New learning' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Video link'), 'http://x.test/a.mp4');
    await userEvent.type(within(dialog).getByLabelText('Length (seconds)'), '1000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add learning' }));
    expect(await within(dialog).findByText('Give the learning a title')).toBeInTheDocument();
    expect(within(dialog).getByText('The video must be an https link')).toBeInTheDocument();
    expect(within(dialog).getByText('Use a whole number of seconds from 0 to 900')).toBeInTheDocument();
    expect(api.to(`POST ${API}/learnings`)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Getting started');
    await userEvent.clear(within(dialog).getByLabelText('Video link'));
    await userEvent.type(within(dialog).getByLabelText('Video link'), 'https://cdn.example.com/start.avi');
    await userEvent.clear(within(dialog).getByLabelText('Length (seconds)'));
    await userEvent.type(within(dialog).getByLabelText('Length (seconds)'), '120');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add learning' }));
    expect(await within(dialog).findByText('Video format not allowed (allowed: mp4)')).toBeInTheDocument();
    expect(api.to(`POST ${API}/learnings`)[0]?.body).toEqual({
      title: 'Getting started', description: '', topic: 'tp1', language: 'en', videoUrl: 'https://cdn.example.com/start.avi', durationSec: 120, status: 'draft', sortOrder: 0, thumbnail: null,
    });
  }, 20000);

  it('saves a change with the version it was read at', async () => {
    const api = mockApi({
      [`GET ${M('learning-topics')}`]: page([topic]),
      [`GET ${M('learnings')}`]: page([learning]),
      [`PUT ${API}/learnings/l1`]: { learning },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText('Title'));
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Start here');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`PUT ${API}/learnings/l1`)[0]?.body).toMatchObject({ title: 'Start here', topic: 'tp1', status: 'published', durationSec: 120, version: 7 });
  }, 20000);

  it('shows a learning with an unknown topic and language, no status and no counts, and edits it without topics', async () => {
    const bare = record({ title: 'Loose clip', topic: 'gone', language: 'fr' }, { id: 'l2', version: 1 });
    const api = mockApi({
      [`GET ${M('learning-topics')}`]: page([]),
      [`GET ${M('learnings')}`]: page([bare]),
      [`PUT ${API}/learnings/l2`]: { learning: bare },
    });
    render();
    const row = (await screen.findByText('Loose clip')).closest('tr')!;
    expect(within(row).getAllByText('—')).toHaveLength(3); // topic, language and status
    expect(within(row).getAllByText('0')).toHaveLength(4);
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Length (seconds)')).toHaveValue(null);
    expect(within(dialog).getByRole('button', { name: 'Add thumbnail' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Add the video link')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to(`PUT ${API}/learnings/l2`)).toHaveLength(0);
  });

  it('defaults an untagged learning to the first topic and English, and keeps its thumbnail', async () => {
    const thumb = { id: 'f1', name: 'start.png', size: 10, mime: 'image/png' };
    const untagged = record({ title: 'Untagged', videoUrl: 'https://cdn.example.com/u.mp4', durationSec: 30, thumbnail: thumb }, { id: 'l3', version: 2 });
    const api = mockApi({
      [`GET ${M('learning-topics')}`]: page([topic]),
      [`GET ${M('learnings')}`]: page([untagged]),
      [`PUT ${API}/learnings/l3`]: { learning: untagged },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('start.png')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Change thumbnail' })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Order'), { target: { value: '' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/learnings/l3`)).toHaveLength(1));
    expect(api.to(`PUT ${API}/learnings/l3`)[0]?.body).toMatchObject({ topic: 'tp1', language: 'en', status: 'draft', sortOrder: 0, durationSec: 30, thumbnail: thumb, version: 2 });
  });

  it('uploads a thumbnail, shows a failed upload, and ignores an empty pick', async () => {
    const thumb = { id: 'f2', name: 'cover.png', size: 10, mime: 'image/png' };
    let finish: (value: Awaited<ReturnType<typeof uploadFile>>) => void = () => undefined;
    vi.mocked(uploadFile)
      .mockRejectedValueOnce(new Error('Only images are allowed'))
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const api = mockApi({
      [`GET ${M('learning-topics')}`]: page([topic]),
      [`GET ${M('learnings')}`]: page([]),
      [`POST ${API}/learnings`]: { learning },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'New learning' }));
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText('Thumbnail');
    fireEvent.change(input, { target: { files: [] } });
    expect(uploadFile).not.toHaveBeenCalled();
    const file = new File(['x'], 'cover.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await within(dialog).findByText('Only images are allowed')).toBeInTheDocument();
    expect(uploadFile).toHaveBeenCalledWith('acme', file, { module: 'learnings', field: 'thumbnail' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await within(dialog).findByText('Uploading…')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add learning' })).toBeDisabled();
    finish(thumb);
    expect(await within(dialog).findByText('cover.png')).toBeInTheDocument();
    expect(within(dialog).queryByText('Only images are allowed')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Covers' } });
    fireEvent.change(within(dialog).getByLabelText('Video link'), { target: { value: 'https://cdn.example.com/c.mp4' } });
    fireEvent.change(within(dialog).getByLabelText('Length (seconds)'), { target: { value: '' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add learning' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/learnings`)).toHaveLength(1));
    expect(api.to(`POST ${API}/learnings`)[0]?.body).toMatchObject({ title: 'Covers', durationSec: 0, thumbnail: thumb });
  });

  it('shows when the learnings cannot be loaded', async () => {
    mockApi({ [`GET ${M('learning-topics')}`]: page([topic]), [`GET ${M('learnings')}`]: { status: 500, body: { error: 'Learnings are down' } } });
    render();
    expect(await screen.findByText('Learnings are down')).toBeInTheDocument();
  });
});
