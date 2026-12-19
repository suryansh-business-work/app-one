import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { LoginPage, TokenAnswer } from '../shared/api.ts';
import type { DeviceApi } from './api/device.ts';
import { ApiError } from './api/errors.ts';
import type { Fetch } from './api/http.ts';
import { SignIn } from './signIn.ts';

const SITE = 'https://app.test';
const PAIR = { pairId: 'p', userCode: 'BCDF-2345', verifyUrl: `${SITE}/login/acme?next=x`, portalUrl: 'https://tracker.test/connect', expiresAt: 5, expiresInSeconds: 600, pollSeconds: 3 };
const CONNECTED = { status: 'connected', token: 'dtk_x', device: { id: 'd', name: 'DESK' }, person: { email: 'a@b.c', name: 'Ana', timeZone: 'UTC' }, org: { slug: 'acme', name: 'Acme' }, portalUrl: 'x' } as const satisfies TokenAnswer;
const PAGE: LoginPage = { imageUrl: null, imageDarkUrl: null, imageAlt: '', imageSide: 'left', panelTitle: '', panelText: '' };

function setup(site: Record<string, () => Response | Promise<Response>> = {}) {
  const at = { now: 1000 };
  const api = { pair: vi.fn<DeviceApi['pair']>(async () => PAIR), token: vi.fn<DeviceApi['token']>(async () => ({ status: 'pending', pollSeconds: 3 })) };
  const fetch = vi.fn<Fetch>(async (url) => (site[url.replace(SITE, '')] ?? (() => new Response('', { status: 404 })))());
  const calls = { openUrl: vi.fn(async () => {}), onConnected: vi.fn(), onChange: vi.fn(), log: vi.fn() };
  const facts = () => ({ name: 'DESK', platform: 'win32', appVersion: '1', machineId: 'm', osName: 'W', osVersion: '1', arch: 'x64' }) as const;
  const signIn = new SignIn({ api: api as unknown as DeviceApi, fetch, signInUrl: SITE, now: () => at.now, facts, ...calls });
  const later = async (ms: number) => {
    at.now += ms;
    await signIn.tick();
  };
  return { at, api, fetch, signIn, later, ...calls };
}

const json = (value: unknown) => () => new Response(JSON.stringify(value));
const picture = (type: string, bytes = 3) => () => new Response(new Uint8Array(bytes), { headers: { 'content-type': type } });

describe('the look of the login page', () => {
  it('brings the pictures along, so that the window loads nothing itself', async () => {
    const page = {
      ...PAGE, name: 'Acme', heading: 'Welcome', text: 'Hello', imageUrl: '/image?v=1', imageDarkUrl: '/dark', imageAlt: 'Office', imageSide: 'right', panelTitle: 'T', panelText: 'P',
      brandColor: '#4a1fb8', logoUrl: '/logo', support: 'help@acme.example',
    };
    const { signIn, onChange } = setup({ '/api/login-pages/acme': json(page), '/image?v=1': picture('image/jpeg; charset=binary'), '/dark': picture('image/webp'), '/logo': picture('image/png') });
    await signIn.find('acme');
    expect(signIn.look).toEqual({
      link: 'acme', name: 'Acme', heading: 'Welcome', text: 'Hello', image: 'data:image/jpeg;base64,AAAA', imageDark: 'data:image/webp;base64,AAAA', logo: 'data:image/png;base64,AAAA',
      imageAlt: 'Office', imageRight: true, panelTitle: 'T', panelText: 'P', brandColor: '#4a1fb8', support: 'help@acme.example',
    });
    expect(onChange).toHaveBeenCalled();
  });

  it('has the standard page without a link, and takes no odd colour or picture', async () => {
    const page = { ...PAGE, brandColor: 'url(x)', imageUrl: 'https://elsewhere.test/x.png', imageDarkUrl: '/page.svg', logoUrl: '/broken' };
    const { signIn, fetch, log } = setup({ '/api/login-page': json(page), '/page.svg': picture('image/svg+xml'), '/broken': () => Promise.reject(new Error('cut')) });
    await signIn.find('');
    expect(signIn.look).toMatchObject({ link: '', name: '', image: null, imageDark: null, logo: null, brandColor: null, support: '', imageRight: false });
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain('https://elsewhere.test/x.png');
    expect(log).toHaveBeenCalledWith('look.image-failed', { reason: 'Error' });
  });

  it('refuses a picture that is too large or missing', async () => {
    const { signIn } = setup({ '/api/login-page': json({ ...PAGE, imageUrl: '/huge', imageDarkUrl: '/missing' }), '/huge': picture('image/png', 5_000_001) });
    await signIn.find('');
    expect(signIn.look).toMatchObject({ image: null, imageDark: null });
  });

  it('says whether the link or the network is wrong, and keeps the look it had', async () => {
    const { signIn } = setup({ '/api/login-page': json(PAGE), '/api/login-pages/busy': () => new Response('', { status: 503 }), '/api/login-pages/off': () => Promise.reject(new Error('offline')) });
    await signIn.find('');
    const { look } = signIn;
    await expect(signIn.find('nobody')).rejects.toMatchObject({ code: 'link' });
    await expect(signIn.find('busy')).rejects.toMatchObject({ code: 'server-error' });
    await expect(signIn.find('off')).rejects.toMatchObject({ code: 'offline' });
    expect(signIn.look).toBe(look);
  });
});

describe('signing in', () => {
  it('proves with PKCE that the same app asks, and connects once the person allowed it', async () => {
    const { at, api, signIn, later, openUrl, onConnected } = setup();
    await signIn.start('acme');
    expect(signIn.state).toEqual({ status: 'waiting', userCode: 'BCDF-2345', portalUrl: PAIR.portalUrl, expiresAt: at.now + 600_000, browserOpened: true, message: '' });
    expect(openUrl).toHaveBeenCalledWith(PAIR.verifyUrl);
    await later(2999);
    expect(api.token).not.toHaveBeenCalled();
    await later(1);
    await later(2999);
    expect(api.token).toHaveBeenCalledTimes(1);
    api.token.mockResolvedValueOnce(CONNECTED);
    await later(1);
    expect(onConnected).toHaveBeenCalledWith(CONNECTED);
    expect(signIn.state).toBeNull();
    const [challenge, login] = api.pair.mock.calls[0]!;
    const [pairId, verifier] = api.token.mock.calls[0]!;
    expect([pairId, login]).toEqual(['p', 'acme']);
    expect(verifier).toMatch(/^[\w.~-]{43,128}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    await later(60_000);
    expect(api.token).toHaveBeenCalledTimes(2);
  });

  it.each([[403, 'denied', 'denied'], [410, 'expired', 'expired'], [400, 'bad-verifier', 'expired']])('ends with %i as %s', async (status, code, shown) => {
    const { api, signIn, later } = setup();
    await signIn.start('');
    api.token.mockRejectedValueOnce(new ApiError(status, code));
    await later(3000);
    expect(signIn.state).toMatchObject({ status: shown, userCode: '' });
    await later(3000);
    expect(api.token).toHaveBeenCalledTimes(1);
  });

  it('keeps asking when the network fails, until the time is over', async () => {
    const { api, signIn, later } = setup();
    await signIn.start('');
    api.token.mockRejectedValue(new ApiError(0, 'offline'));
    await later(3000);
    await later(3000);
    expect(api.token).toHaveBeenCalledTimes(2);
    expect(signIn.state!.status).toBe('waiting');
    await later(594_000);
    expect(signIn.state!.status).toBe('expired');
  });

  it('says why it could not start', async () => {
    const { api, signIn } = setup();
    api.pair.mockRejectedValueOnce(new ApiError(426, 'update-required', 'Update first.'));
    await signIn.start('');
    expect(signIn.state).toMatchObject({ status: 'update-required', message: 'Update first.' });
    api.pair.mockRejectedValueOnce(new ApiError(0, 'offline'));
    await signIn.start('');
    expect(signIn.state!.status).toBe('failed');
    expect(signIn.state!.message).toContain('no connection');
  });

  it('shows the address to type when no browser opens', async () => {
    const { signIn, openUrl, log } = setup();
    openUrl.mockRejectedValueOnce(new Error('no browser'));
    await signIn.start('');
    expect(signIn.state).toMatchObject({ status: 'waiting', browserOpened: false });
    expect(log).toHaveBeenCalledWith('sign-in.no-browser', { reason: 'Error' });
    await signIn.openAgain();
    expect(signIn.state!.browserOpened).toBe(true);
  });

  it('forgets an attempt the person cancelled, whatever still comes back', async () => {
    const { api, signIn, later, onConnected, openUrl } = setup();
    const slow = <T>() => Promise.withResolvers<T>();
    const pair = slow<typeof PAIR>();
    api.pair.mockReturnValueOnce(pair.promise);
    let started = signIn.start('');
    signIn.cancel();
    pair.resolve(PAIR);
    await started;
    expect([signIn.state, openUrl.mock.calls.length]).toEqual([null, 0]);

    const refused = slow<typeof PAIR>();
    api.pair.mockReturnValueOnce(refused.promise);
    started = signIn.start('');
    signIn.cancel();
    refused.reject(new ApiError(0, 'offline'));
    await started;
    expect(signIn.state).toBeNull();
    await signIn.openAgain();

    for (const end of ['resolve', 'reject'] as const) {
      await signIn.start('');
      const token = slow<TokenAnswer>();
      api.token.mockReturnValueOnce(token.promise);
      const asked = later(3000);
      await later(3000);
      signIn.cancel();
      if (end === 'resolve') token.resolve(CONNECTED);
      else token.reject(new ApiError(403, 'denied'));
      await asked;
    }
    expect(onConnected).not.toHaveBeenCalled();
    expect(signIn.state).toBeNull();
    expect(api.token).toHaveBeenCalledTimes(2);
  });
});
