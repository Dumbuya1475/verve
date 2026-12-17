import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createConverterServer, isAllowedOrigin, verifyTicket } from './server.mjs';

const secret = 'test-secret-with-at-least-thirty-two-characters';

function createTicket(overrides = {}) {
  const payload = {
    version: 1,
    subject: 'a'.repeat(64),
    id: '123e4567-e89b-12d3-a456-426614174000',
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    ...overrides,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

test('accepts a correctly signed, unexpired ticket', () => {
  assert.equal(verifyTicket(createTicket(), secret).subject, 'a'.repeat(64));
});

test('rejects expired, malformed, and modified tickets', () => {
  assert.throws(
    () => verifyTicket(createTicket({ expiresAt: Math.floor(Date.now() / 1000) - 30 }), secret),
    /expired/i,
  );
  assert.throws(() => verifyTicket('not-a-ticket', secret), /invalid/i);
  assert.throws(() => verifyTicket(`${createTicket()}x`, secret), /invalid/i);
});

test('allows only exact configured origins', () => {
  assert.equal(isAllowedOrigin('https://getverve.vercel.app', ['https://getverve.vercel.app']), true);
  assert.equal(isAllowedOrigin('https://attacker.example', ['https://getverve.vercel.app']), false);
  assert.equal(isAllowedOrigin(null, ['https://getverve.vercel.app']), false);
});

test('rejects a conversion request without both required files and consumes its ticket', async () => {
  const origin = 'https://getverve.vercel.app';
  const server = createConverterServer({
    secret,
    allowedOrigins: [origin],
    port: 0,
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  try {
    const url = `http://127.0.0.1:${address.port}/convert`;
    const token = createTicket();
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Origin: origin,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'multipart/form-data; boundary=empty',
      },
      body: '--empty--\r\n',
    });

    assert.equal(response.status, 400);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.match((await response.json()).error, /exactly one/i);

    const replay = await fetch(url, {
      method: 'POST',
      headers: {
        Origin: origin,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'multipart/form-data; boundary=empty',
      },
      body: '--empty--\r\n',
    });
    assert.equal(replay.status, 409);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
