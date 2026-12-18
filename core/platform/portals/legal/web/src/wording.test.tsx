import { renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toHtml, WordingField, WordingView } from './wording.tsx';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), RichTextEditor: (await import('./testkit.tsx')).PlainEditor }));

describe('Wording', () => {
  it('turns plain text into paragraphs and leaves rich text as it is', () => {
    expect(toHtml('One & two\nthree\n\nFour <b>')).toBe('<p>One &amp; two<br>three</p><p>Four &lt;b&gt;</p>');
    expect(toHtml('<p>Rich</p>')).toBe('<p>Rich</p>');
    expect(toHtml('  ')).toBe('  ');
  });

  it('shows it without anything that runs', () => {
    renderPage(<WordingView content={'<p>Safe</p><img src=x onerror="alert(1)"><script>alert(1)</script>'} />);
    expect(screen.getByText('Safe')).toBeInTheDocument();
    expect(document.querySelector('script, [onerror]')).toBeNull();
  });

  it('shows the help under a field, or its error', () => {
    const { unmount } = renderPage(<WordingField label="Wording" value="Plain" onChange={() => {}} help="Write it here." />);
    expect(screen.getByLabelText('Wording')).toHaveValue('<p>Plain</p>');
    expect(screen.getByText('Write it here.')).toBeInTheDocument();
    unmount();
    renderPage(<WordingField label="Wording" value="" onChange={() => {}} help="Write it here." error="Too long" />);
    expect(screen.getByText('Too long')).toBeInTheDocument();
  });
});
