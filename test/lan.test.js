import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import net from 'node:net';
import { mkdtemp, stat, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { createSettings } from '../src/settings.js';
import { createPhoneStore } from '../src/phones.js';
import { createLan, isPrivate } from '../src/lan.js';
import { startServer } from '../src/server.js';

const TOKEN = 'jeton-du-mac';
const LOCAL = { enabled: true, mode: 'local' };

async function setup(t, { config = LOCAL } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'lan-'));
  const settings = createSettings();
  if (config) await settings.setPhone(config);
  const phones = createPhoneStore();
  // En test, le « réseau local » se réduit à la boucle locale.
  const lan = createLan({ dir, port: 0, bind: '127.0.0.1', addresses: () => ['127.0.0.1'], name: () => 'mon-mac.local' });
  const server = await startServer({ port: 0, token: TOKEN, registry: createRegistry(), pending: createPending(), settings, phones, lan, forceStop: async () => ({ ok: true }) });
  t.after(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, settings, phones, lan, server };
}

function call(port, path, { method = 'POST', headers = {}, body = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port, path, method, rejectUnauthorized: false, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.end(method === 'GET' ? undefined : JSON.stringify(body));
  });
}
const mac = async (desk, path, body = {}) => {
  const res = await fetch(`${desk.server.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-desk-token': TOKEN }, body: JSON.stringify(body) });
  return res.json();
};
const near = (port, extra = {}) => ({ host: `127.0.0.1:${port}`, origin: `https://127.0.0.1:${port}`, ...extra });

test('seules les adresses d’un réseau privé sont admises', () => {
  for (const a of ['192.168.1.20', '10.0.0.5', '172.16.4.4', '172.31.255.1', '127.0.0.1', '::1', 'fe80::1', 'fd12::3', '::ffff:192.168.1.2', '169.254.1.1']) assert.equal(isPrivate(a), true, a);
  for (const a of ['8.8.8.8', '172.32.0.1', '192.169.1.1', '2001:db8::1', '::ffff:8.8.8.8', '', undefined]) assert.equal(isPrivate(a), false, String(a));
});

test('éteint, ou réglé sur Cloudflare : rien n’écoute sur le réseau', async (t) => {
  for (const config of [null, { ...LOCAL, enabled: false }, { enabled: true, host: 'desk.exemple.fr', team: 'e', aud: 'a'.repeat(64), email: 'a@b.fr' }]) {
    const desk = await setup(t, { config });
    assert.equal((await mac(desk, '/api/phone')).lan, null);
  }
});

test('en local : association en HTTPS, actions limitées, jamais de hook', async (t) => {
  const desk = await setup(t);
  const { lan } = await mac(desk, '/api/phone');
  const port = Number(new URL(lan.urls[0]).port);
  assert.deepEqual(lan.urls, [`https://127.0.0.1:${port}`, `https://mon-mac.local:${port}`]);
  assert.match(lan.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.equal((await stat(join(desk.dir, 'lan-key.pem'))).mode & 0o777, 0o600);
  assert.equal((await call(port, '/', { method: 'GET', headers: near(port) })).status, 200);
  const { code } = await mac(desk, '/api/phone/code');
  const paired = await call(port, '/api/session', { headers: near(port), body: { code } });
  const headers = near(port, { cookie: paired.headers['set-cookie'][0].split(';')[0] });
  assert.equal((await call(port, '/api/seen', { headers })).status, 200);
  assert.equal((await call(port, '/api/settings', { headers })).status, 403);
  assert.equal((await call(port, '/hook', { headers })).status, 403);
  assert.equal((await call(port, '/api/seen', { headers: near(port, { 'x-desk-token': TOKEN }) })).status, 401);
  // Un autre nom (DNS rebinding) ou une autre origine.
  assert.equal((await call(port, '/', { method: 'GET', headers: { host: `evil.example:${port}` } })).status, 403);
  assert.equal((await call(port, '/api/seen', { headers: { ...headers, origin: 'https://evil.example' } })).status, 403);
});

test('éteindre ferme le port ; le certificat est gardé d’une fois sur l’autre', async (t) => {
  const desk = await setup(t);
  const first = (await mac(desk, '/api/phone')).lan;
  await mac(desk, '/api/phone', { phone: { ...LOCAL, enabled: false } });
  const port = Number(new URL(first.urls[0]).port);
  await assert.rejects(call(port, '/', { method: 'GET', headers: near(port) }));
  await mac(desk, '/api/phone', { phone: LOCAL });
  assert.equal((await mac(desk, '/api/phone')).lan.fingerprint, first.fingerprint);
});

async function bare(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'lan-'));
  const lan = createLan({ dir, port: 0, bind: '127.0.0.1', addresses: () => ['127.0.0.1'], name: () => 'mon-mac.local', ...options });
  t.after(async () => {
    await lan.stop();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, lan };
}
const nothing = (req, res) => res.end();

test('éteindre pendant la première activation ne laisse pas le port ouvert', async (t) => {
  const { lan } = await bare(t);
  await Promise.all([lan.start(nothing), lan.stop()]);
  assert.equal(lan.info(), null);
});

test('une connexion muette ne retient pas l’extinction', async (t) => {
  const { lan } = await bare(t);
  await lan.start(nothing);
  const socket = net.connect(Number(new URL(lan.info().urls[0]).port), '127.0.0.1');
  socket.on('error', () => {});
  await new Promise((done) => socket.once('connect', done));
  await new Promise((done) => setTimeout(done, 50));
  await lan.stop();
  socket.destroy();
});

test('un certificat abîmé est refait, la clé reste privée', async (t) => {
  const { dir, lan } = await bare(t);
  await writeFile(join(dir, 'lan-key.pem'), 'abîmé');
  await writeFile(join(dir, 'lan-cert.pem'), '');
  await lan.start(nothing);
  assert.ok(lan.info().fingerprint);
  assert.equal((await stat(join(dir, 'lan-key.pem'))).mode & 0o777, 0o600);
});

test('un inconnu ne peut pas faire avaler un gros corps au desk', async (t) => {
  const desk = await setup(t);
  const port = Number(new URL((await mac(desk, '/api/phone')).lan.urls[0]).port);
  const result = await call(port, '/api/session', { headers: near(port), body: { code: 'x'.repeat(50000) } }).catch((error) => ({ status: error.code }));
  assert.ok([413, 'ECONNRESET', 'EPIPE'].includes(result.status), String(result.status));
});

test('port déjà pris : la raison arrive jusqu’au réglage', async (t) => {
  const busy = net.createServer();
  await new Promise((done) => busy.listen(0, '127.0.0.1', done));
  t.after(() => busy.close());
  const { lan } = await bare(t, { port: busy.address().port });
  const settings = createSettings();
  await settings.setPhone(LOCAL);
  const server = await startServer({ port: 0, token: TOKEN, registry: createRegistry(), pending: createPending(), settings, phones: createPhoneStore(), lan, forceStop: async () => ({}) });
  t.after(() => server.close());
  const state = await mac({ server }, '/api/phone');
  assert.equal(state.lan, null);
  assert.match(state.lanError, /EADDRINUSE/);
});
