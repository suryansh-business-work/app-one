import net from 'node:net';
import tls from 'node:tls';
import { HttpError } from '../validate.ts';

const TIMEOUT_MS = 10_000;

/** Reads one complete SMTP reply (handles multi-line "250-" continuations). */
function reader(socket: net.Socket | tls.TLSSocket) {
  let buffer = '';
  const waiting: Array<(reply: { code: number; text: string }) => void> = [];
  const onData = (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\r\n');
    const last = lines.findIndex((line) => /^\d{3} /.test(line));
    if (last >= 0 && waiting.length) {
      const reply = lines.slice(0, last + 1);
      buffer = lines.slice(last + 1).join('\r\n');
      waiting.shift()?.({ code: Number(reply[last]?.slice(0, 3)), text: reply.join(' ') });
    }
  };
  socket.on('data', onData);
  return {
    next: () => new Promise<{ code: number; text: string }>((resolve) => waiting.push(resolve)),
    detach: () => socket.off('data', onData),
  };
}

function send(socket: net.Socket | tls.TLSSocket, line: string) {
  socket.write(`${line}\r\n`);
}

/**
 * Connects to an SMTP server, upgrades to TLS (implicit on 465, STARTTLS otherwise), and authenticates with AUTH PLAIN.
 * Sends no email. Returns the server greeting on success.
 */
export async function checkSmtp(host: string, port: number, username: string, password: string): Promise<string> {
  const implicitTls = port === 465;
  const raw: net.Socket = implicitTls ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  raw.setTimeout(TIMEOUT_MS, () => raw.destroy(new Error('timed out')));
  const failure = new Promise<never>((_, reject) => raw.once('error', (error) => reject(new HttpError(502, `SMTP ${host}:${port}: ${error.message}`))));
  const session = async (): Promise<string> => {
    let socket: net.Socket | tls.TLSSocket = raw;
    let replies = reader(socket);
    const greeting = await replies.next();
    if (greeting.code !== 220) throw new HttpError(502, `SMTP greeting rejected: ${greeting.text}`);
    send(socket, 'EHLO standards-portal.local');
    let ehlo = await replies.next();
    if (!implicitTls) {
      if (!/STARTTLS/i.test(ehlo.text)) throw new HttpError(502, 'The SMTP server does not offer STARTTLS, so credentials would be sent unencrypted');
      send(socket, 'STARTTLS');
      const ready = await replies.next();
      if (ready.code !== 220) throw new HttpError(502, `STARTTLS failed: ${ready.text}`);
      replies.detach();
      socket = tls.connect({ socket: raw, servername: host });
      await new Promise<void>((resolve, reject) => {
        socket.once('secureConnect', () => resolve());
        socket.once('error', (error) => reject(new HttpError(502, `TLS failed: ${error.message}`)));
      });
      replies = reader(socket);
      send(socket, 'EHLO standards-portal.local');
      ehlo = await replies.next();
    }
    send(socket, `AUTH PLAIN ${Buffer.from(`\u0000${username}\u0000${password}`).toString('base64')}`);
    const auth = await replies.next();
    send(socket, 'QUIT');
    socket.end();
    if (auth.code !== 235) throw new HttpError(502, `SMTP login failed: ${auth.text}`);
    return greeting.text.slice(4, 80);
  };
  try {
    return await Promise.race([session(), failure]);
  } finally {
    raw.destroy();
  }
}
