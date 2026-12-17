import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { createContentSecurityPolicy, injectNonceIntoHtml } from './securityHeaders.mjs';

describe('Command Center CSP', () => {
  it('uses a nonce and does not permit unsafe inline styles or scripts', () => {
    const policy = createContentSecurityPolicy('randomNonce123=');

    assert.ok(policy.includes("'nonce-randomNonce123='"));
    assert.ok(policy.includes("style-src-attr 'none'"));
    assert.ok(!policy.includes('unsafe-inline'));
  });

  it('uses a strict static fallback policy and disables caching for Command Center HTML', async () => {
    const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
    assert.equal(config.proxy, undefined);

    const adminPolicy = config.headers.find((rule) => rule.has?.some(
      (condition) => condition.type === 'host' && condition.value.includes('handa-admin-web'),
    ));
    const mobilePolicy = config.headers.find((rule) => rule.has?.some(
      (condition) => condition.type === 'host' && condition.value.includes('handa-mobile-web'),
    ));
    const rootCache = config.headers.find((rule) => rule.source === '/((?!assets/).*)' && rule.has?.some(
      (condition) => condition.type === 'host' && condition.value.includes('handa-admin-web'),
    ));
    const adminCsp = adminPolicy.headers.find((header) => header.key === 'Content-Security-Policy').value;
    const mobileCsp = mobilePolicy.headers.find((header) => header.key === 'Content-Security-Policy').value;

    assert.ok(!adminCsp.includes('unsafe-inline'));
    assert.ok(adminCsp.includes("style-src-attr 'none'"));
    assert.ok(mobileCsp.includes("style-src 'self' 'unsafe-inline'"));
    assert.equal(rootCache.headers.find((header) => header.key === 'Cache-Control').value, 'no-store, no-cache, must-revalidate, private');
  });

  it('adds the response nonce to script and stylesheet elements without duplicating it', () => {
    const html = '<script type="module" src="/app.js"></script><link rel="stylesheet" href="/app.css"><script nonce="old" src="/old.js"></script>';
    const result = injectNonceIntoHtml(html, 'nonceValue');

    assert.equal(result, '<script type="module" src="/app.js" nonce="nonceValue"></script><link rel="stylesheet" href="/app.css" nonce="nonceValue"><script src="/old.js" nonce="nonceValue"></script>');
  });
});
