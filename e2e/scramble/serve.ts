import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createOrigin } from '../../packages/cavimg-origin/src/index.ts';
import { baselineJpeg, photoPng } from '../../packages/cavimg-origin/test/fixture.ts';

export const PAGE_PORT = 5180;
export const ORIGIN_PORT = 5181;
const PAGE = `http://127.0.0.1:${PAGE_PORT}`;
const ORIGIN = `http://localhost:${ORIGIN_PORT}`;

const bundle = readFileSync(new URL('../../packages/cavimg/dist/index.global.js', import.meta.url));
const source = await photoPng();
const baseline = await baselineJpeg();

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>cavimg scrambled delivery</title>
<style>html,body{margin:0;background:#fff}cav-img,#plain{display:block;width:1280px;height:840px}</style></head>
<body><cav-img id="cav" manifest="${ORIGIN}/m/photo" alt="Test photo"></cav-img>
<img id="plain" src="/baseline.jpg" alt="Control: the same photo as a plain JPEG">
<script src="/cavimg.js"></script>
<script>
const el = document.getElementById('cav');
el.addEventListener('cav-load', () => { window.__state = 'load'; });
el.addEventListener('cav-error', () => { window.__state = 'error'; });
</script></body></html>`;

createServer((req, res) => {
  if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
  if (req.url === '/baseline.jpg') return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(baseline);
  if (req.url === '/cavimg.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(bundle);
  res.writeHead(404).end();
}).listen(PAGE_PORT, '127.0.0.1');

createServer(createOrigin({
  secret: process.env.CAVIMG_SECRET ?? 'e2e-only-secret',
  allowedOrigins: [PAGE],
  load: async (id) => (id === 'photo' ? source : null),
  publicUrl: () => ORIGIN,
  ttlSeconds: Number(process.env.CAVIMG_TTL ?? 60),
})).listen(ORIGIN_PORT, 'localhost');

console.log(`page ${PAGE}  origin ${ORIGIN}`);
