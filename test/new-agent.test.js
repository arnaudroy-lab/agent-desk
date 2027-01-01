import test from 'node:test';
import assert from 'node:assert/strict';
import { newAgentSlot, resumeCommand, createNewAgent } from '../public/new-agent.js';

test('le bouton « Nouvel agent » prend la première case vide', () => {
  assert.equal(newAgentSlot([{}, null, null]), 1);
  assert.equal(newAgentSlot(Array(16).fill({})), -1);
});

test('la commande de reprise se place dans le dossier, apostrophes comprises', () => {
  assert.equal(resumeCommand('/x/mon blog', 'abc'), "cd '/x/mon blog' && claude --resume abc");
  assert.equal(resumeCommand("/x/l'été", 'abc'), "cd '/x/l'\\''été' && claude --resume abc");
});

// Juste assez de page pour le formulaire.
function page() {
  const nodes = [];
  const el = (tag, parent, text = '', className = '') => {
    const node = { tag, textContent: text, className, children: [], value: '', setAttribute() {}, focus() {}, replaceChildren() { this.children = []; } };
    nodes.push(node);
    parent?.children.push(node);
    return node;
  };
  const button = (parent, label, className, action) => Object.assign(el('button', parent, label, className), { onclick: action });
  const find = (test) => nodes.findLast(test);
  return { el, button, find, box: el('aside') };
}

test('une approbation ne vaut que pour le dossier dont le chemin a été montré', async () => {
  const { el, button, find, box } = page();
  const sent = [];
  let reply;
  const post = (path, body) => {
    if (path === '/api/folders') return Promise.resolve({ ok: true, ready: true, folders: [{ id: 1, path: '/x/a' }, { id: 2, path: '/x/b' }] });
    sent.push(body);
    return new Promise((resolve) => (reply = resolve));
  };
  const form = createNewAgent({ box, el, button, post, opening() {}, launched() {} });
  await form.open();
  const select = find((n) => n.tag === 'select' && n.className === 'folder');
  const launch = find((n) => n.textContent === 'Lancer');
  find((n) => n.tag === 'textarea').value = 'bonjour';
  select.value = '1';
  const first = launch.onclick();
  assert.equal(select.disabled, true);
  // Même si la liste changeait quand même pendant l'attente, B ne serait pas approuvé.
  select.value = '2';
  reply({ ok: false, needsApproval: true, path: '/x/a' });
  await first;
  assert.equal(select.disabled, false);
  launch.onclick();
  assert.deepEqual(sent[1], { folderId: 2, prompt: 'bonjour' });
});

test('« Nouveau projet » envoie un emplacement choisi et un nom, jamais un chemin', async () => {
  const { el, button, find, box } = page();
  const sent = [];
  const folders = [{ id: 1, path: '/x/code/a' }, { id: 2, path: '/x/code/b' }, { id: 3, path: '/x/autres/c' }];
  const post = async (path, body) => {
    if (path === '/api/folders') return { ok: true, ready: true, folders };
    sent.push(body);
    return { ok: false, error: 'ce dossier existe déjà' };
  };
  const form = createNewAgent({ box, el, button, post, opening() {}, launched() {} });
  await form.open();
  const folder = find((n) => n.tag === 'select' && n.className === 'folder');
  assert.equal(folder.children.at(-1).textContent, '+ Nouveau projet');
  const fields = find((n) => n.className === 'new-project');
  assert.equal(fields.hidden, true);
  folder.value = 'new';
  folder.onchange();
  assert.equal(fields.hidden, false);
  const parent = find((n) => n.tag === 'select' && n.className === 'parent');
  // Un emplacement par dossier parent, désigné par un projet qui s'y trouve.
  assert.deepEqual(parent.children.map((o) => [o.value, o.textContent]), [['1', '/x/code'], ['3', '/x/autres']]);
  const launch = find((n) => n.textContent === 'Lancer');
  find((n) => n.tag === 'textarea').value = 'bonjour';
  await launch.onclick();
  assert.equal(sent.length, 0);
  parent.value = '3';
  find((n) => n.tag === 'input').value = 'neuf';
  await launch.onclick();
  assert.deepEqual(sent, [{ newProject: { parentOf: 3, name: 'neuf' }, prompt: 'bonjour' }]);
});
