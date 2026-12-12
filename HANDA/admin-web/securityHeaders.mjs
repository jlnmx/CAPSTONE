export function createContentSecurityPolicy(nonce) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(nonce)) {
    throw new Error('A valid response nonce is required for the Content Security Policy.');
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://maps.googleapis.com https://maps.gstatic.com`,
    `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com https://maps.googleapis.com https://maps.gstatic.com`,
    `style-src-elem 'self' 'nonce-${nonce}' https://fonts.googleapis.com https://maps.googleapis.com https://maps.gstatic.com`,
    "style-src-attr 'none'",
    "img-src 'self' data: blob: https://maps.googleapis.com https://mapsresources-pa.googleapis.com https://maps.gstatic.com https://khms0.google.com https://khms1.google.com https://khms2.google.com https://khms3.google.com https://khm.google.com https://khm0.google.com https://khm1.google.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' https://handa-api.onrender.com https://*.supabase.co wss://*.supabase.co https://maps.googleapis.com https://mapsresources-pa.googleapis.com https://maps.gstatic.com",
    'frame-src https://www.google.com https://maps.google.com',
    'worker-src blob:',
  ].join('; ');
}

export function injectNonceIntoHtml(html, nonce) {
  return html.replace(/<(script|link)\b([^>]*)>/gi, (_tag, element, attributes) => {
    const cleanAttributes = attributes.replace(/\s+nonce=(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '');
    return `<${element}${cleanAttributes} nonce="${nonce}">`;
  });
}
