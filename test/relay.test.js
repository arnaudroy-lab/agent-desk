import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { startServer } from '../src/server.js';

const RELAY = fileURLToPath(new URL('../bin/agent-desk-hook.js', import.meta.url));
const relay = (port, tool, event) => new Promise((resolve) => {
  const child = spawn(process.execPath, [RELAY, tool], { env: { ...process.env, AGENT_DESK_PORT: String(port) } });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.on('close', (code) => resolve({ code, out }));
  child.stdin.end(typeof event === 'string' ? event : JSON.stringify(event));
});

async function until(condition) {
  for (let i = 0; i < 400; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('condition jamais remplie');
}

test('une autorisation Codex traverse le relais et revient avec le clic de l’utilisateur', async (t) => {
  const registry = createRegistry();
  const pending = createPending();
  const server = await startServer({ port: 0, token: 'jeton-de-test', registry, pending, forceStop: () => ({}) });
  t.after(() => server.close());
  const { port } = new URL(server.url);
  const event = { session_id: 'c1', cwd: '/w/projet', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'touch a' } };

  // Personne ne regarde le desk : le relais se tait, Codex pose sa question comme d'habitude.
  assert.deepEqual(await relay(port, 'codex', event), { code: 0, out: '' });

  const viewer = http.get(`${server.url}/events?token=jeton-de-test`, (res) => res.resume());
  viewer.on('error', () => {});
  t.after(() => viewer.destroy());
  await new Promise((resolve) => setTimeout(resolve, 50));
  const answer = relay(port, 'codex', event);
  await until(() => pending.list().length);
  assert.equal(registry.get('c1').tool, 'codex');
  server.handler.decide(pending.list()[0].id, { type: 'allow' });
  assert.deepEqual(JSON.parse((await answer).out), { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });

  // Répondu dans Codex : la demande disparaît du desk quand la commande s'exécute.
  const other = relay(port, 'codex', { ...event, tool_input: { command: 'touch b', description: 'x', sandbox_permissions: 'require_escalated' } });
  await until(() => pending.list().length);
  await relay(port, 'codex', { ...event, hook_event_name: 'PostToolUse', tool_input: { command: 'touch b' } });
  assert.equal((await other).out, '');
  assert.equal(pending.list().length, 0);
});

test('les tokens de Cursor s’ajoutent, et un long silence retire l’agent', async (t) => {
  let time = 0;
  const registry = createRegistry({ now: () => time });
  const server = await startServer({ port: 0, token: 'x', registry, pending: createPending(), forceStop: () => ({}) });
  t.after(() => server.close());
  const { port } = new URL(server.url);
  const stop = { conversation_id: 'k1', workspace_roots: ['/w/site'], hook_event_name: 'stop', status: 'completed', input_tokens: 100, output_tokens: 10, cache_read_tokens: 60, user_email: 'a@b' };
  await relay(port, 'cursor', stop);
  await relay(port, 'cursor', stop);
  assert.equal(registry.takeTokens('k1'), 100);
  assert.equal(registry.get('k1').name, 'site');
  assert.equal(registry.get('k1').contextSize, 0);
  time = 239 * 60000;
  registry.expire();
  assert.ok(registry.get('k1'));
  time = 241 * 60000;
  registry.expire();
  assert.equal(registry.get('k1'), undefined);
});

test('desk fermé ou entrée illisible : le relais ne dit rien et sort avec 0', async () => {
  assert.deepEqual(await relay(1, 'codex', { session_id: 'a', hook_event_name: 'Stop' }), { code: 0, out: '' });
  assert.deepEqual(await relay(1, 'cursor', 'pas du json'), { code: 0, out: '' });
});
