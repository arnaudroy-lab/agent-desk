import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSettings } from '../src/settings.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'desk-settings-')), 'sous', 'desk.json');

test('l’attente en fin de tour est désactivée par défaut et survit au redémarrage', async () => {
  const path = temp();
  const settings = createSettings({ path });
  assert.equal(settings.holdSeconds, 0);
  assert.equal(await settings.setHold(300), true);
  assert.equal(createSettings({ path }).holdSeconds, 300);
});

test('seules les durées proposées sont acceptées, et un fichier abîmé ne bloque rien', async () => {
  const settings = createSettings();
  for (const value of [-1, 90, 3600, '300', undefined]) assert.equal(await settings.setHold(value), false);
  assert.equal(settings.holdSeconds, 0);
  const path = temp();
  await createSettings({ path }).setHold(120);
  writeFileSync(path, '{ cassé');
  assert.equal(createSettings({ path }).holdSeconds, 0);
});

test('le port de la carte se lit dans le fichier et survit à un changement de réglage', async () => {
  const path = temp();
  await createSettings({ path }).setHold(30);
  writeFileSync(path, JSON.stringify({ holdSeconds: 30, board: '/dev/cu.usbmodem1' }));
  const settings = createSettings({ path });
  assert.equal(settings.board, '/dev/cu.usbmodem1');
  await settings.setHold(60);
  assert.equal(createSettings({ path }).board, '/dev/cu.usbmodem1');
});

test('changer l’attente garde les ports des deux écrans', async () => {
  const { mkdtemp, writeFile, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const path = join(await mkdtemp(join(tmpdir(), 'desk-')), 'desk.json');
  await writeFile(path, JSON.stringify({ holdSeconds: 0, board: '/dev/cu.usbmodem1', panel: '/dev/cu.usbserial-2' }));
  const settings = createSettings({ path });
  assert.equal(settings.panel, '/dev/cu.usbserial-2');
  await settings.setHold(60);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { holdSeconds: 60, board: '/dev/cu.usbmodem1', panel: '/dev/cu.usbserial-2' });
});
