import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { createHookHandler, buildSnapshot } from '../src/hooks.js';

const questions = [{ question: 'Quel framework ?', header: 'F', options: [{ label: 'React' }, { label: 'Vue' }] }];
const stopAtTool = {
  continue: false, stopReason: 'Arrêté depuis Agent Desk',
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Arrêt demandé' },
};
const permissionOutput = (decision) => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });

const base = { session_id: 's1', cwd: '/x/blog' };
const permission = (extra) => ({ ...base, hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'touch a' }, ...extra });
const preTool = (extra) => ({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, ...extra });
const question = () => preTool({ tool_name: 'AskUserQuestion', tool_input: { questions } });

function setup({ viewers = true, holdSeconds = 0 } = {}) {
  const registry = createRegistry();
  const pending = createPending();
  const handler = createHookHandler({ registry, pending, hasViewers: () => viewers, holdSeconds: () => holdSeconds });
  const send = (event) => {
    const sent = [];
    const handle = handler.handle(event, (output) => sent.push(output));
    return { sent, ...handle };
  };
  const firstId = () => pending.list()[0].id;
  return { registry, pending, handler, send, firstId };
}

test('allow et deny produisent la décision attendue', () => {
  const { handler, send, firstId } = setup();
  const first = send(permission());
  assert.deepEqual(first.sent, []);
  handler.decide(firstId(), { type: 'allow' });
  assert.deepEqual(first.sent, [permissionOutput({ behavior: 'allow' })]);

  const second = send(permission());
  handler.decide(firstId(), { type: 'deny' });
  assert.deepEqual(second.sent, [permissionOutput({ behavior: 'deny', message: 'Refusé depuis Agent Desk' })]);
});

test('answer renvoie les questions et les réponses', () => {
  const { handler, send, firstId } = setup();
  const call = send(question());
  assert.equal(handler.decide(firstId(), { type: 'answer', answers: { 'Quel framework ?': 'React' } }), true);
  assert.deepEqual(call.sent, [{ hookSpecificOutput: {
    hookEventName: 'PreToolUse', permissionDecision: 'allow',
    updatedInput: { questions, answers: { 'Quel framework ?': 'React' } },
  } }]);
});

test('pass rend la main à Claude', () => {
  const { handler, send, firstId } = setup();
  const call = send(permission());
  handler.decide(firstId(), { type: 'pass' });
  assert.deepEqual(call.sent, [{}]);
});

test('sans page ouverte, rien n’est retenu', () => {
  const { pending, send } = setup({ viewers: false });
  assert.deepEqual(send(permission()).sent, [{}]);
  assert.deepEqual(send(question()).sent, [{}]);
  assert.equal(pending.list().length, 0);
});

test('PermissionRequest sur AskUserQuestion n’est pas retenu', () => {
  const { send } = setup();
  assert.deepEqual(send(permission({ tool_name: 'AskUserQuestion' })).sent, [{}]);
});

test('abort retire la demande sans répondre', () => {
  const { pending, send } = setup();
  const call = send(permission());
  call.abort();
  assert.equal(pending.list().length, 0);
  assert.deepEqual(call.sent, []);
});

test('une décision inconnue, déjà traitée ou du mauvais type est refusée', () => {
  const { handler, send, firstId } = setup();
  assert.equal(handler.decide(999, { type: 'allow' }), false);
  const call = send(permission());
  const id = firstId();
  assert.equal(handler.decide(id, { type: 'answer', answers: { q: 'a' } }), false);
  assert.equal(handler.decide(id, { type: 'autre' }), false);
  assert.equal(handler.decide(id, undefined), false);
  assert.deepEqual(call.sent, []);
  handler.decide(id, { type: 'allow' });
  assert.equal(handler.decide(id, { type: 'allow' }), false);

  const ask = send(question());
  assert.equal(handler.decide(firstId(), { type: 'allow' }), false);
  assert.equal(handler.decide(firstId(), { type: 'answer', answers: {} }), false);
  assert.deepEqual(ask.sent, []);
});

test('arrêt sans demande : les outils sont bloqués jusqu’au prochain message', () => {
  const { handler, send, registry } = setup();
  send(preTool());
  handler.stop('s1');
  // Plusieurs outils partent parfois en parallèle : tous doivent être bloqués.
  assert.deepEqual(send(preTool()).sent, [stopAtTool]);
  assert.deepEqual(send(preTool()).sent, [stopAtTool]);
  send({ ...base, hook_event_name: 'Stop' });
  assert.deepEqual(send(preTool({ agent_id: 'sub' })).sent, [stopAtTool]);
  assert.equal(registry.get('s1').stopRequested, true);
  send({ ...base, hook_event_name: 'UserPromptSubmit' });
  assert.deepEqual(send(preTool()).sent, [{}]);
});

test('arrêt pendant une autorisation : immédiat, avec interrupt', () => {
  const { handler, send, registry } = setup();
  const call = send(permission());
  handler.stop('s1');
  assert.deepEqual(call.sent, [permissionOutput({ behavior: 'deny', message: 'Arrêt demandé', interrupt: true })]);
  assert.equal(registry.get('s1').stopRequested, true);
});

test('arrêt pendant une question : immédiat', () => {
  const { handler, send } = setup();
  const call = send(question());
  handler.stop('s1');
  assert.deepEqual(call.sent, [stopAtTool]);
});

test('un sous-agent arrêté ne consomme pas la demande d’arrêt du principal', () => {
  const { handler, send, registry } = setup();
  send(preTool());
  handler.stop('s1');
  assert.deepEqual(send(preTool({ agent_id: 'sub' })).sent, [stopAtTool]);
  assert.equal(registry.get('s1').stopRequested, true);
  assert.deepEqual(send(preTool()).sent, [stopAtTool]);
});

test('un nouveau message annule un arrêt resté sans effet', () => {
  const { handler, send } = setup();
  send(preTool());
  handler.stop('s1');
  send({ ...base, hook_event_name: 'UserPromptSubmit' });
  assert.deepEqual(send(preTool()).sent, [{}]);
});

test('répondu dans Claude : PostToolUse du même outil libère la demande', () => {
  const { pending, send } = setup();
  const call = send(permission());
  send({ ...base, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'autre' } });
  assert.equal(pending.list().length, 1);
  send({ ...base, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'touch a' } });
  assert.equal(pending.list().length, 0);
  assert.deepEqual(call.sent, [{}]);
});

test('Stop, UserPromptSubmit et SessionEnd libèrent les demandes de la session', () => {
  for (const name of ['Stop', 'UserPromptSubmit', 'SessionEnd']) {
    const { pending, send } = setup();
    send(permission());
    send(permission({ session_id: 's2' }));
    send({ ...base, hook_event_name: name });
    assert.deepEqual(pending.list().map((e) => e.sessionId), ['s2'], name);
  }
});

test('deux demandes d’une session se décident séparément', () => {
  const { handler, send, registry, pending } = setup();
  const first = send(permission());
  const second = send(permission({ tool_input: { command: 'touch b' } }));
  const [agent] = buildSnapshot(registry, pending).agents;
  assert.equal(agent.requests.length, 2);
  assert.equal(agent.status, 'permission');
  handler.decide(agent.requests[0].id, { type: 'allow' });
  assert.equal(first.sent.length, 1);
  assert.deepEqual(second.sent, []);
  assert.equal(buildSnapshot(registry, pending).agents[0].requests.length, 1);
});

test('l’instantané place les tuiles en attente en tête et signale l’arrêt', () => {
  const { handler, send, registry, pending } = setup();
  send(preTool({ session_id: 'a', cwd: '/x/aaa' }));
  send(preTool({ session_id: 'b', cwd: '/x/bbb' }));
  send(question());
  handler.stop('b');
  const agents = buildSnapshot(registry, pending).agents;
  assert.deepEqual(agents.map((a) => [a.id, a.status]), [['s1', 'question'], ['a', 'working'], ['b', 'stopping']]);
  assert.deepEqual(agents[0].requests[0], { id: agents[0].requests[0].id, kind: 'question', toolName: 'AskUserQuestion', toolInput: { questions } });
});

test('échec, interruption ou erreur d’API : la demande tranchée dans Claude disparaît', () => {
  const failure = { ...base, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'touch a' } };
  for (const event of [failure, { ...base, hook_event_name: 'Interrupt' }, { ...base, hook_event_name: 'StopFailure' }]) {
    const { pending, send, registry } = setup();
    send(permission());
    send(event);
    assert.equal(pending.list().length, 0, event.hook_event_name);
    assert.equal(registry.get('s1').status, event === failure ? 'working' : 'idle', event.hook_event_name);
  }
});

test('ExitPlanMode : l’autorisation renvoie aussi l’entrée', () => {
  const { handler, send, firstId } = setup();
  const call = send(permission({ tool_name: 'ExitPlanMode', tool_input: { plan: 'P' } }));
  handler.decide(firstId(), { type: 'allow' });
  assert.deepEqual(call.sent, [permissionOutput({ behavior: 'allow', updatedInput: { plan: 'P' } })]);
});

test('un hook mal formé est ignoré : ni plantage ni demande retenue', () => {
  const { send, registry, pending } = setup();
  send(preTool());
  for (const event of [preTool({ session_id: 5 }), preTool({ cwd: 7 }), preTool({ tool_name: {} }),
    preTool({ hook_event_name: null }), preTool({ tool_name: 'AskUserQuestion', tool_input: {} }),
    preTool({ tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'q' }] } })]) {
    assert.deepEqual(send(event).sent, [{}]);
  }
  assert.equal(pending.list().length, 0);
  assert.equal(buildSnapshot(registry, pending).agents.length, 1);
});

test('« Arrêt demandé » ne s’affiche que tant que l’agent travaille', () => {
  const { handler, send, registry, pending } = setup();
  send(preTool());
  handler.stop('s1');
  assert.equal(buildSnapshot(registry, pending).agents[0].status, 'stopping');
  send({ ...base, hook_event_name: 'Stop' });
  assert.equal(buildSnapshot(registry, pending).agents[0].status, 'idle');
});

const after = (name, extra) => ({ ...base, hook_event_name: name, ...extra });
const working = () => { const desk = setup(); desk.send(after('UserPromptSubmit')); return desk; };

test('un message part après le prochain outil, une seule fois', () => {
  const { handler, send } = working();
  assert.equal(handler.message('s1', '  lance les tests  '), true);
  const [output] = send(after('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } })).sent;
  assert.equal(output.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(output.hookSpecificOutput.additionalContext, /Agent Desk : lance les tests$/);
  assert.deepEqual(send(after('PostToolUse', { tool_name: 'Bash' })).sent, [{}]);
});

test('sans outil, le message relance l’agent au moment où il allait s’arrêter', () => {
  const { handler, send, registry } = working();
  handler.message('s1', 'continue');
  const [output] = send(after('Stop')).sent;
  assert.equal(output.decision, 'block');
  assert.match(output.reason, /continue$/);
  // Il repart : il ne doit pas passer « au repos ».
  assert.equal(registry.get('s1').status, 'working');
  assert.deepEqual(send(after('Stop')).sent, [{}]);
  assert.equal(registry.get('s1').status, 'idle');
});

test('les outils d’un sous-agent ne prennent pas le message', () => {
  const { handler, send } = working();
  handler.message('s1', 'pour le principal');
  assert.deepEqual(send(after('PostToolUse', { tool_name: 'Bash', agent_id: 'a1' })).sent, [{}]);
  assert.equal(handler.queued('s1'), 'pour le principal');
});

test('message refusé : agent au repos, inconnu, arrêté, texte vide ou trop long', () => {
  const { handler, send } = setup();
  assert.equal(handler.message('inconnu', 'x'), false);
  send(after('Stop'));
  assert.equal(handler.message('s1', 'x'), false);
  send(after('UserPromptSubmit'));
  for (const text of ['   ', 'x'.repeat(4001), 42]) assert.equal(handler.message('s1', text), false);
  handler.stop('s1');
  assert.equal(handler.message('s1', 'x'), false);
});

test('plusieurs messages en attente partent ensemble', () => {
  const { handler } = working();
  handler.message('s1', 'un');
  handler.message('s1', 'deux');
  assert.equal(handler.queued('s1'), 'un\ndeux');
});

test('arrêt, interruption ou nouveau message dans Claude : le message en attente est abandonné', () => {
  for (const drop of ['stop', 'Interrupt', 'UserPromptSubmit', 'SessionEnd']) {
    const { handler, send } = working();
    handler.message('s1', 'x');
    if (drop === 'stop') handler.stop('s1');
    else send(after(drop));
    assert.equal(handler.queued('s1'), null, drop);
  }
});

// Un desk dont l'attente en fin de tour est active.
const holding = (options) => { const desk = setup({ holdSeconds: 120, ...options }); desk.send(after('UserPromptSubmit')); return desk; };

test('attente en fin de tour : la réponse tapée relance l’agent', () => {
  const { handler, send, pending, registry } = holding();
  const { sent } = send(after('Stop'));
  assert.deepEqual(sent, []);
  assert.equal(pending.list()[0].kind, 'reply');
  assert.equal(registry.get('s1').status, 'idle');
  assert.equal(handler.message('s1', 'ajoute un test'), true);
  assert.equal(sent[0].decision, 'block');
  assert.match(sent[0].reason, /ajoute un test$/);
  assert.equal(registry.get('s1').status, 'working');
  assert.equal(pending.list().length, 0);
});

test('« Laisser finir », Arrêter ou un message dans Claude rendent la main sans relancer', () => {
  for (const release of ['pass', 'stop', 'UserPromptSubmit']) {
    const { handler, send, pending, firstId } = holding();
    const { sent } = send(after('Stop'));
    if (release === 'pass') handler.decide(firstId(), { type: 'pass' });
    else if (release === 'stop') handler.stop('s1');
    else send(after(release));
    assert.deepEqual(sent, [{}], release);
    assert.equal(pending.list().length, 0, release);
  }
});

test('pas d’attente si elle est désactivée, sans page ouverte ou pour un sous-agent', () => {
  for (const [options, extra] of [[{ holdSeconds: 0 }, {}], [{ viewers: false }, {}], [{}, { agent_id: 'a1' }]]) {
    const { send, pending } = holding(options);
    assert.deepEqual(send(after('Stop', extra)).sent, [{}]);
    assert.equal(pending.list().length, 0);
  }
});

test('un message déjà en attente part sans retenir l’agent', () => {
  const { handler, send, pending } = holding();
  handler.message('s1', 'x');
  assert.equal(send(after('Stop')).sent[0].decision, 'block');
  assert.equal(pending.list().length, 0);
});

test('une autorisation demandée par un sous-agent dit lequel', () => {
  const { send, registry, pending } = setup();
  send({ ...permission(), agent_id: 'a1', agent_type: 'Explore' });
  assert.equal(buildSnapshot(registry, pending).agents[0].requests[0].helper, 'Explore');
});

// Un sous-agent en arrière-plan attend encore quand l'agent principal finit son tour ou reçoit un message.
const helperPermission = () => ({ ...permission(), agent_id: 'a1', agent_type: 'general-purpose' });

test('la demande d’un sous-agent reste quand l’agent principal finit ou reprend', () => {
  for (const name of ['Stop', 'UserPromptSubmit']) {
    const { send, pending } = setup();
    const { sent } = send(helperPermission());
    send(after(name));
    assert.deepEqual(sent, [], name);
    assert.equal(pending.list().length, 1, name);
  }
});

test('elle disparaît à la fin du sous-agent, à l’interruption ou à la fin de session', () => {
  for (const event of [after('SubagentStop', { agent_id: 'a1' }), after('Interrupt'), after('SessionEnd'), after('StopFailure')]) {
    const { send, pending } = setup();
    send(helperPermission());
    send(event);
    assert.equal(pending.list().length, 0, event.hook_event_name);
  }
});

test('le même outil exécuté par l’agent principal ne répond pas pour le sous-agent', () => {
  const { send, pending } = setup();
  send(helperPermission());
  send(after('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'touch a' } }));
  assert.equal(pending.list().length, 1);
  send(after('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'touch a' } }));
  assert.equal(pending.list().length, 0);
});

test('une autorisation passe avant l’attente de réponse', () => {
  const { send, registry, pending } = holding();
  send(after('Stop'));
  send(helperPermission());
  assert.equal(buildSnapshot(registry, pending).agents[0].status, 'permission');
});

test('l’avis de fin d’une commande n’est pas un message de l’utilisateur', () => {
  const notice = () => after('UserPromptSubmit', { prompt: '<task-notification>\n<task-id>b1</task-id>\n</task-notification>' });
  const queued = working();
  queued.handler.message('s1', 'à garder');
  queued.send(notice());
  assert.equal(queued.handler.queued('s1'), 'à garder');
  // Un arrêt demandé tient lui aussi jusqu'à un vrai message.
  const stopped = working();
  stopped.handler.stop('s1');
  stopped.send(notice());
  assert.equal(stopped.registry.get('s1').stopRequested, true);
});

test('une réponse qui finit par une question la signale, pour un Oui ou Non en un clic', () => {
  const asked = (text) => {
    const { send, pending, registry } = holding();
    send(after('Stop', { last_assistant_message: text }));
    return buildSnapshot(registry, pending).agents[0].requests[0].question;
  };
  assert.equal(asked('C’est prêt.\n\nJe commence la carte ?\n'), 'Je commence la carte ?');
  assert.equal(asked('Tu veux quoi ? Moi je continue.'), undefined);
  assert.equal(asked(undefined), undefined);
});

test('un agent lancé par le desk n’est pas retenu en fin de tour, ses autorisations oui', () => {
  const pending = createPending();
  const handler = createHookHandler({ registry: createRegistry(), pending, hasViewers: () => true, holdSeconds: () => 60, isLaunched: (id) => id === 'lancé' });
  let answered;
  handler.handle({ hook_event_name: 'Stop', session_id: 'lancé', cwd: '/x' }, (output) => (answered = output));
  assert.deepEqual(answered, {});
  assert.equal(pending.list().length, 0);
  handler.handle({ hook_event_name: 'PermissionRequest', session_id: 'lancé', cwd: '/x', tool_name: 'Bash', tool_input: {} }, () => {});
  assert.deepEqual(pending.list().map((i) => i.kind), ['permission']);
  pending.releaseWhere(() => true);
});

test('le desk signale les demandes d’un agent lancé qu’il laisse sans décision', () => {
  const passed = [];
  let viewers = false;
  const pending = createPending();
  const handler = createHookHandler({ registry: createRegistry(), pending, hasViewers: () => viewers, isLaunched: (id) => id === 'lancé', onPassed: (...a) => passed.push(a) });
  const event = { hook_event_name: 'PermissionRequest', session_id: 'lancé', cwd: '/x', tool_name: 'Bash', tool_input: { command: 'a' } };
  handler.handle(event, () => {});
  handler.handle({ ...event, session_id: 'ailleurs' }, () => {});
  assert.deepEqual(passed, [['lancé', 'Bash', { command: 'a' }, { immediate: true }]]);
  viewers = true;
  handler.handle(event, () => {});
  handler.decide(pending.list()[0].id, { type: 'allow' });
  assert.equal(passed.length, 1);
  handler.handle(event, () => {});
  pending.releaseWhere(() => true);
  assert.deepEqual(passed[1], ['lancé', 'Bash', { command: 'a' }, { immediate: false }]);
});
