import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, stat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPhoneStore } from '../src/phones.js';

const DAY = 86400000;
const clock = () => ({ value: 1000000 });
const store = (time = clock(), path) => createPhoneStore({ path, now: () => time.value });

test('un code sert une fois et donne un jeton reconnu', async () => {
  const phones = store();
  const code = phones.createCode();
  assert.match(code, /^[A-HJKMNP-Z2-9]{8}$/);
  const result = await phones.pair(` ${code.slice(0, 4).toLowerCase()} ${code.slice(4)} `);
  assert.equal(result.ok, true);
  assert.equal(phones.check(result.token), result.id);
  assert.equal(phones.check('autre'), null);
  assert.equal(phones.check(undefined), null);
  assert.equal((await phones.pair(code)).ok, false);
});

test('un code expire après 5 minutes, et cinq essais faux l’annulent', async () => {
  const time = clock();
  const phones = store(time);
  const old = phones.createCode();
  time.value += 5 * 60000 + 1;
  assert.equal((await phones.pair(old)).ok, false);
  const code = phones.createCode();
  for (let i = 0; i < 5; i++) assert.equal((await phones.pair('XXXXXXXX')).ok, false);
  assert.equal((await phones.pair(code)).ok, false);
});

test('trois téléphones au plus', async () => {
  const phones = store();
  for (let i = 0; i < 3; i++) assert.equal((await phones.pair(phones.createCode())).ok, true);
  assert.deepEqual(await phones.pair(phones.createCode()), { ok: false, error: 'trois téléphones au plus' });
});

test('le fichier ne contient ni jeton ni code, et survit au redémarrage', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'phones-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'phones.json');
  const time = clock();
  const first = store(time, path);
  const code = first.createCode();
  const { token, id } = await first.pair(code);
  const saved = await readFile(path, 'utf8');
  assert.equal(saved.includes(token) || saved.includes(code), false);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.equal(store(time, path).check(token), id);
  await writeFile(path, '{abîmé');
  assert.deepEqual(store(time, path).list(), []);
});

test('un jeton inutilisé 30 jours expire ; s’en servir repousse l’échéance', async () => {
  const time = clock();
  const phones = store(time);
  const { token } = await phones.pair(phones.createCode());
  time.value += 29 * DAY;
  assert.ok(phones.check(token));
  time.value += 29 * DAY;
  assert.ok(phones.check(token));
  time.value += 31 * DAY;
  assert.equal(phones.check(token), null);
  assert.deepEqual(phones.list(), []);
});

test('retirer prévient et coupe', async () => {
  const phones = store();
  const { token, id } = await phones.pair(phones.createCode());
  const removed = [];
  phones.onRemove((gone) => removed.push(gone));
  assert.equal(await phones.remove(id), true);
  assert.equal(await phones.remove(id), false);
  assert.deepEqual(removed, [id]);
  assert.equal(phones.check(token), null);
});

test('les essais faux d’un inconnu n’empêchent pas d’associer le sien', async () => {
  const phones = createPhoneStore();
  const code = phones.createCode();
  for (let i = 0; i < 12; i++) await phones.pair('AAAAAAAA', '192.168.1.66');
  assert.equal((await phones.pair(code, '192.168.1.66')).ok, false);
  assert.equal((await phones.pair(code, '192.168.1.20')).ok, true);
});
