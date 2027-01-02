import test from 'node:test';
import assert from 'node:assert/strict';
import { visible } from '../public/text.js';

test('les caractères invisibles ou d’inversion sont rendus visibles', () => {
  assert.equal(visible('rm \u202Efdp.sh\u200B'), 'rm ⟨U+202E⟩fdp.sh⟨U+200B⟩');
  assert.equal(visible('a\rb\u001bc'), 'a⟨U+000D⟩b⟨U+001B⟩c');
});

test('le texte ordinaire ne change pas', () => {
  assert.equal(visible('echo "été 🙂"\n\tls'), 'echo "été 🙂"\n\tls');
});

test('« de » s’élide devant une voyelle, accentuée ou non', async () => {
  const { of } = await import('../public/text.js');
  assert.equal(of('api'), 'd’api');
  assert.equal(of('Écran'), 'd’Écran');
  assert.equal(of('boutique'), 'de boutique');
  assert.equal(of('42'), 'de 42');
});
