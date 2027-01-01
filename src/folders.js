// Dossiers de projet vus par le desk, et ceux où l'utilisateur a accepté de lancer un agent.
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rename, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';

const MAX = 50;

// Le chemin réel : une approbation ne doit pas suivre un lien qu'on redirige ensuite.
async function realFolder(path) {
  if (typeof path !== 'string' || !isAbsolute(path)) return null;
  try {
    const real = await realpath(path);
    return (await stat(real)).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

export function createFolderStore({ path } = {}) {
  let entries = [];
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    entries = saved.filter((e) => Number.isInteger(e?.id) && typeof e.path === 'string').map((e) => ({ id: e.id, path: e.path, approved: e.approved === true }));
  } catch {
    // Fichier absent ou abîmé : on redemandera simplement les approbations.
  }

  // Les changements passent un par un : deux écritures simultanées se marcheraient dessus.
  let queue = Promise.resolve();
  const inTurn = (change) => {
    const result = queue.then(change);
    queue = result.catch(() => {});
    return result;
  };

  async function save() {
    if (!path) return;
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(`${path}.tmp`, JSON.stringify(entries), { mode: 0o600 });
    await rename(`${path}.tmp`, path);
  }

  return {
    see: (cwd) => inTurn(async () => {
      const real = await realFolder(cwd);
      if (!real || entries.some((e) => e.path === real)) return;
      entries.push({ id: Math.max(0, ...entries.map((e) => e.id)) + 1, path: real, approved: false });
      // Un programme bavard ne doit pas faire oublier les dossiers approuvés.
      while (entries.length > MAX) {
        const oldest = entries.findIndex((e) => !e.approved);
        entries.splice(Math.max(0, oldest), 1);
      }
      await save();
    }),
    list: () => inTurn(() => entries.map((e) => ({ ...e }))),
    approve: (id) => inTurn(async () => {
      const entry = entries.find((e) => e.id === id);
      if (!entry) return false;
      entry.approved = true;
      await save();
      return true;
    }),
    resolve: (id) => inTurn(async () => {
      const entry = entries.find((e) => e.id === id);
      if (!entry || (await realFolder(entry.path)) !== entry.path) return { ok: false, error: 'dossier introuvable' };
      return { ok: true, path: entry.path, approved: entry.approved };
    }),
  };
}
