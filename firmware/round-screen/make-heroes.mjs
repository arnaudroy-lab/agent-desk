// Convertit les personnages de public/heroes en images LVGL (RGB565 + alpha) pour la carte.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STAGES, TOOL_LABELS, imagePath, posePath } from '../../public/sprite.js';

// 160 et non 180 : avec les trois outils et les robots, le programme doit tenir dans ses 3 Mo.
const SIZE = 160;
const ROBOT = 80;
const magick = process.env.MAGICK ?? 'magick';
const root = fileURLToPath(new URL('../../public', import.meta.url));

function image(name, path, size) {
  const rgba = execFileSync(magick, [`${root}${path}`, '-resize', `${size}x${size}`, '-background', 'none', '-gravity', 'center', '-extent', `${size}x${size}`, '-depth', '8', 'RGBA:-'], { maxBuffer: 1 << 24 });
  const bytes = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const color = ((rgba[i] >> 3) << 11) | ((rgba[i + 1] >> 2) << 5) | (rgba[i + 2] >> 3);
    bytes.push(color & 0xff, color >> 8, rgba[i + 3]);
  }
  return `static const uint8_t ${name}_map[] = {${bytes.join(',')}};
static const lv_img_dsc_t ${name}_img = { { LV_IMG_CF_TRUE_COLOR_ALPHA, 0, 0, ${size}, ${size} }, ${bytes.length}, ${name}_map };`;
}

const TOOLS = ['claude', ...Object.keys(TOOL_LABELS)];
const images = [
  ...TOOLS.flatMap((tool) => STAGES.map((stage) => image(`${tool}_${stage}`, tool === 'claude' ? imagePath(stage) : posePath(`${tool}/${stage}`, ''), SIZE))),
  ...STAGES.map((stage) => image(`robot_${stage}`, posePath(`subagent/${stage}`, ''), ROBOT)),
];

const lookup = (name, prefix) => `static inline const lv_img_dsc_t *${name}(const char *stage) {
${STAGES.map((stage) => `  if (strcmp(stage, "${stage}") == 0) return &${prefix}_${stage}_img;`).join('\n')}
  return &${prefix}_${STAGES[0]}_img;
}`;

writeFileSync(process.argv[2], `#pragma once
#include <lvgl.h>
#include <string.h>

${images.join('\n')}

${TOOLS.map((tool) => lookup(`${tool}Hero`, tool)).join('\n')}
${lookup('robotFor', 'robot')}

static inline const lv_img_dsc_t *heroFor(const char *tool, const char *stage) {
${TOOLS.slice(1).map((tool) => `  if (strcmp(tool, "${tool}") == 0) return ${tool}Hero(stage);`).join('\n')}
  return claudeHero(stage);
}
`);
