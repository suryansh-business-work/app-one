import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { checkSmtp } from './smtp.ts';

/** A fake SMTP server that never offers STARTTLS and records whether credentials were sent. */
function fakeServer(): Promise<{ port: number; sawAuth: () => boolean; close: () => void }> {
  let auth = false;
  const server = net.createServer((socket) => {
    socket.write('220 fake.local ESMTP\r\n');
    socket.on('data', (chunk) => {
      const line = chunk.toString();
      if (line.startsWith('EHLO')) socket.write('250-fake.local\r\n250 AUTH PLAIN\r\n');
      else if (line.startsWith('AUTH')) {
        auth = true;
        socket.write('235 ok\r\n');
      } else if (line.startsWith('QUIT')) socket.end('221 bye\r\n');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const address = server.address() as net.AddressInfo;
    resolve({ port: address.port, sawAuth: () => auth, close: () => server.close() });
  }));
}

test('refuses to send credentials to a server without STARTTLS', async () => {
  const server = await fakeServer();
  try {
    await assert.rejects(() => checkSmtp('127.0.0.1', server.port, 'user', 'secret'), /does not offer STARTTLS/);
    assert.equal(server.sawAuth(), false);
  } finally {
    server.close();
  }
});

test('reports connection errors clearly', async () => {
  await assert.rejects(() => checkSmtp('127.0.0.1', 1, 'user', 'secret'), /SMTP 127\.0\.0\.1:1/);
});
