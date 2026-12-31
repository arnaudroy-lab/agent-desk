// État, installation et retrait des hooks des trois outils, pour la fenêtre de réglages du desk.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { addHooks, removeHooks, applyToFile, EVENTS } from './install.js';
import { TOOLS, addToolHooks, removeToolHooks } from './install-tools.js';

// Chemin de Node entre apostrophes en tête d'une commande de relais.
const NODE = /^'([^']*)' /;

export function createHookManager({ paths, url, node, relay }) {
  const tools = {
    claude: {
      label: 'Claude',
      events: Object.keys(EVENTS),
      add: (config) => addHooks(config, url),
      remove: (config) => removeHooks(config, url),
      // Nos seules entrées : les hooks ajoutés ensuite par d'autres ne comptent pas.
      ours: (config) => Object.entries(config.hooks ?? {}).flatMap(([event, groups]) => groups.flatMap((group) => (group.hooks ?? [])
        .filter((hook) => hook.type === 'http' && hook.url === url)
        .map((hook) => [event, group.matcher ?? null, hook]))),
    },
    ...Object.fromEntries(Object.entries(TOOLS).map(([tool, { label, events }]) => [tool, {
      label,
      events: Object.keys(events),
      add: (config) => addToolHooks(config, tool, `'${node}' '${relay}' ${tool}`),
      remove: removeToolHooks,
      ours: (config) => Object.entries(config.hooks ?? {}).flatMap(([event, entries]) => entries
        .filter((entry) => JSON.stringify(entry).includes('agent-desk-hook.js'))
        .map((entry) => [event, entry])),
    }])),
  };

  // Le desk lancé par l'app Mac n'a pas forcément le même Node que le terminal : seul compte qu'il existe.
  const comparable = (entries) => JSON.parse(JSON.stringify(entries), (key, value) => {
    const found = key === 'command' && NODE.exec(value);
    return found && existsSync(found[1]) ? value.slice(found[0].length) : value;
  }).sort((a, b) => a[0].localeCompare(b[0]));

  async function state(tool) {
    const { ours, add } = tools[tool];
    let config;
    try {
      config = JSON.parse((await readFile(paths[tool], 'utf8')).trim() || '{}');
    } catch (error) {
      return error.code === 'ENOENT' ? 'absent' : 'unreadable';
    }
    const current = ours(config);
    if (!current.length) return 'absent';
    return isDeepStrictEqual(comparable(current), comparable(ours(add({})))) ? 'installed' : 'outdated';
  }

  return {
    list: () => Promise.all(Object.entries(tools).map(async ([tool, { label, events }]) => (
      { tool, label, events, path: paths[tool], state: await state(tool) }))),

    async set(tool, action) {
      if (!Object.hasOwn(tools, tool) || !['install', 'remove'].includes(action)) return { ok: false, error: 'Demande inconnue.' };
      const transform = tools[tool][action === 'install' ? 'add' : 'remove'];
      try {
        // La confirmation a eu lieu dans la page, avec le fichier et les événements sous les yeux.
        await applyToFile(paths[tool], transform, { confirm: async () => true });
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error.message };
      }
    },
  };
}
