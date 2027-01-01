import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createHookHandler, buildSnapshot } from './hooks.js';
import { createAdapters } from './adapters.js';
import { createSettings } from './settings.js';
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
  '/grid.js': ['grid.js', 'text/javascript'],
  '/swipe.js': ['swipe.js', 'text/javascript'],
  '/new-agent.js': ['new-agent.js', 'text/javascript'],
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

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // On continue de lire sans garder, pour que le client reçoive bien le 413.
    if (size <= BODY_LIMIT) chunks.push(chunk);
  }
  if (size > BODY_LIMIT) return { status: 413 };
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return value && typeof value === 'object' ? { value } : { status: 400 };
  } catch {
    return { status: 400 };
  }
}

const CODE_TTL_MS = 10 * 60000;

export function startServer({ port = 4517, token, registry, pending, forceStop, settings = createSettings(), hooks, chronicle, world, usage, week, tavern, buy, openFolder, launcher, folders, canLaunch = async () => false, now = Date.now }) {
  const viewers = new Set();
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

  const snapshot = () => buildSnapshot(registry, pending, handler.queued);
  const frame = () => `data: ${JSON.stringify({ ...snapshot(), holdSeconds: settings.holdSeconds, levels: settings.levels })}\n\n`;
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

  function openStream(res) {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
    res.write(frame());
    viewers.add(res);
    const heartbeat = setInterval(() => res.write(': vivant\n\n'), 15000);
    res.on('close', () => {
      clearInterval(heartbeat);
      viewers.delete(res);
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
    '/api/settings': async (body) => ({ ok: await setHold(body.holdSeconds) }),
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
    '/api/buy': (body) => (buy ? { ok: buy(body.item), ...tavern() } : { ok: false }),
    // Seul l'identifiant vient de la page : le chemin est celui que le desk connaît.
    '/api/open': (body) => {
      const agent = registry.get(body.sessionId);
      return agent && openFolder ? openFolder(agent) : { ok: false };
    },
    '/api/force-stop': (body) => force(body.sessionId),
    '/api/seen': (body) => {
      registry.markSeen(body.sessionId);
      return { ok: true };
    },
  };

  async function route(req, res) {
    // Contre le DNS rebinding et les requêtes venant d'un autre site.
    if (req.headers.host !== host) return send(res, 403);
    const { origin } = req.headers;
    if (origin && origin !== `http://${host}`) return send(res, 403);
    const url = new URL(req.url, `http://${host}`);

    if (req.method === 'GET') {
      if (url.pathname === '/events') {
        return sameToken(url.searchParams.get('token'), token) ? openStream(res) : send(res, 401);
      }
      const file = Object.hasOwn(FILES, req.url) && FILES[req.url];
      if (!file) return send(res, 404);
      const content = await readFile(new URL(file[0], PUBLIC)).catch(() => null);
      return content ? send(res, 200, content, file[1]) : send(res, 404);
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

  const server = http.createServer((req, res) => {
    route(req, res).catch((error) => {
      console.error(`Erreur sur ${req.method} : ${error.message}`);
      if (!res.headersSent) send(res, 500);
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      host = `127.0.0.1:${server.address().port}`;
      resolve({
        url: `http://${host}`,
        createCode,
        snapshot,
        // Pour la carte branchée en USB, qui décide sans passer par HTTP.
        handler,
        // Les mêmes actions que les routes /api, pour l'écran 4 pouces.
        controls: { setHold, forceStop: force, markSeen: (id) => registry.markSeen(id) },
        close: () => new Promise((done) => {
          server.close(done);
          server.closeAllConnections();
        }),
      });
    });
  });
}
