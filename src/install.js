import { readFile, writeFile, rename, mkdir, copyFile, realpath, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// matcher : événements liés à un outil ; timeout : ceux qui attendent un clic.
export const EVENTS = {
  UserPromptSubmit: {},
  PreToolUse: { matcher: '*', timeout: 600 },
  PermissionRequest: { matcher: '*', timeout: 600 },
  PostToolUse: { matcher: '*' },
  PostToolUseFailure: { matcher: '*' },
  Interrupt: {},
  SubagentStart: {},
  SubagentStop: {},
  PreCompact: {},
  Stop: {},
  StopFailure: {},
  SessionEnd: {},
};

export function removeHooks(settings, url) {
  const result = structuredClone(settings);
  if (!result.hooks) return result;
  let removed = false;
  for (const [event, groups] of Object.entries(result.hooks)) {
    const kept = [];
    for (const group of groups) {
      const hooks = (group.hooks ?? []).filter((hook) => !(hook.type === 'http' && hook.url === url));
      if (hooks.length === (group.hooks ?? []).length) kept.push(group);
      else {
        removed = true;
        if (hooks.length) kept.push({ ...group, hooks });
      }
    }
    if (kept.length) result.hooks[event] = kept;
    else if (groups.length) delete result.hooks[event];
  }
  if (removed && !Object.keys(result.hooks).length) delete result.hooks;
  return result;
}

export function addHooks(settings, url) {
  // Retirer d'abord rend l'installation répétable sans doublon.
  const result = removeHooks(settings, url);
  result.hooks ??= {};
  for (const [event, { matcher, timeout }] of Object.entries(EVENTS)) {
    const hook = { type: 'http', url, ...(timeout && { timeout }) };
    (result.hooks[event] ??= []).push({ ...(matcher && { matcher }), hooks: [hook] });
  }
  return result;
}

export async function applyToFile(path, transform, { confirm }) {
  // Si settings.json est un lien, on écrit dans sa cible au lieu de remplacer le lien.
  const target = await realpath(path).catch(() => path);
  const read = () => readFile(target, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const raw = await read();
  let before = {};
  if (raw?.trim()) {
    try {
      before = JSON.parse(raw);
    } catch {
      throw new Error(`JSON invalide dans ${path} : rien n'a été modifié`);
    }
  }
  const after = transform(before);
  if (isDeepStrictEqual(before, after)) return 'unchanged';
  if (!(await confirm(before, after))) return 'cancelled';
  // Claude peut écrire dans ce fichier pendant la question (« toujours autoriser ») : ne pas l'écraser.
  if ((await read()) !== raw) throw new Error(`${path} a changé entre-temps : relance la commande`);

  await mkdir(dirname(target), { recursive: true });
  let mode = 0o600;
  if (raw !== null) {
    mode = (await stat(target)).mode & 0o777;
    await copyFile(target, `${target}.agent-desk-backup-${new Date().toISOString().replaceAll(':', '-')}`);
  }
  // Fichier temporaire puis renommage : jamais de settings.json à moitié écrit.
  const temporary = `${target}.agent-desk-tmp`;
  await writeFile(temporary, `${JSON.stringify(after, null, 2)}\n`, { mode });
  await rename(temporary, target);
  return 'written';
}
