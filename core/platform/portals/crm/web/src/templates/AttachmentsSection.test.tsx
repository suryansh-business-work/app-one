import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { definition, owner } from '../fixtures.ts';
import { AttachmentsSection, attachmentProblem, ONLY_IMAGE_OR_VIDEO } from './AttachmentsSection.tsx';

vi.setConfig({ testTimeout: 30_000 });

const T = '/api/o/acme/crm/email-templates';

let toasts: string[] = [];
const onToast = (e: Event) => toasts.push((e as CustomEvent<{ message: string }>).detail.message);
beforeEach(() => { toasts = []; window.addEventListener('dashapp:notify', onToast); });
afterEach(() => window.removeEventListener('dashapp:notify', onToast));
const toasted = (message: string) => waitFor(() => expect(toasts).toContain(message));

const section = () => renderPage(<AttachmentsSection templateId="t1" attachments={[]} busy={false} onChange={vi.fn(async () => true)} />, { session: owner, definition });

describe('Attachments section', () => {
  it('refuses a file the browser gives no type, and closes the problem', async () => {
    expect(attachmentProblem(new File(['x'], 'notes'))).toBe(ONLY_IMAGE_OR_VIDEO);
    mockApi({ [`GET ${T}/t1/videos`]: { videos: [], maxMb: 25 } });
    section();
    await act(async () => { fireEvent.change(screen.getByLabelText('Attachment file'), { target: { files: [new File(['x'], 'notes')] } }); });
    const alert = (await screen.findByText(ONLY_IMAGE_OR_VIDEO)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(alert).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText(ONLY_IMAGE_OR_VIDEO)).not.toBeInTheDocument());
  });

  it('names an unnamed video after its link and says why removing it failed', async () => {
    const video = { id: 'v1', name: '', mime: 'video/mp4', size: 3, url: 'https://crm.example/videos/tour.mp4', kind: 'video' };
    const api = mockApi({
      [`GET ${T}/t1/videos`]: { videos: [video], maxMb: 25 },
      [`DELETE ${T}/t1/videos/v1`]: { status: 500, body: { error: 'The video store is down.' } },
    });
    section();
    expect(await screen.findByRole('link', { name: 'tour.mp4' })).toHaveAttribute('href', video.url);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await toasted('The video store is down.');
    api.set(`DELETE ${T}/t1/videos/v1`, () => { throw 'offline'; });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await toasted('Removing failed');
    expect(screen.getByRole('link', { name: 'tour.mp4' })).toBeInTheDocument();
  });

  it('ignores the videos that arrive after the section closed', async () => {
    let answer: (r: Response) => void = () => {};
    const late = new Promise<Response>((resolve) => { answer = resolve; });
    vi.stubGlobal('fetch', vi.fn(() => late));
    const { unmount } = section();
    unmount();
    const body = { videos: [{ id: 'v1', name: 'late.mp4', mime: 'video/mp4', size: 3, url: 'u', kind: 'video' }], maxMb: 25 };
    await act(async () => { answer(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })); await late; });
    expect(screen.queryByText('late.mp4')).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
