// La porte unique des requêtes venues du tunnel Cloudflare : réglage, adresse, jeton Access, téléphone.
import { createAccessVerifier } from './access.js';
import { isPrivate } from './lan.js';

// En-têtes posés par Cloudflare. Ils comptent même si le tunnel réécrit le Host en « 127.0.0.1 ».
const MARKERS = ['cf-ray', 'cf-connecting-ip', 'cf-access-jwt-assertion'];
export const COOKIE = 'desk_phone';

// Tout ce qui n'est pas ici est refusé au téléphone, y compris les routes à venir.
export const REMOTE_ACTIONS = new Set(['/api/decide', '/api/message', '/api/stop', '/api/force-stop', '/api/end',
  '/api/folders', '/api/launch', '/api/seen', '/api/chronicle', '/api/usage', '/api/week', '/api/world', '/api/tavern', '/api/buy', '/api/sell', '/api/forge', '/api/feats', '/api/equip', '/api/victory']);

const cookie = (header = '') => header.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

export function createRemote({ phone, phones, verifier = createAccessVerifier, now = Date.now }) {
  let cached; // le vérificateur garde les clés : on ne le refait que si le réglage change
  const verifierFor = (config) => {
    const key = JSON.stringify([config.team, config.aud, config.email]);
    if (cached?.key !== key) cached = { key, value: verifier(config) };
    return cached.value;
  };

  // Ce que les deux portes ont en commun : l'origine, puis le téléphone, revérifiables après chaque attente.
  const wrongOrigin = ({ method, headers: { host, origin } }) => origin !== `https://${host}` && (origin || method !== 'GET');
  const grant = (req, config, expiresAt) => {
    const token = cookie(req.headers.cookie);
    const deviceId = phones.check(token);
    // Tout peut changer pendant une attente : on redemande avant d'agir, et tant qu'un flux reste ouvert.
    const valid = () => phone() === config && now() < expiresAt && (!deviceId || phones.check(token) === deviceId);
    return expiresAt && valid() ? { deviceId, token, expiresAt, valid } : { status: 403 };
  };

  return {
    // Réseau local : pas d'Access, mais une adresse privée et un nom que le desk reconnaît.
    admitLan(req, hosts) {
      const config = phone();
      if (!config?.enabled || config.mode !== 'local' || !phones || !isPrivate(req.socket.remoteAddress)) return { status: 403 };
      if (!hosts.includes(req.headers.host) || wrongOrigin(req)) return { status: 403 };
      return grant(req, config, Infinity);
    },
    isRemote: (headers) => MARKERS.some((name) => name in headers) || Boolean(phone()?.host && headers.host === phone().host),
    async admit(req) {
      const config = phone();
      if (!config?.enabled || config.mode === 'local' || !phones || req.headers.host !== config.host) return { status: 403 };
      // Un navigateur annonce toujours son origine quand il écrit : son absence est suspecte.
      if (wrongOrigin(req)) return { status: 403 };
      return grant(req, config, await verifierFor(config).verify(req.headers['cf-access-jwt-assertion']));
    },
  };
}
