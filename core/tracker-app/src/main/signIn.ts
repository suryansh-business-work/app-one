import { createHash, randomBytes } from 'node:crypto';
import type { DeviceFacts, LoginPage, Pairing, TokenAnswer } from '../shared/api.ts';
import { isColor } from '../shared/contrast.ts';
import type { Look, PairingState } from '../shared/state.ts';
import type { DeviceApi } from './api/device.ts';
import { ApiError, failureOf } from './api/errors.ts';
import type { Fetch } from './api/http.ts';
import { reasonOf, type Log } from './store/log.ts';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5_000_000;
const TIMEOUT_MS = 15_000;

export type Connected = Extract<TokenAnswer, { status: 'connected' }>;

export type SignInDeps = {
  api: DeviceApi; fetch: Fetch; signInUrl: string; now: () => number; log: Log;
  facts: () => DeviceFacts;
  openUrl: (url: string) => Promise<void>;
  onConnected: (answer: Connected) => void;
  onChange: () => void;
};

type Attempt = { verifier: string; pairing: Pairing | null; endsAt: number; nextAt: number; asking: boolean };

const IDLE: PairingState = { status: 'starting', userCode: '', portalUrl: '', expiresAt: 0, browserOpened: false, message: '' };

/**
 * Signing in without ever seeing a password (device flow with PKCE): the person signs in and allows this computer in the
 * system browser while the app asks every few seconds. The verifier of an attempt lives in memory only.
 */
export class SignIn {
  #deps: SignInDeps;
  #attempt: Attempt | null = null;
  look: Look | null = null;
  state: PairingState | null = null;

  constructor(deps: SignInDeps) {
    this.#deps = deps;
  }

  /** Shows the login page of an organization, or the standard one. Throws when there is no such link. */
  async find(link: string): Promise<void> {
    const { fetch, signInUrl } = this.#deps;
    let response: Response;
    try {
      response = await fetch(`${signInUrl}/api/${link ? `login-pages/${link}` : 'login-page'}`, quiet());
    } catch {
      throw new ApiError(0, 'offline');
    }
    if (!response.ok) throw link && response.status === 404 ? new ApiError(404, 'link') : new ApiError(500, 'server-error');
    const page = (await response.json()) as LoginPage;
    const [image, imageDark, logo] = await Promise.all([page.imageUrl, page.imageDarkUrl, page.logoUrl ?? null].map((path) => this.#image(path)));
    this.look = {
      link, name: page.name ?? '', heading: page.heading ?? '', text: page.text ?? '',
      image: image!, imageDark: imageDark!, imageAlt: page.imageAlt, imageRight: page.imageSide === 'right', panelTitle: page.panelTitle, panelText: page.panelText,
      brandColor: isColor(page.brandColor) ? page.brandColor : null, logo: logo!, support: page.support ?? '',
    };
    this.#deps.onChange();
  }

  /** A picture as a data address: the windows may not load anything themselves. */
  async #image(path: string | null): Promise<string | null> {
    if (!path) return null;
    const { fetch, signInUrl, log } = this.#deps;
    try {
      const url = new URL(path, signInUrl);
      if (url.origin !== new URL(signInUrl).origin) return null;
      const response = await fetch(url.href, quiet());
      const type = String(response.headers.get('content-type')).split(';')[0]!;
      if (!response.ok || !IMAGE_TYPES.has(type)) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      return bytes.length > MAX_IMAGE_BYTES ? null : `data:${type};base64,${bytes.toString('base64')}`;
    } catch (error) {
      log('look.image-failed', { reason: reasonOf(error) });
      return null;
    }
  }

  async start(login: string): Promise<void> {
    const { api, facts, log, now, onChange } = this.#deps;
    const verifier = randomBytes(48).toString('base64url');
    const attempt: Attempt = { verifier, pairing: null, endsAt: 0, nextAt: 0, asking: false };
    this.#attempt = attempt;
    this.state = IDLE;
    onChange();
    try {
      const pairing = await api.pair(createHash('sha256').update(verifier).digest('base64url'), login, facts());
      if (this.#attempt !== attempt) return;
      attempt.pairing = pairing;
      attempt.endsAt = now() + pairing.expiresInSeconds * 1000;
      attempt.nextAt = now() + pairing.pollSeconds * 1000;
      this.state = { ...IDLE, status: 'waiting', userCode: pairing.userCode, portalUrl: pairing.portalUrl, expiresAt: attempt.endsAt };
      await this.openAgain();
    } catch (error) {
      log('sign-in.failed', { reason: reasonOf(error) });
      if (this.#attempt === attempt) this.#end(error instanceof ApiError && error.status === 426 ? 'update-required' : 'failed', failureOf(error).message);
    }
    onChange();
  }

  /** Opens the page where the person signs in and allows this computer. */
  async openAgain(): Promise<void> {
    const pairing = this.#attempt?.pairing;
    if (!pairing || !this.state) return;
    try {
      await this.#deps.openUrl(pairing.verifyUrl);
      this.state = { ...this.state, browserOpened: true };
    } catch (error) {
      this.#deps.log('sign-in.no-browser', { reason: reasonOf(error) });
    }
  }

  cancel(): void {
    this.#attempt = null;
    this.state = null;
  }

  /** Asks whether the person has answered, when it is time to. */
  async tick(): Promise<void> {
    const attempt = this.#attempt;
    if (!attempt?.pairing || attempt.asking) return;
    const { api, now, onConnected, onChange } = this.#deps;
    if (now() >= attempt.endsAt) return this.#finish('expired');
    if (now() < attempt.nextAt) return;
    attempt.asking = true;
    try {
      const answer = await api.token(attempt.pairing.pairId, attempt.verifier);
      if (this.#attempt !== attempt) return;
      if (answer.status === 'connected') {
        this.cancel();
        onConnected(answer);
        onChange();
        return;
      }
      attempt.nextAt = now() + answer.pollSeconds * 1000;
    } catch (error) {
      if (this.#attempt === attempt) this.#asked(attempt, attempt.pairing, error);
    } finally {
      attempt.asking = false;
    }
  }

  #asked(attempt: Attempt, { pollSeconds }: Pairing, error: unknown): void {
    if (error instanceof ApiError && !error.passing) return this.#finish(error.status === 403 ? 'denied' : 'expired');
    attempt.nextAt = this.#deps.now() + pollSeconds * 1000;
  }

  #finish(status: PairingState['status']): void {
    this.#deps.log('sign-in.ended', { status });
    this.#end(status, '');
    this.#deps.onChange();
  }

  #end(status: PairingState['status'], message: string): void {
    this.#attempt = null;
    this.state = { ...IDLE, status, message };
  }
}

const quiet = (): RequestInit => ({ credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
