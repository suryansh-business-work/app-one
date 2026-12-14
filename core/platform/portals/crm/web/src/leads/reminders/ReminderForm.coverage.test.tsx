import { renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReminderFormDialog } from './ReminderForm.tsx';

describe('Reminder form with a lead field', () => {
  it('sends the title, due time and lead, and no lead when it is cleared', async () => {
    const onSave = vi.fn(async () => undefined);
    renderPage(<ReminderFormDialog title="Add reminder" leadField={{ key: 'lead', label: 'Lead', type: 'text' }} onClose={() => undefined} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: ' Call back ' } });
    fireEvent.change(screen.getByLabelText(/Due/), { target: { value: '2026-12-20T09:30' } });
    fireEvent.change(screen.getByLabelText(/Lead/), { target: { value: 'l1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenLastCalledWith({ title: 'Call back', dueAt: new Date('2026-12-20T09:30').toISOString(), notes: '', lead: 'l1' });

    fireEvent.change(screen.getByLabelText(/Lead/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ lead: null }));
  });
});
