// La langue courante et les textes : une seule par processus, choisie par le réglage du desk.
import fr from './fr.js';
import en from './en.js';

const DICTIONARIES = { fr, en };
const LOCALES = { fr: 'fr-FR', en: 'en-GB' };
let lang = 'fr';

export const setLang = (next) => {
  lang = Object.hasOwn(DICTIONARIES, next) ? next : 'fr';
};
export const getLang = () => lang;

// Une entrée absente se dit en français plutôt que de montrer sa clé.
export function t(key, ...args) {
  const entry = DICTIONARIES[lang][key] ?? fr[key] ?? key;
  return typeof entry === 'function' ? entry(...args) : entry;
}

// Des accesseurs : un catalogue garde les mêmes propriétés et suit pourtant la langue.
export function localized(target, keys) {
  for (const [property, key] of Object.entries(keys)) {
    Object.defineProperty(target, property, { get: () => t(key), enumerable: true, configurable: true });
  }
  return target;
}

// Ce qui est écrit une fois pour toutes (boutons, titres) est retenu pour être réécrit.
// Le texte est rangé sous l'élément lui-même : un écran reconstruit est libéré avec ses textes,
// même quand la fonction qui les compose le retient.
const bound = new Set();
const texts = new WeakMap();
const write = (node, attribute, text) => {
  if (attribute) node.setAttribute(attribute, text());
  else node.textContent = text();
};

// Lier de nouveau le même élément remplace son texte : le dernier état affiché fait foi.
export function bind(node, text, attribute) {
  if (!texts.has(node)) {
    texts.set(node, new Map());
    bound.add(new WeakRef(node));
  }
  texts.get(node).set(attribute, text);
  write(node, attribute, text);
  return node;
}

export function relabel() {
  for (const ref of bound) {
    const node = ref.deref();
    if (!node) bound.delete(ref);
    else for (const [attribute, text] of texts.get(node)) write(node, attribute, text);
  }
}

export const formatNumber = (n, options) => n.toLocaleString(LOCALES[lang], options);
export const formatDate = (time, options) => new Date(time).toLocaleDateString(LOCALES[lang], options);
export const formatTime = (time) => new Date(time).toLocaleTimeString(LOCALES[lang], { hour: '2-digit', minute: '2-digit' });
