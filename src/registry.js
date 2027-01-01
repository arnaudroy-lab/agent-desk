import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const STATUS_FROM_LIST = { busy: 'working', idle: 'idle', waiting: 'waiting' };
const ACTIVITY_LIMIT = 120;
const MOODS = {
  Read: 'read', Grep: 'read', Glob: 'read', Edit: 'edit', Write: 'edit', NotebookEdit: 'edit',
  WebFetch: 'web', WebSearch: 'web', Agent: 'delegate', Task: 'delegate', apply_patch: 'edit', collaborationspawn_agent: 'delegate',
};

function describe(event) {
  const input = event.tool_input ?? {};
  const detail = input.command ?? input.file_path ?? input.url ?? input.pattern ?? '';
  return `${event.tool_name} ${detail}`.trim().slice(0, ACTIVITY_LIMIT);
}

// Claude annonce la fin d'une commande en arrière-plan comme un message : l'utilisateur n'y est pour rien.
export const isTaskNotice = (event) => typeof event.prompt === 'string' && event.prompt.startsWith('<task-notification>');

const DEED_OF_MOOD = { read: 'explore', web: 'explore', edit: 'forge', run: 'combat' };
// La chronique du jour se lit dans ces journaux : assez longs pour une grosse journée.
const QUESTS_MAX = 50;

// Le titre reste en mémoire seulement : la première ligne du message, jamais les balises d'une commande.
function questTitle(prompt) {
  const line = String(prompt ?? '').trim().split('\n')[0].trim();
  return !line || line.startsWith('<') ? 'Nouvelle quête' : line.slice(0, 60);
}

export function createRegistry({ now = Date.now, endedTtlMs = 60000 } = {}) {
  const agents = new Map();
  const listeners = [];

  // Les sous-agents finis restent lisibles jusqu'au message suivant ; le plafond borne un très long tour autonome.
  const DEPARTED_MAX = 30;
  function dropDeparted(agent) {
    if (!agent.departed.length) return false;
    agent.departed = [];
    return true;
  }
  const publicView = ({ listed, endedAt, helpers, departed, background, newTokens, deeds, quests, heardAt, ...agent }) => ({
    ...agent, quests: quests.map((quest) => ({ ...quest })), departed: [...departed], background: [...background.values()], subagents: helpers.size, helpers: [...helpers.values()].map((helper) => ({ ...helper })),
  });
  const list = () => [...agents.values()].map(publicView);
  const emit = () => listeners.forEach((fn) => fn());

  function ensure(id, cwd = '') {
    let agent = agents.get(id);
    if (!agent) {
      agent = { id, tool: 'claude', newTokens: 0, name: basename(cwd) || id, cwd, pid: null, status: 'idle', stopRequested: false, unseen: false, finishedAt: null, activity: '', updatedAt: now(), listed: false, endedAt: null, mood: null, helpers: new Map(), departed: [], background: new Map(), deeds: {}, quests: [], stuck: false, heardAt: null };
      agents.set(id, agent);
    }
    return agent;
  }

  // Ne met à jour (et ne notifie) que si une valeur change : la liste est relue toutes les 3 s.
  function assign(agent, changes) {
    const changed = Object.entries(changes).filter(([key, value]) => agent[key] !== value);
    if (!changed.length) return false;
    const before = agent.status;
    Object.assign(agent, Object.fromEntries(changed), { updatedAt: now() });
    // Un tour qui s'achève attend d'être regardé ; une interruption (mood nul) vient de l'utilisateur.
    if (agent.status === 'idle' && (before === 'working' || before === 'waiting') && changes.mood !== null) {
      Object.assign(agent, { unseen: true, finishedAt: now() });
    } else if (agent.status !== 'idle') agent.unseen = false;
    if (agent.status === 'ended') {
      agent.endedAt ??= now();
      agent.helpers.clear();
      agent.background.clear();
    } else agent.endedAt = null;
    return true;
  }

  const newHelper = (event) => ({ id: event.agent_id, type: event.agent_type ?? 'sous-agent', activity: '', actions: 0, startedAt: now() });

  // Les hooks d'un sous-agent portent son identifiant : on note ce que chacun fait.
  function trackHelper(agent, event) {
    if (!event.agent_id || event.hook_event_name !== 'PreToolUse') return false;
    const helper = agent.helpers.get(event.agent_id) ?? newHelper(event);
    const activity = describe(event);
    agent.helpers.set(helper.id, { ...helper, activity, actions: helper.actions + 1 });
    return true;
  }

  const earn = (agent, key, count = 1) => (agent.deeds[key] = (agent.deeds[key] ?? 0) + count);
  const openQuest = (agent) => {
    const quest = agent.quests.at(-1);
    return quest && quest.endedAt === null ? quest : null;
  };

  // Un message ouvre une quête, la fin du tour la referme. Rend vrai si la liste a changé.
  function trackQuest(agent, event, deed) {
    const name = event.hook_event_name;
    const quest = openQuest(agent);
    if (name === 'UserPromptSubmit' && !isTaskNotice(event) && !quest) {
      agent.quests = [...agent.quests, { title: questTitle(event.prompt), project: basename(agent.cwd) || agent.name, startedAt: now(), endedAt: null, team: 0, done: false, actions: 0, failures: 0 }].slice(-QUESTS_MAX);
      return true;
    }
    if (!quest) return false;
    if (name === 'PreToolUse') quest.actions++;
    // Le décompte naît à la première action : une quête d'un journal plus ancien n'en a pas.
    if (deed) (quest.deeds ??= {})[deed] = (quest.deeds[deed] ?? 0) + 1;
    if (name === 'PostToolUseFailure') quest.failures++;
    if (name !== 'Stop' && name !== 'Interrupt' && name !== 'StopFailure') return false;
    Object.assign(quest, { endedAt: now(), done: name === 'Stop' });
    if (quest.done) {
      earn(agent, 'quests');
      if (!quest.failures) earn(agent, 'clean');
    }
    return true;
  }

  // Commandes lancées en arrière-plan : elles tournent encore quand l'agent paraît au repos.
  function trackBackground(agent, event) {
    const tasks = agent.background;
    const before = [...tasks.keys()].join();
    const add = (id, command) => tasks.set(id, tasks.get(id) ?? { id, command: String(command ?? '').slice(0, ACTIVITY_LIMIT), startedAt: now() });
    const started = event.tool_response?.backgroundTaskId;
    if (event.hook_event_name === 'PostToolUse' && started) add(started, event.tool_input?.command);
    if (Array.isArray(event.background_tasks)) {
      // La liste donnée en fin de tour fait foi : une commande arrêtée sans avis disparaît ici.
      const running = event.background_tasks.filter((task) => task?.type === 'shell' && task.status === 'running');
      for (const id of [...tasks.keys()]) if (!running.some((task) => task.id === id)) tasks.delete(id);
      running.forEach((task) => add(task.id, task.command));
    }
    // L'avis de fin arrive comme un message automatique.
    const prompt = typeof event.prompt === 'string' ? event.prompt : '';
    if (isTaskNotice(event)) tasks.delete(prompt.match(/<task-id>([^<]+)<\/task-id>/)?.[1]);
    if (event.hook_event_name === 'SessionEnd') tasks.clear();
    return before !== [...tasks.keys()].join();
  }

  return {
    applyHook(event) {
      if (!event.session_id) return;
      const known = agents.has(event.session_id);
      const agent = ensure(event.session_id, event.cwd);
      const name = event.hook_event_name;
      // Tout événement est un signe de vie, même s'il ne change rien à l'affichage.
      // Sauf l'ouverture de session : elle n'annonce aucun travail, le silence qui suit est normal.
      agent.heardAt = name === 'SessionStart' ? null : now();
      if (agent.stuck) {
        agent.stuck = false;
        emit();
      }
      // Reprise dans un terminal après la fin du processus : la session redevient un agent ordinaire.
      if (agent.launched && !agent.launched.running && name === 'UserPromptSubmit') {
        agent.launched = null;
        agent.keepUntil = 0;
      }
      // Codex et Cursor n'ont pas de journal lu par le desk : l'outil et la dernière réponse viennent des hooks.
      if (event.tool) {
        agent.tool = event.tool;
        agent.updatedAt = now();
        if (name === 'Stop' && !event.agent_id && typeof event.last_assistant_message === 'string') {
          agent.reply = { text: event.last_assistant_message.slice(0, 4000), at: now() };
        }
      }
      // Un sous-agent peut démarrer ou finir alors que l'agent principal est au repos : son état ne change pas.
      if (name === 'SubagentStart' || name === 'SubagentStop') {
        const count = agent.helpers.size;
        if (name === 'SubagentStart') {
          agent.helpers.set(event.agent_id, newHelper(event));
          earn(agent, 'command');
          agent.deeds.squad = Math.max(agent.deeds.squad ?? 0, agent.helpers.size);
          const quest = openQuest(agent);
          if (quest) quest.team++;
        } else {
          const gone = agent.helpers.get(event.agent_id);
          if (gone) agent.departed = [...agent.departed, { ...gone, endedAt: now() }].slice(-DEPARTED_MAX);
          agent.helpers.delete(event.agent_id);
        }
        if (count !== agent.helpers.size || !known) emit();
        return;
      }
      // Après une interruption, les fins de sous-agents peuvent ne jamais arriver.
      if (name === 'Interrupt' && agent.helpers.size) {
        agent.helpers.clear();
        emit();
      }
      const helped = trackHelper(agent, event);
      const deed = name === 'PreToolUse' && DEED_OF_MOOD[MOODS[event.tool_name] ?? 'run'];
      if (deed) earn(agent, deed);
      const quested = trackQuest(agent, event, deed);
      const backgrounded = trackBackground(agent, event);
      if (name === 'UserPromptSubmit' && !isTaskNotice(event) && dropDeparted(agent)) emit();
      const changes = {};
      // Stop ne lève pas l'arrêt : un sous-agent en arrière-plan peut encore travailler.
      if (name === 'Stop' || name === 'Interrupt' || name === 'StopFailure') {
        Object.assign(changes, { status: 'idle', mood: name === 'Stop' ? 'done' : null });
      } else if (name === 'SessionEnd') {
        // Le lanceur sait si le processus vit encore ; n'importe quel programme peut envoyer ce hook.
        if (!agent.launched?.running) Object.assign(changes, { status: 'ended', stopRequested: false, mood: null });
      } else {
        changes.status = 'working';
        // Un nouveau message rend caduque une demande d'arrêt restée sans effet.
        if (name === 'UserPromptSubmit' && !isTaskNotice(event)) changes.stopRequested = false;
        if (name === 'PreCompact') changes.mood = 'compact';
        else if (name === 'PreToolUse' || name === 'PermissionRequest') changes.mood = MOODS[event.tool_name] ?? 'run';
        else changes.mood = 'think';
        if (event.tool_name) changes.activity = describe(event);
      }
      if (assign(agent, changes) || helped || backgrounded || quested || !known) emit();
    },

    // Compteurs de Codex et de Cursor, annoncés au fil de l'eau.
    addUsage({ id, tool, cwd, context, input, output, cacheRead, cacheWrite }) {
      const agent = ensure(id, cwd);
      const before = agent.detail ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      agent.tool = tool;
      agent.updatedAt = now();
      agent.newTokens += input + output;
      agent.detail = { input: before.input + input, output: before.output + output, cacheRead: before.cacheRead + cacheRead, cacheWrite: before.cacheWrite + cacheWrite };
      // Sans taille de contexte connue (Cursor), rien n'est affiché à ce titre.
      const tokens = context ?? agent.contextTokens ?? 0;
      const size = !tokens ? 0 : tokens > 200000 ? 1_000_000 : 200_000;
      Object.assign(agent, { contextTokens: tokens, contextSize: size, context: size ? tokens / size : 0 });
      emit();
    },

    // Au travail mais muet : commande interminable, ou session morte sans le dire.
    // Sans aucun hook reçu, le silence ne prouve rien : la session n'est peut-être pas branchée au desk.
    checkStuck(silentMs = 10 * 60000) {
      let changed = false;
      for (const agent of agents.values()) {
        if (agent.stuck || agent.status !== 'working' || agent.heardAt === null || now() - agent.heardAt < silentMs) continue;
        agent.stuck = changed = true;
      }
      if (changed) emit();
    },

    // Les quêtes d'avant le redémarrage reprennent leur place devant celles de cette fois-ci.
    restoreQuests(id, saved) {
      const agent = agents.get(id);
      if (!agent) return;
      const known = new Set(agent.quests.map((quest) => quest.startedAt));
      const missing = saved.filter((quest) => !known.has(quest.startedAt));
      if (!missing.length) return;
      agent.quests = [...missing, ...agent.quests].sort((a, b) => a.startedAt - b.startedAt).slice(-QUESTS_MAX);
      emit();
    },

    takeDeeds(id) {
      const agent = agents.get(id);
      const deeds = agent?.deeds ?? {};
      if (agent) agent.deeds = {};
      return deeds;
    },

    takeTokens(id) {
      const agent = agents.get(id);
      const tokens = agent?.newTokens ?? 0;
      if (agent) agent.newTokens = 0;
      return tokens;
    },

    // Ni Codex ni Cursor n'annoncent sûrement leur fermeture : un long silence au repos en tient lieu.
    expire(idleMs = 4 * 60 * 60000) {
      let changed = false;
      for (const agent of agents.values()) {
        const silent = agent.tool !== 'claude' && agent.status === 'idle' && now() - agent.updatedAt > idleMs;
        const over = agent.tool !== 'claude' && agent.endedAt !== null && now() - agent.endedAt > endedTtlMs;
        if (silent || over) changed = agents.delete(agent.id);
      }
      if (changed) emit();
    },

    syncSessions(sessions) {
      let changed = false;
      const seen = new Set();
      for (const session of sessions) {
        seen.add(session.sessionId);
        const known = agents.has(session.sessionId);
        const agent = ensure(session.sessionId, session.cwd);
        agent.listed = true;
        const changes = { pid: session.pid, cwd: session.cwd };
        // Pour un agent lancé ici, les hooks et sa sortie disent mieux où il en est.
        if (!agent.launched?.running) changes.status = STATUS_FROM_LIST[session.status] ?? 'idle';
        if (session.name) changes.name = session.name;
        else if (!known) changes.name = basename(session.cwd) || session.sessionId;
        changed = assign(agent, changes) || !known || changed;
      }
      for (const agent of agents.values()) {
        if (agent.launched?.running) continue;
        if (agent.listed && !seen.has(agent.id)) changed = assign(agent, { status: 'ended' }) || changed;
        // Un agent lancé par le desk reste un moment de plus, le temps de lire pourquoi il s'est arrêté.
        if (agent.endedAt !== null && now() - agent.endedAt > endedTtlMs && !(agent.keepUntil > now())) {
          agents.delete(agent.id);
          changed = true;
        }
      }
      if (changed) emit();
    },

    // Données d'affichage (niveau, contexte, place) : elles ne comptent pas comme une activité.
    annotate(id, data) {
      const agent = agents.get(id);
      if (!agent || Object.entries(data).every(([key, value]) => isDeepStrictEqual(agent[key], value))) return;
      Object.assign(agent, data);
      emit();
    },

    markSeen(id) {
      const agent = agents.get(id);
      if (!agent?.unseen) return;
      agent.unseen = false;
      emit();
    },

    // Relancé depuis le desk : aucun hook ne l'annonce avant son prochain outil.
    resume(id) {
      const agent = agents.get(id);
      if (!agent) return;
      const dropped = dropDeparted(agent);
      if (assign(agent, { status: 'working', mood: 'think' }) || dropped) emit();
    },

    requestStop(id) {
      const agent = agents.get(id);
      if (agent && assign(agent, { stopRequested: true })) emit();
    },
    get: (id) => (agents.has(id) ? publicView(agents.get(id)) : undefined),
    list,
    onChange: (fn) => listeners.push(fn),
  };
}
