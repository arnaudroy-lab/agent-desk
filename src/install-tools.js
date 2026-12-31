// Hooks de Codex et de Cursor : nos entrées seulement, celles des autres outils ne bougent pas.
import { homedir } from 'node:os';
import { join } from 'node:path';

const MARK = 'agent-desk-hook.js';
const matched = { matcher: '*' };

// timeout : long là où le desk peut attendre un clic, court partout ailleurs.
export const TOOLS = {
  codex: {
    label: 'Codex',
    path: join(homedir(), '.codex', 'hooks.json'),
    events: {
      SessionStart: {}, SessionEnd: { timeout: 3 }, UserPromptSubmit: {}, PreToolUse: matched,
      PermissionRequest: { ...matched, timeout: 600 }, PostToolUse: matched, PostModelRequest: {},
      Stop: { timeout: 600 }, SubagentStart: {}, SubagentStop: {}, PreCompact: {}, Interrupt: { timeout: 3 },
    },
    entry: (command, { matcher, timeout = 10 }) => ({ ...(matcher && { matcher }), hooks: [{ type: 'command', command, timeout }] }),
  },
  cursor: {
    label: 'Cursor',
    path: join(homedir(), '.cursor', 'hooks.json'),
    events: {
      sessionStart: {}, sessionEnd: {}, beforeSubmitPrompt: {}, preToolUse: {}, postToolUse: {}, postToolUseFailure: {},
      subagentStart: {}, subagentStop: {}, preCompact: {}, stop: { timeout: 600 },
    },
    entry: (command, { timeout = 10 }) => ({ command, timeout }),
  },
};

export function removeToolHooks(config) {
  if (!config.hooks) return config;
  const result = structuredClone(config);
  for (const [event, entries] of Object.entries(result.hooks)) {
    const kept = entries.filter((entry) => !JSON.stringify(entry).includes(MARK));
    if (kept.length === entries.length) continue;
    if (kept.length) result.hooks[event] = kept;
    else delete result.hooks[event];
  }
  return result;
}

export function addToolHooks(config, tool, command) {
  const { events, entry } = TOOLS[tool];
  // Retirer d'abord rend l'installation répétable sans doublon.
  const result = removeToolHooks(structuredClone(config));
  result.hooks ??= {};
  // Cursor exige ce numéro de version dans un fichier neuf.
  if (tool === 'cursor') result.version ??= 1;
  for (const [event, options] of Object.entries(events)) (result.hooks[event] ??= []).push(entry(command, options));
  return result;
}
