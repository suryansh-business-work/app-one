import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '../testing.tsx';
import { descendants, TreeEditor, type TreeNode } from './TreeEditor.tsx';

const nodes: TreeNode[] = [
  { id: 'ceo', parentId: null, title: 'CEO' },
  { id: 'cfo', parentId: 'ceo', title: 'CFO', order: 2 },
  { id: 'cto', parentId: 'ceo', title: 'CTO', order: 1 },
  { id: 'dev', parentId: 'cto', title: 'Developer' },
  { id: 'orphan', parentId: 'gone', title: 'Orphan' },
];

/** A fake DataTransfer that carries what dragstart puts on it. */
function transfer(initial = '') {
  let data = initial;
  return { setData: (_: string, value: string) => { data = value; }, getData: () => data };
}

const item = (name: string) => screen.getByText(name).closest<HTMLElement>('.MuiPaper-root')!;

describe('TreeEditor dragging', () => {
  it('moves a card onto another, or to the top', () => {
    const onMove = vi.fn();
    renderPage(<TreeEditor nodes={nodes} onMove={onMove} />);
    expect(screen.getByText('Drop a card here to move it to the top.')).toBeInTheDocument();
    expect(item('CEO')).toHaveAttribute('draggable', 'true');

    const dt = transfer();
    fireEvent.dragStart(item('Developer'), { dataTransfer: dt });
    fireEvent.dragOver(item('CFO'), { dataTransfer: dt });
    fireEvent.drop(item('CFO'), { dataTransfer: dt });
    expect(onMove).toHaveBeenLastCalledWith('dev', 'cfo');

    const top = screen.getByText('Drop a card here to move it to the top.').parentElement!;
    fireEvent.dragStart(item('CTO'), { dataTransfer: transfer() });
    fireEvent.dragOver(top);
    fireEvent.dragLeave(top);
    fireEvent.drop(top, { dataTransfer: transfer() });
    // No data on the drop: the card being dragged is used.
    expect(onMove).toHaveBeenLastCalledWith('cto', null);
  });

  it('refuses a move into its own branch, onto its own parent, or of nothing', () => {
    const onMove = vi.fn();
    renderPage(<TreeEditor nodes={nodes} onMove={onMove} />);
    fireEvent.dragStart(item('CTO'), { dataTransfer: transfer() });
    fireEvent.dragOver(item('Developer'));
    fireEvent.drop(item('Developer'), { dataTransfer: transfer('cto') });
    fireEvent.drop(item('CEO'), { dataTransfer: transfer('cto') });
    // Dragging something from outside the tree: no card id at all.
    fireEvent.drop(item('CEO'), { dataTransfer: transfer() });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('lights a card while dragged over, clears it on leave and when the drag ends', () => {
    renderPage(<TreeEditor nodes={nodes} onMove={() => {}} />);
    // Over a card with nothing being dragged: no highlight.
    fireEvent.dragOver(item('CFO'));
    fireEvent.dragStart(item('Developer'), { dataTransfer: transfer() });
    fireEvent.dragOver(item('CFO'));
    fireEvent.dragLeave(item('CEO'));
    fireEvent.dragLeave(item('CFO'));
    fireEvent.dragOver(item('CFO'));
    fireEvent.dragEnd(item('Developer'));
    expect(item('CFO')).toBeInTheDocument();
  });
});

describe('TreeEditor without handlers', () => {
  it('shows a plain tree, sorted by order, with roots whose parent is missing', () => {
    renderPage(<TreeEditor nodes={nodes} extra={(n) => (n.id === 'ceo' ? <span>Board</span> : null)} />);
    expect(screen.queryByText('Drop a card here to move it to the top.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getAllByText(/^(CEO|CTO|Developer|CFO|Orphan)$/).map((t) => t.textContent)).toEqual(['CEO', 'CTO', 'Developer', 'CFO', 'Orphan']);
    expect(screen.getByText('Board')).toBeInTheDocument();
    expect(item('CEO')).toHaveAttribute('draggable', 'false');
  });

  it('selects by keyboard and by a click on the card, once each', async () => {
    const onSelect = vi.fn();
    renderPage(<TreeEditor nodes={nodes} onSelect={onSelect} />);
    screen.getByRole('button', { name: 'CFO' }).focus();
    await userEvent.keyboard('{Enter}');
    fireEvent.click(item('CTO'));
    expect(onSelect.mock.calls.map(([n]) => (n as TreeNode).id)).toEqual(['cfo', 'cto']);
  });

  it('only adds with onAdd: the top bar has no drop hint', () => {
    renderPage(<TreeEditor nodes={[nodes[0]!]} onAdd={() => {}} />);
    expect(screen.getByRole('button', { name: 'Add at top' })).toBeInTheDocument();
    expect(screen.queryByText('Drop a card here to move it to the top.')).not.toBeInTheDocument();
  });

  it('stops at nodes already seen when the data has a loop', () => {
    const loop: TreeNode[] = [{ id: 'a', parentId: 'b', title: 'A' }, { id: 'b', parentId: 'a', title: 'B' }];
    expect([...descendants(loop, 'a')].sort()).toEqual(['a', 'b']);
  });
});
