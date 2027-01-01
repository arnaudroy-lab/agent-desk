// Dossiers de projet vus par le desk, et ceux où l'utilisateur a accepté de lancer un agent.
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rename, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';

const MAX = 50;
const NAME_MAX = 64;
const EXISTS = { ok: false, error: 'ce dossier existe déjà' };
// Un simple nom : ni chemin, ni dossier caché, ni caractère invisible.
const isName = (name) => name.length > 0 && name.length <= NAME_MAX && !name.startsWith('.') && !/[\/\\:\p{Cc}]/u.test(name);
const exists = (path) => stat(path).then(() => true, () => false);

// Un dossier neuf hérite des réglages d'un dépôt ou d'un projet qui l'entoure. Le dossier personnel
// ne compte pas : son « .claude » est celui de l'utilisateur, déjà appliqué partout.
async function inherited(folder) {
  const home = await realpath(homedir()).catch(() => homedir());
  for (let at = folder; at !== home && at !== dirname(at); at = dirname(at)) {
    for (const mark of ['.claude', '.mcp.json', '.git']) if (await exists(join(at, mark))) return true;
  }
  return false;
}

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

  function add(real, approved) {
    const entry = { id: Math.max(0, ...entries.map((e) => e.id)) + 1, path: real, approved };
    entries.push(entry);
    // Un programme bavard ne doit pas faire oublier les dossiers approuvés.
    while (entries.length > MAX) {
      const oldest = entries.findIndex((e) => !e.approved);
      entries.splice(Math.max(0, oldest), 1);
    }
    return entry;
  }

  return {
    see: (cwd) => inTurn(async () => {
      const real = await realFolder(cwd);
      if (!real || entries.some((e) => e.path === real)) return;
      add(real, false);
      await save();
    }),
    // Nouveau projet : à côté d'un projet déjà connu. Rien n'est encore créé.
    plan: (parentOf, name) => inTurn(async () => {
      const clean = typeof name === 'string' ? name.trim() : '';
      if (!isName(clean)) return { ok: false, error: 'nom de projet non valide' };
      const neighbour = entries.find((e) => e.id === parentOf);
      const parent = neighbour && (await realFolder(dirname(neighbour.path)));
      if (!parent) return { ok: false, error: 'emplacement introuvable' };
      const path = join(parent, clean);
      if (await exists(path)) return EXISTS;
      return { ok: true, path, inherits: await inherited(parent) };
    }),
    create: (path) => inTurn(async () => {
      try {
        // Sans « recursive » : un dossier apparu entre-temps n'est jamais repris.
        await mkdir(path);
      } catch (error) {
        return error.code === 'EEXIST' ? EXISTS : { ok: false, error: `dossier non créé : ${error.code}` };
      }
      const entry = add(path, true);
      await save();
      return { ok: true, id: entry.id, path };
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
