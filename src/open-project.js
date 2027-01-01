// « Aller au projet » : ouvre le dossier d'un agent dans un éditeur, sinon le montre dans le Finder.
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';

const defaultRun = promisify(execFile);
const EDITORS = ['Visual Studio Code', 'Cursor'];

export async function openProject({ cwd, tool }, run = defaultRun) {
  // Le dossier est annoncé par un hook, que tout programme local peut imiter : « open » lancerait
  // une application si le chemin en désignait une (un paquet est un dossier).
  const folder = typeof cwd === 'string' && isAbsolute(cwd) && !/\.(app|bundle|prefPane|workflow)\/*$/i.test(cwd)
    && (await stat(cwd).then((info) => info.isDirectory(), () => false));
  if (!folder) return { ok: false, error: 'dossier introuvable' };
  for (const app of tool === 'cursor' ? [...EDITORS].reverse() : EDITORS) {
    // « open -a » échoue quand l'application n'est pas installée : on passe à la suivante.
    if (await run('open', ['-a', app, cwd]).then(() => true, () => false)) return { ok: true, app };
  }
  // « -R » montre le dossier sans jamais l'exécuter.
  return run('open', ['-R', cwd]).then(() => ({ ok: true, app: 'Finder' }), () => ({ ok: false, error: 'ouverture refusée' }));
}
