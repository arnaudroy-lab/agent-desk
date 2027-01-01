import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createRegistry } from '../src/registry.js';
import { createLauncher } from '../src/launcher.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function fakeChild() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), signals: [] });
  child.kill = (signal) => child.signals.push(signal);
  child.written = '';
  child.stdin.on('data', (chunk) => (child.written += chunk));
  return child;
}

function setup(options = {}) {
  const calls = [];
  const clock = { value: 1000 };
  const registry = createRegistry({ now: () => clock.value });
  let id = 0;
  const launcher = createLauncher({
    registry,
    now: () => clock.value,
    newId: () => `s${++id}`,
    spawn: (command, args, opts) => {
      const child = fakeChild();
      calls.push({ command, args, opts, child });
      return child;
    },
    ...options,
  });
  return { calls, clock, registry, launcher };
}

async function exit(child, code, stderr = '') {
  if (stderr) child.stderr.write(stderr);
  await tick();
  child.emit('close', code);
}

test('lance claude en mode manuel, sans clé d’API', async () => {
  const { calls, registry, launcher } = setup({ env: { PATH: '/bin', ANTHROPIC_API_KEY: 'x', ANTHROPIC_AUTH_TOKEN: 'y' } });
  assert.deepEqual(launcher.launch('/x/blog', 'Bonjour\nà toi'), { ok: true, sessionId: 's1' });
  const [{ command, args, opts, child }] = calls;
  assert.equal(command, 'claude');
  assert.deepEqual(args, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'manual', '--permission-prompt-tool', 'stdio', '--session-id', 's1']);
  assert.equal(opts.cwd, '/x/blog');
  assert.deepEqual(opts.env, { PATH: '/bin' });
  await tick();
  assert.equal(child.written, '{"type":"user","message":{"role":"user","content":"Bonjour\\nà toi"}}\n');
  const agent = registry.get('s1');
  assert.equal(agent.status, 'working');
  assert.deepEqual(agent.launched, { running: true, error: null });
});

test('refuse un message vide ou trop long', () => {
  const { calls, launcher } = setup();
  for (const text of ['', '   ', 'a'.repeat(4001), undefined]) assert.equal(launcher.launch('/x', text).ok, false);
  assert.equal(calls.length, 0);
});

test('quatre agents à la fois au plus ; une sortie libère la place', async () => {
  const { calls, launcher } = setup();
  for (let i = 0; i < 4; i++) assert.equal(launcher.launch('/x', 'a').ok, true);
  assert.deepEqual(launcher.launch('/x', 'a'), { ok: false, error: 'quatre agents au plus' });
  await exit(calls[0].child, 0);
  assert.equal(launcher.launch('/x', 'a').ok, true);
});

test('claude introuvable : la fiche le dit', async () => {
  const { calls, registry, launcher } = setup();
  launcher.launch('/x', 'a');
  calls[0].child.emit('error', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }));
  await exit(calls[0].child, -2);
  const agent = registry.get('s1');
  assert.equal(agent.status, 'ended');
  assert.equal(agent.launched.running, false);
  assert.match(agent.launched.error, /claude introuvable/);
});

test('une sortie en erreur garde les 5 dernières lignes, et la tuile 10 minutes', async () => {
  const { calls, clock, registry, launcher } = setup();
  launcher.launch('/x', 'a');
  await exit(calls[0].child, 1, 'l1\nl2\nl3\nl4\nl5\nl6\n');
  const agent = registry.get('s1');
  assert.equal(agent.launched.error, 'l2\nl3\nl4\nl5\nl6');
  assert.equal(agent.keepUntil, clock.value + 600000);
  assert.equal(launcher.send('s1', 'encore'), false);
  assert.deepEqual(launcher.kill('s1'), { ok: false, error: 'agent déjà terminé' });
});

test('une erreur rendue par claude est montrée', async () => {
  const { calls, registry, launcher } = setup();
  launcher.launch('/x', 'a');
  calls[0].child.stdout.write('pas du json\n{"type":"result","is_error":true,"result":"Quota atteint"}\n');
  await tick();
  assert.equal(registry.get('s1').launched.error, 'Quota atteint');
});

test('écrire dans un tube fermé ne fait rien tomber', async () => {
  const { calls, launcher } = setup();
  launcher.launch('/x', 'a');
  calls[0].child.stdin.emit('error', Object.assign(new Error('EPIPE'), { code: 'EPIPE' }));
  calls[0].child.stdin.destroy();
  assert.equal(launcher.send('s1', 'b'), false);
});

test('terminer ferme l’entrée sans couper', async () => {
  const { calls, launcher } = setup();
  launcher.launch('/x', 'a');
  assert.equal(launcher.send('s1', 'b'), true);
  assert.equal(launcher.end('s1'), true);
  assert.equal(calls[0].child.stdin.writableEnded, true);
  assert.deepEqual(calls[0].child.signals, []);
  assert.equal(launcher.send('s1', 'c'), false);
  assert.equal(launcher.end('inconnu'), false);
  assert.equal(launcher.owns('s1'), true);
  assert.equal(launcher.owns('inconnu'), false);
});

test('quitter le desk coupe tous les agents en cours', async () => {
  const { calls, launcher } = setup();
  launcher.launch('/x', 'a');
  launcher.launch('/x', 'b');
  await exit(calls[0].child, 0);
  launcher.killAll();
  assert.deepEqual(calls.map((c) => c.child.signals), [[], ['SIGTERM']]);
});

test('un descendant qui garde la sortie ouverte ne laisse pas d’agent fantôme', async () => {
  const { calls, registry, launcher } = setup({ graceMs: 1 });
  launcher.launch('/x', 'a');
  calls[0].child.emit('exit', 0);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(registry.get('s1').launched.running, false);
  assert.equal(launcher.owns('s1'), false);
});

test('un arrêt forcé qui ne touche personne le dit', () => {
  const { calls, launcher } = setup();
  launcher.launch('/x', 'a');
  calls[0].child.kill = () => false;
  assert.equal(launcher.kill('s1').ok, false);
});

test('tant que le processus tourne, ni un SessionEnd ni la liste des sessions ne le retirent', async () => {
  const { calls, clock, registry, launcher } = setup();
  launcher.launch('/x', 'a');
  registry.syncSessions([{ sessionId: 's1', cwd: '/x', pid: 42, status: 'idle' }]);
  assert.equal(registry.get('s1').status, 'working');
  assert.equal(registry.get('s1').pid, 42);
  registry.applyHook({ hook_event_name: 'SessionEnd', session_id: 's1', cwd: '/x' });
  registry.syncSessions([]);
  clock.value += 3600000;
  registry.syncSessions([]);
  assert.notEqual(registry.get('s1')?.status, 'ended');
  await exit(calls[0].child, 0);
  assert.equal(registry.get('s1').status, 'ended');
});

test('une session reprise dans un terminal redevient un agent ordinaire', async () => {
  const { calls, clock, registry, launcher } = setup();
  launcher.launch('/x', 'a');
  await exit(calls[0].child, 1, 'panne');
  registry.applyHook({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: '/x', prompt: 'suite' });
  assert.equal(registry.get('s1').launched, null);
  assert.equal(registry.get('s1').status, 'working');
  assert.equal(launcher.owns('s1'), false);
  clock.value += 1;
  registry.syncSessions([{ sessionId: 's1', cwd: '/x', pid: 7, status: 'idle' }]);
  assert.equal(registry.get('s1').status, 'idle');
});

test('la fin du tour se lit aussi dans la sortie de claude', async () => {
  const { calls, registry, launcher } = setup();
  launcher.launch('/x', 'a');
  calls[0].child.stdout.write('null\n{"type":"result","is_error":false}\n');
  await tick();
  assert.equal(registry.get('s1').status, 'idle');
});

// Claude envoie sa demande par la sortie en même temps qu'il appelle le hook.
function asking(options) {
  const desk = setup(options);
  desk.launcher.launch('/x', 'a');
  const { child } = desk.calls[0];
  const emit = async (line) => { child.stdout.write(`${JSON.stringify(line)}\n`); await tick(); await tick(); };
  const ask = (id, command = 'touch a') => emit({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command } } });
  const answers = () => child.written.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.type === 'control_response');
  return { ...desk, emit, ask, answers };
}
const input = { command: 'touch a' };

test('une demande n’est pas refusée tant que le hook n’a pas rendu la main', async () => {
  const desk = asking();
  await desk.ask('r1');
  assert.deepEqual(desk.answers(), []);
  desk.launcher.refuse('s1', 'Bash', input);
  await tick();
  assert.deepEqual(desk.answers(), [{ type: 'control_response', response: { subtype: 'success', request_id: 'r1', response: { behavior: 'deny', message: 'Sans réponse depuis Agent Desk' } } }]);
});

test('une demande annulée par Claude n’attend plus rien, et ne condamne pas la suivante', async () => {
  const desk = asking();
  await desk.ask('r1');
  await desk.emit({ type: 'control_cancel_request', request_id: 'r1' });
  desk.launcher.refuse('s1', 'Bash', input);
  await desk.ask('r2');
  assert.deepEqual(desk.answers(), []);
});

test('un hook qui s’abstient aussitôt peut précéder la demande', async () => {
  const desk = asking();
  desk.launcher.refuse('s1', 'Bash', input, { immediate: true });
  await desk.ask('r1', 'autre');
  assert.deepEqual(desk.answers(), []);
  await desk.ask('r2');
  await desk.ask('r3');
  assert.deepEqual(desk.answers().map((a) => a.response.request_id), ['r2']);
});

test('une demande sans hook finit refusée, et une requête inconnue ne bloque pas Claude', async () => {
  const desk = asking({ askMs: 5 });
  await desk.ask('r1');
  await desk.emit({ type: 'control_request', request_id: 'r9', request: { subtype: 'mystere' } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(desk.answers().map((a) => [a.response.request_id, a.response.subtype]), [['r9', 'error'], ['r1', 'success']]);
});

test('on sait avant de créer un dossier si le lancement sera refusé', () => {
  const { launcher } = setup();
  assert.equal(launcher.refusal('bonjour'), null);
  assert.match(launcher.refusal(' '), /message vide/);
  for (let i = 0; i < 4; i++) launcher.launch('/x', 'a');
  assert.equal(launcher.refusal('bonjour'), 'quatre agents au plus');
});

test('« Terminer » se voit tout de suite, avant la fin du processus', () => {
  const { launcher, registry } = setup();
  const { sessionId } = launcher.launch('/x', 'a');
  launcher.end(sessionId);
  assert.equal(registry.get(sessionId).launched.ending, true);
});
