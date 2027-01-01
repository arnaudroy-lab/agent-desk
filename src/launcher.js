// Agents lancés par le desk : Claude sans terminal, dont seul le desk tient l'entrée.
import { spawn as nodeSpawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';

const MESSAGE_LIMIT = 4000;
const ERROR_LINES = 5;
// Le temps de lire une erreur ou de copier la commande de reprise.
const KEEP_MS = 10 * 60000;
// Après la fin du processus, le temps de recevoir ses dernières lignes d'erreur.
const GRACE_MS = 500;
// Filet pour une demande qu'aucun hook n'accompagne : un peu après leur délai de 10 minutes.
const ASK_MS = 610000;
// Un hook qui s'abstient aussitôt précède de très peu la demande correspondante.
const EARLY_MS = 5000;
const REFUSAL = { behavior: 'deny', message: 'Sans réponse depuis Agent Desk' };

export function createLauncher({ registry, spawn = nodeSpawn, env = process.env, newId = randomUUID, now = Date.now, limit = 4, graceMs = GRACE_MS, askMs = ASK_MS }) {
  const agents = new Map(); // session → { child, running, open, error }
  const running = () => [...agents.values()].filter((a) => a.running);

  const show = (id) => {
    const agent = agents.get(id);
    // « ending » : « Terminer » est demandé mais le processus vit encore, on ne peut plus lui écrire.
    registry.annotate(id, { launched: { running: agent.running, error: agent.error, ...(agent.running && !agent.open && { ending: true }) } });
  };

  const clean = (text) => {
    const value = typeof text === 'string' ? text.trim() : '';
    return value && value.length <= MESSAGE_LIMIT ? value : null;
  };

  function write(agent, text) {
    if (!agent?.running || !agent.open || !agent.child.stdin.writable) return false;
    agent.child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`);
    return true;
  }

  const send = (agent, message) => {
    if (agent.running && agent.child.stdin.writable) agent.child.stdin.write(`${JSON.stringify(message)}\n`);
  };
  const reply = (agent, requestId, body) => send(agent, { type: 'control_response', response: { request_id: requestId, ...body } });
  function refuseAsked(agent, requestId) {
    clearTimeout(agent.asked.get(requestId)?.timer);
    agent.asked.delete(requestId);
    reply(agent, requestId, { subtype: 'success', response: REFUSAL });
  }
  const forget = (agent, requestId) => {
    clearTimeout(agent.asked.get(requestId)?.timer);
    agent.asked.delete(requestId);
  };

  // Claude demande par la sortie en même temps qu'il appelle le hook, et le premier qui répond gagne :
  // le desk ne répond donc ici que lorsque son hook s'est abstenu.
  function control(agent, { request_id: requestId, request }) {
    if (request?.subtype !== 'can_use_tool') return reply(agent, requestId, { subtype: 'error', error: 'Demande non prise en charge' });
    const { tool_name: tool, input } = request;
    const early = agent.passed.findIndex((p) => p.until > now() && p.tool === tool && isDeepStrictEqual(p.input, input));
    if (early >= 0) {
      agent.passed.splice(early, 1);
      return refuseAsked(agent, requestId);
    }
    const timer = setTimeout(() => refuseAsked(agent, requestId), askMs);
    timer.unref?.();
    agent.asked.set(requestId, { tool, input, timer });
  }

  // Pourquoi un lancement serait refusé : à savoir avant de créer un dossier pour lui.
  const refusal = (prompt) => {
    if (!clean(prompt)) return `message vide ou de plus de ${MESSAGE_LIMIT} caractères`;
    return running().length >= limit ? 'quatre agents au plus' : null;
  };

  function launch(cwd, prompt) {
    const error = refusal(prompt);
    if (error) return { ok: false, error };
    const text = clean(prompt);
    const id = newId();
    // Une clé d'API présente dans l'environnement serait facturée à la place de l'abonnement.
    const { ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ...clear } = env;
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'manual', '--permission-prompt-tool', 'stdio', '--session-id', id];
    let child;
    try {
      child = spawn('claude', args, { cwd, env: clear });
    } catch (error) {
      return { ok: false, error: error.message };
    }
    const agent = { child, running: true, open: true, error: null, asked: new Map(), passed: [] };
    agents.set(id, agent);

    let stderr = '';
    let failure = null;
    const finish = (code) => {
      if (!agent.running) return;
      agent.running = false;
      for (const requestId of [...agent.asked.keys()]) forget(agent, requestId);
      agent.error ??= failure ?? (code ? stderr.trim().split('\n').slice(-ERROR_LINES).join('\n') || `arrêt avec le code ${code}` : null);
      // Dit d'abord : tant qu'il tourne, le registre refuse de retirer l'agent.
      show(id);
      // Sans ce signal, un processus mort sans prévenir resterait « au travail ».
      registry.applyHook({ hook_event_name: 'SessionEnd', session_id: id, cwd });
      registry.annotate(id, { keepUntil: now() + KEEP_MS });
    };
    child.stderr.on('data', (chunk) => (stderr = `${stderr}${chunk}`.slice(-4000)));
    // La sortie doit être lue, sinon le tube se remplit et Claude se bloque.
    createInterface({ input: child.stdout }).on('line', (line) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (event?.type === 'control_request') return control(agent, event);
      if (event?.type === 'control_cancel_request') return forget(agent, event.request_id);
      if (event?.type !== 'result') return;
      agent.error = event.is_error ? String(event.result ?? event.subtype).slice(0, 1000) : null;
      show(id);
      // Un tour peut finir sans hook « Stop » (après « Arrêter ») : la sortie de Claude fait alors foi.
      if (registry.get(id)?.status === 'working') registry.applyHook({ hook_event_name: event.is_error ? 'StopFailure' : 'Stop', session_id: id, cwd });
    });
    // Écrire à un processus qui vient de finir ne doit pas faire tomber le desk.
    child.stdin.on('error', () => {});
    child.on('error', (error) => {
      failure = error.code === 'ENOENT' ? 'claude introuvable : est-il installé ?' : error.message;
      finish(1);
    });
    child.on('close', finish);
    // « close » attend aussi les descendants qui ont hérité de la sortie : un serveur laissé là le retiendrait.
    child.on('exit', (code) => setTimeout(() => finish(code), graceMs).unref?.());

    registry.applyHook({ hook_event_name: 'SessionStart', session_id: id, cwd });
    show(id);
    write(agent, text);
    return { ok: true, sessionId: id };
  }

  return {
    launch,
    refusal,
    // En cours seulement : reprise dans un terminal, la session n'est plus à nous.
    owns: (id) => Boolean(agents.get(id)?.running),
    send(id, text) {
      const value = clean(text);
      if (!value || !write(agents.get(id), value)) return false;
      // Aucun hook n'arrive avant la première action : la tuile doit réagir tout de suite.
      registry.resume(id);
      return true;
    },
    refuse(id, tool, input, { immediate = false } = {}) {
      const agent = agents.get(id);
      if (!agent?.running) return;
      const found = [...agent.asked].find(([, a]) => a.tool === tool && isDeepStrictEqual(a.input, input));
      if (found) return refuseAsked(agent, found[0]);
      // Seulement pour une abstention immédiate : après coup, la demande a déjà été tranchée.
      if (immediate) agent.passed = [...agent.passed.filter((p) => p.until > now()), { tool, input, until: now() + EARLY_MS }];
    },
    end(id) {
      const agent = agents.get(id);
      if (!agent?.running || !agent.open) return false;
      agent.open = false;
      agent.child.stdin.end();
      show(id);
      return true;
    },
    kill(id) {
      const agent = agents.get(id);
      if (!agent?.running) return { ok: false, error: 'agent déjà terminé' };
      return agent.child.kill('SIGTERM') === false ? { ok: false, error: 'processus introuvable' } : { ok: true };
    },
    killAll: () => running().forEach((agent) => agent.child.kill('SIGTERM')),
  };
}
