import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConnectDialog, fieldProblem } from './ConnectDialog.tsx';
import type { Provider, ProviderField } from './types.ts';

const CREATE = 'POST /api/o/acme/connections';

const token: ProviderField = { key: 'public_token', label: 'Public token (pk.)', secret: false, required: true, pattern: '^pk\\.' };

const mapbox: Provider = {
  id: 'mapbox',
  name: 'Mapbox',
  category: 'maps',
  color: '#000000',
  icon: null,
  auth: 'key',
  summary: 'Mapbox maps and geocoding.',
  docs: 'https://docs.mapbox.com',
  fields: [token],
};

describe('Provider field patterns', () => {
  it('match like a JavaScript RegExp, not a whole-value HTML pattern', () => {
    expect(fieldProblem(token, 'pk.eyJ1IjoiYWNtZSJ9.abc')).toBeUndefined();
    expect(fieldProblem(token, 'sk.eyJ1IjoiYWNtZSJ9.abc')).toBe('Public token (pk.) does not look right.');
    expect(fieldProblem(token, '')).toBeUndefined();
    expect(fieldProblem({ ...token, pattern: undefined }, 'anything')).toBeUndefined();
  });

  it('accepts a valid Mapbox token and refuses a secret one before sending', async () => {
    const api = mockApi({ [CREATE]: { id: 'c1' } });
    const onSaved = vi.fn();
    renderPage(<ConnectDialog org="acme" provider={mapbox} category={undefined} redirectUri="" onClose={() => undefined} onSaved={onSaved} />);
    const input = screen.getByLabelText(/Public token/);
    expect(input).not.toHaveAttribute('pattern');
    await userEvent.type(input, 'sk.secret');
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('Public token (pk.) does not look right.')).toBeInTheDocument();
    expect(api.to(CREATE)).toHaveLength(0);
    await userEvent.clear(input);
    await userEvent.type(input, 'pk.eyJ1IjoiYWNtZSJ9.abc');
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(api.to(CREATE)[0]?.body).toMatchObject({ provider: 'mapbox', values: { public_token: 'pk.eyJ1IjoiYWNtZSJ9.abc' } });
  });
});
