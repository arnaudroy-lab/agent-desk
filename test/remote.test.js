import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { createSettings } from '../src/settings.js';
import { createPhoneStore } from '../src/phones.js';
import { createFolderStore } from '../src/folders.js';
import { tmpdir } from 'node:os';
import { startServer } from '../src/server.js';

const TOKEN = 'jeton-du-mac';
const HOST = 'desk.exemple.fr';
const CONFIG = { enabled: true, host: HOST, team: 'equipe', aud: 'a'.repeat(64), email: 'moi@exemple.fr' };
const far = { host: HOST, 'cf-ray': 'x', 'cf-access-jwt-assertion': 'jwt-ok', origin: `https://${HOST}` };
const mac = { 'x-desk-token': TOKEN };
const ACTIONS = ['decide', 'message', 'folders', 'launch', 'end', 'settings', 'levels', 'hooks', 'stop', 'chronicle', 'world', 'usage', 'week', 'tavern', 'buy', 'equip', 'victory', 'open', 'force-stop', 'seen', 'phone', 'phone/code', 'phone/remove'];
const ALLOWED = new Set(['decide', 'message', 'stop', 'force-stop', 'end', 'folders', 'launch', 'seen', 'chronicle', 'usage', 'week', 'world', 'tavern', 'buy', 'equip', 'victory']);

async function setup(t, { config = CONFIG, check = async () => {}, life = 3600000, path, extra } = {}) {
  const registry = createRegistry();
  const pending = createPending();
  const settings = createSettings({ path });
  if (config) await settings.setPhone(config);
  const clock = { offset: 0 };
  const phones = createPhoneStore({ now: () => Date.now() + clock.offset });
  const verifier = () => ({ verify: async (token) => (await check(), token === 'jwt-ok' && Date.now() + life) });
  const server = await startServer({ port: 0, token: TOKEN, registry, pending, settings, phones, verifier, heartbeatMs: 20, forceStop: async () => ({ ok: true }), ...extra });
  t.after(() => server.close());
  return { registry, pending, settings, phones, clock, server, port: new URL(server.url).port };
}

function call(port, path, { method = 'POST', headers = {}, body = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.end(method === 'GET' ? undefined : JSON.stringify(body));
  });
}
const json = async (...args) => JSON.parse((await call(...args)).body);

async function pair(desk, code = desk.phones.createCode()) {
  const res = await call(desk.port, '/api/session', { headers: far, body: { code } });
  const cookie = res.headers['set-cookie']?.[0];
  return { res, cookie, headers: { ...far, cookie: cookie?.split(';')[0] } };
}

// Ouvre le flux et rend une promesse qui se résout quand le desk le coupe.
function stream(port, t, headers, path = '/events') {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
      let cut;
      const closed = new Promise((done) => (cut = done));
      res.on('data', () => resolve({ status: res.statusCode, closed, close: () => req.destroy() }));
      res.on('close', cut);
      res.on('error', () => {});
    });
    req.on('error', reject);
    t.after(() => req.destroy());
  });
}

test('éteint : tout est refusé à distance, page comprise', async (t) => {
  for (const config of [null, { ...CONFIG, enabled: false }]) {
    const { port } = await setup(t, { config });
    assert.equal((await call(port, '/', { method: 'GET', headers: far })).status, 403);
    assert.equal((await call(port, '/api/session', { headers: far })).status, 403);
    assert.equal((await call(port, '/hook', { headers: { 'cf-ray': 'x' } })).status, 403);
  }
});

test('sans jeton Access, avec un autre Host ou un autre Origin : 403', async (t) => {
  const { port } = await setup(t);
  assert.equal((await call(port, '/', { method: 'GET', headers: far })).status, 200);
  for (const headers of [{ ...far, 'cf-access-jwt-assertion': 'faux' }, { host: HOST, origin: far.origin }, { ...far, host: 'autre.fr' }]) {
    assert.equal((await call(port, '/', { method: 'GET', headers })).status, 403);
    assert.equal((await call(port, '/api/session', { headers })).status, 403);
  }
  assert.equal((await call(port, '/api/session', { headers: { ...far, origin: 'https://evil.example' } })).status, 403);
  const { origin, ...silent } = far;
  assert.equal((await call(port, '/api/session', { headers: silent })).status, 403);
});

test('un tunnel qui réécrit le Host ne fait pas passer Internet pour le Mac', async (t) => {
  const { port } = await setup(t);
  for (const marker of ['cf-ray', 'cf-connecting-ip', 'cf-access-jwt-assertion']) {
    const headers = { [marker]: 'jwt-ok', ...mac };
    assert.equal((await call(port, '/hook', { headers })).status, 403, marker);
    assert.equal((await call(port, '/api/settings', { headers })).status, 403, marker);
  }
  assert.equal((await call(port, '/hook', { headers: far })).status, 403);
});

test('à distance, le jeton du Mac ne sert à rien', async (t) => {
  const { port } = await setup(t);
  assert.equal((await call(port, '/api/seen', { headers: { ...far, ...mac } })).status, 401);
  assert.equal((await call(port, `/events?token=${TOKEN}`, { method: 'GET', headers: far })).status, 401);
});

test('association : un cookie protégé, jamais le jeton du Mac', async (t) => {
  const desk = await setup(t);
  assert.deepEqual(await json(desk.port, '/api/session', { headers: far }), { remote: true, paired: false });
  const bad = await pair(desk, 'XXXXXXXX');
  assert.equal(bad.cookie, undefined);
  assert.equal(JSON.parse(bad.res.body).ok, false);
  const { res, cookie, headers } = await pair(desk);
  assert.deepEqual(JSON.parse(res.body), { ok: true, remote: true, paired: true });
  assert.match(cookie, /^desk_phone=[\w-]{43}; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=2592000$/);
  assert.equal(res.body.includes(TOKEN) || cookie.includes(TOKEN), false);
  assert.deepEqual(await json(desk.port, '/api/session', { headers }), { remote: true, paired: true });
});

test('le téléphone n’a que les actions prévues', async (t) => {
  const desk = await setup(t);
  const { headers } = await pair(desk);
  for (const name of ACTIONS) {
    const { status } = await call(desk.port, `/api/${name}`, { headers });
    assert.equal(status === 403, !ALLOWED.has(name), `${name} → ${status}`);
  }
});

test('le téléphone associé reçoit le flux, coupé quand on le retire ou qu’on éteint', async (t) => {
  const desk = await setup(t);
  assert.equal((await call(desk.port, '/events', { method: 'GET', headers: far })).status, 401);
  for (const cut of [(id) => call(desk.port, '/api/phone/remove', { headers: mac, body: { id } }), () => call(desk.port, '/api/phone', { headers: mac, body: { phone: { ...CONFIG, enabled: false } } })]) {
    const { headers } = await pair(desk);
    const live = await stream(desk.port, t, headers);
    assert.equal(live.status, 200);
    const [{ id }] = desk.phones.list().slice(-1);
    await cut(id);
    await live.closed;
    await call(desk.port, '/api/phone', { headers: mac, body: { phone: CONFIG } });
  }
});

test('sans plus aucun spectateur, local ou distant, les demandes sont rendues', async (t) => {
  const desk = await setup(t);
  const { headers } = await pair(desk);
  const live = await stream(desk.port, t, headers);
  const asked = call(desk.port, '/hook', { body: { hook_event_name: 'PermissionRequest', session_id: 's1', cwd: '/x', tool_name: 'Bash', tool_input: { command: 'a' } } });
  for (let i = 0; i < 200 && !desk.pending.list().length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(desk.pending.list().length, 1);
  live.close();
  assert.equal((await asked).body, '{}');
});

test('depuis le Mac : réglage vérifié, code et liste des téléphones', async (t) => {
  const desk = await setup(t, { config: null });
  assert.equal((await json(desk.port, '/api/phone/code', { headers: mac })).ok, false);
  for (const wrong of [{ host: 'https://desk.exemple.fr' }, { host: '127.0.0.1:4517' }, { team: 'a/b' }, { aud: 'court' }, { email: 'rien' }, { enabled: 'oui' }]) {
    assert.equal((await json(desk.port, '/api/phone', { headers: mac, body: { phone: { ...CONFIG, ...wrong } } })).ok, false, JSON.stringify(wrong));
  }
  assert.equal((await json(desk.port, '/api/phone', { headers: mac, body: { phone: { ...CONFIG, extra: 1 } } })).ok, true);
  assert.deepEqual(await json(desk.port, '/api/phone', { headers: mac }), { ok: true, phone: CONFIG, devices: [], lan: null });
  assert.match((await json(desk.port, '/api/phone/code', { headers: mac })).code, /^\w{8}$/);
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const permission = { hook_event_name: 'PermissionRequest', session_id: 's1', cwd: '/x', tool_name: 'Bash', tool_input: { command: 'a' } };
async function ask(desk) {
  const answer = call(desk.port, '/hook', { body: permission });
  for (let i = 0; i < 100 && !desk.pending.list().length; i++) await wait(5);
  return { answer, id: desk.pending.list()[0]?.id };
}
// Retient la vérification Access pour agir pendant qu'elle court.
function gate() {
  let open;
  const state = { held: false, entered: 0, check: async () => (state.entered++, state.held && new Promise((resolve) => (open = resolve))) };
  state.release = () => ((state.held = false), open());
  return state;
}

test('un téléphone parti pendant la vérification ne reste pas spectateur', async (t) => {
  const slow = gate();
  const desk = await setup(t, { check: slow.check });
  const { headers } = await pair(desk);
  slow.held = true;
  const req = http.get({ host: '127.0.0.1', port: desk.port, path: '/events', headers });
  req.on('error', () => {});
  while (slow.entered < 2) await wait(5);
  req.destroy();
  await wait(30);
  slow.release();
  await wait(30);
  // Personne ne regarde : la demande doit être rendue tout de suite.
  const answer = await call(desk.port, '/hook', { body: permission });
  assert.equal(answer.body, '{}');
});

test('éteindre pendant la vérification ne laisse pas passer le flux', async (t) => {
  const slow = gate();
  const desk = await setup(t, { check: slow.check });
  const { headers } = await pair(desk);
  slow.held = true;
  const answer = call(desk.port, '/events', { method: 'GET', headers });
  while (slow.entered < 2) await wait(5);
  await call(desk.port, '/api/phone', { headers: mac, body: { phone: { ...CONFIG, enabled: false } } });
  slow.release();
  assert.equal((await answer).status, 403);
});

test('un téléphone retiré n’autorise plus, même avec une requête déjà commencée', async (t) => {
  const desk = await setup(t);
  const { headers } = await pair(desk);
  const live = await stream(desk.port, t, { 'x-unused': '1' }, `/events?token=${TOKEN}`);
  const { answer, id } = await ask(desk);
  const body = JSON.stringify({ id, decision: { type: 'allow' } });
  const late = new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: desk.port, path: '/api/decide', method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.write(body.slice(0, 5));
    setTimeout(() => call(desk.port, '/api/phone/remove', { headers: mac, body: { id: desk.phones.list()[0].id } }).then(() => req.end(body.slice(5))), 30);
  });
  assert.equal(await late, 403);
  assert.equal(desk.pending.list().length, 1);
  live.close();
  assert.equal((await answer).body, '{}');
});

test('le flux est coupé quand la session Access expire', async (t) => {
  const desk = await setup(t, { life: 150 });
  const { headers } = await pair(desk);
  const live = await stream(desk.port, t, headers);
  await live.closed;
});

test('un téléphone périmé perd son flux sans qu’on le retire', async (t) => {
  const desk = await setup(t);
  const { headers } = await pair(desk);
  const live = await stream(desk.port, t, headers);
  desk.clock.offset = 31 * 86400000;
  await live.closed;
});

test('éteindre coupe les flux même si le réglage ne s’écrit pas, et passe avec un champ faux', async (t) => {
  const desk = await setup(t);
  const { headers } = await pair(desk);
  const live = await stream(desk.port, t, headers);
  desk.settings.setPhone = async () => {
    throw new Error('ENOSPC');
  };
  const result = await json(desk.port, '/api/phone', { headers: mac, body: { phone: { ...CONFIG, enabled: false } } });
  assert.equal(result.ok, false);
  assert.match(result.error, /non enregistré/);
  await live.closed;
  const settings = createSettings();
  await settings.setPhone(CONFIG);
  assert.equal(await settings.setPhone({ ...CONFIG, enabled: false, aud: 'faux' }), true);
  assert.deepEqual(settings.phone, { ...CONFIG, enabled: false });
});

test('un usage renouvelle le cookie, et aucune page distante ne s’encadre', async (t) => {
  const desk = await setup(t);
  const { headers } = await pair(desk);
  const res = await call(desk.port, '/api/session', { headers });
  assert.match(res.headers['set-cookie'][0], /^desk_phone=.*Max-Age=2592000$/);
  const page = await call(desk.port, '/', { method: 'GET', headers: far });
  assert.equal(page.headers['x-frame-options'], 'DENY');
});

test('« Nouvel agent » depuis le téléphone : associé seulement, et approbation du dossier montré', async (t) => {
  const launched = [];
  const folders = createFolderStore();
  await folders.see(tmpdir());
  const launcher = { owns: () => false, refusal: () => null, launch: (path, prompt) => (launched.push([path, prompt]), { ok: true, sessionId: 'n1' }) };
  const desk = await setup(t, { extra: { folders, launcher, canLaunch: async () => true } });
  for (const path of ['/api/folders', '/api/launch']) assert.equal((await call(desk.port, path, { headers: far })).status, 401, path);
  const { headers } = await pair(desk);
  const list = await json(desk.port, '/api/folders', { headers });
  assert.equal(list.ready, true);
  const target = { folderId: list.folders[0].id, prompt: 'bonjour' };
  assert.equal((await json(desk.port, '/api/launch', { headers, body: target })).needsApproval, true);
  assert.deepEqual(launched, []);
  assert.equal((await json(desk.port, '/api/launch', { headers, body: { ...target, approve: true } })).sessionId, 'n1');
  assert.deepEqual(launched, [[list.folders[0].path, 'bonjour']]);
});
