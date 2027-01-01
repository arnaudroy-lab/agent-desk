// Les téléphones associés : un code à taper une fois, puis un jeton propre à chaque appareil.
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createHash, randomBytes, randomInt } from 'node:crypto';

// Sans 0, O, 1, I ni L : le code se recopie à la main.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_TTL_MS = 5 * 60000;
const MAX_TRIES = 5;
// Toutes adresses confondues : le code finit par tomber même si l'essayeur change d'adresse.
const MAX_TOTAL_TRIES = 50;
const MAX_PHONES = 3;
const IDLE_MS = 30 * 86400000;
// La date d'usage n'est réécrite qu'une fois par heure : chaque requête ne doit pas toucher le disque.
const TOUCH_MS = 3600000;

const digest = (token) => createHash('sha256').update(token).digest('hex');

export function createPhoneStore({ path, now = Date.now } = {}) {
  let phones = [];
  let pending = null; // { code, expires, tries, total }
  const listeners = [];
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    phones = saved.filter((p) => typeof p.id === 'string' && typeof p.hash === 'string');
  } catch {
    // Absent ou abîmé : il suffit d'associer à nouveau.
  }

  let writing = Promise.resolve();
  const save = () => {
    if (!path) return writing;
    writing = writing.catch(() => {}).then(async () => {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(`${path}.tmp`, JSON.stringify(phones), { mode: 0o600 });
      await rename(`${path}.tmp`, path);
    });
    return writing;
  };
  const prune = () => {
    phones = phones.filter((p) => now() - p.seenAt <= IDLE_MS);
  };

  return {
    createCode() {
      const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      pending = { code, expires: now() + CODE_TTL_MS, tries: new Map(), total: 0 };
      return code;
    },
    async pair(input, source = '') {
      const given = typeof input === 'string' ? input.replace(/\s/g, '').toUpperCase() : '';
      const tries = pending?.tries.get(source) ?? 0;
      if (!pending || now() > pending.expires || tries >= MAX_TRIES) return { ok: false, error: 'code expiré : redemandes-en un sur le Mac' };
      if (given !== pending.code) {
        // Comptés par adresse : les essais d'un inconnu n'annulent pas le code pour les autres.
        pending.tries.set(source, tries + 1);
        if (++pending.total >= MAX_TOTAL_TRIES) pending = null;
        return { ok: false, error: 'code faux' };
      }
      pending = null;
      prune();
      if (phones.length >= MAX_PHONES) return { ok: false, error: 'trois téléphones au plus' };
      const token = randomBytes(32).toString('base64url');
      const phone = { id: randomBytes(6).toString('hex'), hash: digest(token), pairedAt: now(), seenAt: now() };
      phones.push(phone);
      await save();
      return { ok: true, id: phone.id, token };
    },
    check(token) {
      if (!token) return null;
      prune();
      const hash = digest(token);
      const phone = phones.find((p) => p.hash === hash);
      if (!phone) return null;
      if (now() - phone.seenAt > TOUCH_MS) {
        phone.seenAt = now();
        save().catch((error) => console.error(`Téléphone non enregistré : ${error.message}`));
      }
      return phone.id;
    },
    list() {
      prune();
      return phones.map(({ id, pairedAt, seenAt }) => ({ id, pairedAt, seenAt }));
    },
    async remove(id) {
      const kept = phones.filter((p) => p.id !== id);
      if (kept.length === phones.length) return false;
      phones = kept;
      // On coupe avant d'écrire : un disque plein ne doit pas laisser le téléphone connecté.
      for (const listener of listeners) listener(id);
      await save();
      return true;
    },
    onRemove: (fn) => listeners.push(fn),
  };
}
