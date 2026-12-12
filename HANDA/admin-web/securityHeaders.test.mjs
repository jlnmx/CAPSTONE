import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createContentSecurityPolicy, injectNonceIntoHtml } from './securityHeaders.mjs';

describe('Command Center CSP', () => {
  it('uses a nonce and does not permit unsafe inline styles or scripts', () => {
    const policy = createContentSecurityPolicy('randomNonce123=');

    assert.ok(policy.includes("'nonce-randomNonce123='"));
    assert.ok(policy.includes("style-src-attr 'none'"));
    assert.ok(!policy.includes('unsafe-inline'));
  });

  it('adds the response nonce to script and stylesheet elements without duplicating it', () => {
    const html = '<script type="module" src="/app.js"></script><link rel="stylesheet" href="/app.css"><script nonce="old" src="/old.js"></script>';
    const result = injectNonceIntoHtml(html, 'nonceValue');

    assert.equal(result, '<script type="module" src="/app.js" nonce="nonceValue"></script><link rel="stylesheet" href="/app.css" nonce="nonceValue"><script src="/old.js" nonce="nonceValue"></script>');
  });
});
