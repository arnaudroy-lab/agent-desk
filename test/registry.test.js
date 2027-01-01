import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../src/registry.js';

const tool = (extra = {}) => ({
  hook_event_name: 'PreToolUse', session_id: 's1', cwd: '/x/blog',
  tool_name: 'Bash', tool_input: { command: 'npm test' }, ...extra,
});

test('un hook crée la session et décrit son activité', () => {
  const registry = createRegistry();
  registry.applyHook(tool());
  const agent = registry.get('s1');
  assert.equal(agent.status, 'working');
  assert.equal(agent.name, 'blog');
  assert.equal(agent.pid, null);
  assert.match(agent.activity, /npm test/);
});

test('une activité trop longue est tronquée à 120 caractères', () => {
  const registry = createRegistry();
  registry.applyHook(tool({ tool_input: { command: 'x'.repeat(500) } }));
  assert.equal(registry.get('s1').activity.length, 120);
});

test('Stop met la session au repos sans annuler la demande d’arrêt', () => {
  const registry = createRegistry();
  registry.applyHook(tool());
  registry.requestStop('s1');
  assert.equal(registry.get('s1').stopRequested, true);
  registry.applyHook({ hook_event_name: 'Stop', session_id: 's1' });
  assert.equal(registry.get('s1').status, 'idle');
  // Un sous-agent en arrière-plan peut continuer après la fin du tour principal.
  assert.equal(registry.get('s1').stopRequested, true);
});

test('un hook ne renomme pas une session nommée par la liste Claude', () => {
  const registry = createRegistry();
  registry.syncSessions([{ sessionId: 's1', pid: 10, cwd: '/x/blog', name: 'Mon blog', status: 'busy' }]);
  registry.applyHook(tool());
  assert.equal(registry.get('s1').name, 'Mon blog');
});

test('syncSessions traduit busy, idle, waiting et donne le nom et le pid', () => {
  const registry = createRegistry();
  registry.syncSessions([
    { sessionId: 'a', pid: 1, cwd: '/x/a', name: 'A', status: 'busy' },
    { sessionId: 'b', pid: 2, cwd: '/x/b', name: 'B', status: 'idle' },
    { sessionId: 'c', pid: 3, cwd: '/x/c', status: 'waiting' },
  ]);
  assert.deepEqual(registry.list().map((a) => [a.id, a.status, a.pid, a.name]), [
    ['a', 'working', 1, 'A'], ['b', 'idle', 2, 'B'], ['c', 'waiting', 3, 'c'],
  ]);
});

test('une session disparue passe à ended puis est retirée après endedTtlMs', () => {
  let time = 1000;
  const registry = createRegistry({ now: () => time, endedTtlMs: 60000 });
  registry.syncSessions([{ sessionId: 'a', pid: 1, cwd: '/x/a', status: 'busy' }]);
  registry.syncSessions([]);
  assert.equal(registry.get('a').status, 'ended');
  time += 60001;
  registry.syncSessions([]);
  assert.equal(registry.get('a'), undefined);
});

test('une session connue des seuls hooks n’est pas terminée par la liste', () => {
  // Une session très récente peut envoyer un hook avant d'apparaître dans la liste.
  const registry = createRegistry();
  registry.applyHook(tool());
  registry.syncSessions([]);
  assert.equal(registry.get('s1').status, 'working');
});

test('SessionEnd termine la session', () => {
  const registry = createRegistry();
  registry.applyHook(tool());
  registry.applyHook({ hook_event_name: 'SessionEnd', session_id: 's1' });
  assert.equal(registry.get('s1').status, 'ended');
});

test('onChange ne signale que les vrais changements de la liste', () => {
  const registry = createRegistry();
  let changes = 0;
  registry.onChange(() => changes++);
  const list = [{ sessionId: 'a', pid: 1, cwd: '/x/a', status: 'busy' }];
  registry.syncSessions(list);
  registry.syncSessions(list);
  assert.equal(changes, 1);
});

test('l’activité suit l’outil utilisé', () => {
  const registry = createRegistry();
  const mood = (hook_event_name, tool_name) => {
    registry.applyHook({ hook_event_name, session_id: 's1', tool_name, tool_input: {} });
    return registry.get('s1').mood;
  };
  assert.equal(mood('UserPromptSubmit'), 'think');
  assert.deepEqual(['Read', 'Grep', 'Edit', 'Write', 'Bash', 'WebFetch', 'Agent', 'mcp__x'].map((t) => mood('PreToolUse', t)),
    ['read', 'read', 'edit', 'edit', 'run', 'web', 'delegate', 'run']);
  assert.equal(mood('PostToolUse', 'Bash'), 'think');
  assert.equal(mood('PreCompact'), 'compact');
  assert.equal(mood('Stop'), 'done');
});

test('les sous-agents sont comptés sans réveiller l’agent au repos', () => {
  const registry = createRegistry();
  const send = (hook_event_name, agent_id) => registry.applyHook({ hook_event_name, session_id: 's1', agent_id });
  send('SubagentStart', 'a');
  send('SubagentStart', 'a');
  send('SubagentStart', 'b');
  assert.equal(registry.get('s1').subagents, 2);
  send('Stop');
  send('SubagentStop', 'a');
  assert.equal(registry.get('s1').subagents, 1);
  assert.equal(registry.get('s1').status, 'idle');
  send('SessionEnd');
  assert.equal(registry.get('s1').subagents, 0);
});

test('un tour fini reste « pas encore regardé » jusqu’à ce qu’on le voie ou qu’il reprenne', () => {
  const registry = createRegistry({ now: () => 42 });
  const hook = (name, extra) => registry.applyHook({ hook_event_name: name, session_id: 's1', cwd: '/x/a', ...extra });
  hook('UserPromptSubmit');
  hook('Stop');
  assert.equal(registry.get('s1').unseen, true);
  assert.equal(registry.get('s1').finishedAt, 42);
  registry.markSeen('s1');
  assert.equal(registry.get('s1').unseen, false);
  hook('UserPromptSubmit');
  hook('Stop');
  hook('UserPromptSubmit');
  assert.equal(registry.get('s1').unseen, false);
  // Une interruption vient de l'utilisateur : il l'a déjà vue.
  hook('Interrupt');
  assert.equal(registry.get('s1').unseen, false);
});

test('un tour fini repéré par la seule liste des sessions compte aussi', () => {
  const registry = createRegistry();
  const sync = (status) => registry.syncSessions([{ sessionId: 's1', pid: 1, cwd: '/x/a', status }]);
  sync('idle');
  assert.equal(registry.get('s1').unseen, false);
  sync('busy');
  sync('idle');
  assert.equal(registry.get('s1').unseen, true);
});

test('chaque sous-agent est suivi avec son type et ce qu’il fait, puis retiré à sa fin', () => {
  const registry = createRegistry({ now: () => 1000 });
  const hook = (hook_event_name, extra) => registry.applyHook({ session_id: 's1', cwd: '/x', hook_event_name, ...extra });
  hook('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' });
  assert.deepEqual(registry.get('s1').helpers, [{ id: 'a1', type: 'Explore', activity: '', actions: 0, startedAt: 1000 }]);
  hook('PreToolUse', { agent_id: 'a1', agent_type: 'Explore', tool_name: 'Read', tool_input: { file_path: '/x/a.js' } });
  assert.equal(registry.get('s1').helpers[0].activity, 'Read /x/a.js');
  // Un sous-agent démarré avant le desk apparaît à son premier outil.
  hook('PreToolUse', { agent_id: 'a2', agent_type: 'Plan', tool_name: 'Grep', tool_input: { pattern: 'x' } });
  assert.equal(registry.get('s1').subagents, 2);
  hook('SubagentStop', { agent_id: 'a1' });
  assert.deepEqual(registry.get('s1').helpers.map((h) => h.id), ['a2']);
});

test('une commande en arrière-plan reste signalée jusqu’à sa fin', () => {
  const registry = createRegistry({ now: () => 1000 });
  const hook = (hook_event_name, extra) => registry.applyHook({ session_id: 's1', cwd: '/x', hook_event_name, ...extra });
  const commands = () => registry.get('s1').background.map((task) => task.command);
  hook('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'sleep 8', run_in_background: true }, tool_response: { backgroundTaskId: 'b1' } });
  assert.deepEqual(registry.get('s1').background, [{ id: 'b1', command: 'sleep 8', startedAt: 1000 }]);
  // La fin de tour donne la liste de référence : elle ajoute et retire.
  hook('Stop', { background_tasks: [{ id: 'b1', type: 'shell', status: 'running', command: 'sleep 8' }, { id: 'b2', type: 'shell', status: 'running', command: 'npm run dev' }, { id: 'a1', type: 'subagent', status: 'running' }] });
  assert.deepEqual(commands(), ['sleep 8', 'npm run dev']);
  hook('UserPromptSubmit', { prompt: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>' });
  assert.deepEqual(commands(), ['npm run dev']);
  hook('SessionEnd');
  assert.deepEqual(commands(), []);
});

test('les actions d’un sous-agent sont comptées, et il reste lisible jusqu’au message suivant', () => {
  let time = 1000;
  const registry = createRegistry({ now: () => time });
  const hook = (hook_event_name, extra) => registry.applyHook({ session_id: 's1', cwd: '/x', hook_event_name, ...extra });
  const departed = () => registry.get('s1').departed.map((h) => [h.id, h.actions, h.endedAt]);
  hook('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' });
  const read = { agent_id: 'a1', tool_name: 'Read', tool_input: { file_path: '/x/a.js' } };
  hook('PreToolUse', read);
  // La même action répétée compte quand même.
  hook('PreToolUse', read);
  assert.equal(registry.get('s1').helpers[0].actions, 2);
  hook('SubagentStop', { agent_id: 'a1' });
  assert.equal(registry.get('s1').subagents, 0);
  time += 3600000;
  hook('Stop');
  // Un avis automatique de fin de tâche n'est pas un message de l'utilisateur.
  hook('UserPromptSubmit', { prompt: '<task-notification><task-id>t1</task-id></task-notification>' });
  assert.deepEqual(departed(), [['a1', 2, 1000]]);
  hook('UserPromptSubmit', { prompt: 'autre chose' });
  assert.deepEqual(departed(), []);
  // Une réponse écrite depuis le desk est aussi un nouveau message.
  hook('SubagentStart', { agent_id: 'a2' });
  hook('SubagentStop', { agent_id: 'a2' });
  registry.resume('s1');
  assert.deepEqual(departed(), []);
});

test('une quête retient ce que le héros y a fait, pour son butin', () => {
  const registry = createRegistry();
  const hook = (hook_event_name, more) => registry.applyHook({ session_id: 'butin', cwd: '/x/p', hook_event_name, ...more });
  hook('UserPromptSubmit', { prompt: 'Corriger' });
  for (const tool_name of ['Read', 'Edit', 'Edit', 'Bash']) hook('PreToolUse', { tool_name, tool_input: {} });
  assert.deepEqual(registry.get('butin').quests.at(-1).deeds, { explore: 1, forge: 2, combat: 1 });
});

test('un agent au travail sans nouvelle depuis 10 minutes est signalé, jusqu’au signe suivant', () => {
  let time = 0;
  const registry = createRegistry({ now: () => time });
  const send = (hook_event_name, more = {}) => registry.applyHook({ session_id: 's1', cwd: '/x/boutique', hook_event_name, ...more });
  let changes = 0;
  registry.onChange(() => changes++);
  const build = { tool_name: 'Bash', tool_input: { command: 'npm run build' } };
  send('PreToolUse', build);
  time = 9 * 60000;
  registry.checkStuck();
  assert.equal(registry.get('s1').stuck, false);
  time = 10 * 60000;
  changes = 0;
  registry.checkStuck();
  registry.checkStuck();
  assert.equal(registry.get('s1').stuck, true);
  assert.equal(changes, 1);
  // Même un événement qui ne change ni l'état ni l'activité prouve que l'agent vit.
  send('PreToolUse', build);
  assert.equal(registry.get('s1').stuck, false);
  assert.equal(changes, 2);
});

test('un agent au repos n’est jamais signalé sans nouvelle', () => {
  let time = 0;
  const registry = createRegistry({ now: () => time });
  registry.applyHook({ session_id: 's1', cwd: '/x/a', hook_event_name: 'Stop' });
  time = 60 * 60000;
  registry.checkStuck();
  assert.equal(registry.get('s1').stuck, false);
});

test('une session seulement ouverte, sans travail demandé, n’est pas signalée', () => {
  let time = 0;
  const registry = createRegistry({ now: () => time });
  registry.applyHook({ session_id: 's1', cwd: '/x/a', hook_event_name: 'SessionStart', tool: 'codex' });
  time = 60 * 60000;
  registry.checkStuck();
  assert.equal(registry.get('s1').stuck, false);
});

test('un agent gardé reste affiché au-delà du délai, puis disparaît', () => {
  let now = 0;
  const registry = createRegistry({ now: () => now, endedTtlMs: 100 });
  registry.applyHook({ hook_event_name: 'SessionEnd', session_id: 'g', cwd: '/x' });
  registry.annotate('g', { keepUntil: 1000 });
  now = 500;
  registry.syncSessions([]);
  assert.ok(registry.get('g'));
  now = 1001;
  registry.syncSessions([]);
  assert.equal(registry.get('g'), undefined);
});
