import type { FlowNode } from '@dashapp/platform-ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { exitsOf, Inspector, lines, parseGraph, starter, summaryOf } from './flowKinds.tsx';

const node = (kind: string, config?: Record<string, unknown>): FlowNode => ({ id: 'n', kind, x: 0, y: 0, config });

describe('flow step helpers', () => {
  it('reads list settings from text, numbers and arrays', () => {
    expect(lines('a\n  b \n\n')).toEqual(['a', 'b']);
    expect(lines(['x', 3, null])).toEqual(['x', '3', '']);
    expect(lines(undefined)).toEqual([]);
  });

  it('names the exits of every step', () => {
    expect(exitsOf(node('wait_for_reply')).map((e) => e.label)).toEqual(['Reply', 'No reply']);
    expect(exitsOf(node('ai_classify', { labels: ['refund', ''] })).map((e) => e.label)).toEqual(['refund', 'Label 2', 'Other']);
    expect(exitsOf(node('keyword_router', { routes: 'price, cost\nhours' })).map((e) => e.id)).toEqual(['route:0', 'route:1', 'other']);
    expect(exitsOf(node('keyword_router', { routes: [''] })).map((e) => e.label)).toEqual(['Route 1', 'Other']);
    expect(exitsOf(node('send_text'))).toEqual([{ id: 'next', label: 'Next' }]);
  });

  it('writes the card line of every step', () => {
    expect(summaryOf(node('trigger'))).toBe('Start');
    expect(summaryOf(node('send_text', { text: 'Hi' }))).toBe('Hi');
    expect(summaryOf(node('send_email', { template: 'welcome' }))).toBe('welcome');
    expect(summaryOf(node('send_email', { template: 'welcome', subject: 'Hello' }))).toBe('Hello');
    expect(summaryOf(node('send_whatsapp', { template: 'promo' }))).toBe('promo');
    expect(summaryOf(node('ai_compose', { output: 'draft', instruction: 'Write' }))).toBe('→ draft');
    expect(summaryOf(node('ai_compose', { instruction: 'Write' }))).toBe('Write');
    expect(summaryOf(node('ai_classify', { labels: 'a\nb' }))).toBe('a / b');
    expect(summaryOf(node('keyword_router', { routes: 'a\nb' }))).toBe('2 routes');
    expect(summaryOf(node('condition', { variable: 'message', operator: 'contains', value: 'price' }))).toBe('message contains price');
    expect(summaryOf(node('wait_for_reply', { timeoutHours: 24 }))).toBe('up to 24 h');
    expect(summaryOf(node('wait_for_reply'))).toBe('');
    expect(summaryOf(node('delay', { amount: 2 }))).toBe('2');
    expect(summaryOf(node('set_variable', { name: 'plan' }))).toBe('plan');
    expect(summaryOf(node('http_request', { method: 'POST', url: 'https://x.test' }))).toBe('POST https://x.test');
    expect(summaryOf(node('handover'))).toBe('A person takes over');
    expect(summaryOf(node('mystery'))).toBe('');
  });

  it('reads a stored graph, or starts fresh', () => {
    expect(parseGraph(undefined)).toEqual(starter());
    expect(parseGraph('   ')).toEqual(starter());
    expect(parseGraph('{"nodes":"x"}')).toEqual({ nodes: [], edges: [] });
    const g = { nodes: [node('trigger')], edges: [{ from: 'a', exit: 'next', to: 'b' }] };
    expect(parseGraph(JSON.stringify(g))).toEqual(g);
  });
});

describe('step settings', () => {
  it('shows the fields of each step', () => {
    const cases: Array<[string, string[]]> = [
      ['send_text', ['Message']],
      ['send_whatsapp', ['WhatsApp template']],
      ['send_email', ['Subject', 'Text', 'Email template']],
      ['ai_compose', ['Tell the model what to write', 'Save the result as']],
      ['ai_classify', ['What to sort by', 'Labels', 'Save the result as']],
      ['keyword_router', ['Routes']],
      ['condition', ['Variable', 'Operator', 'Value']],
      ['wait_for_reply', ['Give up after (hours)']],
      ['delay', ['Wait', 'Unit']],
      ['set_variable', ['Variable', 'Value']],
      ['http_request', ['Method', 'Address', 'Body', 'Save the result as']],
      ['handover', ['Note for the person']],
    ];
    for (const [kind, labels] of cases) {
      const { unmount } = render(<Inspector node={node(kind)} trigger="manual" update={() => {}} />);
      for (const l of labels) expect(screen.getByLabelText(new RegExp(`^${l.replace(/[()]/g, '\\$&')}`))).toBeInTheDocument();
      unmount();
    }
  });

  it('asks for the mailbox only when an email starts the flow', () => {
    const { container, unmount } = render(<Inspector node={node('trigger')} trigger="manual" update={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    render(<Inspector node={node('trigger', { mailbox: 'help@acme.com' })} trigger="inbound-email" update={() => {}} />);
    expect(screen.getByLabelText(/Mailbox/)).toHaveValue('help@acme.com');
  });

  it('shows nothing for a step it does not know', () => {
    const { container } = render(<Inspector node={node('mystery')} trigger="manual" update={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('passes each edit on with the other settings kept', () => {
    const update = vi.fn();
    render(<Inspector node={node('set_variable', { name: 'plan', value: 1 })} trigger="manual" update={update} />);
    expect(screen.getByLabelText('Value')).toHaveValue('1');
    fireEvent.change(screen.getByLabelText('Variable'), { target: { value: 'tier' } });
    expect(update).toHaveBeenCalledWith({ name: 'tier', value: 1 });
  });
});
