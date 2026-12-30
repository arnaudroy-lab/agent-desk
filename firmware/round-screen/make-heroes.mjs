// Convertit les personnages de public/heroes en images LVGL (RGB565 + alpha) pour la carte.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STAGES, imagePath } from '../../public/sprite.js';

const SIZE = 180;
const magick = process.env.MAGICK ?? 'magick';
const root = fileURLToPath(new URL('../../public', import.meta.url));

const images = STAGES.map((stage) => {
  const rgba = execFileSync(magick, [`${root}${imagePath(stage)}`, '-resize', `${SIZE}x${SIZE}`, '-depth', '8', 'RGBA:-'], { maxBuffer: 1 << 24 });
  const bytes = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const color = ((rgba[i] >> 3) << 11) | ((rgba[i + 1] >> 2) << 5) | (rgba[i + 2] >> 3);
    bytes.push(color & 0xff, color >> 8, rgba[i + 3]);
  }
  return `static const uint8_t ${stage}_map[] = {${bytes.join(',')}};
static const lv_img_dsc_t ${stage}_img = { { LV_IMG_CF_TRUE_COLOR_ALPHA, 0, 0, ${SIZE}, ${SIZE} }, ${bytes.length}, ${stage}_map };`;
});

writeFileSync(process.argv[2], `#pragma once
#include <lvgl.h>
#include <string.h>

${images.join('\n')}

static inline const lv_img_dsc_t *heroFor(const char *stage) {
${STAGES.map((stage) => `  if (strcmp(stage, "${stage}") == 0) return &${stage}_img;`).join('\n')}
  return &${STAGES[0]}_img;
}
`);
