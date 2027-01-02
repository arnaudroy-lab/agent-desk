import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { startServer } from '../src/server.js';

const TOKEN = 'jeton-de-test';
const permission = { hook_event_name: 'PermissionRequest', session_id: 's1', cwd: '/x/blog', tool_name: 'Bash', tool_input: { command: 'touch a' } };

async function setup(t, options = {}) {
  const registry = createRegistry();
  const pending = createPending();
  const server = await startServer({ port: 0, token: TOKEN, registry, pending, forceStop: async () => ({ ok: true }), ...options });
  t.after(() => server.close());
  const { port } = new URL(server.url);
  return { registry, pending, port, server };
}

// http.request plutôt que fetch : il faut pouvoir falsifier l'en-tête Host.
function call(port, path, { method = 'POST', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end(typeof body === 'string' || body === undefined ? body : JSON.stringify(body));
  });
}

function watch(port, t) {
  return new Promise((resolve) => {
    const messages = [];
    const req = http.get({ host: '127.0.0.1', port, path: `/events?token=${TOKEN}` }, (res) => {
      let buffer = '';
      res.on('data', (chunk) => {
        buffer += chunk;
        const parts = buffer.split('\n\n');
        buffer = parts.pop();
        for (const part of parts) if (part.startsWith('data: ')) messages.push(JSON.parse(part.slice(6)));
        if (messages.length) resolve({ messages, close: () => req.destroy() });
      });
    });
    req.on('error', () => {});
    t.after(() => req.destroy());
  });
}

async function until(condition) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('condition jamais remplie');
}

const auth = { 'x-desk-token': TOKEN };

test('les requêtes douteuses sont refusées', async (t) => {
  const { port } = await setup(t);
  assert.equal((await call(port, '/hook', { headers: { host: 'evil.example' }, body: {} })).status, 403);
  assert.equal((await call(port, '/hook', { headers: { origin: 'http://evil.example' }, body: {} })).status, 403);
  assert.equal((await call(port, '/hook', { headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 403);
  assert.equal((await call(port, '/api/decide', { headers: { ...auth, origin: 'http://evil.example' }, body: {} })).status, 403);
  assert.equal((await call(port, '/hook', { body: '{oups' })).status, 400);
  assert.equal((await call(port, '/hook', { body: 'null' })).status, 400);
  assert.equal((await call(port, '/hook', { body: `"${'x'.repeat(11_000_000)}"` })).status, 413);
  assert.equal((await call(port, '/../package.json', { method: 'GET' })).status, 404);
});

test('sans le bon jeton : 401', async (t) => {
  const { port } = await setup(t);
  assert.equal((await call(port, '/events', { method: 'GET' })).status, 401);
  assert.equal((await call(port, '/events?token=ancien', { method: 'GET' })).status, 401);
  for (const path of ['/api/decide', '/api/stop', '/api/force-stop']) {
    assert.equal((await call(port, path, { body: {} })).status, 401, path);
    assert.equal((await call(port, path, { headers: { 'x-desk-token': 'ancien' }, body: {} })).status, 401, path);
  }
});

test('parcours complet : la décision de la page arrive au hook', async (t) => {
  const { port, pending } = await setup(t);
  const viewer = await watch(port, t);
  const hook = call(port, '/hook', { body: permission });
  await until(() => viewer.messages.at(-1).agents[0]?.requests.length === 1);
  const [{ id }] = viewer.messages.at(-1).agents[0].requests;
  const decision = await call(port, '/api/decide', { headers: auth, body: { id, decision: { type: 'allow' } } });
  assert.deepEqual(JSON.parse(decision.body), { ok: true });
  assert.equal(JSON.parse((await hook).body).hookSpecificOutput.decision.behavior, 'allow');
  assert.equal(pending.list().length, 0);
});

test('la fermeture de la dernière page rend les demandes à Claude', async (t) => {
  const { port, pending } = await setup(t);
  const viewer = await watch(port, t);
  const hook = call(port, '/hook', { body: permission });
  await until(() => pending.list().length === 1);
  viewer.close();
  assert.equal((await hook).body, '{}');
});

test('un hook abandonné par Claude retire la demande', async (t) => {
  const { port, pending } = await setup(t);
  await watch(port, t);
  const req = http.request({ host: '127.0.0.1', port, path: '/hook', method: 'POST', headers: { 'content-type': 'application/json' } });
  req.on('error', () => {});
  req.end(JSON.stringify(permission));
  await until(() => pending.list().length === 1);
  req.destroy();
  await until(() => pending.list().length === 0);
});

test('le code du lien ne sert qu’une fois et expire', async (t) => {
  let time = 0;
  const { port, server } = await setup(t, { now: () => time });
  const exchange = (code) => call(port, '/api/session', { body: { code } });
  const code = server.createCode();
  assert.equal((await exchange('faux')).status, 401);
  assert.deepEqual(JSON.parse((await exchange(code)).body), { token: TOKEN });
  assert.equal((await exchange(code)).status, 401);
  const late = server.createCode();
  time += 10 * 60000 + 1;
  assert.equal((await exchange(late)).status, 401);
});

test('arrêt et arrêt forcé par l’API', async (t) => {
  const forced = [];
  const { port, registry } = await setup(t, { forceStop: async (id) => (forced.push(id), { ok: false, error: 'introuvable' }) });
  await call(port, '/hook', { body: { ...permission, hook_event_name: 'UserPromptSubmit' } });
  const stop = await call(port, '/api/stop', { headers: auth, body: { sessionId: 's1' } });
  assert.deepEqual(JSON.parse(stop.body), { ok: true });
  assert.equal(registry.get('s1').stopRequested, true);
  const unknown = await call(port, '/api/stop', { headers: auth, body: { sessionId: 'zz' } });
  assert.deepEqual(JSON.parse(unknown.body), { ok: false });
  const force = await call(port, '/api/force-stop', { headers: auth, body: { sessionId: 's1' } });
  assert.deepEqual(JSON.parse(force.body), { ok: false, error: 'introuvable' });
  assert.deepEqual(forced, ['s1']);
});

test('tous les fichiers de la page sont servis', async (t) => {
  const { port } = await setup(t);
  for (const path of ['/', '/companions.html', '/companions.js', '/companions.css', '/celebrate.js', '/alerts.js', '/tavern.js', '/boss.js', '/chronicle.js', '/saga.js', '/app.js', '/sprite.js', '/grid.js', '/text.js', '/style.css', '/levelup.css', '/shop.js', '/shop-view.js', '/gear.js', '/arenas.js', '/regions.js', '/places.webp', '/sites.webp', '/pantheon.js', '/sound.js', '/feats.js', '/sound-pane.js', '/trophies.webp', '/region-forest.webp', '/region-mountains.webp', '/region-volcano.webp', '/region-lake.webp', '/region-desert.webp', '/region-yard.webp', '/region-plains.webp', '/region-crypt.webp', '/arena-forest.webp', '/arena-crypt.webp', '/arena-volcano.webp', '/foes-forest.webp', '/foes-crypt.webp', '/foes-volcano.webp', '/equip.webp', '/report.js', '/loot.js', '/decos.webp', '/i18n/index.js', '/i18n/fr.js', '/i18n/en.js']) {
    assert.equal((await call(port, path, { method: 'GET' })).status, 200, path);
  }
  for (const stage of ['curious', 'apprentice', 'developer', 'admin', 'devops', 'architect', 'security', 'master']) {
    for (const pose of ['', '-a', '-b']) {
      assert.equal((await call(port, `/heroes/${stage}${pose}.png`, { method: 'GET' })).status, 200, stage + pose);
    }
  }
});

test('ouvrir une fiche marque l’agent comme regardé, avec le jeton seulement', async (t) => {
  const { port, registry } = await setup(t);
  registry.applyHook({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: '/x/a' });
  registry.applyHook({ hook_event_name: 'Stop', session_id: 's1' });
  assert.equal((await call(port, '/api/seen', { body: { sessionId: 's1' } })).status, 401);
  await call(port, '/api/seen', { headers: { 'x-desk-token': TOKEN }, body: { sessionId: 's1' } });
  assert.equal(registry.get('s1').unseen, false);
});

test('un message de la page s’affiche en attente puis arrive au hook', async (t) => {
  const { port } = await setup(t);
  const viewer = await watch(port, t);
  assert.equal((await call(port, '/api/message', { body: {} })).status, 401);
  await call(port, '/hook', { body: { hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: '/x/blog' } });
  const sent = await call(port, '/api/message', { headers: auth, body: { sessionId: 's1', text: 'bonjour' } });
  assert.deepEqual(JSON.parse(sent.body), { ok: true });
  await until(() => viewer.messages.at(-1).agents[0]?.queued === 'bonjour');
  const hook = await call(port, '/hook', { body: { hook_event_name: 'Stop', session_id: 's1' } });
  assert.equal(JSON.parse(hook.body).decision, 'block');
  await until(() => viewer.messages.at(-1).agents[0]?.queued === null);
});

test('le réglage de l’attente passe par la page et s’applique au Stop suivant', async (t) => {
  const { port } = await setup(t);
  const viewer = await watch(port, t);
  assert.equal(viewer.messages.at(-1).holdSeconds, 0);
  assert.equal((await call(port, '/api/settings', { body: { holdSeconds: 120 } })).status, 401);
  const saved = await call(port, '/api/settings', { headers: auth, body: { holdSeconds: 120 } });
  assert.deepEqual(JSON.parse(saved.body), { ok: true });
  await until(() => viewer.messages.at(-1).holdSeconds === 120);
  const hook = call(port, '/hook', { body: { hook_event_name: 'Stop', session_id: 's1', cwd: '/x/blog' } });
  await until(() => viewer.messages.at(-1).agents[0]?.status === 'reply');
  assert.ok(viewer.messages.at(-1).agents[0].requests[0].expiresAt > Date.now());
  // Couper le réglage libère les agents déjà retenus.
  await call(port, '/api/settings', { headers: auth, body: { holdSeconds: 0 } });
  assert.deepEqual(JSON.parse((await hook).body), {});
});

test('les hooks se consultent et se posent avec le jeton du desk seulement', async (t) => {
  const calls = [];
  const hooks = { list: async () => [{ tool: 'codex', state: 'absent' }], set: async (tool, action) => (calls.push([tool, action]), { ok: true }) };
  const { server } = await setup(t, { hooks });
  const ask = (body, headers = auth) => fetch(`${server.url}/api/hooks`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await ask({}, {})).status, 401);
  assert.deepEqual(await (await ask({})).json(), { ok: true, hooks: [{ tool: 'codex', state: 'absent' }] });
  assert.equal(calls.length, 0);
  assert.equal((await (await ask({ tool: 'codex', action: 'install' })).json()).ok, true);
  assert.deepEqual(calls, [['codex', 'install']]);
});

test('le décor de la taverne est servi comme image', async (t) => {
  const { startServer } = await import('../src/server.js');
  const server = await startServer({ port: 0, token: 't', registry: createRegistry(), pending: createPending(), forceStop: () => ({}) });
  t.after(() => server.close());
  const response = await fetch(`${server.url}/tavern.webp`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
});

test('consommation, bilan et boutique passent par l’API, jeton exigé', async (t) => {
  const bought = [];
  const { port } = await setup(t, { usage: () => ({ total: 1 }), week: () => ({ done: 2 }), tavern: () => ({ coins: 3 }), buy: (id) => bought.push(id) > 0 });
  const ask = async (path, body = {}) => {
    const answer = await call(port, path, { headers: { 'content-type': 'application/json', 'x-desk-token': TOKEN }, body: JSON.stringify(body) });
    return JSON.parse(answer.body);
  };
  assert.deepEqual(await ask('/api/usage'), { ok: true, total: 1 });
  assert.deepEqual(await ask('/api/week'), { ok: true, done: 2 });
  assert.deepEqual(await ask('/api/tavern'), { ok: true, coins: 3 });
  assert.deepEqual(await ask('/api/buy', { item: 'cat' }), { ok: true, coins: 3 });
  assert.deepEqual(bought, ['cat']);
  assert.equal((await call(port, '/api/week', { headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
});

test('ouvrir un projet : le chemin vient du desk, jamais de la requête', async (t) => {
  const opened = [];
  const { port, registry } = await setup(t, { openFolder: async (agent) => (opened.push(agent.cwd), { ok: true }) });
  registry.applyHook({ session_id: 's1', cwd: '/x/boutique', hook_event_name: 'SessionStart' });
  const ask = async (body) => JSON.parse((await call(port, '/api/open', { headers: { 'x-desk-token': TOKEN }, body })).body);
  assert.deepEqual(await ask({ sessionId: 's1', cwd: '/etc' }), { ok: true });
  assert.deepEqual(await ask({ sessionId: 'inconnu' }), { ok: false });
  assert.deepEqual(opened, ['/x/boutique']);
});

function launchDouble({ approved = false, ready = true } = {}) {
  const calls = [];
  const launcher = {
    owns: (id) => id === 'mine',
    launch: (...a) => (calls.push(['launch', ...a]), { ok: true, sessionId: 'mine' }),
    send: (...a) => (calls.push(['send', ...a]), true),
    end: (...a) => (calls.push(['end', ...a]), true),
    kill: (...a) => (calls.push(['kill', ...a]), { ok: true }),
  };
  const folders = {
    list: async () => [{ id: 1, path: '/x/blog', approved }],
    resolve: async (id) => (id === 1 ? { ok: true, path: '/x/blog', approved } : { ok: false, error: 'dossier introuvable' }),
    approve: async (id) => (calls.push(['approve', id]), true),
  };
  return { calls, launcher, folders, canLaunch: async () => ready };
}

const api = async (port, path, body) => JSON.parse((await call(port, path, { headers: auth, body })).body);

test('sans les hooks Claude, rien n’est lancé', async (t) => {
  const double = launchDouble({ approved: true, ready: false });
  const { port } = await setup(t, double);
  assert.deepEqual(await api(port, '/api/launch', { folderId: 1, prompt: 'a' }), { ok: false, error: 'hooks Claude non installés' });
  assert.equal((await api(port, '/api/folders', {})).ready, false);
  assert.deepEqual(double.calls, []);
});

test('un dossier se lance après approbation, jamais par un chemin venu de la page', async (t) => {
  const double = launchDouble();
  const { port } = await setup(t, double);
  assert.deepEqual(await api(port, '/api/launch', { folderId: 1, prompt: 'a', path: '/etc', cwd: '/etc' }), { ok: false, needsApproval: true, path: '/x/blog' });
  assert.deepEqual(double.calls, []);
  assert.equal((await api(port, '/api/launch', { folderId: 2, prompt: 'a' })).ok, false);
  assert.deepEqual(await api(port, '/api/launch', { folderId: 1, prompt: 'a', approve: true, cwd: '/etc' }), { ok: true, sessionId: 'mine' });
  assert.deepEqual(double.calls, [['approve', 1], ['launch', '/x/blog', 'a']]);
});

test('message, fin et arrêt forcé d’un agent lancé passent par le lanceur', async (t) => {
  const double = launchDouble();
  const forced = [];
  const { port, registry } = await setup(t, { ...double, forceStop: async (id) => (forced.push(id), { ok: true }) });
  registry.applyHook({ hook_event_name: 'Stop', session_id: 'mine', cwd: '/x' });
  await api(port, '/api/stop', { sessionId: 'mine' });
  assert.equal((await api(port, '/api/message', { sessionId: 'mine', text: 'suite' })).ok, true);
  assert.equal((await api(port, '/api/message', { sessionId: 'autre', text: 'suite' })).ok, false);
  await api(port, '/api/end', { sessionId: 'mine' });
  await api(port, '/api/force-stop', { sessionId: 'mine' });
  await api(port, '/api/force-stop', { sessionId: 'autre' });
  assert.deepEqual(double.calls, [['send', 'mine', 'suite'], ['end', 'mine'], ['kill', 'mine']]);
  assert.deepEqual(forced, ['autre']);
});

test('les routes de lancement exigent le jeton', async (t) => {
  const { port } = await setup(t, launchDouble());
  for (const path of ['/api/folders', '/api/launch', '/api/end']) assert.equal((await call(port, path, { body: {} })).status, 401);
});

test('un nouveau projet : créé puis lancé, sans chemin venu de la page', async (t) => {
  const double = launchDouble();
  let inherits = false;
  Object.assign(double.folders, {
    plan: async (parentOf, name) => (double.calls.push(['plan', parentOf, name]), { ok: true, path: '/x/neuf', inherits }),
    create: async (path) => (double.calls.push(['create', path]), { ok: true, id: 2, path }),
  });
  let refusal = 'quatre agents au plus';
  double.launcher.refusal = () => refusal;
  const { port } = await setup(t, double);
  const body = { newProject: { parentOf: 1, name: 'neuf', path: '/etc' }, prompt: 'a', path: '/etc' };
  assert.deepEqual(await api(port, '/api/launch', body), { ok: false, error: 'quatre agents au plus' });
  assert.deepEqual(double.calls, []);
  refusal = null;
  assert.deepEqual(await api(port, '/api/launch', body), { ok: true, sessionId: 'mine' });
  assert.deepEqual(double.calls, [['plan', 1, 'neuf'], ['create', '/x/neuf'], ['launch', '/x/neuf', 'a']]);
  inherits = true;
  double.calls.length = 0;
  assert.deepEqual(await api(port, '/api/launch', body), { ok: false, needsApproval: true, path: '/x/neuf' });
  assert.deepEqual(double.calls, [['plan', 1, 'neuf']]);
  assert.equal((await api(port, '/api/launch', { ...body, approve: true })).ok, true);
});

test('l’armurerie passe par l’API, jeton exigé, et chaque agent porte l’équipement de son projet', async (t) => {
  const worn = {};
  const { port, registry, server } = await setup(t, { tavern: () => ({ coins: 3 }), gearOf: (project) => worn[project] ?? {},
    equip: (project, slot, item) => Boolean(worn[project] = { [slot]: item }) });
  registry.applyHook({ session_id: 's1', cwd: '/x/boutique', hook_event_name: 'SessionStart' });
  const body = JSON.stringify({ project: 'boutique', slot: 'weapon', item: 'axe' });
  assert.equal((await call(port, '/api/equip', { headers: { 'content-type': 'application/json' }, body })).status, 401);
  assert.deepEqual(server.snapshot().agents[0].gear, {});
  const answer = await call(port, '/api/equip', { headers: { 'content-type': 'application/json', 'x-desk-token': TOKEN }, body });
  assert.deepEqual(JSON.parse(answer.body), { ok: true, coins: 3 });
  assert.deepEqual(server.snapshot().agents[0].gear, { weapon: 'axe' });
});

test('les objets achetés accompagnent le flux, et une session sans dossier n’arrête pas le desk', async (t) => {
  const { registry, server } = await setup(t, { tavern: () => ({}), ownedGear: () => ['axe'], gearOf: () => ({}) });
  registry.applyHook({ session_id: 's1', cwd: '/x/a', hook_event_name: 'SessionStart' });
  assert.deepEqual(server.snapshot().owned, ['axe']);
  registry.list = ((list) => () => list().map((agent) => ({ ...agent, cwd: undefined })))(registry.list);
  assert.deepEqual(server.snapshot().agents[0].gear, {});
});

test('les victoires passent par l’API, jeton exigé, et le flux les annonce', async (t) => {
  const won = [];
  const { port, server } = await setup(t, { victory: (arena) => arena === 'yard' && Boolean(won.push(arena)), cleared: () => [...won], titlesOf: (project) => (project === 'demo' ? ['yard'] : []) });
  const body = JSON.stringify({ arena: 'yard' });
  assert.equal((await call(port, '/api/victory', { headers: { 'content-type': 'application/json' }, body })).status, 401);
  const answer = await call(port, '/api/victory', { headers: { 'content-type': 'application/json', 'x-desk-token': TOKEN }, body });
  assert.deepEqual(JSON.parse(answer.body), { ok: true });
  assert.deepEqual(server.snapshot().cleared, ['yard']);
});

test('la vente du butin passe par l’API, jeton exigé, et ne touche qu’un objet désigné', async (t) => {
  const sold = [];
  const { port } = await setup(t, { tavern: () => ({ coins: 3 }), sell: (id, started) => sold.push([id, started]) > 0 && id === 's', sellCommons: () => 2 });
  const ask = async (body, token = TOKEN) => call(port, '/api/sell', { headers: { 'content-type': 'application/json', ...(token && { 'x-desk-token': token }) }, body: JSON.stringify(body) });
  assert.equal((await ask({ id: 's', started: 5 }, null)).status, 401);
  assert.deepEqual(JSON.parse((await ask({ id: 's', started: 5 })).body), { ok: true, coins: 3 });
  assert.deepEqual(sold, [['s', 5]]);
  assert.deepEqual(JSON.parse((await ask({ id: 'autre', started: 5 })).body), { ok: false, coins: 3 });
  assert.deepEqual(JSON.parse((await ask({ commons: true })).body), { ok: true, coins: 3 });
  // Une date qui n'en est pas une n'atteint jamais le magasin.
  sold.length = 0;
  assert.deepEqual(JSON.parse((await ask({ id: 's', started: 'x' })).body), { ok: false, coins: 3 });
  assert.deepEqual(sold, []);
});

test('chaque agent porte son butin vendu', async (t) => {
  const { registry, server } = await setup(t, { lootOf: (id) => ({ sold: id === 's1' ? [1] : [], since: 9 }) });
  registry.applyHook({ session_id: 's1', cwd: '/x/a', hook_event_name: 'SessionStart' });
  assert.deepEqual(server.snapshot().agents[0].loot, { sold: [1], since: 9 });
});

test('la forge et les hauts faits passent par l’API', async (t) => {
  const forged = [];
  const { port } = await setup(t, { forge: (id) => forged.push(id) > 0, feats: () => ({ list: [] }), tavern: () => ({ coins: 1 }) });
  const ask = async (path, body) => JSON.parse((await call(port, path, { headers: { 'content-type': 'application/json', 'x-desk-token': TOKEN }, body: JSON.stringify(body) })).body);
  assert.equal((await ask('/api/forge', { id: 's' })).ok, true);
  assert.equal((await ask('/api/forge', { id: 5 })).ok, false);
  assert.deepEqual(forged, ['s']);
  assert.deepEqual(await ask('/api/feats', {}), { ok: true, list: [] });
});

test('la langue se règle depuis la page, avec le jeton, et voyage dans la trame', async (t) => {
  const { port } = await setup(t, { systemLang: 'fr' });
  const viewer = await watch(port, t);
  assert.deepEqual([viewer.messages.at(-1).language, viewer.messages.at(-1).lang], ['auto', 'fr']);
  assert.equal((await call(port, '/api/settings', { body: { language: 'en' } })).status, 401);
  const saved = await call(port, '/api/settings', { headers: auth, body: { language: 'en' } });
  assert.deepEqual(JSON.parse(saved.body), { ok: true });
  await until(() => viewer.messages.at(-1).lang === 'en');
  assert.deepEqual([viewer.messages.at(-1).language, viewer.messages.at(-1).holdSeconds], ['en', 0]);
});
