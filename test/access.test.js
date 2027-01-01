import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign as rsa, createHmac } from 'node:crypto';
import { createAccessVerifier } from '../src/access.js';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1' };
const config = { team: 'equipe', aud: 'a'.repeat(64), email: 'Moi@Exemple.fr' };
const start = 1_000_000_000_000;
const good = { iss: 'https://equipe.cloudflareaccess.com', aud: [config.aud], email: 'moi@exemple.fr', exp: start / 1000 + 600 };
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function sign(claims, header = {}, key = pair.privateKey) {
  const head = { alg: 'RS256', kid: 'k1', ...header };
  const data = `${part(head)}.${part(claims)}`;
  // HS256 signé avec la clé publique : l'attaque classique de confusion d'algorithme.
  const signature = head.alg === 'HS256' ? createHmac('sha256', JSON.stringify(jwk)).update(data).digest()
    : head.alg === 'none' ? Buffer.alloc(0) : rsa('RSA-SHA256', Buffer.from(data), key);
  return `${data}.${signature.toString('base64url')}`;
}

function setup(fetchKeys) {
  const clock = { value: start };
  const urls = [];
  const verifier = createAccessVerifier({ ...config, now: () => clock.value, fetchKeys: async (url) => (urls.push(url), fetchKeys ? fetchKeys() : { keys: [jwk] }) });
  return { verifier, clock, urls };
}

test('un jeton valide passe, chaque défaut le refuse', async () => {
  const { verifier, urls } = setup();
  // La date de fin est rendue : le desk coupe le flux à cette heure.
  assert.equal(await verifier.verify(sign(good)), good.exp * 1000);
  assert.equal(await verifier.verify(sign({ ...good, aud: config.aud })), good.exp * 1000);
  assert.deepEqual(urls, ['https://equipe.cloudflareaccess.com/cdn-cgi/access/certs']);
  const bad = [
    sign({ ...good, exp: start / 1000 - 1 }), sign({ ...good, exp: undefined }), sign({ ...good, nbf: start / 1000 + 600 }),
    sign({ ...good, aud: ['autre'] }), sign({ ...good, iss: 'https://autre.cloudflareaccess.com' }),
    sign({ ...good, email: 'intrus@exemple.fr' }), sign({ ...good, email: undefined }),
    sign(good, { alg: 'none' }), sign(good, { alg: 'HS256' }), sign(good, {}, other.privateKey), sign(null),
    `${sign(good)}.x`, 'pas.un.jeton', '', undefined,
  ];
  for (const [index, token] of bad.entries()) assert.equal(await verifier.verify(token), false, `cas ${index}`);
});

test('une clé inconnue recharge les clés, au plus une fois par minute', async () => {
  const { verifier, clock, urls } = setup();
  await verifier.verify(sign(good, { kid: 'neuve' }));
  await verifier.verify(sign(good, { kid: 'neuve' }));
  assert.equal(urls.length, 1);
  clock.value += 61000;
  await verifier.verify(sign(good, { kid: 'neuve' }));
  assert.equal(urls.length, 2);
});

test('clés injoignables ou illisibles : refus sans erreur', async () => {
  for (const answer of [() => Promise.reject(new Error('hors ligne')), () => ({}), () => ({ keys: [{ kid: 'k1', kty: 'RSA' }] }), () => null]) {
    assert.equal(await setup(answer).verifier.verify(sign(good)), false);
  }
});
