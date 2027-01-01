import test from 'node:test';
import assert from 'node:assert/strict';
import { cells, pageCount, gridPages, needsYou, waitingPages, companions, bubbleText, companionCards } from '../public/grid.js';

const agent = (id, slot, status = 'idle', requests = []) => ({ id, slot, status, requests });

test('chaque agent est à sa place dans une grille de 16', () => {
  const grid = cells([agent('a', 0), agent('b', 5), agent('c', 17)], 0);
  assert.equal(grid.length, 16);
  assert.deepEqual([grid[0].id, grid[5].id, grid[1]], ['a', 'b', null]);
  assert.equal(cells([agent('c', 17)], 1)[1].id, 'c');
  assert.equal(pageCount([agent('c', 17)]), 2);
  assert.equal(pageCount([]), 1);
});

test('un agent sans place encore attribuée remplit la première case libre', () => {
  const grid = cells([agent('new'), agent('a', 0)], 0);
  assert.deepEqual([grid[0].id, grid[1].id], ['a', 'new']);
  assert.equal(pageCount([agent('new')]), 1);
});

test('« besoin de toi » et pages à signaler', () => {
  assert.ok(needsYou(agent('a', 0, 'working')));
  assert.ok(needsYou(agent('a', 0, 'waiting')));
  assert.ok(needsYou(agent('a', 0, 'permission', [{ id: 1 }])));
  assert.ok(!needsYou(agent('a', 0, 'idle')));
  assert.deepEqual([...waitingPages([agent('a', 0, 'working'), agent('b', 20, 'question', [{ id: 1 }])])], [1]);
});

test('les compagnons : cinq au plus, ceux qui attendent d’abord, sans les sessions terminées', () => {
  const list = [
    agent('repos', 0, 'idle'), agent('fini', 1, 'ended'), agent('travail', 2, 'working'),
    agent('demande', 3, 'permission', [{ id: 1, kind: 'permission' }]), agent('b', 4, 'idle'), agent('c', 5, 'idle'), agent('d', 6, 'idle'),
  ];
  const { shown, more } = companions(list);
  // Les places à l'écran suivent l'ordre de la grille, pas l'urgence : personne ne saute de place.
  assert.deepEqual(shown.map((a) => a.id), ['repos', 'travail', 'demande', 'b', 'c']);
  assert.equal(more, 1);
});

test('la bulle n’apparaît que si l’agent a quelque chose à te dire', () => {
  assert.equal(bubbleText(agent('a', 0, 'working')), '');
  assert.equal(bubbleText(agent('a', 0, 'idle')), '');
  assert.equal(bubbleText(agent('a', 0, 'permission', [{ kind: 'permission', toolName: 'Bash', toolInput: { command: 'npm test' } }])), 'Autoriser npm test ?');
  assert.equal(bubbleText(agent('a', 0, 'permission', [{ kind: 'permission', toolName: 'WebSearch', toolInput: {} }])), 'Autoriser WebSearch ?');
  assert.equal(bubbleText(agent('a', 0, 'question', [{ kind: 'question', toolInput: { questions: [{ question: 'Quelle base ?' }] } }])), 'Quelle base ?');
  assert.equal(bubbleText(agent('a', 0, 'reply', [{ kind: 'reply' }])), 'J’ai fini, à toi.');
  assert.equal(bubbleText(agent('a', 0, 'waiting')), 'Je t’attends.');
  assert.equal(bubbleText({ ...agent('a', 0, 'idle'), unseen: true }), 'Terminé !');
});

test('chaque compagnon a sa carte, avec une clé qui retient sa place d’une session à l’autre', () => {
  const list = [
    { ...agent('x1', 0, 'working'), name: 'site', cwd: '/p/site', tool: 'codex', pet: { stage: 'devops' }, mood: 'edit' },
    { ...agent('x2', 1, 'idle'), name: 'site bis', cwd: '/p/site' },
  ];
  const { cards } = companionCards(list);
  // La clé vient du dossier et non de la session, qui change à chaque lancement.
  assert.deepEqual(cards.map((c) => c.key), ['/p/site#0', '/p/site#1']);
  assert.deepEqual(cards[0], { key: '/p/site#0', id: 'x1', name: 'site', status: 'working', mood: 'edit', stage: 'devops', tool: 'codex', said: '', more: 0, robots: [], extra: 0, party: null });
  assert.equal(cards[1].stage, 'curious');
  const many = Array.from({ length: 7 }, (_, i) => ({ ...agent(`a${i}`, i, 'idle'), name: `n${i}`, cwd: `/p/${i}` }));
  // Les agents sans fenêtre sont annoncés une seule fois.
  assert.deepEqual(companionCards(many).cards.map((c) => c.more), [2, 0, 0, 0, 0]);
});

test('un compagnon masqué laisse sa place au suivant et reste dans la liste du menu', () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ ...agent(`a${i}`, i, 'idle'), name: `n${i}`, cwd: `/p/${i}`, tool: i ? undefined : 'cursor' }));
  const { cards, all } = companionCards(many, new Set(['/p/0#0']));
  assert.deepEqual(cards.map((c) => c.id), ['a1', 'a2', 'a3', 'a4', 'a5']);
  assert.equal(cards[0].more, 0);
  assert.equal(all.length, 6);
  assert.deepEqual(all[0], { key: '/p/0#0', name: 'n0', tool: 'cursor' });
  // Masquer le premier d'un dossier ne donne pas sa clé au second.
  const twins = [{ ...agent('x', 0, 'idle'), name: 'x', cwd: '/p' }, { ...agent('y', 1, 'idle'), name: 'y', cwd: '/p' }];
  assert.deepEqual(companionCards(twins, new Set(['/p#0'])).cards.map((c) => c.key), ['/p#1']);
});

test('les sous-agents au travail suivent leur compagnon : trois robots, puis un compte', () => {
  const helpers = [0, 8, 44, 1].map((actions, i) => ({ id: `h${i}`, type: 'Explore', actions }));
  const { cards } = companionCards([{ ...agent('a', 0, 'working'), name: 'n', cwd: '/p', helpers, departed: [{ id: 'fini', actions: 3 }] }]);
  // Le dessin du robot suit le nombre d'actions ; les partis ne restent pas sur le bureau.
  assert.deepEqual(cards[0].robots, ['curious', 'developer', 'master']);
  assert.equal(cards[0].extra, 1);
});

test('la fête parle à la place du « Terminé », jamais à la place d’une demande', () => {
  const parties = new Map([['a', { level: 12, stage: 'developer', from: null, at: 0 }], ['b', { level: 10, stage: 'developer', from: 'apprentice', at: 0 }]]);
  const list = [{ ...agent('a', 0, 'idle'), name: 'a', cwd: '/a', unseen: true }, { ...agent('b', 1, 'working'), name: 'b', cwd: '/b' }];
  const { cards } = companionCards(list, new Set(), parties, () => 'Développeur');
  assert.deepEqual(cards.map((c) => c.said), ['Niveau 12 !', 'Évolution : Développeur !']);
  assert.equal(cards[1].party.from, 'apprentice');
  const asking = [{ ...agent('a', 0, 'permission', [{ kind: 'permission', toolName: 'Bash', toolInput: {} }]), name: 'a', cwd: '/a' }];
  assert.equal(companionCards(asking, new Set(), parties).cards[0].said, 'Autoriser Bash ?');
});

test('une grille de plus s’ouvre quand toutes les cases sont prises', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => agent(`a${i}`, i));
  assert.deepEqual([0, 15, 16, 17, 32].map((n) => gridPages(many(n))), [1, 1, 2, 2, 3]);
  assert.equal(gridPages([agent('loin', 20)]), 2);
});
