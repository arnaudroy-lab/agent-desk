// La langue du Mac, pour le réglage « Automatique ». Celle que Node annonce ne suffit pas :
// lancé depuis une app ou sans LANG, il répond « en-US » à un utilisateur français.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export async function systemLanguage({ platform = process.platform, env = process.env, run = promisify(execFile) } = {}) {
  let found = '';
  if (platform === 'darwin') {
    try {
      const { stdout } = await run('defaults', ['read', '-g', 'AppleLanguages'], { timeout: 3000 });
      // La première entrée est la langue préférée.
      found = stdout.match(/[a-z]{2,3}(?=[-_"\s,)])/i)?.[0] ?? '';
    } catch {
      // Commande absente ou refusée : les variables de l'environnement prennent le relais.
    }
  }
  found ||= [env.LC_ALL, env.LC_MESSAGES, env.LANG].find((value) => value && !/^(C|POSIX)\b/.test(value)) ?? '';
  // Rien à lire : on garde le comportement d'avant la traduction.
  return !found || /^fr/i.test(found) ? 'fr' : 'en';
}
