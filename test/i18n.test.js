import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import fr from '../public/i18n/fr.js';
import en from '../public/i18n/en.js';
import { t, setLang, getLang, localized, bind, relabel } from '../public/i18n/index.js';
import { ARENAS } from '../public/arenas.js';
import { STATUSES } from '../public/sprite.js';
import { lootLabel } from '../public/loot.js';
import { classOf, classIdOf, questTitle } from '../public/saga.js';
import { stageName, storedStageName } from '../public/levels.js';
import { bubbleText } from '../public/grid.js';
import { newDuel, playTurn, bonusText } from '../public/duel.js';
import { weekLines } from '../public/report.js';

test('les deux langues ont les mêmes clés, de même nature', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
  for (const key of Object.keys(fr)) assert.equal(typeof en[key], typeof fr[key], key);
});

test('le français est la langue par défaut et le repli', () => {
  assert.equal(getLang(), 'fr');
  setLang('de');
  assert.equal(getLang(), 'fr');
  setLang('en');
  fr['test.only'] = 'seulement';
  assert.equal(t('test.only'), 'seulement');
  assert.equal(t('test.absent'), 'test.absent');
  delete fr['test.only'];
  setLang('fr');
});

test('un libellé lié et un accesseur suivent la langue', () => {
  fr['test.word'] = 'Arrêter';
  en['test.word'] = 'Stop';
  const node = bind({}, () => t('test.word'));
  const item = localized({}, { name: 'test.word' });
  assert.deepEqual([node.textContent, item.name], ['Arrêter', 'Arrêter']);
  setLang('en');
  relabel();
  assert.deepEqual([node.textContent, item.name], ['Stop', 'Stop']);
  setLang('fr');
  delete fr['test.word'];
  delete en['test.word'];
});

// Les fichiers déjà traduits : chaque tâche ajoute les siens.
const CONVERTED = ['arenas.js', 'sprite.js', 'saga.js', 'regions.js', 'shop.js', 'feats.js', 'gear.js', 'loot.js', 'levels.js', 'boss.js', 'app.js', 'grid.js', 'team.js', 'tavern.js', 'alerts.js', 'new-agent.js', 'phone.js', 'sound-pane.js', 'companions.js', 'duel.js', 'world.js', 'pantheon.js', 'shop-view.js', 'chronicle.js', 'report.js'];
// Les commentaires sont reconnus pour être écartés : seuls les textes du code sont examinés.
const TOKENS = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;

test('aucun texte français ne reste dans les fichiers traduits', async () => {
  for (const file of CONVERTED) {
    const source = await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8');
    const left = (source.match(TOKENS) ?? []).filter((s) => !s.startsWith('/') && /[À-ÖØ-öø-ÿŒœ’«»]/.test(s));
    assert.deepEqual(left, [], file);
  }
});

test('chaque texte marqué dans la page existe dans le catalogue', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-i18n(?:-title|-aria-label)?="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(keys.length >= 15);
  for (const key of keys) assert.ok(Object.hasOwn(fr, key), key);
});

test('les catalogues du jeu suivent la langue', () => {
  setLang('en');
  assert.equal(ARENAS[0].name, 'Training yard');
  assert.equal(STATUSES.working.label, 'Working');
  assert.equal(lootLabel('sword', 'common'), 'Common sword');
  assert.equal(classOf({ forge: 3 }), 'Smith');
  assert.deepEqual([questTitle('Nouvelle quête'), questTitle('Panier')], ['New quest', 'Panier']);
  setLang('fr');
  assert.equal(ARENAS[0].name, 'Cour d’entraînement');
  assert.equal(lootLabel('sword', 'common'), 'Épée commune');
  assert.equal(classIdOf({ forge: 3 }), 'smith');
});

test('un grade par défaut reste enregistré en français, un nom choisi reste tel quel', () => {
  setLang('en');
  assert.equal(stageName('Apprenti', 'apprentice'), 'Apprentice');
  assert.equal(storedStageName('Apprentice', 'apprentice'), 'Apprenti');
  assert.equal(stageName('Padawan', 'apprentice'), 'Padawan');
  assert.equal(storedStageName('Padawan', 'apprentice'), 'Padawan');
  setLang('fr');
});

test('les bulles parlent anglais', () => {
  setLang('en');
  assert.equal(bubbleText({ requests: [], status: 'waiting' }), 'Waiting for you.');
  assert.equal(bubbleText({ requests: [{ kind: 'permission', toolName: 'Bash', toolInput: { command: 'npm test' } }] }), 'Allow npm test?');
  setLang('fr');
});

test('le duel et le bilan de la semaine parlent anglais', () => {
  setLang('en');
  assert.equal(newDuel(1, () => 0).log, 'The golem steps forward.');
  assert.equal(playTurn(newDuel(1, () => 0), 'strike', () => 0).log, 'You strike: 6. You lose 3.');
  assert.equal(bonusText({ attack: 3, guard: 1, heal: 0 }), '+3 damage · −1 taken');
  assert.deepEqual(weekLines({ done: 1, levels: 2, tokens: 1500, bosses: { goblin: 2 } }),
    ['1 completed quest', '2 levels gained', '1.5 k tokens', 'Defeated: 2 goblins']);
  setLang('fr');
});

test('en anglais zéro se met au pluriel, en français non', () => {
  setLang('en');
  assert.deepEqual([t('count.coins', 0), t('count.coins', 1), t('week.done', 0), t('chronicle.score', 0, 1)],
    ['0 coins', '1 coin', '0 completed quests', '0 quests completed, 1 abandoned']);
  setLang('fr');
  assert.equal(t('count.coins', 0), '0 pièce');
});
