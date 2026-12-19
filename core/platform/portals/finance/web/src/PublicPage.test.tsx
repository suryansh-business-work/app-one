import { mockApi } from '@dashapp/platform-ui/testing';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockDownloads, paper } from './fixtures.ts';
import { PublicPage, publicToken } from './PublicPage.tsx';

const LINK = 'GET /api/t/tok';
const answer = (page: object) => ({ org: { name: 'Acme Corp', logo: null }, page: { paper: paper(), pdf: null, logo: null, ...page } });

describe('A document opened from its link', () => {
  beforeEach(mockDownloads);

  it('reads the token from the address', () => {
    expect(publicToken('/s/abc_D-1')).toBe('abc_D-1');
    expect(publicToken('/o/acme/s/invoices')).toBeNull();
  });

  it('shows, prints and downloads the document', async () => {
    mockApi({ [LINK]: answer({ pdf: btoa('%PDF-1.4'), logo: 'data:image/png;base64,AA==' }) });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    render(<PublicPage token="tok" />);
    expect(await screen.findByRole('heading', { name: 'TAX INVOICE' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Acme Corp' })).toBeInTheDocument();
    expect(screen.getByText('GST 18%')).toBeInTheDocument();
    expect(screen.getByText('Balance due')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay online' })).toHaveAttribute('href', 'https://pay.example/1');
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(URL.createObjectURL).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
  });

  it('offers only printing without a PDF, and says when tax is inside the price', async () => {
    mockApi({ [LINK]: answer({ paper: paper({ inclusive: true }) }) });
    render(<PublicPage token="tok" />);
    expect(await screen.findByText('GST 18% (included)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument();
  });

  it('says why a link does not open', async () => {
    const api = mockApi({ [LINK]: { status: 410, body: { error: 'Expired', status: 'expired' } } });
    const says = async (text: RegExp) => {
      const { unmount } = render(<PublicPage token="tok" />);
      expect(await screen.findByText(text)).toBeInTheDocument();
      unmount();
    };
    await says(/This link has expired/);
    api.set(LINK, { status: 404, body: null });
    await says(/This link is not valid/);
    api.set(LINK, { status: 500, body: { error: 'x' } });
    await says(/could not be opened/);
    api.set(LINK, () => { throw new TypeError('Failed to fetch'); });
    await says(/could not be opened/);
  });
});
