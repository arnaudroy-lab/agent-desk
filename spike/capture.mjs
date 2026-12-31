// Essai : note ce que Codex et Cursor envoient à leurs hooks, sans jamais rien décider.
// « node capture.mjs install » ajoute les hooks, « remove » les retire, « run <outil> » en est un.
import { appendFileSync, readFileSync, writeFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);
// Ignoré par git : on y trouve les demandes et les commandes de l'utilisateur.
const LOG_DIR = join(SCRIPT, '..', 'capture');
const MARK = 'spike/capture.mjs';
const [, , action, tool] = process.argv;

const TOOLS = {
  codex: {
    path: join(homedir(), '.codex', 'hooks.json'),
    events: ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'PostModelRequest', 'Stop', 'SubagentStart', 'SubagentStop', 'PreCompact', 'Interrupt'],
    entry: (event, command) => ({
      ...(['PreToolUse', 'PermissionRequest', 'PostToolUse'].includes(event) && { matcher: '*' }),
      hooks: [{ type: 'command', command, timeout: 3 }],
    }),
  },
  cursor: {
    path: join(homedir(), '.cursor', 'hooks.json'),
    events: ['sessionStart', 'sessionEnd', 'beforeSubmitPrompt', 'preToolUse', 'postToolUse', 'postToolUseFailure', 'beforeShellExecution', 'beforeMCPExecution', 'subagentStart', 'subagentStop', 'preCompact', 'stop'],
    entry: (event, command) => ({ command, timeout: 3 }),
  },
};

if (action === 'run') {
  // Aucune sortie, code 0 : l'outil se comporte exactement comme sans ce hook.
  try {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const event = JSON.parse(input);
    if (event.user_email) event.user_email = '(masqué)';
    mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 });
    appendFileSync(join(LOG_DIR, `${tool}.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), event })}\n`, { mode: 0o600 });
  } catch {
    // Un essai raté ne doit jamais gêner l'outil.
  }
} else if (action === 'install' || action === 'remove') {
  for (const [name, { path, events, entry }] of Object.entries(TOOLS)) {
    const config = JSON.parse(readFileSync(path, 'utf8'));
    const backup = `${path}.avant-agent-desk`;
    if (!existsSync(backup)) copyFileSync(path, backup);
    const command = `'${process.execPath}' '${SCRIPT}' run ${name}`;
    for (const event of new Set([...events, ...Object.keys(config.hooks)])) {
      // Seules nos entrées sont retirées : les hooks des autres outils restent tels quels.
      const kept = (config.hooks[event] ?? []).filter((item) => !JSON.stringify(item).includes(MARK));
      if (action === 'install' && events.includes(event)) kept.push(entry(event, command));
      if (kept.length) config.hooks[event] = kept;
      else delete config.hooks[event];
    }
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    console.log(`${name} : ${action === 'install' ? 'hooks ajoutés' : 'hooks retirés'} (${path})`);
  }
}
