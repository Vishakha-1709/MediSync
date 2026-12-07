import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const root = resolve(process.cwd(), 'dist');
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  const target = resolve(root, `.${pathname}`);
  if (!target.startsWith(root + sep)) {
    res.writeHead(400).end('Bad request');
    return;
  }
  try {
    const body = await readFile(target);
    res.writeHead(200, { 'Content-Type': TYPES[extname(target)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(8080, () => console.log('http://localhost:8080'));
