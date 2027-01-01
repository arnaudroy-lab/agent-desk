import test from 'node:test';
import assert from 'node:assert/strict';
import { createPairing, createPhonePane, createStreamGuard, createReloader } from '../public/phone.js';
import { qrImage } from '../public/qr.js';

function page() {
  const nodes = [];
  const el = (tag, parent, text = '', className = '') => {
    const node = { tag, textContent: text, className, children: [], value: '', setAttribute() {}, focus() {}, replaceChildren(...next) { this.children = next; }, append(child) { this.children.push(child); } };
    nodes.push(node);
    parent?.children.push(node);
    return node;
  };
  const button = (parent, label, className, action) => Object.assign(el('button', parent, label, className), { onclick: action });
  const find = (test) => nodes.findLast(test);
  return { el, button, find };
}

test('le code saisi part au desk ; un refus s’affiche, un succès continue', async () => {
  const { el, button, find } = page();
  const sent = [];
  let answer = { ok: false, error: 'code faux' };
  let done = 0;
  createPairing({ el, button, post: async (...a) => (sent.push(a), answer), done: () => done++ });
  find((n) => n.tag === 'input').value = 'abcd efgh';
  const go = find((n) => n.textContent === 'Associer');
  await go.onclick();
  assert.deepEqual(sent, [['/api/session', { code: 'abcd efgh' }]]);
  assert.equal(find((n) => n.className === 'error').textContent, 'code faux');
  answer = { ok: true, paired: true };
  await go.onclick();
  assert.equal(done, 1);
});

test('le flux se ferme en arrière-plan et se rouvre au retour, sans doublon', () => {
  const calls = [];
  let visible = true;
  const guard = createStreamGuard({ open: () => (calls.push('open'), { close: () => calls.push('close') }), visible: () => visible });
  guard.update();
  guard.update();
  visible = false;
  guard.update();
  guard.update();
  visible = true;
  guard.update();
  assert.deepEqual(calls, ['open', 'close', 'open']);
});

test('session Access expirée : la page se recharge, au plus une fois par minute', () => {
  const saved = new Map();
  let time = 100000;
  let reloads = 0;
  const reload = createReloader({ storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)) }, now: () => time, reload: () => reloads++ });
  reload();
  reload();
  assert.equal(reloads, 1);
  time += 61000;
  reload();
  assert.equal(reloads, 2);
});

test('le volet du Mac enregistre le réglage, montre le code et retire un téléphone', async () => {
  const { el, button, find } = page();
  const sent = [];
  const phone = { enabled: true, host: 'desk.exemple.fr', team: 'equipe', aud: 'a'.repeat(64), email: 'moi@exemple.fr' };
  const post = async (path, body) => {
    sent.push([path, body]);
    if (path === '/api/phone/code') return { ok: true, code: 'ABCDEFGH' };
    return body.phone ? { ok: true } : { ok: true, phone, devices: [{ id: 'd1', pairedAt: 0, seenAt: 0 }] };
  };
  const pane = createPhonePane({ el, button, post });
  await pane.load();
  await find((n) => n.textContent === 'Enregistrer l’accès').onclick();
  assert.deepEqual(sent.find(([, b]) => b.phone)[1].phone, phone);
  await find((n) => n.textContent === 'Associer un téléphone').onclick();
  assert.ok(find((n) => n.textContent.includes('ABCD EFGH')));
  await find((n) => n.textContent === 'Retirer').onclick();
  assert.ok(sent.some(([path, body]) => path === '/api/phone/remove' && body.id === 'd1'));
});

test('un flux perdu se rouvre seul, de moins en moins souvent', () => {
  const calls = [];
  const delays = [];
  let later;
  let visible = true;
  const guard = createStreamGuard({ open: () => (calls.push('open'), { close: () => calls.push('close') }), visible: () => visible, schedule: (fn, ms) => ((later = fn), delays.push(ms)) });
  guard.update();
  guard.lost();
  assert.deepEqual(calls, ['open', 'close']);
  later();
  guard.lost();
  later();
  assert.deepEqual(calls, ['open', 'close', 'open', 'close', 'open']);
  assert.deepEqual(delays, [1000, 2000]);
  guard.alive();
  guard.lost();
  assert.equal(delays.at(-1), 1000);
  // En arrière-plan, la relance attendue ne rouvre rien.
  visible = false;
  later();
  assert.equal(calls.filter((c) => c === 'open').length, 3);
});

test('en réseau local, le volet n’envoie que le mode et montre adresse et empreinte', async () => {
  const { el, button, find } = page();
  const sent = [];
  const lan = { urls: ['https://192.168.1.20:4580'], fingerprint: 'AB:CD' };
  const post = async (path, body) => (sent.push(body), body.phone ? { ok: true } : { ok: true, phone: { enabled: true, mode: 'local' }, devices: [], lan });
  const pane = createPhonePane({ el, button, post });
  await pane.load();
  assert.equal(find((n) => n.className === 'cloudflare').hidden, true);
  assert.ok(find((n) => n.textContent.includes('https://192.168.1.20:4580')));
  assert.ok(find((n) => n.textContent.includes('AB:CD')));
  await find((n) => n.textContent === 'Enregistrer l’accès').onclick();
  assert.deepEqual(sent.find((b) => b.phone).phone, { enabled: true, mode: 'local' });
});

test('passer en local garde les champs Cloudflare, et montre pourquoi le port n’ouvre pas', async () => {
  const { el, button, find } = page();
  const sent = [];
  const cloudflare = { host: 'a.b.fr', team: 'e', aud: 'f', email: 'm@b.fr' };
  const post = async (path, body) => (sent.push(body), body.phone ? { ok: true } : { ok: true, phone: { enabled: true, mode: 'local', ...cloudflare }, devices: [], lan: null, lanError: 'accès local non ouvert : EADDRINUSE' });
  const pane = createPhonePane({ el, button, post });
  await pane.load();
  assert.ok(find((n) => n.textContent.includes('EADDRINUSE')));
  await find((n) => n.textContent === 'Enregistrer l’accès').onclick();
  assert.deepEqual(sent.find((b) => b.phone).phone, { enabled: true, mode: 'local', ...cloudflare });
});

test('associer montre un QR code vers l’adresse et le code ; le scan associe sans rien taper', async () => {
  const { el, button, find } = page();
  const lan = { urls: ['https://192.168.1.20:4580'], fingerprint: 'AB' };
  const post = async (path) => (path === '/api/phone/code' ? { ok: true, code: 'ABCDEFGH' } : { ok: true, phone: { enabled: true, mode: 'local' }, devices: [], lan });
  const pane = createPhonePane({ el, button, post });
  await pane.load();
  await find((n) => n.textContent === 'Associer un téléphone').onclick();
  const image = find((n) => n.className === 'qr');
  assert.equal(image.src, qrImage('https://192.168.1.20:4580/#pair=ABCDEFGH'));
  assert.equal(image.hidden, false);

  const sent = [];
  await new Promise((done) => createPairing({ el, button, code: 'ABCDEFGH', post: async (path, body) => (sent.push([path, body]), { ok: true }), done }));
  assert.deepEqual(sent, [['/api/session', { code: 'ABCDEFGH' }]]);
});
