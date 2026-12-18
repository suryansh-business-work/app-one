import { renderPage } from '@dashapp/platform-ui/testing';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { BotChip, EventChip, numberName, NumbersInput, settingsOf, str, Transcript, WordsInput } from './common.tsx';
import { line, number } from './fixtures.tsx';

describe('names and values', () => {
  it('reads what records hold', () => {
    expect([str('a'), str(4), str(null)]).toEqual(['a', '4', '']);
    expect(settingsOf({ name: 'A', takeoverHours: 2, keywords: ['hi'], testMode: true })).toEqual({
      name: 'A', description: '', keywords: ['hi'], match: 'contains', interrupts: false, numbers: [], testMode: true, testContacts: [], takeoverHours: 2,
    });
  });

  it('names a number by its label, or by its connection when the provider keeps it', () => {
    const all = [number(), number({ number: 'conn-9', label: 'Helpline' }), number({ number: 'conn-8', label: null })];
    expect(numberName('+919800000000', all)).toBe('Shop · +919800000000');
    expect(numberName('+911', all)).toBe('+911');
    expect(numberName('conn-9', all)).toBe('Helpline');
    expect(numberName('conn-8', all)).toBe('A number without a name');
  });

  it('shows a status it does not know as it is', () => {
    render(<><BotChip status="odd" /><EventChip status="opted-out" /></>);
    expect(screen.getByText('odd')).toBeInTheDocument();
    expect(screen.getByText('Opted out')).toBeInTheDocument();
  });
});

describe('word and number inputs', () => {
  it('takes words one by one, or several with commas, each once', async () => {
    function Page() {
      const [words, setWords] = useState<string[]>(['hi']);
      return <><WordsInput label="Words" value={words} onChange={setWords} help="Type one" /><p>{words.join('|')}</p></>;
    }
    renderPage(<Page />);
    await userEvent.type(screen.getByLabelText('Words'), 'hello, hi ,price{Enter}');
    expect(screen.getByText('hi|hello|price')).toBeInTheDocument();
    expect(screen.getByText('Type one')).toBeInTheDocument();
  });

  it('offers the connected numbers, and says when there are none', async () => {
    function Page() {
      const [value, setValue] = useState<string[]>([]);
      return <><NumbersInput label="Numbers" all={[number()]} value={value} onChange={setValue} error="Choose one" /><p>{value.join()}</p></>;
    }
    const { unmount } = renderPage(<Page />);
    expect(screen.getByText('Choose one')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Numbers'));
    await userEvent.click(screen.getByRole('option', { name: 'Shop · +919800000000' }));
    expect(screen.getByText('+919800000000')).toBeInTheDocument();
    unmount();
    renderPage(<NumbersInput label="Numbers" all={[]} value={[]} onChange={() => {}} />);
    await userEvent.click(screen.getByLabelText('Numbers'));
    expect(screen.getByText(/No WhatsApp number is connected yet/)).toBeInTheDocument();
  });
});

describe('a conversation', () => {
  it('shows who wrote, buttons, files, delivery and notes', () => {
    render(
      <Transcript
        label="Chat"
        lines={[
          line(1), line(2, { by: 'bot', text: 'Pick', choices: [{ id: 'm:0', title: 'Prices' }], status: 'failed', error: 'Number not on WhatsApp' }),
          line(3, { by: 'person', who: 'max@acme.com', mediaUrl: 'https://x.test/a.png', mediaType: 'image', text: 'Our menu' }),
          line(4, { mediaUrl: 'https://x.test/b.png', mediaType: 'image', text: '' }), line(5, { mediaUrl: 'https://x.test/b.pdf', mediaType: 'document', text: '' }),
          line(6, { mediaUrl: 'https://x.test/b', text: '' }), line(7, { kind: 'location', text: '' }), line(8, { by: 'system', text: 'No more messages' }),
          line(9, { by: 'note', who: '', text: 'The bot stopped' }), line(10, { by: 'note', who: 'max@acme.com', text: 'Took the chat.' }),
        ]}
      />,
    );
    const log = within(screen.getByRole('log', { name: 'Chat' }));
    expect(log.getByText('Message 1')).toBeInTheDocument();
    expect(log.getByText('Prices')).toBeInTheDocument();
    expect(log.getByText('Not sent')).toBeInTheDocument();
    expect(log.getByText('Number not on WhatsApp')).toBeInTheDocument();
    expect(log.getByText('max@acme.com')).toBeInTheDocument();
    expect(log.getByAltText('Our menu')).toHaveAttribute('src', 'https://x.test/a.png');
    expect(log.getByAltText('Picture')).toBeInTheDocument();
    expect(log.getByRole('link', { name: 'Open the document' })).toHaveAttribute('href', 'https://x.test/b.pdf');
    expect(log.getByRole('link', { name: 'Open the file' })).toBeInTheDocument();
    expect(log.getByText('(location)')).toBeInTheDocument();
    expect(log.getByText('Opt-out notice')).toBeInTheDocument();
    expect(log.getByText(/^The bot stopped · /)).toBeInTheDocument();
    expect(log.getByText(/^max@acme.com: Took the chat. · /)).toBeInTheDocument();
  });
});
