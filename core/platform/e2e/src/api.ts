/** The portal's HTTP API as one signed-in person, with the write guard's header. */
export type Answer<T = Record<string, unknown>> = { status: number; body: T };

export class Api {
  readonly base: string;
  readonly cookie: string;

  constructor(url: string, org: string, token: string) {
    this.base = `${url}/api/o/${org}`;
    this.cookie = `dashapp_sso=${token}`;
  }

  async call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<Answer<T>> {
    const form = body instanceof FormData;
    const answer = await fetch(`${this.base}${path}`, {
      method,
      headers: { cookie: this.cookie, 'x-portal-request': '1', ...(body && !form ? { 'content-type': 'application/json' } : {}) },
      body: form ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await answer.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
    return { status: answer.status, body: parsed as T };
  }

  /** The answer's body, or an error that says what was asked and answered. */
  async must<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
    const answer = await this.call<T>(method, path, body);
    if (answer.status >= 300) throw new Error(`${method} ${path} answered ${answer.status}: ${JSON.stringify(answer.body)}\nsent: ${JSON.stringify(body)}`);
    return answer.body;
  }
}
