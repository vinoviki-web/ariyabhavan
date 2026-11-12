import type { FastifyRequest } from 'fastify';

/**
 * Query-string values that are secrets and must never reach the log file:
 * Meta's webhook check sends our verify token in the address, and a
 * password-reset link carries its one-time code (`/?reset=…`).
 */
const SECRET_PARAMS = new Set(['hub.verify_token', 'hub_verify_token', 'reset', 'token', 'access_token', 'password']);

/** The request address with secret query values replaced by "[redacted]". Parameter names are kept. */
export function redactUrl(url: string): string {
  const q = url.indexOf('?');
  if (q < 0) return url;
  const params = url
    .slice(q + 1)
    .split('&')
    .map((part) => {
      const eq = part.indexOf('=');
      const rawName = eq < 0 ? part : part.slice(0, eq);
      let name = rawName;
      try {
        name = decodeURIComponent(rawName.replace(/\+/g, ' '));
      } catch {
        // A malformed name: compare it as written.
      }
      return SECRET_PARAMS.has(name.toLowerCase()) ? `${rawName}=[redacted]` : part;
    });
  return `${url.slice(0, q + 1)}${params.join('&')}`;
}

/** Fastify's usual request log fields, with secrets removed from the address. */
export const loggerOptions = {
  serializers: {
    req(req: FastifyRequest) {
      return {
        method: req.method,
        url: redactUrl(req.url),
        host: req.host,
        remoteAddress: req.ip,
        remotePort: req.socket?.remotePort,
      };
    },
  },
};
