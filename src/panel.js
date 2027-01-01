// L'écran 4 pouces reprend le popup, sans la saisie de texte. Le Mac met tout en forme :
// la carte ne fait qu'afficher des lignes typées et renvoyer ce que tu touches.
import { answersFor, keyOf, permissionView } from './board.js';
import { badgeColor, STATUSES, MOODS, STAGE_LABELS, STARS, TOOL_LABELS } from '../public/sprite.js';
import { cells, needsYou, pageCount } from '../public/grid.js';
import { helperStage } from '../public/levels.js';
import { place, robotsOf } from '../public/tavern.js';
import { bossFor } from '../public/boss.js';

const AGENT_LIMIT = 48; // trois pages
const READ_MS = 1000;
const REPLY_LIMIT = 700;
// La carte fait défiler, elle peut donc montrer bien plus que l'écran rond.
const COMMAND_LIMITS = { length: 1500, lines: 40 };

// Les caractères que la carte sait dessiner (voir firmware/panel-4848/make-fonts.swift).
const UNKNOWN = /[^\x20-\x7e\u00a0-\u00ff\u0152\u0153\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u2039\u203a\u20ac\u2190\u2192\u2605\u2713\n]/gu;
// Pour une commande, on écarte en plus ce qui se confond avec autre chose à l'écran : espace insécable, césure invisible.
const COMMAND_PATTERN = /^[\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff\u0152\u0153\u20ac\n]*$/;
const normal = (text) => String(text ?? '').normalize('NFC').replace(/\u202f/g, '\u00a0');

// Une ligne de la trame : ni tabulation ni retour à la ligne, qui la découperaient.
const line = (text, limit = 200) => {
  const clean = normal(text).replace(/[\t\n\r ]+/g, ' ').replace(UNKNOWN, '').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
};
const block = (text, limit) => {
  const clean = normal(text).replace(/\t/g, ' ').replace(UNKNOWN, '');
  return (clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean).replaceAll('\n', '\x1f');
};
// Un choix qu'on ne pourrait pas lire ne se valide pas depuis la carte.
const faithful = (text) => normal(text).trim() !== '' && !normal(text).match(UNKNOWN);

const percent = (value) => Math.max(0, Math.min(100, Math.round((value || 0) * 100)));
const decimal = (n) => n.toFixed(1).replace('.', ',');
const count = (n) => (n >= 1_000_000 ? `${decimal(n / 1_000_000)} M` : n >= 1000 ? `${decimal(n / 1000)} k` : String(n ?? 0));
const waits = (agent) => agent.requests.length > 0 || agent.status === 'waiting';

export const isPanelPath = (path) => typeof path === 'string' && /^\/dev\/cu\.(usbserial|wchusbserial|usbmodem)[A-Za-z0-9-]+$/.test(path);

function readableQuestions({ toolInput }) {
  const questions = toolInput?.questions;
  return Array.isArray(questions) && questions.length <= 4 && questions.every((q) => faithful(q.question) && line(q.question, 999).length <= 200
    && q.options?.length <= 4 && q.options.every((o) => faithful(o.label) && line(o.label, 999).length <= 60));
}

export function createPanel({ run, snapshot, handler, controls, holdSeconds, now = Date.now }) {
  let shown = null; // id de l'agent dont la fiche est ouverte sur la carte
  const seen = new Map(); // référence → moment du premier envoi

  const agents = () => snapshot().agents;
  const byKey = (key) => {
    const matches = agents().filter((agent) => keyOf(agent) === key);
    return matches.length === 1 ? matches[0] : null;
  };
  const opened = () => agents().find((agent) => agent.id === shown);
  const refOf = (request) => `${run}-${request.id}`;

  const ago = (at) => {
    const minutes = Math.max(0, Math.round((now() - at) / 60000));
    if (minutes < 1) return 'à l’instant';
    return minutes < 60 ? `il y a ${minutes} min` : `il y a ${Math.round(minutes / 60)} h`;
  };
  const lasted = ({ startedAt, endedAt }) => {
    const seconds = Math.max(0, Math.round((endedAt - startedAt) / 1000));
    return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
  };
  const activityOf = (agent) => {
    const mood = agent.status === 'working' || (agent.status === 'idle' && agent.mood === 'done') ? MOODS[agent.mood] : null;
    return mood ?? STATUSES[agent.status].label;
  };

  function requestLines(request, total) {
    const head = (readable, title) => ['R', refOf(request), request.kind, readable ? 1 : 0, line(title, 60)];
    const helper = request.helper ? [['M', line(`Demandé par le sous-agent ${request.helper}`)]] : [];
    const more = total > 1 ? [['M', `1 demande sur ${total}`]] : [];
    if (request.kind === 'reply') {
      const until = new Date(request.expiresAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      return [head(true, `Il a fini et attend ta réponse jusqu’à ${until}.`), ...more];
    }
    if (request.kind === 'permission') {
      const view = permissionView(request, { ...COMMAND_LIMITS, pattern: COMMAND_PATTERN });
      return [head(view.readable, `Autoriser ${request.toolName} ?`), ...helper, ...(view.readable ? [['C', view.text.replaceAll('\n', '\x1f')]] : []), ...more];
    }
    const readable = readableQuestions(request);
    const questions = readable ? request.toolInput.questions.flatMap((q) => [
      ['Q', line(q.question), q.multiSelect ? 1 : 0],
      ...q.options.map((o) => ['O', line(o.label, 60), line(o.description ?? '', 160)]),
    ]) : [];
    return [head(readable, 'Question'), ...helper, ...questions, ...more];
  }

  // Lancé ici, le desk tient le processus lui-même, sans attendre de connaître son numéro.
  const canForce = (agent) => (agent.launched ? agent.launched.running : Boolean(agent.pid) && agent.status !== 'ended');

  function detailLines(agent) {
    const { pet, reply, detail } = agent;
    const canStop = !['ended', 'idle', 'stopping'].includes(agent.status);
    const out = [['D', keyOf(agent), line(STATUSES[agent.status].label.toUpperCase()), pet ? `NIV. ${pet.level} · ${Math.floor((pet.into / pet.needed) * 100)} %` : '',
      pet ? percent(pet.into / pet.needed) : -1, line(agent.cwd.split('/').filter(Boolean).pop() ?? '', 40), canStop ? 1 : 0, canForce(agent) ? 1 : 0]];
    if (agent.requests.length) out.push(...requestLines(agent.requests[0], agent.requests.length));
    out.push(['S', 'ÉTAT'], ['B', line(`${activityOf(agent)}${agent.status === 'idle' && agent.finishedAt ? ` · fini ${ago(agent.finishedAt)}` : ''}`)],
      ['M', line(agent.cwd)], ['M', line(agent.activity)]);
    if (agent.queued) out.push(['M', line(`Partira à sa prochaine étape : ${agent.queued}`)]);
    // Les finis suivent ceux qui travaillent, comme sur le desk.
    const team = [...agent.helpers, ...(agent.departed ?? [])];
    if (team.length) {
      out.push(['S', `ÉQUIPE · ${team.length}`]);
      for (const helper of team.slice(0, 6)) {
        const done = Boolean(helper.endedAt);
        const when = done ? `durée ${lasted(helper)}` : `lancé ${ago(helper.startedAt)}`;
        out.push(['H', line(helper.type, 40), `${helper.actions ?? 0} action${helper.actions > 1 ? 's' : ''} · ${when}`,
          line(helper.activity || (done ? 'Mission accomplie' : 'Démarre')), helperStage(helper.actions ?? 0), done ? 1 : 0]);
      }
    }
    if (agent.background.length) {
      out.push(['S', 'COMMANDES EN ARRIÈRE-PLAN']);
      for (const task of agent.background.slice(0, 6)) out.push(['H', line(task.command, 80), '', `lancée ${ago(task.startedAt)}`]);
    }
    if (reply) out.push(['S', reply.at ? `DERNIÈRE RÉPONSE · ${ago(reply.at).toUpperCase()}` : 'DERNIÈRE RÉPONSE'], ['T', block(reply.text, REPLY_LIMIT)]);
    if (detail) {
      // Cursor ne dit pas la taille du contexte : les compteurs restent, sans jauge à zéro.
      if (agent.contextSize) out.push(['S', `CONTEXTE · ${count(agent.contextTokens)} / ${count(agent.contextSize)} · ${percent(agent.context)} %`], ['G', percent(agent.context)]);
      else out.push(['S', 'TOKENS']);
      out.push(['K', 'ENTRÉE', count(detail.input), 'SORTIE', count(detail.output)], ['K', 'CACHE LU', count(detail.cacheRead), 'CACHE ÉCRIT', count(detail.cacheWrite)]);
    }
    if (pet) {
      const stage = pet.stage ?? 'curious';
      out.push(['M', line(`${STAGE_LABELS[stage]} ${'★'.repeat(STARS[stage])} · encore ${count(Math.ceil(pet.needed - pet.into))} avant le niveau ${pet.level + 1}`)]);
    }
    return out;
  }

  function frame() {
    const list = agents();
    // La même place que sur la grille du popup.
    const slots = new Map();
    for (let page = 0; page < pageCount(list); page++) cells(list, page).forEach((agent, index) => agent && slots.set(agent.id, page * 16 + index));
    const counts = [list.filter(waits).length,
      list.filter((a) => !waits(a) && (a.status === 'working' || a.status === 'stopping')).length,
      list.filter((a) => a.unseen).length];
    // La taverne occupe tout l'écran, 480 points de côté : la carte reçoit des positions toutes faites.
    const seated = list.slice(0, AGENT_LIMIT);
    const spots = place(seated);
    const tiles = seated.map((agent, index) => {
      const spot = [spots[index].x, spots[index].y, spots[index].room].map((value) => Math.round(value * 4.8)).join(',');
      const robots = robotsOf(agent);
      const boss = bossFor({ ...agent, quests: agent.quests ?? [] }, now());
      const level = `Niv. ${agent.pet?.level ?? 1}`;
      const running = agent.background.length;
      // L'outil précède le niveau sur chaque tuile, Claude compris : on reconnaît l'agent au même endroit.
      const meta = running ? `arrière-plan${running > 1 ? ` (${running})` : ''}`
        // La tuile est étroite : avec des sous-agents, le niveau s'abrège et le second point disparaît.
        : `${TOOL_LABELS[agent.tool] ?? 'Claude'} · ${agent.unseen ? 'fini' : agent.subagents ? `N.${agent.pet?.level ?? 1}` : level}${agent.subagents ? ` +${agent.subagents}` : ''}`;
      const flags = `${waits(agent) ? 'w' : ''}${needsYou(agent) ? 'n' : ''}`;
      return ['A', keyOf(agent), agent.status, agent.pet?.level ?? 1, agent.pet?.stage ?? 'curious', agent.mood ?? '-',
        badgeColor(agent.cwd).slice(1), percent(agent.context), slots.get(agent.id) ?? 0, flags || '-', line(agent.name, 24), meta, agent.tool ?? 'claude',
        spot, robots.stages.join(',') || '-', robots.more, boss ? `${boss.kind},${boss.hp}` : '-'];
    });
    const open = opened();
    const all = [['AD2', holdSeconds(), ...counts], ...tiles, ...(open ? detailLines(open) : []), ['FIN']];
    return `${all.map((fields) => fields.join('\t')).join('\n')}\n`;
  }

  // Ce qui est réellement parti vers la carte : le temps de lecture part de là.
  function sent() {
    const request = opened()?.requests[0];
    if (request && !seen.has(refOf(request))) seen.set(refOf(request), now());
    // Regarder la fiche suffit à retirer « pas encore regardé ».
    if (opened()?.unseen) controls.markSeen(shown);
  }

  // Le desk revérifie tout : il ne se fie pas à ce que l'écran a proposé.
  function command(text) {
    const [verb, target, ...rest] = text.split('\t');
    if (verb === 'HIDE') return void (shown = null);
    if (verb === 'HOLD') return void (/^\d+$/.test(target ?? '') && controls.setHold(Number(target)));
    if (verb === 'SHOW') {
      const agent = byKey(target);
      shown = agent?.id ?? null;
      if (agent?.unseen) controls.markSeen(agent.id);
      return;
    }
    if (verb === 'STOP') {
      const agent = byKey(target);
      if (agent && !['ended', 'idle', 'stopping'].includes(agent.status)) handler.stop(agent.id);
      return;
    }
    if (verb === 'KILL') {
      // La confirmation se fait sur la fiche : on n'accepte que l'agent qu'elle montre.
      const agent = byKey(target);
      if (agent && agent.id === shown && canForce(agent)) controls.forceStop(agent.id);
      return;
    }
    const request = opened()?.requests[0];
    if (!request || refOf(request) !== target || !(now() - seen.get(target) >= READ_MS)) return;
    const { kind } = request;
    if (verb === 'PASS' && kind !== 'reply') handler.decide(request.id, { type: 'pass' });
    else if (verb === 'END' && kind === 'reply') handler.decide(request.id, { type: 'pass' });
    else if (verb === 'NO' && kind === 'permission') handler.decide(request.id, { type: 'deny' });
    else if (verb === 'OK' && kind === 'permission' && permissionView(request, { ...COMMAND_LIMITS, pattern: COMMAND_PATTERN }).readable) handler.decide(request.id, { type: 'allow' });
    else if (verb === 'ANS' && kind === 'question' && readableQuestions(request)) {
      const answers = answersFor(request, rest);
      if (answers) handler.decide(request.id, { type: 'answer', answers });
    }
  }

  return { frame, command, sent };
}
