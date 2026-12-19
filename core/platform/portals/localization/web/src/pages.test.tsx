import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { custom } from './custom.tsx';
import { Languages } from './Languages.tsx';
import { Progress } from './Progress.tsx';
import { API, arabic, bare, coverage, definition, english, hindi, job, JOBS, jobs, LANGUAGES, overview, renderAt, toast } from './test/fixtures.tsx';

// Whole pages, clicked through: a busy machine needs longer than the default five seconds.
vi.setConfig({ testTimeout: 30_000 });

const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }));

it('has a page for every section that needs one', () => {
  const own = definition.sections.filter((s) => s.kind === 'custom' || s.kind === 'overview').map((s) => s.id);
  expect(Object.keys(custom).sort()).toEqual(own.sort());
});

describe('Progress', () => {
  it('shows how far each language and portal is, and where to go on', async () => {
    mockApi({ [LANGUAGES]: overview({ default: 'hi' }), [JOBS]: jobs() });
    renderAt(<Progress title="Progress" />);
    expect(await screen.findByRole('progressbar', { name: 'Hindi: approved texts' })).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByText('4 of 10 approved · Needs review: 2 · Missing: 4')).toBeInTheDocument();
    expect(screen.getByText('1 person reads in it')).toBeInTheDocument();
    expect(screen.getByText('Default')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review 2' })).toHaveAttribute('href', '/o/acme/texts?lang=hi&state=review');
    const table = within(screen.getByRole('table', { name: 'Approved texts per portal' }));
    expect(table.getByRole('link', { name: '25%' })).toHaveAttribute('href', '/o/acme/texts?lang=hi&portal=crm');
    expect(table.getByRole('link', { name: '100%' })).toBeInTheDocument();
    expect(table.getByText(/not translated/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish now' })).toBeNull();
  });

  it('starts with adding a language', async () => {
    mockApi({ [LANGUAGES]: bare(), [JOBS]: jobs() });
    renderAt(<Progress title="Progress" />);
    expect(await screen.findByText('Every screen is in English')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a language' })).toHaveAttribute('href', '/o/acme/languages');
  });

  it('says why it could not load, and tries again', async () => {
    const api = mockApi({ [LANGUAGES]: { status: 500, body: { error: 'Try later.' } }, [JOBS]: jobs() });
    renderAt(<Progress title="Progress" />);
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(LANGUAGES, bare());
    await press('Try again');
    expect(await screen.findByText('Every screen is in English')).toBeInTheDocument();
  });

  it('translates with AI and reads the numbers again when it is done', async () => {
    const api = mockApi({ [LANGUAGES]: overview(), [JOBS]: jobs(), [`POST ${API}/translate`]: { status: 400, body: { error: 'No AI model is connected.' } } });
    renderAt(<Progress title="Progress" />);
    await press('Translate 4 with AI');
    await toast('The translation did not start: No AI model is connected.');
    api.set(`POST ${API}/translate`, { status: 201, body: job() });
    await press('Translate 4 with AI');
    await toast('AI translates 4 texts. They then wait for review.');
    expect(api.to(`POST ${API}/translate`).at(-1)!.body).toEqual({ language: 'hi' });
    const running = within(screen.getByRole('article', { name: 'Translate into Hindi' }));
    expect(screen.getByRole('button', { name: 'Translate 4 with AI' })).toBeDisabled();
    api.set('POST /api/o/acme/jobs/j1/cancel', job({ status: 'cancelled', canCancel: false }));
    await userEvent.click(running.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(api.to(LANGUAGES)).toHaveLength(2));
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('publishes what waits', async () => {
    const api = mockApi({ [LANGUAGES]: overview({ unpublished: true, autoPublish: false }), [JOBS]: jobs(), [`POST ${API}/publish`]: { status: 500, body: { error: 'Not now.' } } });
    renderAt(<Progress title="Progress" />);
    expect(await screen.findByText('Approved texts wait until an owner or admin publishes them.')).toBeInTheDocument();
    await press('Publish now');
    await toast('Not now.');
    api.set(`POST ${API}/publish`, { portals: 1, languages: ['hi'], texts: 1 });
    api.set(LANGUAGES, overview());
    await press('Publish now');
    await toast('Published 1 text.');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Publish now' })).toBeNull());
  });

  it('leaves publishing to owners and admins', async () => {
    mockApi({ [LANGUAGES]: overview({ unpublished: true, manages: false }), [JOBS]: jobs() });
    renderAt(<Progress title="Progress" />, '/o/acme', 'member');
    expect(await screen.findByText('Approved texts are on their way to the portals.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish now' })).toBeNull();
  });
});

describe('Languages', () => {
  const SAVE = `PUT ${API}/languages`;
  const bodies = (api: ReturnType<typeof mockApi>) => api.to(SAVE).map((c) => c.body as Record<string, unknown>);

  it('are switched on and off, made the default and removed', async () => {
    const answer = overview({ version: 4, languages: [english, hindi, { ...arabic, on: true }] });
    const api = mockApi({ [LANGUAGES]: overview(), [SAVE]: answer });
    const reload = vi.fn();
    renderAt(<Languages title="Languages" />, '/o/acme', 'admin', reload);
    const table = within(await screen.findByRole('table', { name: 'Languages' }));
    expect(table.getByText('· right to left')).toBeInTheDocument();
    expect(table.getByRole('switch', { name: 'English is on' })).toBeDisabled();
    expect(table.getByRole('radio', { name: 'Arabic is the default' })).toBeDisabled();
    await userEvent.click(table.getByRole('switch', { name: 'Arabic is on' }));
    await toast('Saved.');
    expect(bodies(api)[0]).toMatchObject({ default: 'en', autoPublish: true, autoTranslate: false, portals: [], version: 3 });
    expect((bodies(api)[0]!.languages as unknown[])[2]).toEqual({ code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true, on: true });
    expect(reload).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(table.getByRole('radio', { name: 'Arabic is the default' })).toBeEnabled());
    await userEvent.click(table.getByRole('radio', { name: 'Arabic is the default' }));
    await waitFor(() => expect(bodies(api)[1]).toMatchObject({ default: 'ar', version: 4 }));
    await userEvent.click(table.getByRole('button', { name: 'Remove Hindi' }));
    await press('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies(api)).toHaveLength(2);
    await userEvent.click(table.getByRole('button', { name: 'Remove Hindi' }));
    await press('Remove');
    await toast('Hindi is removed.');
    expect((bodies(api)[2]!.languages as Array<{ code: string }>).map((l) => l.code)).toEqual(['en', 'ar']);
  });

  it('set what happens by itself and which portals are translated', async () => {
    const api = mockApi({ [LANGUAGES]: overview(), [SAVE]: overview({ chosenPortals: ['crm', 'gone'] }) });
    renderAt(<Languages title="Languages" />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Publish approved texts' }));
    await waitFor(() => expect(bodies(api)[0]).toMatchObject({ autoPublish: false }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Translate new texts with AI' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'gone' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Translate new texts with AI' }));
    await waitFor(() => expect(bodies(api)[1]).toMatchObject({ autoTranslate: true }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Portals' })).toBeEnabled());
    await userEvent.click(screen.getByRole('combobox', { name: 'Portals' }));
    await userEvent.click(await screen.findByRole('option', { name: 'HR' }));
    await waitFor(() => expect(bodies(api)[2]).toMatchObject({ portals: ['crm', 'gone', 'hr'] }));
  });

  it('say what went wrong and load again', async () => {
    const api = mockApi({ [LANGUAGES]: { status: 500, body: { error: 'Try later.' } }, [SAVE]: { status: 409, body: { error: 'Someone changed it meanwhile.' } } });
    renderAt(<Languages title="Languages" />);
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(LANGUAGES, overview());
    await press('Try again');
    await userEvent.click(await screen.findByRole('switch', { name: 'Hindi is on' }));
    expect(await screen.findByText('Someone changed it meanwhile.')).toBeInTheDocument();
    api.set(SAVE, { status: 422, body: { error: 'Check the fields.', fields: { default: 'The default has to be switched on.' } } });
    await userEvent.click(screen.getByRole('switch', { name: 'Hindi is on' }));
    expect(await screen.findByText('The default has to be switched on.')).toBeInTheDocument();
    await press('Load again');
    expect(screen.queryByText('The default has to be switched on.')).toBeNull();
    expect(api.to(LANGUAGES)).toHaveLength(3);
  });

  it('are added from the list or by hand', async () => {
    const api = mockApi({ [LANGUAGES]: overview(), [SAVE]: { status: 422, body: { error: 'Check the fields.', fields: { languages: '"xx" is not a language code.' } } } });
    renderAt(<Languages title="Languages" />);
    await press('Add a language');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a language' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Add' }));
    expect(await dialog.findByText('Choose a language.')).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'It is not in the list' }));
    await userEvent.type(dialog.getByRole('textbox', { name: /Code/ }), 'x');
    await userEvent.type(dialog.getByRole('textbox', { name: /Name in English/ }), 'Own');
    await userEvent.type(dialog.getByRole('textbox', { name: /Its own name/ }), 'Owno');
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Written from right to left' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Add' }));
    expect(await dialog.findByText('Use a code like hi or pt-BR.')).toBeInTheDocument();
    expect(bodies(api)).toHaveLength(0);
    await userEvent.type(dialog.getByRole('textbox', { name: /Code/ }), 'x');
    await userEvent.click(dialog.getByRole('button', { name: 'Add' }));
    expect(await dialog.findByText(/"xx" is not a language code\./)).toBeInTheDocument();
    expect((bodies(api)[0]!.languages as unknown[]).at(-1)).toEqual({ code: 'xx', name: 'Own', nativeName: 'Owno', rtl: true, on: true });
    await userEvent.click(dialog.getByRole('button', { name: 'Choose from the list' }));
    await userEvent.click(dialog.getByRole('combobox', { name: 'Language' }));
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['French (Français)', 'Urdu (اردو)']);
    await userEvent.click(options[0]!);
    await userEvent.click(dialog.getByRole('combobox', { name: 'Language' }));
    expect(await screen.findByRole('option', { name: 'French (Français)' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Escape}');
    api.set(SAVE, overview());
    await userEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await toast('French is added.');
    expect(screen.queryByRole('dialog')).toBeNull();
    // Without a name of its own, the English one is used.
    await press('Add a language');
    await press('It is not in the list');
    await userEvent.type(screen.getByRole('textbox', { name: /Code/ }), 'xx');
    await userEvent.type(screen.getByRole('textbox', { name: /Name in English/ }), 'Plain');
    await press('Add');
    await waitFor(() => expect((bodies(api).at(-1)!.languages as unknown[]).at(-1)).toMatchObject({ code: 'xx', nativeName: 'Plain' }));
    await press('Add a language');
    await press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('are only shown to members', async () => {
    mockApi({ [LANGUAGES]: overview({ manages: false, languages: [english, { ...hindi, coverage: coverage({ total: 0 }) }] }) });
    renderAt(<Languages title="Languages" />, '/o/acme', 'member');
    expect(await screen.findByRole('switch', { name: 'Hindi is on' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add a language' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Hindi' })).toBeNull();
  });
});
