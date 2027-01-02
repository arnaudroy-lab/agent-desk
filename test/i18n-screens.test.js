// Les écrans restés ouverts pendant un changement de langue, avec une page réduite à ce qu'ils touchent.
import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { bind, relabel, setLang } from '../public/i18n/index.js';

const fakeNode = (text = '') => {
  const node = {
    children: [], attributes: {}, style: {}, dataset: {}, hidden: false, firstChild: null,
    classList: { add() {}, toggle() {}, remove() {} },
    setAttribute: (name, value) => (node.attributes[name] = value),
    getAttribute: (name) => node.attributes[name],
    appendChild: (child) => (node.children.push(child), child),
    replaceChildren: (...children) => (node.children = children),
    querySelector: () => fakeNode(),
    querySelectorAll: () => [],
    addEventListener() {},
    focus() {},
    getContext: () => ({ drawImage() {} }),
    // Comme dans la page : écrire le texte remplace le nœud de texte.
    set textContent(value) {
      node.firstChild = value ? { textContent: value } : null;
    },
    get textContent() {
      return node.firstChild?.textContent ?? '';
    },
  };
  node.textContent = text;
  return node;
};
const el = (tag, parent, text) => {
  const node = fakeNode(text);
  node.tag = tag;
  parent?.appendChild(node);
  return node;
};
const button = (parent, label, className, onclick) => Object.assign(el('button', parent, label), { onclick });
const all = (node) => [node, ...node.children.flatMap(all)];
const texts = (node) => all(node).map((child) => child.textContent).filter(Boolean);
const tick = () => new Promise((resolve) => setTimeout(resolve));

globalThis.Image = class { addEventListener() {} };
globalThis.addEventListener = () => {};
globalThis.document = { createElement: () => fakeNode() };

test('un élément abandonné est libéré, même si son texte le retient', async () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const ref = (() => {
    const node = { id: 'x' };
    bind(node, () => node.id);
    return new WeakRef(node);
  })();
  await tick();
  gc();
  relabel();
  assert.equal(ref.deref(), undefined);
});

test('le formulaire « Nouvel agent » ouvert suit la langue et garde la saisie', async () => {
  const { createNewAgent } = await import('../public/new-agent.js');
  const box = fakeNode();
  const post = async () => ({ ok: true, ready: true, folders: [{ id: 1, path: '/x/blog' }] });
  setLang('fr');
  const form = createNewAgent({ box, el, button, post, opening() {}, launched() {} });
  await form.open();
  const prompt = all(box).find((node) => node.tag === 'textarea');
  prompt.value = 'Corrige le panier';
  setLang('en');
  relabel();
  assert.deepEqual(texts(box), ['New agent', 'Folder', 'blog — /x/blog', '+ New project', 'Location', '/x', 'Project name', 'First message', 'Launch', 'Cancel']);
  assert.equal(prompt.value, 'Corrige le panier');
  setLang('fr');
});

test('l’infobulle de l’équipement porté suit la langue', async () => {
  const { createGearLayer } = await import('../public/gear.js');
  const parent = fakeNode();
  createGearLayer(parent)({ weapon: 'axe' });
  const canvas = parent.children[0];
  assert.equal(canvas.attributes.title ?? canvas.title, 'Hache de guerre');
  setLang('en');
  relabel();
  assert.equal(canvas.attributes.title ?? canvas.title, 'War axe');
  setLang('fr');
});

test('le panneau du titan suit la langue sans attendre le prochain chargement', async () => {
  const { createWorld } = await import('../public/world.js');
  const box = fakeNode();
  const post = async (path) => (path === '/api/feats' ? { ok: true, raid: { hp: 60, dealt: 60, slain: true } } : { ok: true, lands: [] });
  setLang('fr');
  const world = createWorld({ box, el, button, post, spriteOptions: () => ({}), open() {}, cleared: () => [], fight() {}, visit() {} });
  world.open();
  await tick();
  await tick();
  assert.ok(texts(box).includes('Titan abattu'));
  setLang('en');
  relabel();
  assert.ok(texts(box).includes('Titan slain'));
  assert.ok(all(box).some((node) => node.attributes['aria-label'] === 'This week’s titan is slain'));
  setLang('fr');
});

test('la boutique compte les boss au pluriel', async () => {
  const { t } = await import('../public/i18n/index.js');
  setLang('en');
  assert.deepEqual([t('shop.locked', 1), t('shop.locked', 3)], ['🔒 1 boss', '🔒 3 bosses']);
  setLang('fr');
  assert.equal(t('shop.locked', 3), '🔒 3 boss');
});
