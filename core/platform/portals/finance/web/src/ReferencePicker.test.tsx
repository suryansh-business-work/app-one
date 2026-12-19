import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { admin, definition, M } from './fixtures.ts';
import { ReferencePicker } from './ReferencePicker.tsx';

function Picker() {
  const [value, setValue] = useState('');
  return <ReferencePicker label="Reference" value={value} onChange={setValue} />;
}

describe('ReferencePicker', () => {
  it('keeps a number no payment here has', async () => {
    mockApi({ [`GET ${M('payments')}`]: { items: [], total: 0, page: 1, pageSize: 10 } });
    renderPage(<Picker />, { session: admin, definition });
    await userEvent.type(screen.getByLabelText('Reference'), 'BILL-77{Enter}');
    expect(screen.getByLabelText('Reference')).toHaveValue('BILL-77');
  });
});
