import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addHooks, removeHooks, applyToFile } from '../src/install.js';

const URL_ = 'http://127.0.0.1:4517/hook';
const other = { matcher: '*', hooks: [{ type: 'command', command: 'autre-outil' }] };
const existing = { model: 'x', hooks: { PreToolUse: [other] } };
const temp = () => join(mkdtempSync(join(tmpdir(), 'agent-desk-')), 'settings.json');
const yes = async () => true;

test('addHooks ajoute les douze événements sans toucher aux autres', () => {
  const result = addHooks(existing, URL_);
  assert.deepEqual(Object.keys(result.hooks).sort(),
    ['Interrupt', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'PreCompact', 'PreToolUse', 'SessionEnd', 'Stop', 'StopFailure', 'SubagentStart', 'SubagentStop', 'UserPromptSubmit']);
  assert.deepEqual(result.hooks.PreToolUse[0], other);
  assert.deepEqual(result.hooks.PreToolUse[1], { matcher: '*', hooks: [{ type: 'http', url: URL_, timeout: 600 }] });
  assert.equal(result.hooks.PermissionRequest[0].hooks[0].timeout, 600);
  assert.equal(result.model, 'x');
  assert.deepEqual(existing.hooks.PreToolUse, [other]);
});

test('installer deux fois ne duplique rien', () => {
  const once = addHooks(existing, URL_);
  assert.deepEqual(addHooks(once, URL_), once);
});

test('removeHooks ne retire que notre adresse', () => {
  assert.deepEqual(removeHooks(addHooks(existing, URL_), URL_), existing);
  assert.deepEqual(removeHooks(addHooks({}, URL_), URL_), {});
  const mixed = { hooks: { Stop: [{ hooks: [{ type: 'http', url: URL_ }, other.hooks[0]] }] } };
  assert.deepEqual(removeHooks(mixed, URL_), { hooks: { Stop: [{ hooks: [other.hooks[0]] }] } });
});

test('applyToFile écrit après confirmation et garde une sauvegarde', async () => {
  const path = temp();
  writeFileSync(path, JSON.stringify(existing));
  assert.equal(await applyToFile(path, (s) => addHooks(s, URL_), { confirm: yes }), 'written');
  assert.ok(JSON.parse(readFileSync(path, 'utf8')).hooks.Stop);
  const backup = readdirSync(join(path, '..')).find((f) => f.startsWith('settings.json.agent-desk-backup-'));
  assert.deepEqual(JSON.parse(readFileSync(join(path, '..', backup), 'utf8')), existing);
  assert.equal(await applyToFile(path, (s) => addHooks(s, URL_), { confirm: yes }), 'unchanged');
});

test('fichier absent : créé', async () => {
  const path = temp();
  assert.equal(await applyToFile(path, (s) => addHooks(s, URL_), { confirm: yes }), 'written');
  assert.ok(existsSync(path));
});

test('refus ou JSON invalide : fichier intact', async () => {
  const path = temp();
  writeFileSync(path, JSON.stringify(existing));
  assert.equal(await applyToFile(path, (s) => addHooks(s, URL_), { confirm: async () => false }), 'cancelled');
  assert.equal(readFileSync(path, 'utf8'), JSON.stringify(existing));
  writeFileSync(path, '{ cassé');
  await assert.rejects(applyToFile(path, (s) => addHooks(s, URL_), { confirm: yes }), /JSON invalide/);
  assert.equal(readFileSync(path, 'utf8'), '{ cassé');
});

test('réglages modifiés pendant la confirmation : rien n’est écrasé', async () => {
  const path = temp();
  writeFileSync(path, JSON.stringify(existing));
  const changed = JSON.stringify({ ...existing, model: 'y' });
  const confirm = async () => { writeFileSync(path, changed); return true; };
  await assert.rejects(applyToFile(path, (s) => addHooks(s, URL_), { confirm }), /a changé/);
  assert.equal(readFileSync(path, 'utf8'), changed);
});
