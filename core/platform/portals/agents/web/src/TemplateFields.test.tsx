import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { API, template } from './fixtures.tsx';
import { TemplateFields, type TemplateChoice } from './TemplateFields.tsx';

const LIST = `GET ${API}/templates`;

function Page({ start, seen }: Readonly<{ start?: Partial<TemplateChoice>; seen: TemplateChoice[] }>) {
  const [value, setValue] = useState({ template: '', params: '', url: '', ...start });
  return <TemplateFields value={value} onChange={(v) => { seen.push(v); setValue(v); }} help="Help here" />;
}

describe('a template', () => {
  it('is picked from those Integrations knows, with a field for each value', async () => {
    const seen: TemplateChoice[] = [];
    mockApi({ [LIST]: { items: [template(), template({ id: 't2', language: 'hi' }), template({ id: 't3', name: 'bye', status: 'rejected', sendable: false, reason: 'Promises.', variables: 0, file: false })] } });
    renderPage(<Page seen={seen} />);
    const name = screen.getByLabelText('Template name');
    await userEvent.click(name);
    expect(await screen.findByText('approved · en · hi')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /welcome_back/ }));
    expect(screen.getByText(/Hello \{\{1\}\} from \{\{2\}\}/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('name'), 'Asha');
    expect(seen.at(-1)).toEqual({ template: 'welcome_back', params: 'Asha\n', url: '' });
    await userEvent.type(screen.getByLabelText('Value of {{2}}'), 'Pune');
    expect(screen.getByText('Help here')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Address of the file it opens with'), 'https://x.test/a.png');
    expect(seen.at(-1)).toEqual({ template: 'welcome_back', params: 'Asha\nPune', url: 'https://x.test/a.png' });
    await userEvent.clear(name);
    expect(seen.at(-1)!.template).toBe('');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(await screen.findByRole('option', { name: /bye/ }));
    expect(screen.getByText('WhatsApp rejected it. Promises.')).toBeInTheDocument();
    expect(screen.queryByLabelText('name')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(seen.at(-1)!.template).toBe('');
  });

  it('may have any name, and then one line for each value', async () => {
    const seen: TemplateChoice[] = [];
    mockApi({ [LIST]: { items: [] } });
    renderPage(<Page start={{ template: 'own' }} seen={seen} />);
    expect(screen.getByText('As it is approved at the WhatsApp provider.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Values of its parameters, one a line'), 'a{Enter}b');
    expect(seen.at(-1)).toEqual({ template: 'own', params: 'a\nb', url: '' });
  });
});
