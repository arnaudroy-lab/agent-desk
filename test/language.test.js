import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemLanguage } from '../src/system-language.js';
import { createSettings, resolveLanguage } from '../src/settings.js';

test('la langue du Mac vient d’AppleLanguages, avec repli', async () => {
  const run = (stdout) => async () => ({ stdout });
  const fail = async () => { throw new Error('absent'); };
  assert.equal(await systemLanguage({ platform: 'darwin', env: {}, run: run('(\n    "fr-FR",\n    "en-FR"\n)') }), 'fr');
  assert.equal(await systemLanguage({ platform: 'darwin', env: { LANG: 'fr_FR.UTF-8' }, run: run('(\n    "de-DE"\n)') }), 'en');
  assert.equal(await systemLanguage({ platform: 'darwin', env: { LANG: 'en_US.UTF-8' }, run: fail }), 'en');
  assert.equal(await systemLanguage({ platform: 'linux', env: { LANG: 'fr_CA.UTF-8' }, run: fail }), 'fr');
  assert.equal(await systemLanguage({ platform: 'darwin', env: {}, run: run('') }), 'fr');
  // « C » et « POSIX » ne disent aucune langue.
  assert.equal(await systemLanguage({ platform: 'linux', env: { LANG: 'C.UTF-8' }, run: fail }), 'fr');
});

test('le réglage de langue survit au redémarrage et refuse l’inconnu', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-lang-')), 'desk.json');
  writeFileSync(path, JSON.stringify({ language: 'xx' }));
  const settings = createSettings({ path });
  assert.equal(settings.language, 'auto');
  assert.equal(await settings.setLanguage('de'), false);
  assert.equal(await settings.setLanguage('en'), true);
  assert.equal(createSettings({ path }).language, 'en');
  assert.deepEqual([resolveLanguage('auto', 'en'), resolveLanguage('fr', 'en')], ['en', 'fr']);
});
