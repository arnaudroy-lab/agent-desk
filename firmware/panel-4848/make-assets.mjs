// Convertit les personnages de public/heroes et les signes de public/sprite.js pour l'écran 4 pouces.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STAGES, SIGNS, TOOL_LABELS, imagePath, framePaths, posePath } from '../../public/sprite.js';
import { BOSSES, BOSS_CELL } from '../../public/boss.js';

const magick = process.env.MAGICK ?? 'magick';
const root = fileURLToPath(new URL('../../public', import.meta.url));
// Trois tailles : la tuile, la taverne et la fiche. Réduire sur la carte seize images à chaque image serait trop lent.
const SIZES = { s: 52, m: 72, l: 96 };

function image(name, path, size) {
  const rgba = execFileSync(magick, [`${root}${path}`, '-resize', `${size}x${size}`, '-background', 'none', '-gravity', 'south', '-extent', `${size}x${size}`, '-depth', '8', 'RGBA:-'], { maxBuffer: 1 << 24 });
  const bytes = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const color = ((rgba[i] >> 3) << 11) | ((rgba[i + 1] >> 2) << 5) | (rgba[i + 2] >> 3);
    bytes.push(color & 0xff, color >> 8, rgba[i + 3]);
  }
  return `static const uint8_t ${name}_map[] = {${bytes.join(',')}};
static const lv_img_dsc_t ${name} = { { LV_IMG_CF_TRUE_COLOR_ALPHA, 0, 0, ${size}, ${size} }, ${bytes.length}, ${name}_map };`;
}

const names = [];
// Claude d'abord : un outil inconnu de la carte garde son personnage.
const TOOLS = ['claude', ...Object.keys(TOOL_LABELS)];
const images = TOOLS.flatMap((tool) => STAGES.flatMap((stage) => {
  const paths = tool === 'claude' ? [imagePath(stage), ...framePaths(stage)] : ['', '-a', '-b', '-c'].map((pose) => posePath(`${tool}/${stage}`, pose));
  return paths.flatMap((path, pose) => Object.entries(SIZES).map(([key, size]) => {
    const name = `${tool}_${stage}_${pose}_${key}`;
    names.push(name);
    return image(name, path, size);
  }));
}));
// Les robots des sous-agents ne tapent pas : une pose suffit.
const robots = STAGES.map((stage) => image(`robot_${stage}`, posePath(`subagent/${stage}`, ''), SIZES.s));
// Plus petits encore dans la taverne, à côté de leur héros.
const minis = STAGES.map((stage) => image(`mini_${stage}`, posePath(`subagent/${stage}`, ''), 36));

// Les boss : la même planche que sur le desk, une case par monstre.
const BOSS_SIZE = 44;
const bosses = Object.entries(BOSSES).map(([kind, { cell }]) => {
  const rgba = execFileSync(magick, [`${root}/monsters.webp`, '-crop', `${BOSS_CELL}x${BOSS_CELL}+${cell * BOSS_CELL}+0`, '+repage', '-resize', `${BOSS_SIZE}x${BOSS_SIZE}`, '-depth', '8', 'RGBA:-'], { maxBuffer: 1 << 24 });
  const bytes = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const color = ((rgba[i] >> 3) << 11) | ((rgba[i + 1] >> 2) << 5) | (rgba[i + 2] >> 3);
    bytes.push(color & 0xff, color >> 8, rgba[i + 3]);
  }
  return `static const uint8_t boss_${kind}_map[] = {${bytes.join(',')}};
static const lv_img_dsc_t boss_${kind} = { { LV_IMG_CF_TRUE_COLOR_ALPHA, 0, 0, ${BOSS_SIZE}, ${BOSS_SIZE} }, ${bytes.length}, boss_${kind}_map };`;
});

// La taverne : le décor du desk réduit à l'écran. Seuls les morceaux qui bougent ont quatre versions,
// ce qui tient en quelques centaines de kilo-octets au lieu de deux mégaoctets.
// Les rectangles sont ceux de l'image d'origine, de 1254 points de côté.
const SCENE = 1254;
const SCREEN = 480;
const PATCHES = [[55, 235, 70, 85], [190, 320, 310, 145], [535, 365, 50, 50], [580, 270, 150, 60], [855, 350, 180, 135]];
const TABLE = [70, 1058, 1115, 82];
const LAMPS = [[100, 976, 68, 84], [1089, 976, 68, 84]];

const onScreen = ([x, y, width, height]) => {
  const scale = SCREEN / SCENE;
  const left = Math.floor(x * scale), top = Math.floor(y * scale);
  return [left, top, Math.ceil((x + width) * scale) - left, Math.ceil((y + height) * scale) - top];
};

// Un morceau opaque d'une pose : la planche est découpée, réduite à l'écran, puis le morceau en est tiré.
function scenery(name, pose, [x, y, width, height]) {
  const rgb = execFileSync(magick, [`${root}/tavern.webp`, '-crop', `${SCENE}x${SCENE}+${pose * SCENE}+0`, '+repage',
    '-resize', `${SCREEN}x${SCREEN}`, '-crop', `${width}x${height}+${x}+${y}`, '+repage', '-depth', '8', 'RGB:-'], { maxBuffer: 1 << 24 });
  const bytes = [];
  for (let i = 0; i < rgb.length; i += 3) {
    const color = ((rgb[i] >> 3) << 11) | ((rgb[i + 1] >> 2) << 5) | (rgb[i + 2] >> 3);
    bytes.push(color & 0xff, color >> 8);
  }
  // Une ligne de plusieurs millions de caractères dépasse ce que les outils d'Arduino savent lire.
  return `static const uint8_t ${name}_map[] = {${bytes.join(',').replace(/(?:\d+,){32}/g, '$&\n')}};
static const lv_img_dsc_t ${name} = { { LV_IMG_CF_TRUE_COLOR, 0, 0, ${width}, ${height} }, ${bytes.length}, ${name}_map };`;
}

const patches = PATCHES.map(onScreen);
const lamps = LAMPS.map(onScreen);
const table = onScreen(TABLE);
const poses = [0, 1, 2, 3];
const tavern = [
  scenery('tavern_back', 0, [0, 0, SCREEN, SCREEN]),
  scenery('tavern_table', 0, table),
  ...poses.flatMap((pose) => patches.map((rect, i) => scenery(`tavern_patch_${pose}_${i}`, pose, rect))),
  ...poses.flatMap((pose) => lamps.map((rect, i) => scenery(`tavern_lamp_${pose}_${i}`, pose, rect))),
];
const spots = (rects) => rects.map(([x, y]) => `{ ${x}, ${y} }`).join(', ');
const perPose = (kind, count) => poses.map((pose) => `{ ${Array.from({ length: count }, (_, i) => `&tavern_${kind}_${pose}_${i}`).join(', ')} }`).join(', ');

writeFileSync(process.argv[2], `#pragma once
#include <lvgl.h>
#include <string.h>

${images.join('\n')}
${robots.join('\n')}
${minis.join('\n')}
${bosses.join('\n')}
${tavern.join('\n')}

#define TAVERN_PATCHES ${patches.length}
static const lv_point_t TAVERN_PATCH_AT[] = { ${spots(patches)} };
static const lv_point_t TAVERN_LAMP_AT[] = { ${spots(lamps)} };
static const lv_point_t TAVERN_TABLE_AT = { ${table[0]}, ${table[1]} };
static const lv_img_dsc_t *const TAVERN_PATCH[4][TAVERN_PATCHES] = { ${perPose('patch', patches.length)} };
static const lv_img_dsc_t *const TAVERN_LAMP[4][2] = { ${perPose('lamp', lamps.length)} };

static const char *const HERO_STAGES[] = { ${STAGES.map((s) => `"${s}"`).join(', ')} };
static const lv_img_dsc_t *const HEROES[] = { ${names.map((n) => `&${n}`).join(', ')} };

static const char *const HERO_TOOLS[] = { ${TOOLS.map((t) => `"${t}"`).join(', ')} };
static const lv_img_dsc_t *const ROBOTS[] = { ${STAGES.map((s) => `&robot_${s}`).join(', ')} };
static const lv_img_dsc_t *const MINI_ROBOTS[] = { ${STAGES.map((s) => `&mini_${s}`).join(', ')} };

static inline int stageIndex(const char *stage) {
  for (int i = 0; i < ${STAGES.length}; i++)
    if (strcmp(stage, HERO_STAGES[i]) == 0) return i;
  return 0;
}

static inline const lv_img_dsc_t *heroImage(const char *tool, const char *stage, int pose, int size) {
  // La taille en points : tuile, taverne ou fiche.
  int kind = 0;
  for (int i = 0; i < ${TOOLS.length}; i++)
    if (strcmp(tool, HERO_TOOLS[i]) == 0) kind = i;
  return HEROES[((kind * ${STAGES.length} + stageIndex(stage)) * 4 + pose) * 3 + (size > 72 ? 2 : size > 52 ? 1 : 0)];
}

static inline const lv_img_dsc_t *robotImage(const char *stage) { return ROBOTS[stageIndex(stage)]; }
static inline const lv_img_dsc_t *bossImage(const char *kind) {
  return !strcmp(kind, "dragon") ? &boss_dragon : !strcmp(kind, "goblin") ? &boss_goblin : &boss_golem;
}
static inline const lv_img_dsc_t *miniRobotImage(const char *stage) { return MINI_ROBOTS[stageIndex(stage)]; }

struct SignBitmap { const char *name; int count; const char *rows[10]; };
static const SignBitmap SIGN_BITMAPS[] = {
${Object.entries(SIGNS).map(([name, rows]) => `  { "${name}", ${rows.length}, { ${rows.map((r) => `"${r}"`).join(', ')} } },`).join('\n')}
};

static inline const SignBitmap *signBitmap(const char *name) {
  for (const SignBitmap &sign : SIGN_BITMAPS)
    if (strcmp(sign.name, name) == 0) return &sign;
  return NULL;
}
`);
