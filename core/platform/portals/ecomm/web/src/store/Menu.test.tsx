import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { click } from '../test/fixtures.tsx';
import { ShopContext, type Facts, type Shop } from './api.ts';
import { MegaMenu } from './MegaMenu.tsx';
import { Nudge } from './Nudge.tsx';
import { category, facts, group } from './testkit.tsx';

const shown = (ui: React.ReactElement, change: Partial<Facts>, store: Partial<Shop> = {}, path = '/') => {
  const value = { facts: facts(change), cart: [], pieces: 0, image: (id: string) => `/images/${id}`, ...store } as Shop;
  return render(<MemoryRouter initialEntries={[path]}><ShopContext value={value}>{ui}</ShopContext></MemoryRouter>);
};
const panel = () => screen.queryByRole('region');

describe('the main categories', () => {
  const categories = [category('men', { menu: true, image: 'f1' }), category('gifts', { menu: true }), category('shirts', { parent: 'men' }), category('linen', { parent: 'shirts' })];

  test('open what is in them: by mouse, by button, and closed again', () => {
    shown(<MegaMenu />, { categories, collections: [group('picks')] });
    const nav = screen.getByRole('navigation', { name: 'Main categories' });
    expect(within(nav).getAllByRole('link').map((l) => l.textContent)).toEqual(['MEN', 'GIFTS']);
    expect(screen.queryByRole('button', { name: 'What is in GIFTS' })).not.toBeInTheDocument();
    click('What is in MEN');
    const open = screen.getByRole('region', { name: 'MEN' });
    for (const [name, to] of [['SHIRTS', '/shop?category=shirts'], ['LINEN', '/shop?category=linen'], ['PICKS', '/shop?collection=picks'], ['Everything in MEN', '/shop?category=men']] as const) {
      expect(within(open).getByRole('link', { name })).toHaveAttribute('href', to);
    }
    expect(screen.getByRole('button', { name: 'What is in MEN' })).toHaveAttribute('aria-expanded', 'true');
    click('What is in MEN');
    expect(panel()).not.toBeInTheDocument();

    click('What is in MEN');
    fireEvent.keyDown(nav, { key: 'a' });
    expect(panel()).toBeInTheDocument();
    fireEvent.keyDown(nav, { key: 'Escape' });
    expect(panel()).not.toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByRole('link', { name: 'MEN' }).parentElement!);
    expect(panel()).toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByRole('link', { name: 'GIFTS' }).parentElement!);
    expect(panel()).not.toBeInTheDocument();
    click('What is in MEN');
    fireEvent.mouseLeave(nav);
    expect(panel()).not.toBeInTheDocument();
  });

  test('close once something was chosen or the keyboard went on', () => {
    shown(<MegaMenu />, { categories });
    const button = screen.getByRole('button', { name: 'What is in MEN' });
    fireEvent.click(button);
    expect(screen.queryByText('Collections')).not.toBeInTheDocument();
    fireEvent.blur(button, { relatedTarget: screen.getByRole('link', { name: 'SHIRTS' }) });
    expect(panel()).toBeInTheDocument();
    fireEvent.blur(button, { relatedTarget: document.body });
    expect(panel()).not.toBeInTheDocument();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('link', { name: 'SHIRTS' }));
    expect(panel()).not.toBeInTheDocument();
  });

  test('a shop that puts none in the menu has no row', () => {
    shown(<MegaMenu />, { categories: [category('men')] });
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});

describe('the note about the cart', () => {
  const nudge = { minutes: 5, seconds: 8 };
  const cart = [{ variant: 'v1', quantity: 1 }];
  const later = (minutes: number) => act(() => vi.advanceTimersByTime(minutes * 60_000));
  const note = () => screen.queryByRole('link', { name: 'Open the cart' });
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  test('comes after a while, and goes when it is closed', () => {
    shown(<Nudge />, { nudge }, { cart, pieces: 1 });
    later(4);
    expect(note()).not.toBeInTheDocument();
    later(1);
    expect(screen.getByText('One product waits in your cart.')).toBeInTheDocument();
    expect(note()).toHaveAttribute('href', '/cart');
    // A click beside it does not close it.
    act(() => vi.advanceTimersByTime(100));
    fireEvent.click(document.body);
    act(() => vi.advanceTimersByTime(1000));
    expect(note()).toBeInTheDocument();
    click('Close the note');
    act(() => vi.advanceTimersByTime(1000));
    expect(note()).not.toBeInTheDocument();
  });

  test('goes by itself', () => {
    shown(<Nudge />, { nudge }, { cart, pieces: 3 });
    later(5);
    expect(screen.getByText('3 products wait in your cart.')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(8000));
    act(() => vi.advanceTimersByTime(1000));
    expect(note()).not.toBeInTheDocument();
  });

  test.each([
    ['an empty cart', { nudge }, { cart: [] }, '/'], ['a shop that does not want it', {}, { cart }, '/'], ['the cart itself', { nudge }, { cart }, '/cart'], ['the checkout', { nudge }, { cart }, '/checkout'],
  ] as Array<[string, Partial<Facts>, Partial<Shop>, string]>)('not for %s', (_, change, store, path) => {
    shown(<Nudge />, change, store, path);
    later(60);
    expect(note()).not.toBeInTheDocument();
  });
});
