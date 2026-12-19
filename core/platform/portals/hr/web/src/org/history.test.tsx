/** Undo and redo by keyboard, and steps that fail. */
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { STEPS_MAX, useHistory } from './history.ts';

const step = (label: string) => ({ label, undo: vi.fn().mockResolvedValue(null), redo: vi.fn().mockResolvedValue(null) });
const key = (name: string, more: KeyboardEventInit = {}, target: Element | Window = window) => fireEvent.keyDown(target, { key: name, ctrlKey: true, ...more });

describe('useHistory', () => {
  it('follows Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y', async () => {
    const reload = vi.fn();
    const { result } = renderHook(() => useHistory(reload));
    const one = step('One');
    act(() => result.current.push(one));
    key('z');
    await waitFor(() => expect(result.current.redoes).toBe('One'));
    expect(result.current.undoes).toBeUndefined();
    key('Z', { shiftKey: true });
    await waitFor(() => expect(result.current.undoes).toBe('One'));
    key('z', { ctrlKey: false, metaKey: true });
    await waitFor(() => expect(result.current.redoes).toBe('One'));
    key('y');
    await waitFor(() => expect(result.current.undoes).toBe('One'));
    expect(one.undo).toHaveBeenCalledTimes(2);
    expect(one.redo).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledTimes(4);
  });

  it('leaves other keys, text boxes and open dialogs alone', () => {
    const { result } = renderHook(() => useHistory(vi.fn()));
    const one = step('One');
    act(() => result.current.push(one));
    render(<><input aria-label="Name" /><div role="dialog"><button type="button">Save</button></div></>);
    key('z', {}, screen.getByLabelText('Name'));
    key('z', {}, screen.getByRole('button'));
    key('a');
    key('z', { altKey: true });
    key('z', { ctrlKey: false });
    expect(one.undo).not.toHaveBeenCalled();
  });

  it('takes one step at a time, keeps a step that failed and forgets the oldest', async () => {
    const { result } = renderHook(() => useHistory(vi.fn()));
    await act(() => result.current.go('redo'));
    act(() => { for (let i = 0; i <= STEPS_MAX; i += 1) result.current.push(step(`Step ${i}`)); });
    const last = step('Last');
    let fail: (error: Error) => void = () => undefined;
    last.undo.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    act(() => result.current.push(last));
    key('z');
    await waitFor(() => expect(result.current.busy).toBe(true));
    key('z');
    expect(last.undo).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error('Someone changed this seat')));
    expect(result.current.problem).toBe('Someone changed this seat');
    expect(result.current.undoes).toBe('Last');
    for (let i = 0; i < STEPS_MAX; i += 1) await act(() => result.current.go('undo'));
    expect(result.current.undoes).toBeUndefined();
    expect(result.current.redoes).toBe('Step 2');
  });
});
