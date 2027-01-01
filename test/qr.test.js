import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrMatrix, qrImage } from '../public/qr.js';

test('le QR code reste celui que le lecteur de macOS a décodé', () => {
  const grid = qrMatrix('https://192.168.1.20:4580/#pair=ABCDEFGH');
  assert.equal(grid.length, 29);
  // Empreinte relevée après décodage par CIDetector : tout changement de dessin doit être revérifié.
  const print = createHash('sha256').update(grid.map((row) => row.map(Number).join('')).join('')).digest('hex');
  assert.equal(print, '14058de02b42d2b7b7078a553cfe8edf99c1adbf866ea641717d08e5f0ac39f0');
  assert.equal(qrMatrix('x'.repeat(107)), null);
  assert.equal(qrImage('x'.repeat(107)), null);
  assert.match(qrImage('abc'), /^data:image\/svg\+xml,/);
});
