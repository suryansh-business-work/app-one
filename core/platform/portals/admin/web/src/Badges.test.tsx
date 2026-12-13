import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Badges, ruleText } from './Badges.tsx';
import { M, member, owner } from './fixtures.ts';

const upload = vi.hoisted(() => vi.fn());
vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), uploadFile: upload }));

const veteran = record({ title: 'Veteran', condition: 'tenure-days', threshold: 365, active: true }, { id: 'g1', version: 2 });
const finance = record({ name: 'Finance team', key: 'finance' }, { id: 'r1' });
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const routes = (badges: unknown[]) => ({
  [`GET ${M}/badges`]: pageOf(badges),
  [`GET ${M}/roles`]: pageOf([finance]),
  [`GET ${M}/categories`]: pageOf([]),
});
const page = (session = owner) => renderPage(<Badges title="Badges" />, { session });

describe('Badges', () => {
  beforeEach(() => upload.mockReset());

  it('words each rule', () => {
    expect(ruleText(veteran.values)).toBe('Days as a member: 365 days');
    expect(ruleText({ condition: 'role-granted', role: 'r1' }, { role: 'Finance team' })).toBe('Is given a role: Finance team');
    expect(ruleText({ condition: 'manual' })).toBe('Given by an admin');
  });

  it('lists badges and an empty state', async () => {
    mockApi(routes([veteran]));
    const { unmount } = page(member);
    expect(await screen.findByText('Days as a member: 365 days')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New badge' })).not.toBeInTheDocument();
    unmount();
    mockApi(routes([]));
    page();
    expect(await screen.findByText('No badges yet.')).toBeInTheDocument();
  });

  it('asks only for what the condition needs', async () => {
    const api = mockApi({ ...routes([]), [`POST ${M}/badges`]: veteran });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New badge' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText('Days')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Earned by'));
    await userEvent.click(await screen.findByRole('option', { name: 'Days as a member' }));
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Veteran');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add badge' }));
    expect(await within(dialog).findByText('Enter a whole number from 1 to 100000')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Days'), '365');
    fireEvent.change(within(dialog).getByLabelText('Image'), { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } });
    expect(await within(dialog).findByText('Upload an image')).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add badge' }));
    await screen.findByRole('button', { name: 'New badge' });
    expect(api.to(`POST ${M}/badges`)[0]?.body).toEqual({
      values: { title: 'Veteran', description: '', condition: 'tenure-days', threshold: 365, role: null, category: null, active: true, image: null },
    });
  });

  it('needs a role for a role badge', async () => {
    const api = mockApi({ ...routes([]), [`POST ${M}/badges`]: veteran });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New badge' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Money minds');
    await userEvent.click(within(dialog).getByLabelText('Earned by'));
    await userEvent.click(await screen.findByRole('option', { name: 'Is given a role' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add badge' }));
    expect(await within(dialog).findByText('Choose the role that earns it')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Role'));
    await userEvent.click(await screen.findByRole('option', { name: 'Finance team' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add badge' }));
    await screen.findByRole('button', { name: 'New badge' });
    expect((api.to(`POST ${M}/badges`)[0]?.body as { values: Record<string, unknown> }).values).toMatchObject({ condition: 'role-granted', role: 'r1', threshold: null });
  });

  it('uploads an image', async () => {
    upload.mockResolvedValue({ id: 'f1', name: 'star.png', mime: 'image/png', size: 10 });
    mockApi(routes([veteran]));
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Veteran' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Image'), { target: { files: [new File(['x'], 'star.png', { type: 'image/png' })] } });
    expect(await within(dialog).findByText('Image: star.png')).toBeInTheDocument();
    expect(upload.mock.calls[0]?.[2]).toEqual({ module: 'badges', field: 'image' });
  });
});
