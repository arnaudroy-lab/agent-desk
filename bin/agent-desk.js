#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { createRegistry } from '../src/registry.js';
import { createPending } from '../src/pending.js';
import { startServer } from '../src/server.js';
import { startPolling, forceStop } from '../src/sessions.js';
import { addHooks, removeHooks, applyToFile, EVENTS } from '../src/install.js';
import { createUsageReader } from '../src/usage.js';
import { createPetStore } from '../src/pets.js';
import { startTracker } from '../src/tracker.js';
import { createSettings } from '../src/settings.js';
import { startBoard, isBoardPath, createBoardLink, startLink, newRun } from '../src/board.js';
import { createPanel, isPanelPath } from '../src/panel.js';

// Un autre port sert aux essais : les hooks installés, eux, visent toujours 4517.
const PORT = Number(process.env.AGENT_DESK_PORT ?? 4517);
const HOOK_URL = `http://127.0.0.1:${PORT}/hook`;
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
const SETTINGS = join(CLAUDE_DIR, 'settings.json');
const HOME = process.env.AGENT_DESK_HOME ?? join(homedir(), '.agent-desk');
const PETS = join(HOME, 'pets.json');
const DESK_SETTINGS = join(HOME, 'desk.json');

async function start() {
  // En mémoire seulement : un agent ne doit pas pouvoir le relire pour s'autoriser.
  const token = randomBytes(24).toString('base64url');
  const registry = createRegistry();
  const settings = createSettings({ path: DESK_SETTINGS });
  const server = await startServer({ port: PORT, token, registry, pending: createPending(), forceStop, settings });
  if (isBoardPath(settings.board)) startBoard({ path: settings.board, snapshot: server.snapshot, handler: server.handler });
  if (isPanelPath(settings.panel)) {
    const panel = createPanel({ run: newRun(), snapshot: server.snapshot, handler: server.handler, controls: server.controls, holdSeconds: () => settings.holdSeconds });
    startLink(createBoardLink({ path: settings.panel, render: panel.frame, onCommand: panel.command, onSent: panel.sent }));
  }
  startPolling(registry);
  startTracker(registry, createUsageReader({ root: join(CLAUDE_DIR, 'projects') }), createPetStore({ path: PETS, levels: () => settings.levels }));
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

const commands = {
  start,
  install: () => configure((s) => addHooks(s, HOOK_URL), 'Ajouter les hooks d’Agent Desk :'),
  uninstall: () => configure((s) => removeHooks(s, HOOK_URL), 'Retirer les hooks d’Agent Desk :'),
};

const command = commands[process.argv[2] ?? 'start'];
if (!command) {
  console.error('Usage : agent-desk [start|install|uninstall]');
  process.exitCode = 1;
} else {
  await command().catch((error) => {
    console.error(error.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà pris (un autre desk tourne ?).` : error.message);
    process.exitCode = 1;
  });
}
