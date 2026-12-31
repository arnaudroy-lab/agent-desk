import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevelWatch, partyStage, PARTY_MS } from '../public/celebrate.js';

const agent = (level, tokens, stage = 'curious', id = 'a') => ({ id, pet: { level, tokens, stage } });

test('une montée de niveau se fête quelques secondes, jamais au premier affichage', () => {
  let time = 1000;
  const watch = createLevelWatch({ now: () => time });
  assert.equal(watch([agent(8, 500)]).size, 0);
  assert.equal(watch([agent(8, 600)]).size, 0);
  assert.deepEqual(watch([agent(9, 900)]).get('a'), { level: 9, stage: 'curious', from: null, at: 1000 });
  time += PARTY_MS - 1;
  assert.ok(watch([agent(9, 900)]).has('a'));
  time += 2;
  assert.equal(watch([agent(9, 900)]).size, 0);
});

test('un changement de grade garde l’ancien dessin pour l’évolution', () => {
  const watch = createLevelWatch({ now: () => 0 });
  watch([agent(9, 900, 'apprentice')]);
  assert.equal(watch([agent(10, 1000, 'developer')]).get('a').from, 'apprentice');
});

test('ni un barème modifié ni un niveau pas encore connu ne font la fête', () => {
  const watch = createLevelWatch({ now: () => 0 });
  // Sans compteur, l'agent n'a pas encore de point de départ.
  assert.equal(watch([{ id: 'a' }]).size, 0);
  assert.equal(watch([agent(5, 700)]).size, 0);
  // Mêmes tokens, niveau plus haut : ce sont les réglages qui ont changé.
  assert.equal(watch([agent(12, 700)]).size, 0);
});

test('pendant l’évolution, le héros clignote entre les deux grades puis garde le nouveau', () => {
  const party = { from: 'apprentice', stage: 'developer', at: 0 };
  assert.equal(partyStage(party, 'developer', 0), 'apprentice');
  assert.equal(partyStage(party, 'developer', 350), 'developer');
  assert.equal(partyStage(party, 'developer', 700), 'apprentice');
  assert.equal(partyStage(party, 'developer', 3000), 'developer');
  assert.equal(partyStage(undefined, 'devops', 0), 'devops');
});
