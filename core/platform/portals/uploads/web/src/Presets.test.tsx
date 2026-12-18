import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import { Presets } from './Presets.tsx';
import { click, closed, LIB, rules, said, show, type } from './test/fixtures.ts';

const setup = (routes = {}, role: 'admin' | 'member' = 'admin') => {
  const api = mockApi({ [`GET ${LIB}/rules`]: rules(), ...routes });
  show(<Presets title="Crop presets" />, { role });
  return api;
};
const inRow = async (name: string, button: string) => fireEvent.click(within((await screen.findByText(name)).closest('tr')!).getByRole('button', { name: button }));

test('adds a preset', async () => {
  const MAKE = `POST ${LIB}/presets`;
  const api = setup({ [MAKE]: { status: 422, body: { error: 'Check the form.', fields: { name: 'There is one already.' } } } });
  await screen.findByText('Square');
  click('New crop preset');
  type(/^Width/, '10');
  click('Save');
  expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
  expect(screen.getByText('At least 16 pixels.')).toBeInTheDocument();
  type(/^Name/, 'Story');
  type(/^Width/, '1080');
  fireEvent.click(screen.getByRole('switch', { name: 'Offer it in the crop tool' }));
  click('Save');
  expect(await screen.findByText('There is one already.')).toBeInTheDocument();
  api.set(MAKE, {});
  click('Save');
  await said('Crop preset saved.');
  expect(api.to(MAKE)[1]!.body).toEqual({ name: 'Story', width: 1080, height: 800, active: false });
  expect(api.to(`GET ${LIB}/rules`)).toHaveLength(2);
});

test('changes and deletes a preset', async () => {
  const DEL = `DELETE ${LIB}/presets/sq`;
  const api = setup({ [`PUT ${LIB}/presets/off`]: {}, [DEL]: { status: 404, body: { error: 'It is gone.' } } });
  await inRow('Old banner', 'Change');
  expect(screen.getByRole('switch')).not.toBeChecked();
  click('Cancel');
  await closed();
  await inRow('Old banner', 'Change');
  click('Save');
  await said('Crop preset saved.');
  expect(api.to(`PUT ${LIB}/presets/off`)[0]!.body).toEqual({ name: 'Old banner', width: 800, height: 200, active: false });
  await closed();
  await inRow('Square', 'Delete');
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await closed();
  await inRow('Square', 'Delete');
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
  await said('It is gone.');
  await closed();
  api.set(DEL, { status: 204 });
  await inRow('Square', 'Delete');
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
  await said('Crop preset deleted.');
});

test('a member only reads them', async () => {
  setup({}, 'member');
  expect(await screen.findByText('Square')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Change|Delete|New crop/ })).toBeNull();
});

test('says when they cannot be loaded', async () => {
  setup({ [`GET ${LIB}/rules`]: { status: 500, body: { error: 'Away.' } } });
  expect(await screen.findByText('Away.')).toBeInTheDocument();
});
