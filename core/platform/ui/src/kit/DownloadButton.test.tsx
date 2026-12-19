import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderPage } from '../testing.tsx';
import { DownloadButton } from './DownloadButton.tsx';

const PATH = '/api/o/acme/papers/p1/pdf';
const draw = () => renderPage(<DownloadButton path={PATH} fileName="paper.pdf">Download PDF</DownloadButton>);

describe('DownloadButton', () => {
  it('saves the file under its name', async () => {
    const files: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { files.push(b); return 'blob:x'; }, revokeObjectURL: vi.fn() }));
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    const api = mockApi({ [`GET ${PATH}`]: new Response('%PDF-1.4', { headers: { 'content-type': 'application/pdf' } }) });
    draw();
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(names).toEqual(['paper.pdf']));
    expect(await files[0]!.text()).toBe('%PDF-1.4');
    expect(api.calls).toHaveLength(1);
    click.mockRestore();
  });

  it('says why there is no file and can be pressed again', async () => {
    mockApi({ [`GET ${PATH}`]: { status: 422, body: { error: 'This paper cannot be printed yet.' } } });
    draw();
    const button = screen.getByRole('button', { name: 'Download PDF' });
    await userEvent.click(button);
    expect(await screen.findByText('This paper cannot be printed yet.')).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it('copes with an answer that says nothing', async () => {
    mockApi({ [`GET ${PATH}`]: new Response('not json', { status: 500 }) });
    draw();
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('Request failed (500)')).toBeInTheDocument();
  });
});
