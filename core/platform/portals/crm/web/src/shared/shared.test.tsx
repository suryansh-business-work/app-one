import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary.tsx';

function Boom({ fail }: Readonly<{ fail: boolean }>) {
  if (fail) throw new Error('boom');
  return <p>Fine</p>;
}

describe('ErrorBoundary', () => {
  it('shows the fallback on a crash and tries again when the key changes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(<ErrorBoundary resetKey="a"><Boom fail /></ErrorBoundary>);
    expect(screen.getByText('This part of the page could not be shown. Reload to try again.')).toBeInTheDocument();
    rerender(<ErrorBoundary resetKey="b"><Boom fail={false} /></ErrorBoundary>);
    expect(screen.getByText('Fine')).toBeInTheDocument();
    spy.mockRestore();
  });
});
