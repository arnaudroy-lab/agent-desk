import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openProject } from '../src/open-project.js';

const folder = mkdtempSync(join(tmpdir(), 'desk-open-'));
// « run » imite la commande « open » : il échoue pour les éditeurs absents.
const fake = (installed = []) => {
  const calls = [];
  const run = async (command, args) => {
    calls.push([command, ...args]);
    if (args[0] === '-a' && !installed.includes(args[1])) throw new Error('introuvable');
  };
  return { calls, run };
};

test('le dossier s’ouvre dans l’éditeur, Cursor d’abord pour un agent Cursor', async () => {
  const both = fake(['Visual Studio Code', 'Cursor']);
  assert.deepEqual(await openProject({ cwd: folder, tool: 'claude' }, both.run), { ok: true, app: 'Visual Studio Code' });
  assert.deepEqual(await openProject({ cwd: folder, tool: 'cursor' }, both.run), { ok: true, app: 'Cursor' });
  assert.deepEqual(both.calls[0], ['open', '-a', 'Visual Studio Code', folder]);
});

test('sans éditeur, le Finder montre le dossier sans rien lancer', async () => {
  const none = fake();
  assert.deepEqual(await openProject({ cwd: folder }, none.run), { ok: true, app: 'Finder' });
  assert.deepEqual(none.calls.at(-1), ['open', '-R', folder]);
});

test('un chemin qui n’est pas un dossier de projet est refusé', async () => {
  const app = join(folder, 'Piege.app');
  mkdirSync(app);
  const { calls, run } = fake(['Visual Studio Code']);
  for (const cwd of [undefined, '', 'relatif', '-n', join(folder, 'absent'), '/etc/hosts', app]) {
    assert.equal((await openProject({ cwd }, run)).ok, false, String(cwd));
  }
  assert.deepEqual(calls, []);
});
