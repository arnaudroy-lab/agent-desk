import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boardFrame, createBoardLink, createBoardActions, isBoardPath, permissionView } from '../src/board.js';

const agent = (extra) => ({ id: 's1', name: 'Créer un centre de contrôle « agents » Claude', status: 'working', cwd: '/x/y', reply: { text: 'secret' }, pet: { level: 9, stage: 'apprentice' }, ...extra });

const fields = (frame) => frame.trimEnd().split('\n').at(-1).split('\t').slice(1);

test('la carte ne reçoit que l’état, le niveau, le grade et le nom, sans accents', () => {
  const frame = boardFrame({ agents: [agent(), agent({ status: 'idle', name: 'blog:\tdeux', pet: undefined })] });
  assert.ok(frame.startsWith('AD1\t') && frame.endsWith('\n'));
  assert.deepEqual(fields(frame), ['working:9:apprentice:s1:Creer un centre de contr', 'idle:1:curious:s1:blog: deux']);
  assert.ok(!frame.includes('secret'));
});

test('pas plus de seize agents, et une liste vide reste une trame', () => {
  assert.equal(fields(boardFrame({ agents: Array.from({ length: 20 }, () => agent()) })).length, 16);
  assert.equal(boardFrame({ agents: [] }), 'AD1\n');
});

test('seul un port USB série du Mac est accepté', () => {
  assert.equal(isBoardPath('/dev/cu.usbmodem201101'), true);
  for (const path of ['/dev/disk0', '/dev/cu.usbmodem1/../disk0', '/etc/hosts', '', 42, undefined]) assert.equal(isBoardPath(path), false, String(path));
});

test('la trame est écrite au changement, puis rappelée de temps en temps', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-board-')), 'port');
  writeFileSync(path, '');
  let time = 0;
  let agents = [agent()];
  const link = createBoardLink({ path, snapshot: () => ({ agents }), configure: async () => {}, now: () => time });
  const lines = () => readFileSync(path, 'utf8').split('\n').filter(Boolean);
  await link.tick();
  await link.tick();
  assert.equal(lines().length, 1);
  time = 3000;
  await link.tick();
  assert.equal(lines().length, 2);
  agents = [];
  await link.tick();
  assert.equal(lines().at(-1), 'AD1');
  await link.close();
});

test('une carte débranchée ne fait rien tomber', async () => {
  const link = createBoardLink({ path: '/nulle/part', snapshot: () => ({ agents: [] }), configure: async () => {} });
  await link.tick();
  await link.close();
});

const bash = (command, extra = {}) => ({ id: 7, kind: 'permission', toolName: 'Bash', toolInput: { command, description: 'x', ...extra } });
const waiting = (request, extra) => ({ agents: [agent({ id: 'abcdef123456', status: request.kind, requests: [request], ...extra })] });

test('une commande courte part en entier vers la carte', () => {
  const [line] = boardFrame(waiting(bash('rm -rf dist\nnpm run build')), 'r1').split('\n');
  assert.deepEqual(line.split('\t'), ['RQ', 'r1-7', 'abcdef12', 'permission', '1', 'Bash', 'rm -rf dist\x1fnpm run build']);
});

test('ce qui ne peut pas être montré fidèlement ne s’autorise pas depuis la carte', () => {
  for (const request of [
    bash('x'.repeat(201)), bash('a\n'.repeat(7)), bash('echo é'), bash('ls \u202e'), bash('ls\r rm'),
    bash('ls', { dangerouslyDisableSandbox: true, padding: 'x'.repeat(200) }),
    { id: 7, kind: 'permission', toolName: 'Write', toolInput: { file_path: '/a', content: 'y'.repeat(300) } },
  ]) {
    assert.equal(permissionView(request).readable, false, JSON.stringify(request.toolInput).slice(0, 60));
    assert.equal(permissionView(request).text, '');
  }
  // Un réglage de plus que l'affichage ne dirait pas : on montre alors toute l'entrée.
  assert.match(permissionView(bash('ls', { run_in_background: true })).text, /run_in_background/);
});

const desk = (request, extra) => {
  const calls = [];
  let time = 0;
  const actions = createBoardActions({
    run: 'r1', now: () => time, snapshot: () => waiting(request, extra),
    handler: { decide: (id, decision) => calls.push(['decide', id, decision.type]), stop: (id) => calls.push(['stop', id]) },
  });
  return { calls, actions, wait: () => (time += 2000) };
};

test('la carte répond à la demande qu’on lui a montrée, et à elle seule', () => {
  const { calls, actions, wait } = desk(bash('ls'));
  actions.command('OK\tr1-7');
  assert.deepEqual(calls, [], 'jamais montrée');
  actions.sent();
  actions.command('OK\tr1-7');
  assert.deepEqual(calls, [], 'montrée trop tôt');
  wait();
  for (const line of ['OK\tr1-8', 'OK\tautre-7', 'OK\t7', 'OUI\tr1-7', 'END\tr1-7']) actions.command(line);
  assert.deepEqual(calls, []);
  actions.command('OK\tr1-7');
  actions.command('NO\tr1-7');
  assert.deepEqual(calls, [['decide', 7, 'allow'], ['decide', 7, 'deny']]);
});

test('une demande illisible sur la carte peut être refusée, jamais autorisée', () => {
  const { calls, actions, wait } = desk(bash('x'.repeat(300)));
  actions.sent();
  wait();
  actions.command('OK\tr1-7');
  actions.command('NO\tr1-7');
  assert.deepEqual(calls, [['decide', 7, 'deny']]);
});

test('« Arrêter maintenant » libère un tour retenu ; l’appui long arrête un agent au travail', () => {
  const held = desk({ id: 3, kind: 'reply' });
  held.actions.sent();
  held.wait();
  held.actions.command('END\tr1-3');
  assert.deepEqual(held.calls, [['decide', 3, 'pass']]);
  const busy = desk(bash('ls'), { status: 'working', requests: [] });
  busy.actions.command('STOP\tabcdef12');
  busy.actions.command('STOP\tinconnu');
  assert.deepEqual(busy.calls, [['stop', 'abcdef123456']]);
  const idle = desk(bash('ls'), { status: 'idle', requests: [] });
  idle.actions.command('STOP\tabcdef12');
  assert.deepEqual(idle.calls, []);
});

test('les lignes reçues de la carte sont recollées avant d’être lues', async () => {
  const chunks = ['OK\tr1', '-7\nNO\tr1-7\n'];
  const port = {
    write: async (buffer, offset) => ({ bytesWritten: buffer.length - offset }),
    read: async (buffer) => {
      const chunk = chunks.shift();
      if (!chunk) throw Object.assign(new Error(), { code: 'EAGAIN' });
      return { bytesRead: buffer.write(chunk) };
    },
    close: async () => {},
  };
  const received = [];
  const link = createBoardLink({ path: 'x', snapshot: () => ({ agents: [] }), configure: async () => {}, openPort: async () => port, onCommand: (line) => received.push(line) });
  await link.tick();
  await link.tick();
  assert.deepEqual(received, ['OK\tr1-7', 'NO\tr1-7']);
});

const ask = (questions) => ({ id: 9, kind: 'question', toolName: 'AskUserQuestion', toolInput: { questions } });
const two = [
  { question: 'Qu’ajouter à l’écran ?', multiSelect: true, options: [{ label: 'Des tests', description: 'Vérifier' }, { label: 'La doc' }] },
  { question: 'Quand ?', multiSelect: false, options: [{ label: 'Tout de suite' }, { label: 'Plus tard' }] },
];

test('les questions à choix partent vers la carte, sans accents mais sans rien perdre d’autre', () => {
  const lines = boardFrame(waiting(ask(two)), 'r1').trimEnd().split('\n').map((l) => l.split('\t'));
  assert.equal(lines[0][4], '1');
  assert.deepEqual(lines.slice(1, -1), [
    ['Q', '1', "Qu'ajouter a l'ecran ?"], ['O', 'Des tests', 'Verifier'], ['O', 'La doc', ''],
    ['Q', '0', 'Quand ?'], ['O', 'Tout de suite', ''], ['O', 'Plus tard', ''],
  ]);
});

test('la carte répond avec les rangs choisis ; le desk renvoie les libellés d’origine', () => {
  const calls = [];
  let time = 0;
  const actions = createBoardActions({ run: 'r1', now: () => time, snapshot: () => waiting(ask(two)), handler: { decide: (id, d) => calls.push(d), stop() {} } });
  actions.sent();
  time = 2000;
  for (const bad of ['ANS\tr1-9', 'ANS\tr1-9\t0', 'ANS\tr1-9\t0\t0,1', 'ANS\tr1-9\t0\t5', 'ANS\tr1-9\t\t1', 'OK\tr1-9']) actions.command(bad);
  assert.deepEqual(calls, []);
  actions.command('ANS\tr1-9\t0,1\t1');
  assert.deepEqual(calls, [{ type: 'answer', answers: { 'Qu’ajouter à l’écran ?': 'Des tests, La doc', 'Quand ?': 'Plus tard' } }]);
});

test('un choix illisible sur l’écran rond se fait sur le Mac', () => {
  for (const questions of [
    [{ question: 'Ok ?', options: [{ label: 'はい' }] }], [{ question: 'x'.repeat(170), options: [{ label: 'a' }] }],
    [{ question: 'Ok ?', options: [{ label: 'y'.repeat(50) }] }],
  ]) {
    const [first, second] = boardFrame(waiting(ask(questions)), 'r1').split('\n');
    assert.equal(first.split('\t')[4], '0');
    assert.ok(second.startsWith('AD1'));
  }
});

test('l’outil et l’équipe arrivent sur des lignes à part, que l’ancien programme ignore', () => {
  const helper = (actions, extra = {}) => ({ id: 'h', type: 'Explore : é', actions, ...extra });
  const base = { id: 'abcdef123456', name: 'api', status: 'working', requests: [] };
  const lines = boardFrame({ agents: [{ ...base, tool: 'cursor', helpers: [helper(50)], departed: [helper(1, { endedAt: 1 }), helper(1, { endedAt: 2 }), helper(1, { endedAt: 3 }), helper(1, { endedAt: 4 })] }] }).trimEnd().split('\n');
  assert.equal(lines[0], 'TL\tabcdef12:cursor');
  assert.equal(lines[1], 'SA\tabcdef12\t5\tmaster:0:Explore e\tapprentice:1:Explore e\tapprentice:1:Explore e\tapprentice:1:Explore e');
  assert.ok(lines[2].startsWith('AD1\t'));
  assert.equal(boardFrame({ agents: [base] }).split('\n').length, 2);
});
