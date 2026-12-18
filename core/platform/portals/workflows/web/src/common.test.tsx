import { renderPage } from '@dashapp/platform-ui/testing';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Data, KindIcon, lasted, percent, Status, triggerOf, useAct, when } from './common.tsx';
import { custom } from './custom.tsx';
import { definition } from './fixtures.ts';

it('has a page for every section of its own', () => {
  expect(Object.keys(custom).sort()).toEqual(definition.sections.filter((s) => s.kind === 'custom').map((s) => s.id).sort());
});

it('writes times, parts and states in words', () => {
  expect([null, 12, 600, 7500].map(lasted)).toEqual(['—', '12 s', '10 min', '2 h 5 min']);
  expect([percent(1, 4), percent(0, 0)]).toEqual(['25%', '—']);
  expect([when(null), triggerOf('undo'), triggerOf('new')]).toEqual(['—', 'Undo', 'new']);
  renderPage(<><Status status="new" /><KindIcon kind="new" /><Data label="Text" value="plain" /><Data label="Data" value={{ a: 1 }} /></>);
  expect(screen.getByText('new')).toBeInTheDocument();
  expect(screen.getByLabelText('Text')).toHaveTextContent('plain');
  expect(screen.getByLabelText('Data')).toHaveTextContent('{ "a": 1 }');
});

describe('an action', () => {
  const start = async (work: () => Promise<unknown>, done?: string) => {
    const answers = vi.fn();
    function Page() {
      const { busy, act } = useAct();
      return <button type="button" disabled={busy} onClick={() => void act(work, done).then(answers)}>Go</button>;
    }
    renderPage(<Page />);
    await userEvent.click(screen.getByText('Go'));
    await waitFor(() => expect(answers).toHaveBeenCalled());
    return answers.mock.calls[0][0] as unknown;
  };

  it('gives its answer and says it is done', async () => {
    expect(await start(() => Promise.resolve(1), 'Done')).toBe(1);
    expect(await screen.findByText('Done')).toBeInTheDocument();
  });

  it('can be silent, and says why it failed', async () => {
    expect(await start(() => Promise.resolve(2))).toBe(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    cleanup();
    expect(await start(() => Promise.reject(new Error('No way')))).toBeNull();
    expect(await screen.findByText('No way')).toBeInTheDocument();
  });
});
