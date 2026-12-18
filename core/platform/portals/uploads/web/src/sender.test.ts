import { jsonResponse, mockApi } from '@dashapp/platform-ui/testing';
import { send, throughLink, toLibrary } from './sender.ts';

const L = '/api/o/acme/library/uploads';
const file = new File(['abcde'], 'a.txt');
const to = toLibrary('acme', { name: 'a.txt', size: 5 });
const started = { id: 'u1', partSize: 2, parts: 3 };
const wait = vi.fn(async () => undefined);

beforeEach(() => wait.mockClear());

test('sends every part, then finishes', async () => {
  const api = mockApi({ [`POST ${L}`]: started, [`PUT ${L}/u1/parts/0`]: { status: 204 }, [`PUT ${L}/u1/parts/1`]: { status: 204 }, [`PUT ${L}/u1/parts/2`]: { status: 204 }, [`POST ${L}/u1/finish`]: { id: 'f1' } });
  const onProgress = vi.fn();
  await expect(send(file, to, { onProgress })).resolves.toEqual({ id: 'f1' });
  expect(api.calls[0]!.body).toEqual({ name: 'a.txt', size: 5 });
  expect(api.calls.slice(1, 4).map((c) => (c.body as Blob).size)).toEqual([2, 2, 1]);
  expect(onProgress.mock.calls.map(([n]) => n)).toEqual([1 / 3, 2 / 3, 1]);
});

test('a part that fails for a moment is sent again', async () => {
  let tries = 0;
  mockApi({
    [`POST ${L}`]: { ...started, parts: 1 }, [`POST ${L}/u1/finish`]: { id: 'f1' },
    [`PUT ${L}/u1/parts/0`]: () => {
      tries += 1;
      if (tries === 1) throw new TypeError('offline');
      return tries < 4 ? { status: tries === 2 ? 500 : 429, body: {} } : { status: 204 };
    },
  });
  await send(file, to, { wait });
  expect(wait.mock.calls).toEqual([[1000], [2000], [4000]]);
});

test('waits by itself between tries', async () => {
  vi.useFakeTimers();
  let tries = 0;
  mockApi({ [`POST ${L}`]: { ...started, parts: 1 }, [`POST ${L}/u1/finish`]: { id: 'f1' }, [`PUT ${L}/u1/parts/0`]: () => { tries += 1; return tries === 1 ? { status: 503, body: {} } : { status: 204 }; } });
  const done = send(file, to);
  await vi.advanceTimersByTimeAsync(1000);
  await done;
  vi.useRealTimers();
  expect(tries).toBe(2);
});

test('gives up after four tries, or at once when the answer is no, and the server forgets the upload', async () => {
  const api = mockApi({ [`POST ${L}`]: started, [`PUT ${L}/u1/parts/0`]: () => new Response('no json', { status: 502 }) });
  await expect(send(file, to, { wait })).rejects.toThrow('The server answered 502.');
  expect(wait).toHaveBeenCalledTimes(3);
  expect(api.to(`DELETE ${L}/u1`)).toHaveLength(1);
  api.set(`PUT ${L}/u1/parts/0`, { status: 400, body: { error: 'Wrong part.' } });
  await expect(send(file, to, { wait })).rejects.toThrow('Wrong part.');
  expect(wait).toHaveBeenCalledTimes(3);
});

test('a stopped upload is not tried again', async () => {
  const stop = new AbortController();
  mockApi({ [`POST ${L}`]: started, [`PUT ${L}/u1/parts/0`]: () => { stop.abort(); throw new DOMException('stopped', 'AbortError'); } });
  await expect(send(file, to, { signal: stop.signal, wait })).rejects.toThrow('stopped');
  expect(wait).not.toHaveBeenCalled();
});

test('through a link, every call carries the key', async () => {
  const fetched = vi.fn(async (path: string) => jsonResponse(path === '/api/u/start' ? { id: 'u9', partSize: 9, parts: 1, key: 'k1' } : { name: 'a.txt' }));
  vi.stubGlobal('fetch', fetched);
  await send(file, throughLink({ token: 't', name: 'a.txt', size: 5, senderName: 'Ben', senderEmail: 'ben@example.com' }));
  const calls = fetched.mock.calls as unknown as [string, RequestInit][];
  expect(calls.map(([p]) => p)).toEqual(['/api/u/start', '/api/u/u9/parts/0', '/api/u/u9/finish']);
  expect(calls[1]![1].headers).toMatchObject({ 'x-upload-key': 'k1', 'x-portal-request': '1', 'content-type': 'application/octet-stream' });
  expect(calls[2]![1].headers).toMatchObject({ 'x-upload-key': 'k1' });
});
