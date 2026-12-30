// Convertit les personnages de public/heroes et les signes de public/sprite.js pour l'écran 4 pouces.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STAGES, SIGNS, imagePath, framePaths } from '../../public/sprite.js';

const magick = process.env.MAGICK ?? 'magick';
const root = fileURLToPath(new URL('../../public', import.meta.url));
// Deux tailles : la tuile et la fiche. Réduire sur la carte seize images à chaque image serait trop lent.
const SIZES = { s: 52, l: 96 };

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
const images = STAGES.flatMap((stage) => [imagePath(stage), ...framePaths(stage)].flatMap((path, pose) => Object.entries(SIZES).map(([key, size]) => {
  const name = `${stage}_${pose}_${key}`;
  names.push(name);
  return image(name, path, size);
})));

writeFileSync(process.argv[2], `#pragma once
#include <lvgl.h>
#include <string.h>

${images.join('\n')}

static const char *const HERO_STAGES[] = { ${STAGES.map((s) => `"${s}"`).join(', ')} };
static const lv_img_dsc_t *const HEROES[] = { ${names.map((n) => `&${n}`).join(', ')} };

static inline const lv_img_dsc_t *heroImage(const char *stage, int pose, bool large) {
  int index = 0;
  for (int i = 0; i < ${STAGES.length}; i++)
    if (strcmp(stage, HERO_STAGES[i]) == 0) index = i;
  return HEROES[(index * 4 + pose) * 2 + (large ? 1 : 0)];
}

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
