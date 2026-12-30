import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUsageReader } from '../src/usage.js';

const line = (id, input, output, cacheRead = 0, cacheWrite = 0) => `${JSON.stringify({ type: 'assistant', message: { id, usage: {
  input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheWrite } } })}\n`;

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'desk-usage-'));
  const project = join(root, '-x-blog');
  mkdirSync(join(project, 's1', 'subagents'), { recursive: true });
  return { root, project, main: join(project, 's1.jsonl'), sub: join(project, 's1', 'subagents', 'agent-a.jsonl') };
}

test('une réponse répétée ne compte qu’une fois, cache lu exclu, sous-agents compris', async () => {
  const { root, main, sub } = setup();
  writeFileSync(main, line('m1', 10, 100, 5000, 1000) + line('m1', 10, 100, 5000, 1000) + line('m2', 5, 20, 7000, 0));
  writeFileSync(sub, line('a1', 1, 2));
  const usage = await createUsageReader({ root }).read('s1');
  assert.equal(usage.tokens, 138);
  assert.equal(usage.context, 7005);
  assert.deepEqual(usage.detail, { input: 16, output: 122, cacheRead: 12000, cacheWrite: 1000 });
});

test('la lecture reprend où elle s’était arrêtée, ligne incomplète comprise', async () => {
  const { root, main } = setup();
  const reader = createUsageReader({ root });
  const second = line('m2', 0, 50);
  writeFileSync(main, line('m1', 0, 10) + second.slice(0, 20));
  assert.equal((await reader.read('s1')).tokens, 10);
  appendFileSync(main, second.slice(20) + 'pas du JSON é\n' + line('m3', 0, 1));
  assert.equal((await reader.read('s1')).tokens, 61);
});

test('session inconnue ou identifiant douteux : zéro', async () => {
  const { root, main } = setup();
  writeFileSync(main, line('m1', 0, 10));
  const reader = createUsageReader({ root: join(root, '-x-blog', 's1') });
  assert.deepEqual(await reader.read('../../s1'), { tokens: 0, context: 0, detail: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, reply: null });
  assert.deepEqual(await createUsageReader({ root }).read('absente'), { tokens: 0, context: 0, detail: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, reply: null });
});

test('un lien qui sort du dossier des projets n’est pas lu', async () => {
  const { root, project } = setup();
  const outside = join(mkdtempSync(join(tmpdir(), 'desk-out-')), 'secret.jsonl');
  writeFileSync(outside, line('m1', 0, 999));
  symlinkSync(outside, join(project, 's2.jsonl'));
  assert.equal((await createUsageReader({ root }).read('s2')).tokens, 0);
});

const reply = (id, content, at = '2026-12-30T10:00:00.000Z') => `${JSON.stringify({ type: 'assistant', timestamp: at, message: { id, role: 'assistant', content, usage: { input_tokens: 0, output_tokens: 1 } } })}\n`;

test('la dernière réponse écrite de l’agent principal est rapportée, sans la réflexion ni les outils', async () => {
  const { root, main, sub } = setup();
  writeFileSync(main, reply('m1', [{ type: 'text', text: 'Ancienne' }])
    + reply('m2', [{ type: 'thinking', thinking: 'secret' }])
    + reply('m2', [{ type: 'text', text: 'Fini.' }])
    + reply('m2', [{ type: 'text', text: 'Fini.' }])
    + reply('m2', [{ type: 'text', text: 'Les tests passent.' }])
    + reply('m3', [{ type: 'tool_use', name: 'Bash', input: {} }]));
  writeFileSync(sub, reply('a1', [{ type: 'text', text: 'Réponse de sous-agent' }]));
  assert.deepEqual((await createUsageReader({ root }).read('s1')).reply,
    { text: 'Fini.\n\nLes tests passent.', at: Date.parse('2026-12-30T10:00:00.000Z') });
});

test('une très longue réponse est coupée', async () => {
  const { root, main } = setup();
  writeFileSync(main, reply('m1', [{ type: 'text', text: 'x'.repeat(10000) }]));
  assert.equal((await createUsageReader({ root }).read('s1')).reply.text.length, 4001);
});
