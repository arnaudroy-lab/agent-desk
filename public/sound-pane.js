import { t } from './i18n/index.js';
// L'onglet « Son » des réglages : chaque choix s'applique aussitôt et reste sur cet appareil.
export function createSoundPane({ el, sound }) {
  const pane = el('div', null, '', 'sound-pane');
  const field = (label, type) => {
    const row = el('label', pane);
    const input = el('input', row);
    input.type = type;
    el('span', row, label);
    return input;
  };
  const sfx = field(t('sound.sfx'), 'checkbox');
  const music = field(t('sound.music'), 'checkbox');
  const volume = field(t('sound.volume'), 'range');
  Object.assign(volume, { min: '0', max: '100', step: '5' });
  el('p', pane, t('sound.hint'), 'muted');

  sfx.onchange = () => {
    sound.set({ sfx: sfx.checked });
    // Un aperçu dit que c'est bien revenu.
    sound.play('buy');
  };
  music.onchange = () => sound.set({ music: music.checked });
  volume.onchange = () => {
    sound.set({ volume: Number(volume.value) / 100 });
    sound.play('buy');
  };

  return {
    pane,
    load() {
      const prefs = sound.prefs;
      sfx.checked = prefs.sfx;
      music.checked = prefs.music;
      volume.value = String(Math.round(prefs.volume * 100));
    },
  };
}
