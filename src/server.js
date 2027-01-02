import http from 'node:http';
import { titleIdOf, titleOf } from '../public/arenas.js';
import { basename } from 'node:path';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createHookHandler, buildSnapshot } from './hooks.js';
import { createAdapters } from './adapters.js';
import { createSettings, resolveLanguage } from './settings.js';
import { createRemote, REMOTE_ACTIONS, COOKIE } from './remote.js';
import { STAGES, imagePath, framePaths, toolPaths } from '../public/sprite.js';

// Large : un hook contient le fichier entier quand Claude en écrit un.
const BODY_LIMIT = 10 * 1024 * 1024;
const PUBLIC = new URL('../public/', import.meta.url);
// Liste blanche : aucun chemin venant de la requête ne touche le disque.
const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/sprite.js': ['sprite.js', 'text/javascript'],
  '/levels.js': ['levels.js', 'text/javascript'],
  '/team.js': ['team.js', 'text/javascript'],
  '/text.js': ['text.js', 'text/javascript'],
  ...Object.fromEntries(['index', 'fr', 'en'].map((name) => [`/i18n/${name}.js`, [`i18n/${name}.js`, 'text/javascript']])),
  '/grid.js': ['grid.js', 'text/javascript'],
  '/swipe.js': ['swipe.js', 'text/javascript'],
  '/new-agent.js': ['new-agent.js', 'text/javascript'],
  '/phone.js': ['phone.js', 'text/javascript'],
  '/qr.js': ['qr.js', 'text/javascript'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icon-180.png': ['icon-180.png', 'image/png'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/style.css': ['style.css', 'text/css'],
  '/levelup.css': ['levelup.css', 'text/css'],
  '/saga.js': ['saga.js', 'text/javascript'],
  '/alerts.js': ['alerts.js', 'text/javascript'],
  '/tavern.js': ['tavern.js', 'text/javascript'],
  '/tavern.webp': ['tavern.webp', 'image/webp'],
  '/chronicle.js': ['chronicle.js', 'text/javascript'],
  '/boss.js': ['boss.js', 'text/javascript'],
  '/duel.js': ['duel.js', 'text/javascript'],
  '/world.js': ['world.js', 'text/javascript'],
  '/map.webp': ['map.webp', 'image/webp'],
  '/arena.webp': ['arena.webp', 'image/webp'],
  '/lands.webp': ['lands.webp', 'image/webp'],
  '/monsters.webp': ['monsters.webp', 'image/webp'],
  '/sword-hero.webp': ['sword-hero.webp', 'image/webp'],
  '/sword-foe.webp': ['sword-foe.webp', 'image/webp'],
  '/loot.js': ['loot.js', 'text/javascript'],
  '/shop.js': ['shop.js', 'text/javascript'],
  '/shop-view.js': ['shop-view.js', 'text/javascript'],
  '/gear.js': ['gear.js', 'text/javascript'],
  '/arenas.js': ['arenas.js', 'text/javascript'],
  '/regions.js': ['regions.js', 'text/javascript; charset=utf-8'],
  '/places.webp': ['places.webp', 'image/webp'],
  '/sites.webp': ['sites.webp', 'image/webp'],
  '/pantheon.js': ['pantheon.js', 'text/javascript; charset=utf-8'],
  '/feats.js': ['feats.js', 'text/javascript; charset=utf-8'],
  '/rewards.webp': ['rewards.webp', 'image/webp'],
  '/sound.js': ['sound.js', 'text/javascript; charset=utf-8'],
  '/sound-pane.js': ['sound-pane.js', 'text/javascript; charset=utf-8'],
  '/trophies.webp': ['trophies.webp', 'image/webp'],
  '/region-forest.webp': ['region-forest.webp', 'image/webp'],
  '/region-mountains.webp': ['region-mountains.webp', 'image/webp'],
  '/region-volcano.webp': ['region-volcano.webp', 'image/webp'],
  '/region-lake.webp': ['region-lake.webp', 'image/webp'],
  '/region-desert.webp': ['region-desert.webp', 'image/webp'],
  '/region-yard.webp': ['region-yard.webp', 'image/webp'],
  '/region-plains.webp': ['region-plains.webp', 'image/webp'],
  '/region-crypt.webp': ['region-crypt.webp', 'image/webp'],
  '/arena-forest.webp': ['arena-forest.webp', 'image/webp'],
  '/arena-crypt.webp': ['arena-crypt.webp', 'image/webp'],
  '/arena-volcano.webp': ['arena-volcano.webp', 'image/webp'],
  '/foes-forest.webp': ['foes-forest.webp', 'image/webp'],
  '/foes-crypt.webp': ['foes-crypt.webp', 'image/webp'],
  '/foes-volcano.webp': ['foes-volcano.webp', 'image/webp'],
  '/equip.webp': ['equip.webp', 'image/webp'],
  '/report.js': ['report.js', 'text/javascript'],
  '/decos.webp': ['decos.webp', 'image/webp'],
  '/loot.webp': ['loot.webp', 'image/webp'],
  '/celebrate.js': ['celebrate.js', 'text/javascript'],
  '/companions.html': ['companions.html', 'text/html'],
  '/companions.js': ['companions.js', 'text/javascript'],
  '/companions.css': ['companions.css', 'text/css'],
  ...Object.fromEntries([...STAGES.flatMap((stage) => [imagePath(stage), ...framePaths(stage)]), ...toolPaths()]
    .map((path) => [path, [path.slice(1), 'image/png']])),
};

const send = (res, status, body = '', type = 'application/json') => {
  // Un jeu de caractères n'a pas de sens pour une image.
  res.writeHead(status, { 'content-type': type.startsWith('image/') ? type : `${type}; charset=utf-8`, 'cache-control': 'no-store' });
  res.end(body);
};
const json = (res, value) => send(res, 200, JSON.stringify(value));

function sameToken(given, expected) {
  const a = Buffer.from(given ?? '');
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(req, limit = BODY_LIMIT, cut = false) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // On continue de lire sans garder, pour que le client reçoive bien le 413.
    if (size <= limit) chunks.push(chunk);
    // Depuis l'extérieur, on coupe : lire sans fin occuperait le desk pour un inconnu.
    else if (cut) return { status: 413 };
  }
  if (size > limit) return { status: 413 };
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return value && typeof value === 'object' ? { value } : { status: 400 };
  } catch {
    return { status: 400 };
  }
}

const CODE_TTL_MS = 10 * 60000;

export function startServer({ port = 4517, token, registry, pending, forceStop, settings = createSettings(), hooks, chronicle, world, usage, week, tavern, buy, sell, sellCommons, lootOf, forge, feats, equip, gearOf, ownedGear, victory, cleared, titlesOf, openFolder, launcher, folders, canLaunch = async () => false, phones, verifier, lan, heartbeatMs = 15000, now = Date.now, systemLang = 'fr' }) {
  const viewers = new Set();
  const distant = new Map(); // flux d'un téléphone → son identifiant
  const cut = (match) => {
    for (const [res, deviceId] of distant) if (match(deviceId)) res.destroy();
  };
  // Toujours présente, même sans téléphone : une requête venue d'un tunnel est alors refusée.
  const remote = createRemote({ phone: () => settings.phone, phones, verifier, now });
  phones?.onRemove((id) => cut((deviceId) => deviceId === id));
  // broadcast est défini plus bas : la flèche le résout au moment de l'appel.
  const handler = createHookHandler({ registry, pending, hasViewers: () => viewers.size > 0, onChange: () => broadcast(), holdSeconds: () => settings.holdSeconds, isLaunched: (id) => Boolean(launcher?.owns(id)), onPassed: (...passed) => launcher.refuse(...passed) });
  // Les processus lancés par le desk ne figurent pas forcément dans la liste des sessions.
  const force = (id) => (launcher?.owns(id) ? launcher.kill(id) : forceStop(id));
  let host;
  const adapters = createAdapters();
  // Le lien finit dans l'historique du navigateur, lisible par un agent :
  // il ne porte qu'un code à usage unique, échangé contre le jeton.
  const codes = new Map(); // code → expiration
  const createCode = () => {
    const code = randomBytes(18).toString('base64url');
    codes.set(code, now() + CODE_TTL_MS);
    return code;
  };

  // Le même nom de projet que dans les quêtes : c'est lui qui porte l'équipement.
  const snapshot = () => {
    const view = buildSnapshot(registry, pending, handler.queued);
    if (gearOf) view.agents = view.agents.map((agent) => ({ ...agent, gear: gearOf(basename(agent.cwd ?? '') || agent.name) }));
    // L'identifiant de session : le butin vit dans le journal de la session, pas dans celui du projet.
    if (lootOf) view.agents = view.agents.map((agent) => ({ ...agent, loot: lootOf(agent.id) }));
    if (titlesOf) view.agents = view.agents.map((agent) => {
      const won = titlesOf(basename(agent.cwd ?? '') || agent.name);
      // L'identifiant laisse la page nommer le titre ; le texte sert à ce qui ne traduit pas encore.
      return { ...agent, title: titleOf(won), titleId: titleIdOf(won) };
    });
    // Avec le flux : un achat fait ailleurs paraît dans une fiche déjà ouverte.
    if (ownedGear) view.owned = ownedGear();
    if (cleared) view.cleared = cleared();
    return view;
  };
  const frame = () => `data: ${JSON.stringify({ ...snapshot(), holdSeconds: settings.holdSeconds, levels: settings.levels, language: settings.language, lang: resolveLanguage(settings.language, systemLang) })}\n\n`;
  let scheduled = false;
  // Regroupe les changements d'un même tour en un seul envoi.
  const broadcast = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const data = frame();
      for (const res of viewers) res.write(data);
    });
  };
  registry.onChange(broadcast);
  pending.onChange(broadcast);

  function openStream(res, gate) {
    // Parti pendant la vérification : « close » est déjà passé, il resterait spectateur à jamais.
    if (res.destroyed) return;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
    res.write(frame());
    viewers.add(res);
    if (gate) distant.set(res, gate.deviceId);
    // Retrait, extinction ou expiration : le flux ne survit à aucun.
    const heartbeat = setInterval(() => (gate && !gate.valid() ? res.destroy() : res.write(': vivant\n\n')), heartbeatMs);
    const expiry = gate && setTimeout(() => res.destroy(), Math.min(gate.expiresAt - now(), 2 ** 31 - 1));
    res.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(expiry);
      viewers.delete(res);
      distant.delete(res);
      // Plus personne pour répondre : on rend les demandes à Claude.
      if (!viewers.size) pending.releaseWhere(() => true);
    });
  }

  async function setHold(seconds) {
    const ok = await settings.setHold(seconds);
    if (ok && !seconds) pending.releaseWhere((item) => item.kind === 'reply');
    if (ok) broadcast();
    return ok;
  }

  const actions = {
    '/api/decide': (body) => ({ ok: handler.decide(body.id, body.decision) }),
    '/api/message': (body) => ({ ok: launcher?.owns(body.sessionId) ? launcher.send(body.sessionId, body.text) : handler.message(body.sessionId, body.text) }),
    '/api/folders': async () => (folders ? { ok: true, ready: await canLaunch(), folders: await folders.list() } : { ok: false }),
    // La page ne donne qu'un numéro : le chemin est celui que le desk a lui-même enregistré.
    '/api/launch': async (body) => {
      if (!launcher || !folders) return { ok: false };
      if (!(await canLaunch())) return { ok: false, error: 'hooks Claude non installés' };
      const { newProject } = body;
      if (newProject) {
        const error = launcher.refusal(body.prompt);
        if (error) return { ok: false, error };
        const plan = await folders.plan(newProject.parentOf, newProject.name);
        if (!plan.ok) return plan;
        // Vide, le dossier n'a rien à exécuter ; sauf ce qu'il hérite de ceux qui l'entourent.
        if (plan.inherits && body.approve !== true) return { ok: false, needsApproval: true, path: plan.path };
        const made = await folders.create(plan.path);
        return made.ok ? launcher.launch(made.path, body.prompt) : made;
      }
      const folder = await folders.resolve(body.folderId);
      if (!folder.ok) return folder;
      if (!folder.approved) {
        if (body.approve !== true) return { ok: false, needsApproval: true, path: folder.path };
        await folders.approve(body.folderId);
      }
      return launcher.launch(folder.path, body.prompt);
    },
    '/api/end': (body) => ({ ok: Boolean(launcher?.end(body.sessionId)) }),
    '/api/settings': async (body) => {
      if (body.language === undefined) return { ok: await setHold(body.holdSeconds) };
      const ok = await settings.setLanguage(body.language);
      if (ok) broadcast();
      return { ok };
    },
    '/api/levels': async (body) => {
      const ok = await settings.setLevels(body.tool, body.levels);
      if (ok) broadcast();
      return { ok };
    },
    // Sans action : simple consultation. La liste revient toujours à jour avec la réponse.
    '/api/hooks': async (body) => {
      if (!hooks) return { ok: false };
      const result = body.action ? await hooks.set(body.tool, body.action) : { ok: true };
      return { ...result, hooks: await hooks.list() };
    },
    '/api/stop': (body) => {
      if (!registry.get(body.sessionId)) return { ok: false };
      handler.stop(body.sessionId);
      return { ok: true };
    },
    '/api/chronicle': (body) => (chronicle ? { ok: true, ...chronicle(Number(body.since) || 0) } : { ok: false }),
    '/api/world': () => (world ? { ok: true, lands: world() } : { ok: false }),
    '/api/usage': () => (usage ? { ok: true, ...usage() } : { ok: false }),
    '/api/week': () => (week ? { ok: true, ...week() } : { ok: false }),
    '/api/tavern': () => (tavern ? { ok: true, ...tavern() } : { ok: false }),
    // La boutique revient avec la réponse : l'écran se met à jour sans second appel.
    '/api/buy': (body) => {
      if (!buy) return { ok: false };
      const ok = buy(body.item);
      if (ok) broadcast();
      return { ok, ...tavern() };
    },
    // Seule l'identité de l'objet vient de la page : sa valeur, le serveur la calcule.
    '/api/sell': (body) => {
      if (!sell || !sellCommons) return { ok: false };
      const ok = body.commons === true ? sellCommons() > 0 : typeof body.id === 'string' && Number.isFinite(body.started) && sell(body.id, body.started);
      if (ok) broadcast();
      return { ok, ...tavern() };
    },
    '/api/forge': (body) => {
      if (!forge) return { ok: false };
      const ok = typeof body.id === 'string' && forge(body.id);
      if (ok) broadcast();
      return { ok, ...tavern() };
    },
    '/api/feats': () => (feats ? { ok: true, ...feats() } : { ok: false }),
    '/api/victory': (body) => {
      const ok = Boolean(victory?.(body.arena, body.project));
      if (ok) broadcast();
      return { ok };
    },
    '/api/equip': (body) => {
      if (!equip) return { ok: false };
      const ok = equip(body.project, body.slot, body.item);
      if (ok) broadcast();
      return { ok, ...tavern() };
    },
    // Seul l'identifiant vient de la page : le chemin est celui que le desk connaît.
    '/api/open': (body) => {
      const agent = registry.get(body.sessionId);
      return agent && openFolder ? openFolder(agent) : { ok: false };
    },
    // Réservées au Mac : absentes de la liste du téléphone.
    '/api/phone': async (body) => {
      if (!phones) return { ok: false };
      if (body.phone === undefined) return { ok: true, phone: settings.phone, devices: phones.list(), lan: lan?.info() ?? null, ...(lanError && { lanError }) };
      try {
        const ok = await settings.setPhone(body.phone);
        // Éteint ou réglé autrement : les téléphones connectés doivent repasser la porte.
        if (!ok) return { ok, error: 'réglage incomplet ou mal formé' };
        cut(() => true);
        const failure = await syncLan();
        return failure ? { ok: false, error: failure } : { ok };
      } catch (error) {
        // Le réglage est déjà changé en mémoire : on coupe, et on prévient qu'un redémarrage l'oublierait.
        cut(() => true);
        await syncLan();
        return { ok: false, error: `réglage appliqué mais non enregistré : ${error.message}` };
      }
    },
    '/api/phone/code': () => (phones && settings.phone?.enabled ? { ok: true, code: phones.createCode() } : { ok: false, error: 'accès téléphone éteint' }),
    '/api/phone/remove': async (body) => ({ ok: Boolean(await phones?.remove(body.id)) }),
    '/api/force-stop': (body) => force(body.sessionId),
    '/api/seen': (body) => {
      registry.markSeen(body.sessionId);
      return { ok: true };
    },
  };

  async function serveFile(req, res) {
    const file = Object.hasOwn(FILES, req.url) && FILES[req.url];
    if (!file) return send(res, 404);
    const content = await readFile(new URL(file[0], PUBLIC)).catch(() => null);
    return content ? send(res, 200, content, file[1]) : send(res, 404);
  }

  // Depuis le tunnel : jamais de hook, jamais le jeton du Mac, et seulement les actions prévues.
  async function routeRemote(req, res, admit) {
    // Un autre sous-domaine ne doit pas pouvoir encadrer la page pour piéger un clic sur « Autoriser ».
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "frame-ancestors 'none'");
    const gate = await admit();
    if (gate.status) return send(res, gate.status);
    const { pathname } = new URL(req.url, 'http://desk');
    if (req.method === 'GET') {
      if (pathname !== '/events') return serveFile(req, res);
      return gate.deviceId ? openStream(res, gate) : send(res, 401);
    }
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) return send(res, 403);
    const pairing = pathname === '/api/session';
    if (!pairing && !REMOTE_ACTIONS.has(pathname)) return send(res, 403);
    if (!pairing && !gate.deviceId) return send(res, 401);
    // Sans association, seul un code est attendu.
    const { value, status } = await readBody(req, gate.deviceId ? 256 * 1024 : 4096, true);
    if (status) return send(res, status);
    // Le corps a pu traîner : le téléphone retiré entre-temps n'agit plus.
    if (!gate.valid()) return send(res, 403);
    if (!pairing) return json(res, await actions[pathname](value));
    const keep = (token) => res.setHeader('set-cookie', `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000`);
    if (value.code === undefined) {
      // 30 jours sans usage, et non 30 jours après l'association.
      if (gate.deviceId) keep(gate.token);
      return json(res, { remote: true, paired: Boolean(gate.deviceId) });
    }
    const result = await phones.pair(value.code, req.socket.remoteAddress);
    if (!result.ok) return json(res, { ok: false, remote: true, paired: Boolean(gate.deviceId), error: result.error });
    keep(result.token);
    return json(res, { ok: true, remote: true, paired: true });
  }

  async function route(req, res) {
    if (remote.isRemote(req.headers)) return routeRemote(req, res, () => remote.admit(req));
    // Contre le DNS rebinding et les requêtes venant d'un autre site.
    if (req.headers.host !== host) return send(res, 403);
    const { origin } = req.headers;
    if (origin && origin !== `http://${host}`) return send(res, 403);
    const url = new URL(req.url, `http://${host}`);

    if (req.method === 'GET') {
      if (url.pathname === '/events') {
        return sameToken(url.searchParams.get('token'), token) ? openStream(res) : send(res, 401);
      }
      return serveFile(req, res);
    }

    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) return send(res, 403);
    const isHook = url.pathname === '/hook';
    // Claude n'envoie pas d'Origin : en avoir un trahit un navigateur.
    if (isHook && origin) return send(res, 403);
    const isExchange = url.pathname === '/api/session';
    const action = Object.hasOwn(actions, url.pathname) && actions[url.pathname];
    if (!isHook && !isExchange && !action) return send(res, 404);
    if (action && !sameToken(req.headers['x-desk-token'], token)) return send(res, 401);

    const { value, status } = await readBody(req);
    if (status) return send(res, status);
    if (action) return json(res, await action(value));
    if (isExchange) {
      const expires = codes.get(value.code);
      codes.delete(value.code);
      return expires > now() ? json(res, { token }) : send(res, 401);
    }

    // Claude parle au desk directement ; Codex et Cursor passent par le relais, qui nomme l'outil.
    const tool = url.searchParams.get('tool');
    const translated = tool ? adapters.translate(tool, value) : { events: [value], respond: (output) => output };
    if (translated.usage) registry.addUsage(translated.usage);
    const [first, ...others] = translated.events;
    if (!first) return json(res, {});
    const { abort } = handler.handle(first, (output) => json(res, translated.respond(output)));
    // Les événements déduits (fin d'un sous-agent) n'attendent aucune réponse.
    for (const event of others) handler.handle(event, () => {});
    res.on('close', () => {
      if (!res.writableEnded) abort();
    });
  }

  const guarded = (run) => (req, res) => {
    run(req, res).catch((error) => {
      console.error(`Erreur sur ${req.method} : ${error.message}`);
      if (!res.headersSent) send(res, 500);
    });
  };
  const server = http.createServer(guarded(route));
  // Tout ce qui arrive par le réseau local est distant par construction : il n'atteint jamais « route ».
  const fromLan = guarded((req, res) => routeRemote(req, res, async () => remote.admitLan(req, lan.hosts())));
  // Le second port n'existe que dans ce mode. Rend la raison d'un échec, sans empêcher le desk de tourner.
  let lanError = null;
  async function syncLan() {
    const wanted = Boolean(phones && settings.phone?.enabled && settings.phone.mode === 'local');
    try {
      await (wanted ? lan?.start(fromLan) : lan?.stop());
      lanError = null;
      return null;
    } catch (error) {
      console.error(`Accès local non ouvert : ${error.message}`);
      lanError = `accès local non ouvert : ${error.message}`;
      return lanError;
    }
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', async () => {
      host = `127.0.0.1:${server.address().port}`;
      await syncLan();
      resolve({
        url: `http://${host}`,
        createCode,
        snapshot,
        // Pour la carte branchée en USB, qui décide sans passer par HTTP.
        handler,
        // Les mêmes actions que les routes /api, pour l'écran 4 pouces.
        controls: { setHold, forceStop: force, markSeen: (id) => registry.markSeen(id) },
        close: async () => {
          await lan?.stop();
          await new Promise((done) => {
            server.close(done);
            server.closeAllConnections();
          });
        },
      });
    });
  });
}
