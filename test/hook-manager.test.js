import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHookManager } from '../src/hook-manager.js';

const setup = () => {
  const home = mkdtempSync(join(tmpdir(), 'desk-hooks-'));
  const paths = { claude: join(home, 'claude.json'), codex: join(home, 'codex.json'), cursor: join(home, 'cursor.json') };
  const manager = createHookManager({ paths, url: 'http://127.0.0.1:4517/hook', node: process.execPath, relay: '/projet/bin/agent-desk-hook.js' });
  const states = async () => Object.fromEntries((await manager.list()).map((entry) => [entry.tool, entry.state]));
  return { paths, manager, states };
};
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const other = { type: 'command', command: 'autre-outil' };

test('au départ rien n’est installé, et la liste annonce fichier et événements sans rien écrire', async () => {
  const { paths, manager } = setup();
  const list = await manager.list();
  assert.deepEqual(list.map((e) => [e.tool, e.label, e.state]), [['claude', 'Claude', 'absent'], ['codex', 'Codex', 'absent'], ['cursor', 'Cursor', 'absent']]);
  assert.equal(list[0].path, paths.claude);
  assert.ok(list[1].events.includes('PermissionRequest'));
  assert.equal(existsSync(paths.claude), false);
});

test('installer puis retirer garde les hooks des autres outils', async () => {
  const { paths, manager, states } = setup();
  writeFileSync(paths.claude, JSON.stringify({ model: 'x', hooks: { Stop: [{ hooks: [other] }] } }));
  writeFileSync(paths.codex, JSON.stringify({ hooks: { Stop: [{ hooks: [other] }] } }));
  for (const tool of ['claude', 'codex', 'cursor']) assert.deepEqual(await manager.set(tool, 'install'), { ok: true });
  assert.deepEqual(await states(), { claude: 'installed', codex: 'installed', cursor: 'installed' });
  // Un autre outil qui s'ajoute après nous ne rend pas notre installation périmée.
  const settings = read(paths.claude);
  settings.hooks.Stop.push({ hooks: [other] });
  writeFileSync(paths.claude, JSON.stringify(settings));
  assert.equal((await states()).claude, 'installed');
  for (const tool of ['claude', 'codex']) await manager.set(tool, 'remove');
  assert.deepEqual(await states(), { claude: 'absent', codex: 'absent', cursor: 'installed' });
  assert.equal(read(paths.claude).model, 'x');
  assert.match(readFileSync(paths.codex, 'utf8'), /autre-outil/);
});

test('une installation incomplète ou pointant ailleurs est à mettre à jour', async () => {
  const { paths, manager, states } = setup();
  await manager.set('codex', 'install');
  await manager.set('claude', 'install');
  writeFileSync(paths.codex, readFileSync(paths.codex, 'utf8').replaceAll('/projet/', '/ancien/'));
  const settings = read(paths.claude);
  delete settings.hooks.PreCompact;
  writeFileSync(paths.claude, JSON.stringify(settings));
  assert.deepEqual(await states(), { claude: 'outdated', codex: 'outdated', cursor: 'absent' });
});

test('un autre Node que celui du desk convient tant qu’il existe', async () => {
  const { paths, manager, states } = setup();
  await manager.set('codex', 'install');
  const swap = (node) => writeFileSync(paths.codex, JSON.stringify(read(paths.codex)).replaceAll(`'${process.execPath}'`, `'${node}'`));
  swap('/bin/sh');
  assert.equal((await states()).codex, 'installed');
  writeFileSync(paths.codex, JSON.stringify(read(paths.codex)).replaceAll("'/bin/sh'", "'/disparu/node'"));
  assert.equal((await states()).codex, 'outdated');
});

test('fichier illisible, outil ou action inconnus : rien n’est écrit', async () => {
  const { paths, manager, states } = setup();
  writeFileSync(paths.cursor, '{ pas du json');
  assert.equal((await states()).cursor, 'unreadable');
  const result = await manager.set('cursor', 'install');
  assert.equal(result.ok, false);
  assert.match(result.error, /JSON invalide/);
  assert.equal(readFileSync(paths.cursor, 'utf8'), '{ pas du json');
  assert.equal((await manager.set('__proto__', 'install')).ok, false);
  assert.equal((await manager.set('codex', 'effacer')).ok, false);
});
