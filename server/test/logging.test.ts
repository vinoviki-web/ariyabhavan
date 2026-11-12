import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { loggerOptions, redactUrl } from '../src/logging.js';

describe('secrets never reach the request log', () => {
  it('removes Meta’s verify token from the webhook check address, keeping the other values', () => {
    expect(redactUrl('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=s3cret-word&hub.challenge=1158201444')).toBe(
      '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=[redacted]&hub.challenge=1158201444',
    );
    expect(redactUrl('/api/whatsapp/webhook?hub_mode=subscribe&hub_verify_token=s3cret-word')).toBe(
      '/api/whatsapp/webhook?hub_mode=subscribe&hub_verify_token=[redacted]',
    );
  });

  it('removes the one-time code from a password-reset link', () => {
    expect(redactUrl('/?reset=abcdef0123456789')).toBe('/?reset=[redacted]');
  });

  it('catches encoded and differently written names', () => {
    expect(redactUrl('/x?hub%2Everify_token=s3cret')).toBe('/x?hub%2Everify_token=[redacted]');
    expect(redactUrl('/x?RESET=s3cret')).toBe('/x?RESET=[redacted]');
    expect(redactUrl('/x?token')).toBe('/x?token=[redacted]');
    expect(redactUrl('/x?%E0%A4%A=1&reset=s3cret')).toBe('/x?%E0%A4%A=1&reset=[redacted]');
  });

  it('leaves ordinary addresses alone', () => {
    expect(redactUrl('/api/admin/whatsapp/messages?limit=100')).toBe('/api/admin/whatsapp/messages?limit=100');
    expect(redactUrl('/api/floor')).toBe('/api/floor');
  });

  it('the server’s real log output has no verify token or reset code', async () => {
    let output = '';
    const stream = new Writable({
      write(chunk, _enc, done) {
        output += chunk.toString();
        done();
      },
    });
    const app = Fastify({ logger: { ...loggerOptions, stream } });
    app.get('/*', async () => 'ok');
    await app.inject({ method: 'GET', url: '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=s3cret-word&hub.challenge=42' });
    await app.inject({ method: 'GET', url: '/?reset=one-time-code-123' });
    await app.close();

    expect(output).toContain('incoming request');
    expect(output).toContain('hub.verify_token=[redacted]');
    expect(output).toContain('hub.challenge=42');
    expect(output).not.toContain('s3cret-word');
    expect(output).not.toContain('one-time-code-123');
  });
});
