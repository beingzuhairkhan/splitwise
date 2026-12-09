const http = require('http');
const fs = require('fs');
const path = require('path');

const workspace = path.resolve(__dirname, '..');
const root = path.join(workspace, 'landing');
const port = Number(process.env.PORT || 4173);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const candidate = pathname === '/brand-kit/logo.svg'
    ? path.join(workspace, 'brand-kit', 'logo.svg')
    : path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  const isLandingFile = candidate === root || candidate.startsWith(root + path.sep);
  const isApprovedBrandAsset = pathname === '/brand-kit/logo.svg' &&
    candidate === path.join(workspace, 'brand-kit', 'logo.svg');
  if (!isLandingFile && !isApprovedBrandAsset) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(candidate, (error, contents) => {
    if (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('Not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': mime[path.extname(candidate)] || 'application/octet-stream' });
    response.end(contents);
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`Landing page available at http://localhost:${port}`);
});
