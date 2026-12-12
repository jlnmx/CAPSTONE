import { randomBytes } from 'node:crypto';
import { next } from '@vercel/functions';
import { createContentSecurityPolicy, injectNonceIntoHtml } from './admin-web/securityHeaders.mjs';

const INTERNAL_HEADER = 'x-handa-csp-internal';

export const config = {
  matcher: ['/((?!assets/).*)'],
};

export default async function middleware(request: Request) {
  const internalToken = process.env.HANDA_CSP_INTERNAL_TOKEN;
  if (internalToken && request.headers.get(INTERNAL_HEADER) === internalToken) {
    return next();
  }
  if (!internalToken) {
    return new Response('CSP internal token is not configured.', { status: 503 });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return next();
  }
  const { pathname } = new URL(request.url);
  if (pathname !== '/' && pathname !== '/index.html' && /\.[^/]+$/.test(pathname)) {
    return next();
  }

  const nonce = randomBytes(18).toString('base64');
  const staticIndexUrl = new URL('/index.html', request.url);
  const staticResponse = await fetch(staticIndexUrl, {
    headers: {
      [INTERNAL_HEADER]: internalToken,
      Accept: 'text/html',
    },
    cache: 'no-store',
  });
  if (!staticResponse.ok) {
    return new Response('Command Center document could not be loaded.', { status: 502 });
  }

  const html = injectNonceIntoHtml(await staticResponse.text(), nonce);
  const headers = new Headers(staticResponse.headers);
  headers.set('Content-Security-Policy', createContentSecurityPolicy(nonce));
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Cache-Control', 'no-store');
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.delete('ETag');

  return new Response(request.method === 'HEAD' ? null : html, {
    status: staticResponse.status,
    headers,
  });
}
