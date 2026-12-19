import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '../testing.tsx';
import { FormDialog } from './FormDialog.tsx';
import { MonthCalendar } from './MonthCalendar.tsx';
import { Wizard } from './Wizard.tsx';

describe('FormDialog', () => {
  it('shows its description, a danger button and the busy label, and ignores a second submit while saving', async () => {
    let finish: () => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const onClose = vi.fn();
    renderPage(
      <FormDialog title="Delete deal" description="This cannot be undone." submitLabel="Delete" busyLabel="Deleting…" danger onSubmit={onSubmit} onClose={onClose}>
        <p>fields</p>
      </FormDialog>,
    );
    expect(screen.getByText('This cannot be undone.')).toBeInTheDocument();
    const form = screen.getByRole('button', { name: 'Delete' }).closest('form')!;
    fireEvent.submit(form);
    expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledOnce();
    // Escape does not close the dialog while saving.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('passes field errors a submit resolves with, and only when there are some', async () => {
    const onFieldErrors = vi.fn();
    const results: Array<{ fields?: Record<string, string> }> = [{}, { fields: {} }, { fields: { name: 'Name it' } }];
    renderPage(
      <FormDialog title="Add" onClose={() => {}} onFieldErrors={onFieldErrors} onSubmit={() => results.shift()}>
        <p>fields</p>
      </FormDialog>,
    );
    const save = screen.getByRole('button', { name: 'Save' });
    await userEvent.click(save);
    await userEvent.click(save);
    expect(onFieldErrors).not.toHaveBeenCalled();
    await userEvent.click(save);
    expect(onFieldErrors).toHaveBeenCalledWith({ name: 'Name it' });
  });

  it('shows a failure without field errors and passes none on', async () => {
    const onFieldErrors = vi.fn();
    renderPage(
      <FormDialog title="Add" onClose={() => {}} onFieldErrors={onFieldErrors} onSubmit={() => { throw new Error('Network down'); }}>
        <p>fields</p>
      </FormDialog>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    expect(onFieldErrors).not.toHaveBeenCalled();
  });

  it('can keep the submit button disabled', () => {
    renderPage(<FormDialog title="Add" disabled onClose={() => {}} onSubmit={() => {}}><p>x</p></FormDialog>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('Wizard', () => {
  it('goes back, cancels, and returns to a step that no longer passes its check', async () => {
    let firstOk = true;
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    renderPage(
      <Wizard
        submitLabel="Finish"
        onSubmit={onSubmit}
        onCancel={onCancel}
        steps={[
          { label: 'One', content: <p>First step</p>, validate: () => firstOk },
          { label: 'Two', content: <p>Second step</p> },
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('group', { name: 'Two' })).toHaveTextContent('Second step');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('group', { name: 'One' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    firstOk = false;
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'One' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

describe('MonthCalendar', () => {
  afterEach(() => vi.useRealTimers());

  it('goes to the previous month and back to today, and folds extra events into "+n more"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 12));
    const onMonth = vi.fn();
    const events = ['a', 'b', 'c'].map((id) => ({ id, from: '2026-11-10', to: '2026-11-10', title: `Event ${id}`, tone: 'muted' as const }));
    renderPage(<MonthCalendar month="2026-11" onMonth={onMonth} events={events} perDay={2} />);
    const day = screen.getByText('Event a').closest<HTMLElement>('[data-day="2026-11-10"]')!;
    expect(within(day).getByText('Event a')).toBeInTheDocument();
    expect(within(day).queryByText('Event c')).not.toBeInTheDocument();
    expect(within(day).getByText('+1 more')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(onMonth).toHaveBeenLastCalledWith('2026-10');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(onMonth).toHaveBeenLastCalledWith('2026-12');
  });

  it('offers no Today button on the current month', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 12));
    renderPage(<MonthCalendar month="2026-12" onMonth={() => {}} events={[]} />);
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });
});
