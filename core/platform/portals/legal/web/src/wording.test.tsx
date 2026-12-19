import { Form, FormSubmit, useSchemaForm, y } from '@dashapp/platform-ui';
import { renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FormWording, toHtml, WordingView } from './wording.tsx';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), RichTextEditor: (await import('./testkit.tsx')).PlainEditor }));

function Letter({ content }: Readonly<{ content: string }>) {
  const form = useSchemaForm(y.object({ content: y.string().max(5, 'Too long') }), { defaultValues: { content } });
  return <Form form={form}><FormWording name="content" label="Wording" help="Write it here." /><FormSubmit /></Form>;
}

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

  it('shows the help under a field, or its error', async () => {
    renderPage(<Letter content="Plain words" />);
    expect(screen.getByLabelText('Wording')).toHaveValue('<p>Plain words</p>');
    expect(screen.getByText('Write it here.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Too long')).toBeInTheDocument();
  });
});
