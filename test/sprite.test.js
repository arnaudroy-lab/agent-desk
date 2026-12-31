import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signFor, badgeColor, imagePath, drawSprite, framePaths, STATUSES, MOODS, STAGES, STAGE_LABELS, STARS, SIGNS, signFrame, toolPaths } from '../public/sprite.js';

test('chaque état a un libellé et une couleur', () => {
  assert.deepEqual(Object.keys(STATUSES).sort(), ['ended', 'idle', 'permission', 'question', 'reply', 'stopping', 'waiting', 'working']);
  for (const { label, color } of Object.values(STATUSES)) assert.ok(label && color);
});

test('huit grades, chacun avec son nom, ses étoiles et son image PNG', () => {
  assert.equal(STAGES.length, 8);
  assert.deepEqual(STAGES.map((stage) => STARS[stage]), [1, 2, 3, 4, 5, 5, 5, 5]);
  for (const stage of STAGES) {
    assert.ok(STAGE_LABELS[stage]);
    const file = readFileSync(new URL(`../public${imagePath(stage)}`, import.meta.url));
    assert.equal(file.subarray(1, 4).toString(), 'PNG', stage);
  }
});

test('le signe clignote quand on attend une réponse, sinon il dit l’activité', () => {
  assert.equal(signFor('reply', null, 0), 'done');
  assert.equal(signFor('permission', null, 0), 'permission');
  assert.equal(signFor('permission', null, 1), null);
  assert.equal(signFor('question', null, 0), 'question');
  assert.equal(signFor('working', 'edit', 1), 'edit');
  assert.equal(signFor('idle', 'done', 0), 'done');
  assert.equal(signFor('idle', null, 0), 'idle');
  assert.equal(signFor('ended', 'edit', 0), null);
  for (const mood of Object.keys(MOODS)) assert.ok(SIGNS[mood], mood);
});

test('la pastille dépend du dossier, toujours la même', () => {
  assert.equal(badgeColor('/x/blog'), badgeColor('/x/blog'));
  assert.ok(new Set(['/a', '/b', '/c', '/d', '/e', '/f'].map(badgeColor)).size > 2);
});

const size = (path) => {
  const file = readFileSync(new URL(`../public${path}`, import.meta.url));
  return [file.readUInt32BE(16), file.readUInt32BE(20)];
};

test('chaque grade a quatre poses, toutes à la même taille', () => {
  for (const stage of STAGES) {
    assert.deepEqual(framePaths(stage), ['a', 'b', 'c'].map((pose) => `/heroes/${stage}-${pose}.png`));
    for (const path of framePaths(stage)) assert.deepEqual(size(path), size(imagePath(stage)), path);
  }
});

// Faux canevas : on relève quelle image est posée.
function record(status, frame, stage = 'curious') {
  const calls = [];
  const context = { clearRect() {}, fillRect() {}, drawImage: (image, ...args) => calls.push({ src: image.src, args }) };
  globalThis.Image = class { complete = true; naturalWidth = 300; naturalHeight = 300; };
  drawSprite({ width: 256, height: 256, getContext: () => context }, status, frame, { stage });
  return calls;
}

test('au repos, l’image est fixe et garde ses proportions', () => {
  for (const frame of [0, 2, 4, 6]) assert.deepEqual(record('idle', frame).map((c) => c.src), [imagePath('curious')]);
  const [x, y, width, height] = record('idle', 0)[0].args;
  assert.equal(width, height);
  assert.ok(x >= 0 && y >= 0 && y + height <= 256);
});

test('au travail, les quatre poses se succèdent, une image à la fois', () => {
  for (const stage of STAGES) {
    const poses = [0, 2, 4, 6, 8].map((frame) => record('working', frame, stage).map((c) => c.src));
    assert.deepEqual(poses, [imagePath(stage), ...framePaths(stage), imagePath(stage)].map((path) => [path]));
  }
});

test('au repos, deux petits « z » fins plutôt que de gros blocs', () => {
  const widths = [];
  const context = { clearRect() {}, drawImage() {}, fillRect: (x, y, width) => widths.push(width) };
  drawSprite({ width: 480, height: 480, getContext: () => context }, 'idle', 0, { stage: 'curious' });
  // Sur 480 px, une case vaut 10 px : le trait fait une case, son contour deux.
  assert.equal(Math.min(...widths), 10);
  assert.equal(Math.max(...widths), 20);
});

const cycle = (sign) => Array.from({ length: 16 }, (_, frame) => signFrame(sign, frame));
const dots = ({ rows }) => rows.join('').split('s').length - 1;

test('tous les signes bougent', () => {
  for (const sign of Object.keys(SIGNS)) {
    assert.ok(new Set(cycle(sign).map((f) => JSON.stringify(f))).size > 1, sign);
  }
});

test('les « z » apparaissent l’un après l’autre et montent', () => {
  const steps = cycle('idle');
  assert.ok(dots(steps[0]) < dots(steps[4]), 'le petit d’abord, puis les deux');
  assert.ok(steps[12].dy < steps[0].dy);
});

test('en réflexion, les points s’ajoutent un à un', () => {
  assert.deepEqual([0, 2, 4, 6].map((frame) => dots(signFrame('think', frame))), [1, 2, 3, 1]);
});

test('un signe animé reste dans le canevas', () => {
  for (const [status, mood] of [['idle', null], ['idle', 'done'], ['permission', null], ['question', null], ...Object.keys(MOODS).map((m) => ['working', m])]) {
    for (let frame = 0; frame < 16; frame++) {
      const context = { clearRect() {}, drawImage() {}, fillRect: (x, y, width, height) => assert.ok(x >= 0 && y >= 0 && x + width <= 480 && y + height <= 480, `${status} ${mood} ${frame}`) };
      drawSprite({ width: 480, height: 480, getContext: () => context }, status, frame, { mood });
    }
  }
});

test('le robot des sous-agents a ses images, servies avec la page', () => {
  const paths = toolPaths().filter((path) => path.startsWith('/heroes/subagent/'));
  assert.equal(paths.length, STAGES.length * 4);
  for (const path of paths) assert.equal(readFileSync(new URL(`../public${path}`, import.meta.url)).subarray(1, 4).toString(), 'PNG', path);
});
