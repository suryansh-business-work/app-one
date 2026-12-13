import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { agent, API, M, page } from './fixtures.ts';
import { Learnings } from './Learnings.tsx';

const topic = record({ label: 'Basics', key: 'basics', active: true }, { id: 'tp1' });
const learning = record(
  { title: 'Getting started', topic: 'tp1', language: 'en', videoUrl: 'https://cdn.example.com/start.mp4', durationSec: 120, status: 'published', sortOrder: 0, views: 12, plays: 9, likes: 3, helpful: 2 },
  { id: 'l1', version: 7 },
);
const render = () => renderPage(<Learnings title="Learnings" />, { session: agent });

describe('Learnings', () => {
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
  });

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
    await screen.findByRole('button', { name: 'New learning' });
    expect(api.to(`PUT ${API}/learnings/l1`)[0]?.body).toMatchObject({ title: 'Start here', topic: 'tp1', status: 'published', durationSec: 120, version: 7 });
  });
});
