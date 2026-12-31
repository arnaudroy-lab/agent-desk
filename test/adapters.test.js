import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdapters } from '../src/adapters.js';

const codex = (extra) => ({ session_id: 'c1', turn_id: 't', cwd: '/w/projet', permission_mode: 'default', ...extra });
const cursor = (extra) => ({ conversation_id: 'k1', session_id: 'k1', workspace_roots: ['/w/site'], cwd: '', ...extra });
const one = (adapters, tool, raw) => {
  const result = adapters.translate(tool, raw);
  assert.equal(result.events.length, 1);
  return { ...result, event: result.events[0] };
};

test('Codex : la demande d’autorisation garde la commande lisible et se compare à l’outil exécuté', () => {
  const adapters = createAdapters();
  const asked = one(adapters, 'codex', codex({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'touch a', description: 'Créer a ?', sandbox_permissions: 'require_escalated' } })).event;
  assert.deepEqual(asked.tool_input, { command: 'touch a', description: 'Créer a ?' });
  const done = one(adapters, 'codex', codex({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'touch a' } })).event;
  assert.deepEqual(asked.match, done.match);
  assert.equal(asked.tool, 'codex');
});

test('Codex : les tokens hors cache comptent, sans changer l’état de l’agent', () => {
  const result = createAdapters().translate('codex', codex({ hook_event_name: 'PostModelRequest', token_usage: { input_tokens: 23074, cached_input_tokens: 22961, cache_write_input_tokens: 0, output_tokens: 62 } }));
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.usage, { id: 'c1', tool: 'codex', cwd: '/w/projet', context: 23074, input: 113, output: 62, cacheRead: 22961, cacheWrite: 0 });
  const helper = createAdapters().translate('codex', codex({ hook_event_name: 'PostModelRequest', agent_id: 'a', token_usage: { input_tokens: 5, output_tokens: 1 } }));
  assert.equal(helper.usage.context, null);
});

test('Codex : les réponses du desk partent sans les champs qu’il refuse', () => {
  const adapters = createAdapters();
  const stop = one(adapters, 'codex', codex({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {} }));
  assert.deepEqual(stop.respond({ continue: false, stopReason: 'x', hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Arrêt demandé' } }),
    { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Arrêt demandé' } });
  const asked = one(adapters, 'codex', codex({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'ls' } }));
  assert.deepEqual(asked.respond({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'non', interrupt: true } } }),
    { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'non' } } });
  assert.deepEqual(asked.respond({}), {});
});

test('Cursor : événements, dossier et réponses dans son format', () => {
  const adapters = createAdapters();
  const tool = one(adapters, 'cursor', cursor({ hook_event_name: 'preToolUse', tool_name: 'Shell', tool_input: { command: 'ls' } }));
  assert.deepEqual([tool.event.hook_event_name, tool.event.session_id, tool.event.cwd, tool.event.tool_name], ['PreToolUse', 'k1', '/w/site', 'Shell']);
  assert.deepEqual(tool.respond({ continue: false, hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'Arrêt demandé' } }),
    { permission: 'deny', user_message: 'Arrêt demandé', agent_message: 'Arrêt demandé' });
  assert.deepEqual(tool.respond({}), {});
  const after = one(adapters, 'cursor', cursor({ hook_event_name: 'postToolUse', tool_name: 'Read', tool_input: {} }));
  assert.deepEqual(after.respond({ hookSpecificOutput: { additionalContext: 'msg' } }), { additional_context: 'msg' });
  const end = one(adapters, 'cursor', cursor({ hook_event_name: 'stop', status: 'completed', input_tokens: 90555, output_tokens: 1232, cache_read_tokens: 85760, cache_write_tokens: 0 }));
  assert.equal(end.event.hook_event_name, 'Stop');
  assert.deepEqual(end.respond({ decision: 'block', reason: 'suite' }), { followup_message: 'suite' });
  assert.equal(end.usage.input, 4795);
  assert.equal(end.usage.context, null);
  for (const [status, name] of [['aborted', 'Interrupt'], ['error', 'StopFailure']]) {
    assert.equal(one(adapters, 'cursor', cursor({ hook_event_name: 'stop', status })).event.hook_event_name, name);
  }
});

test('Cursor : les outils d’un sous-agent reviennent à l’agent principal, et il se termine avec sa tâche', () => {
  const adapters = createAdapters();
  const start = one(adapters, 'cursor', cursor({ hook_event_name: 'subagentStart', subagent_id: 'call-1', subagent_type: 'explore', parent_conversation_id: 'k1' })).event;
  assert.deepEqual([start.hook_event_name, start.session_id, start.agent_id, start.agent_type], ['SubagentStart', 'k1', 'call-1', 'explore']);
  const inner = one(adapters, 'cursor', cursor({ conversation_id: 'child', session_id: 'child', parent_agent_id: 'k1', agent_id: 'child', agent_type: 'explore', hook_event_name: 'preToolUse', tool_name: 'Shell', tool_input: {} })).event;
  assert.deepEqual([inner.session_id, inner.agent_id], ['k1', 'call-1']);
  const done = adapters.translate('cursor', cursor({ hook_event_name: 'postToolUse', tool_name: 'Task', tool_use_id: 'call-1', tool_input: {} })).events;
  assert.deepEqual(done.map((e) => [e.hook_event_name, e.agent_id]), [['PostToolUse', undefined], ['SubagentStop', 'call-1']]);
});

test('un événement inconnu ou mal formé est ignoré', () => {
  const adapters = createAdapters();
  for (const [tool, raw] of [['cursor', cursor({ hook_event_name: 'afterAgentThought' })], ['codex', { hook_event_name: 'Stop' }], ['autre', codex({ hook_event_name: 'Stop' })]]) {
    assert.deepEqual(adapters.translate(tool, raw).events, []);
  }
});
