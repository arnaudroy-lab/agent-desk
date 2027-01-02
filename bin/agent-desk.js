#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { startServer } from '../src/server.js';
import { startPolling, forceStop } from '../src/sessions.js';
import { addHooks, removeHooks, applyToFile, EVENTS } from '../src/install.js';
import { createUsageReader } from '../src/usage.js';
import { createPetStore } from '../src/pets.js';
import { openProject } from '../src/open-project.js';
import { startTracker } from '../src/tracker.js';
import { createSettings } from '../src/settings.js';
import { startBoard, isBoardPath, createBoardLink, startLink, newRun } from '../src/board.js';
import { createPanel, isPanelPath } from '../src/panel.js';
import { TOOLS, addToolHooks, removeToolHooks } from '../src/install-tools.js';
import { createHookManager } from '../src/hook-manager.js';
import { createFolderStore } from '../src/folders.js';
import { createLauncher } from '../src/launcher.js';
import { createPhoneStore } from '../src/phones.js';
import { createLan } from '../src/lan.js';
import { systemLanguage } from '../src/system-language.js';

// Un autre port sert aux essais : les hooks installés, eux, visent toujours 4517.
const PORT = Number(process.env.AGENT_DESK_PORT ?? 4517);
const HOOK_URL = `http://127.0.0.1:${PORT}/hook`;
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
const SETTINGS = join(CLAUDE_DIR, 'settings.json');
const HOME = process.env.AGENT_DESK_HOME ?? join(homedir(), '.agent-desk');
const PETS = join(HOME, 'pets.json');
const DESK_SETTINGS = join(HOME, 'desk.json');
const FOLDERS = join(HOME, 'folders.json');
const PHONES = join(HOME, 'phones.json');

async function start() {
  // En mémoire seulement : un agent ne doit pas pouvoir le relire pour s'autoriser.
  const token = randomBytes(24).toString('base64url');
  const registry = createRegistry();
  const settings = createSettings({ path: DESK_SETTINGS });
  const paths = { claude: SETTINGS, ...Object.fromEntries(Object.entries(TOOLS).map(([tool, { path }]) => [tool, path])) };
  const hooks = createHookManager({ paths, url: HOOK_URL, node: process.execPath, relay: RELAY });
  const store = createPetStore({ path: PETS, levels: (tool) => settings.levels[tool] });
  const folders = createFolderStore({ path: FOLDERS });
  const launcher = createLauncher({ registry });
  // Le desk ne propose que des dossiers où il a déjà vu travailler un agent.
  const seen = new Set();
  registry.onChange(() => {
    for (const { cwd } of registry.list()) {
      if (!cwd || seen.has(cwd)) continue;
      seen.add(cwd);
      folders.see(cwd).catch((error) => console.error(`Dossier non retenu : ${error.message}`));
    }
  });
  // Sans les hooks, un agent lancé resterait muet et ses autorisations seraient toutes refusées.
  const canLaunch = async () => (await hooks.list()).some((h) => h.tool === 'claude' && h.state === 'installed');
  const server = await startServer({ systemLang: await systemLanguage(), phones: createPhoneStore({ path: PHONES }), lan: createLan({ dir: HOME }), launcher, folders, canLaunch, port: PORT, token, registry, pending: createPending(), forceStop, settings, hooks, chronicle: store.chronicle, world: store.world,
    usage: () => store.usage(), week: () => store.week(), tavern: () => store.tavern(), buy: (item) => store.buy(item),
    sell: (id, started) => store.sell(id, started), sellCommons: () => store.sellCommons(), lootOf: (id) => store.lootOf(id), forge: (id) => store.forge(id), feats: () => store.feats(),
    equip: (project, slot, item) => store.equip(project, slot, item), gearOf: store.gearOf, ownedGear: store.owned, victory: (arena, project) => store.clear(arena, project), cleared: store.cleared, titlesOf: store.titlesOf, openFolder: openProject });
  if (isBoardPath(settings.board)) startBoard({ path: settings.board, snapshot: server.snapshot, handler: server.handler });
  if (isPanelPath(settings.panel)) {
    const panel = createPanel({ run: newRun(), snapshot: server.snapshot, handler: server.handler, controls: server.controls, holdSeconds: () => settings.holdSeconds });
    startLink(createBoardLink({ path: settings.panel, render: panel.frame, onCommand: panel.command, onSent: panel.sent }));
  }
  // Quitter le desk termine les agents qu'il a lancés ; un signal seul n'émet pas « exit ».
  process.on('exit', () => launcher.killAll());
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(0));
  startPolling(registry);
  startTracker(registry, createUsageReader({ root: join(CLAUDE_DIR, 'projects') }), store);
  const printLink = () => console.log(`Agent Desk : ${server.url}/#code=${server.createCode()}`);
  printLink();
  console.log('Lien à usage unique, valable 10 minutes. Entrée : nouveau lien. Ctrl+C : arrêter.');
  process.stdin.on('data', printLink);
  // Lancé par l'app Mac : si elle disparaît, même brutalement, le desk ne doit pas lui survivre.
  if (process.env.AGENT_DESK_CHILD) process.stdin.on('end', () => process.exit(0));
}

async function configure(transform, question) {
  const result = await applyToFile(SETTINGS, transform, {
    confirm: async () => {
      console.log(`${question}\n  fichier : ${SETTINGS}\n  événements : ${Object.keys(EVENTS).join(', ')}\n  adresse : ${HOOK_URL}`);
      console.log('Une sauvegarde du fichier est créée. Les autres réglages et hooks ne changent pas.');
      const readline = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await readline.question('Confirmer ? (oui/non) ');
      readline.close();
      return answer.trim().toLowerCase() === 'oui';
    },
  });
  console.log({ written: 'Fait. Ouvre de nouvelles sessions Claude pour en tenir compte.', cancelled: 'Annulé, rien n’a changé.', unchanged: 'Rien à changer.' }[result]);
}

const RELAY = fileURLToPath(new URL('agent-desk-hook.js', import.meta.url));

async function configureTool(tool, adding) {
  const { label, path, events } = TOOLS[tool];
  // Chemins complets : l'application Cursor ou Codex ne connaît pas forcément le PATH du terminal.
  const command = `'${process.execPath}' '${RELAY}' ${tool}`;
  const result = await applyToFile(path, adding ? (config) => addToolHooks(config, tool, command) : removeToolHooks, {
    confirm: async () => {
      console.log(`${adding ? 'Ajouter' : 'Retirer'} les hooks d’Agent Desk pour ${label} :\n  fichier : ${path}\n  événements : ${Object.keys(events).join(', ')}`);
      console.log('Une sauvegarde du fichier est créée. Les autres réglages et hooks ne changent pas.');
      const readline = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await readline.question('Confirmer ? (oui/non) ');
      readline.close();
      return answer.trim().toLowerCase() === 'oui';
    },
  });
  console.log({ written: tool === 'codex' && adding ? 'Fait. Dans Codex, tape /hooks et approuve les nouveaux hooks.' : 'Fait.', cancelled: 'Annulé, rien n’a changé.', unchanged: 'Rien à changer.' }[result]);
}

const commands = {
  start,
  install: (tool) => (tool ? configureTool(tool, true) : configure((s) => addHooks(s, HOOK_URL), 'Ajouter les hooks d’Agent Desk :')),
  uninstall: (tool) => (tool ? configureTool(tool, false) : configure((s) => removeHooks(s, HOOK_URL), 'Retirer les hooks d’Agent Desk :')),
};

const command = commands[process.argv[2] ?? 'start'];
const tool = process.argv[3];
if (!command || (tool && !Object.hasOwn(TOOLS, tool))) {
  console.error('Usage : agent-desk [start|install|uninstall] [codex|cursor]');
  process.exitCode = 1;
} else {
  await command(tool).catch((error) => {
    console.error(error.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà pris (un autre desk tourne ?).` : error.message);
    process.exitCode = 1;
  });
}
