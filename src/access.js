// Vérifie le jeton que Cloudflare Access ajoute à chaque requête : le desk ne croit pas le tunnel sur parole.
import { createPublicKey, verify } from 'node:crypto';

const RELOAD_MS = 60000;
const TIMEOUT_MS = 5000;

const download = async (url) => (await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })).json();
const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export function createAccessVerifier({ team, aud, email, fetchKeys = download, now = Date.now }) {
  const issuer = `https://${team}.cloudflareaccess.com`;
  let keys = new Map(); // kid → clé publique
  let loadedAt = -Infinity;
  let loading = null;

  // Cloudflare change ses clés : on recharge sur une clé inconnue, sans se laisser harceler.
  async function reload() {
    if (!loading && now() - loadedAt < RELOAD_MS) return;
    loading ??= (async () => {
      loadedAt = now();
      try {
        const answer = await fetchKeys(`${issuer}/cdn-cgi/access/certs`);
        keys = new Map(answer.keys.map((jwk) => [jwk.kid, createPublicKey({ key: jwk, format: 'jwk' })]));
      } catch {
        // Sans clés lisibles, on garde les anciennes ; sans anciennes, tout est refusé.
      } finally {
        loading = null;
      }
    })();
    await loading;
  }

  return {
    async verify(token) {
      try {
        const parts = token.split('.');
        if (parts.length !== 3) return false;
        const header = decode(parts[0]);
        // L'algorithme est imposé ici, jamais choisi par le jeton.
        if (header.alg !== 'RS256') return false;
        if (!keys.has(header.kid)) await reload();
        const key = keys.get(header.kid);
        if (!key || !verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))) return false;
        const claims = decode(parts[1]);
        const seconds = now() / 1000;
        const valid = claims.iss === issuer && [claims.aud].flat().includes(aud) && claims.exp > seconds
          && !(claims.nbf > seconds + 60) && typeof claims.email === 'string' && claims.email.toLowerCase() === email.toLowerCase();
        // La date de fin sert au flux, qui dure bien plus qu'une requête.
        return valid && claims.exp * 1000;
      } catch {
        return false;
      }
    },
  };
}
