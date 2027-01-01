import test from 'node:test';
import assert from 'node:assert/strict';
import { createPanel, isPanelPath } from '../src/panel.js';

const agent = (extra = {}) => ({
  id: 'abcdef123456', name: 'Créer « le » desk', cwd: '/Users/x/projet', status: 'working', mood: 'edit', pid: 42, slot: 1,
  unseen: false, finishedAt: null, activity: 'Modifie app.js', background: [], helpers: [], subagents: 0, requests: [], queued: null,
  pet: { level: 9, stage: 'apprentice', into: 30, needed: 100 }, context: 0.42, contextTokens: 84000, contextSize: 200000,
  detail: { input: 1000, output: 2000, cacheRead: 3, cacheWrite: 4 }, reply: { text: 'Voilà\nc’est fini', at: 0 }, ...extra,
});
const bash = (command, extra = {}) => ({ id: 7, kind: 'permission', toolName: 'Bash', toolInput: { command, description: 'x', ...extra } });
const question = (options = ['Oui', 'Non'], multiSelect = false) => ({
  id: 8, kind: 'question', toolName: 'AskUserQuestion',
  toolInput: { questions: [{ question: 'Créer la branche ?', multiSelect, options: options.map((label) => ({ label, description: 'détail' })) }] },
});

const desk = (...agents) => {
  const calls = [];
  let time = 100000;
  const panel = createPanel({
    run: 'r1', now: () => time, snapshot: () => ({ agents }), holdSeconds: () => 30,
    handler: { decide: (id, decision) => calls.push(['decide', id, decision]), stop: (id) => calls.push(['stop', id]) },
    controls: { setHold: (s) => calls.push(['hold', s]), forceStop: (id) => calls.push(['kill', id]), markSeen: (id) => calls.push(['seen', id]) },
  });
  const lines = () => panel.frame().trimEnd().split('\n').map((line) => line.split('\t'));
  return { panel, calls, lines, wait: () => (time += 2000), send: (...fields) => panel.command(fields.join('\t')) };
};
const of = (lines, tag) => lines.filter((line) => line[0] === tag);

test('la grille part sans fiche : ni chemin, ni réponse, ni commande', () => {
  const { panel, lines } = desk(agent({ requests: [bash('rm secret')], status: 'permission' }));
  const all = lines();
  assert.deepEqual(all[0], ['AD2', '30', '1', '0', '0']);
  assert.deepEqual(all.at(-1), ['FIN']);
  assert.deepEqual(of(all, 'A')[0].slice(1, 6), ['abcdef12', 'permission', '9', 'apprentice', 'edit']);
  assert.equal(of(all, 'A')[0][10], 'Créer « le » desk');
  assert.doesNotMatch(panel.frame(), /secret|projet|Voilà|^D\t/m);
});

test('la fiche ne part que pour l’agent ouvert, avec ses sections', () => {
  const { panel, lines, send, calls } = desk(agent({ unseen: true, helpers: [{ type: 'Explore', activity: 'Lit', startedAt: 0 }] }), agent({ id: 'zz', reply: { text: 'autre', at: 0 } }));
  send('SHOW', 'abcdef12');
  const all = lines();
  assert.equal(of(all, 'D').length, 1);
  assert.deepEqual(of(all, 'S').map((l) => l[1].split(' · ')[0]), ['ÉTAT', 'ÉQUIPE', 'DERNIÈRE RÉPONSE', 'CONTEXTE']);
  assert.match(panel.frame(), /Voilà\x1fc’est fini/);
  assert.deepEqual(of(all, 'K'), [['K', 'ENTRÉE', '1,0 k', 'SORTIE', '2,0 k'], ['K', 'CACHE LU', '3', 'CACHE ÉCRIT', '4']]);
  assert.doesNotMatch(panel.frame(), /autre/);
  assert.deepEqual(of(all, 'G'), [['G', '42']]);
  assert.deepEqual(calls, [['seen', 'abcdef123456']]);
  send('HIDE');
  assert.equal(of(lines(), 'D').length, 0);
});

test('autoriser : seulement la demande ouverte, affichée en entier et depuis assez longtemps', () => {
  const { panel, calls, send, wait, lines } = desk(agent({ requests: [bash('npm test\nls')], status: 'permission' }));
  send('OK', 'r1-7');
  send('SHOW', 'abcdef12');
  assert.deepEqual(of(lines(), 'R')[0].slice(1), ['r1-7', 'permission', '1', 'Autoriser Bash ?']);
  assert.deepEqual(of(lines(), 'C'), [['C', 'npm test\x1fls']]);
  panel.sent();
  send('OK', 'r1-7');
  assert.deepEqual(calls, []);
  wait();
  send('OK', 'r1-8');
  send('OK', 'r1-7');
  send('NO', 'r1-7');
  send('PASS', 'r1-7');
  assert.deepEqual(calls.map((c) => c[2].type), ['allow', 'deny', 'pass']);
});

test('une commande impossible à montrer fidèlement ne s’autorise pas', () => {
  // Espace insécable, accent décomposé et caractère hors police : illisibles ou trompeurs.
  for (const command of ['x'.repeat(1501), 'echo e\u0301', 'a\u00a0b', 'a\u00adb', 'a\tb', 'ls \u202e', 'echo 中']) {
    const { panel, calls, send, wait, lines } = desk(agent({ requests: [bash(command)], status: 'permission' }));
    send('SHOW', 'abcdef12');
    assert.equal(of(lines(), 'R')[0][3], '0', command.slice(0, 20));
    assert.equal(of(lines(), 'C').length, 0);
    panel.sent();
    wait();
    send('OK', 'r1-7');
    assert.deepEqual(calls, []);
  }
});

test('les questions à choix renvoient les libellés d’origine', () => {
  const { panel, calls, send, wait, lines } = desk(agent({ requests: [question(['Oui, créer', 'Non', 'Plus tard'], true)], status: 'question' }));
  send('SHOW', 'abcdef12');
  assert.deepEqual(of(lines(), 'Q'), [['Q', 'Créer la branche ?', '1']]);
  assert.equal(of(lines(), 'O').length, 3);
  panel.sent();
  wait();
  for (const bad of [[], [''], ['9'], ['0', '1'], ['x']]) send('ANS', 'r1-8', ...bad);
  assert.deepEqual(calls, []);
  send('ANS', 'r1-8', '0,2');
  assert.deepEqual(calls[0][2], { type: 'answer', answers: { 'Créer la branche ?': 'Oui, créer, Plus tard' } });
});

test('un choix unique n’accepte qu’un choix, et un libellé illisible renvoie au Mac', () => {
  const single = desk(agent({ requests: [question()], status: 'question' }));
  single.send('SHOW', 'abcdef12');
  single.panel.sent();
  single.wait();
  single.send('ANS', 'r1-8', '0,1');
  assert.deepEqual(single.calls, []);
  const opaque = desk(agent({ requests: [question(['はい', 'Non'])], status: 'question' }));
  opaque.send('SHOW', 'abcdef12');
  assert.equal(of(opaque.lines(), 'R')[0][3], '0');
  assert.equal(of(opaque.lines(), 'O').length, 0);
});

test('arrêter, arrêt forcé, fin de tour retenue et réglage d’attente', () => {
  const { calls, send, panel, wait } = desk(agent({ requests: [{ id: 3, kind: 'reply', expiresAt: 0 }], status: 'reply' }));
  send('KILL', 'abcdef12');
  assert.deepEqual(calls, [], 'fiche fermée : pas d’arrêt forcé');
  send('SHOW', 'abcdef12');
  panel.frame();
  panel.sent();
  wait();
  send('END', 'r1-3');
  send('STOP', 'abcdef12');
  send('KILL', 'abcdef12');
  send('HOLD', '60');
  send('HOLD', 'beaucoup');
  assert.deepEqual(calls.map((c) => c[0]), ['decide', 'stop', 'kill', 'hold']);
});

test('au repos on n’arrête rien ; seuls les ports série sont acceptés', () => {
  const { calls, send } = desk(agent({ status: 'idle' }));
  send('STOP', 'abcdef12');
  assert.deepEqual(calls, []);
  assert.ok(isPanelPath('/dev/cu.usbserial-110') && isPanelPath('/dev/cu.wchusbserial1420'));
  for (const bad of ['/dev/cu.Bluetooth-Incoming-Port', '/tmp/x', '/dev/cu.usbserial-1/../x', undefined]) assert.equal(isPanelPath(bad), false);
});

test('au-delà de seize agents, les suivants passent sur la page d’après', () => {
  const { lines } = desk(...Array.from({ length: 20 }, (_, i) => agent({ id: `agent-${i}`, slot: i })));
  assert.deepEqual(of(lines(), 'A').map((l) => Number(l[8])), Array.from({ length: 20 }, (_, i) => i));
});

test('une commande accentuée se lit telle quelle et peut donc être autorisée', () => {
  const { panel, calls, send, wait, lines } = desk(agent({ requests: [bash('git commit -m "ajoute l’écran à côté"'.replace('’', "'"))], status: 'permission' }));
  send('SHOW', 'abcdef12');
  assert.deepEqual(of(lines(), 'C'), [['C', 'git commit -m "ajoute l\'écran à côté"']]);
  panel.sent();
  wait();
  send('OK', 'r1-7');
  assert.equal(calls[0][2].type, 'allow');
});

test('la tuile nomme l’outil avant le niveau, Claude compris', () => {
  const { lines } = desk(agent(), agent({ id: 'cx', tool: 'codex' }), agent({ id: 'fin', unseen: true }));
  assert.deepEqual(of(lines(), 'A').map((line) => line[11]), ['Claude · Niv. 9', 'Codex · Niv. 9', 'Claude · fini']);
});

test('avec des sous-agents, le niveau s’abrège pour que la tuile ne coupe rien', () => {
  const { lines } = desk(agent({ subagents: 2 }), agent({ id: 'fin', unseen: true, subagents: 1 }));
  assert.deepEqual(of(lines(), 'A').map((line) => line[11]), ['Claude · N.9 +2', 'Claude · fini +1']);
});

test('sans taille de contexte, la fiche montre les compteurs sans jauge', () => {
  const { lines, send } = desk(agent({ tool: 'cursor', contextSize: 0, contextTokens: 0, context: 0 }));
  send('SHOW', 'abcdef12');
  const all = lines();
  assert.ok(of(all, 'S').some((line) => line[1] === 'TOKENS'));
  assert.equal(of(all, 'G').length, 0);
  assert.deepEqual(of(all, 'K').map((line) => line[1]), ['ENTRÉE', 'CACHE LU']);
});

test('chaque tuile dit son outil, et les sous-agents partent avec leur robot, finis compris', () => {
  const helper = (id, actions, extra = {}) => ({ id, type: id, activity: 'Lit a.js', actions, startedAt: 0, ...extra });
  const { lines, send } = desk(agent({ tool: 'codex', helpers: [helper('Explore', 12)], subagents: 1, departed: [helper('Plan', 0, { endedAt: 9000 })] }));
  assert.equal(of(lines(), 'A')[0][12], 'codex');
  send('SHOW', 'abcdef12');
  const all = lines();
  assert.ok(of(all, 'S').some((line) => line[1] === 'ÉQUIPE · 2'));
  assert.deepEqual(of(all, 'H').map((line) => [line[1], line[4], line[5]]), [['Explore', 'developer', '0'], ['Plan', 'curious', '1']]);
  assert.match(of(all, 'H')[1][2], /durée 9 s/);
});

test('chaque tuile dit sa place à la taverne, en pixels de la carte, et ses robots', () => {
  const { lines } = desk(agent({ helpers: [{ type: 'Explore', actions: 0, startedAt: 0 }] }), agent({ id: 'zz', status: 'idle', slot: 2 }));
  const [busy, idle] = of(lines(), 'A');
  const [x, y, room] = busy[13].split(',').map(Number);
  assert.deepEqual([x, y, room], [240, 432, 77]);
  assert.equal(busy[14], 'curious');
  assert.equal(busy[15], '0');
  assert.ok(Number(idle[13].split(',')[0]) > 240 && idle[14] === '-');
});

test('une tuile dit quel boss affronte le héros et sa vie', () => {
  const fight = { title: 't', startedAt: 0, endedAt: null, actions: 0, failures: 1 };
  const { lines } = desk(agent({ quests: [fight] }), agent({ id: 'zz' }));
  assert.deepEqual(of(lines(), 'A').map((line) => line[16]), ['goblin,100', '-']);
});

test('un agent lancé ici se coupe de force même avant que son processus soit connu', () => {
  const launched = (running) => agent({ pid: null, launched: { running, error: null } });
  for (const [running, flag] of [[true, '1'], [false, '0']]) {
    const { lines, send, calls } = desk(launched(running));
    send('SHOW', 'abcdef12');
    assert.equal(of(lines(), 'D')[0][7], flag);
    send('KILL', 'abcdef12');
    assert.equal(calls.filter((c) => c[0] === 'kill').length, running ? 1 : 0);
  }
});
