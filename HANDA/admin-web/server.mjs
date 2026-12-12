import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createContentSecurityPolicy, injectNonceIntoHtml } from './securityHeaders.mjs';

const distDirectory = resolve(fileURLToPath(new URL('./dist/', import.meta.url)));
const port = Number(process.env.PORT || 10000);
const mimeTypes = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
};

function sendText(response, status, message) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  response.end(message);
}

async function handleRequest(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    sendText(response, 405, 'Method not allowed.');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname);
  } catch (error) {
    if (error instanceof URIError) {
      sendText(response, 400, 'Invalid path.');
      return;
    }
    throw error;
  }
  if (pathname === '/healthz') {
    response.writeHead(204, { 'X-Content-Type-Options': 'nosniff' });
    response.end();
    return;
  }

  const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  const requestedFile = resolve(distDirectory, relativePath);
  if (requestedFile !== distDirectory && !requestedFile.startsWith(`${distDirectory}${sep}`)) {
    sendText(response, 400, 'Invalid path.');
    return;
  }

  let filePath = requestedFile;
  let fileExists = false;
  try {
    const fileInfo = await stat(filePath);
    fileExists = fileInfo.isFile();
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
  }
  if (!fileExists) {
    if (extname(pathname)) {
      sendText(response, 404, 'Not found.');
      return;
    }
    filePath = resolve(distDirectory, 'index.html');
  }

  const isHtml = extname(filePath).toLowerCase() === '.html';
  const headers = {
    'Content-Type': mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (isHtml) {
    const nonce = randomBytes(18).toString('base64');
    const html = injectNonceIntoHtml(await readFile(filePath, 'utf8'), nonce);
    headers['Content-Security-Policy'] = createContentSecurityPolicy(nonce);
    headers['Cache-Control'] = 'no-store';
    response.writeHead(200, headers);
    response.end(request.method === 'HEAD' ? undefined : html);
    return;
  }

  headers['Cache-Control'] = pathname.startsWith('/assets/')
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=0, must-revalidate';
  response.writeHead(200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(filePath).pipe(response);
}

const server = createServer((request, response) => {
  void handleRequest(request, response).catch((error) => {
    console.error('Command Center request failed:', error);
    if (!response.headersSent) {
      sendText(response, 500, 'Internal server error.');
    } else {
      response.destroy(error);
    }
  });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`HANDA Command Center listening on port ${port}`);
});
