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
  const select = find((n) => n.tag === 'select');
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
