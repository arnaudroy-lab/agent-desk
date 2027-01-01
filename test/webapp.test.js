import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { startServer } from '../src/server.js';

test('la page s’installe sur le téléphone : fiche, icônes servies et carrées', async (t) => {
  const server = await startServer({ port: 0, token: 't', registry: createRegistry(), pending: createPending(), forceStop: async () => ({}) });
  t.after(() => server.close());
  const get = (path) => fetch(`${server.url}${path}`);
  const page = await (await get('/')).text();
  // Derrière Access, la fiche n'est téléchargée avec la session que si on le demande.
  assert.match(page, /rel="manifest" href="manifest\.webmanifest" crossorigin="use-credentials"/);
  assert.match(page, /rel="apple-touch-icon" href="icon-180\.png"/);
  const res = await get('/manifest.webmanifest');
  assert.equal(res.headers.get('content-type').split(';')[0], 'application/manifest+json');
  const manifest = await res.json();
  assert.equal(manifest.name, 'Agent Desk RPG');
  assert.equal(manifest.display, 'standalone');
  for (const { src, sizes } of [...manifest.icons, { src: 'icon-180.png', sizes: '180x180' }]) {
    const icon = await get(`/${src}`);
    assert.equal(icon.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await icon.arrayBuffer());
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes);
  }
});
