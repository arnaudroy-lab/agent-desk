import { isDeepStrictEqual } from 'node:util';
import { isTaskNotice } from './registry.js';

const QUESTION_TOOL = 'AskUserQuestion';
const SESSION_WIDE = new Set(['Stop', 'StopFailure', 'Interrupt', 'UserPromptSubmit', 'SessionEnd']);
const TOOL_DONE = new Set(['PostToolUse', 'PostToolUseFailure']);
// Un sous-agent en arrière-plan survit à la fin de tour et aux nouveaux messages : sa demande aussi.
const KEEPS_HELPERS = new Set(['Stop', 'UserPromptSubmit']);

const MESSAGE_LIMIT = 4000;
const messageText = (text) => `Message de l'utilisateur, envoyé depuis Agent Desk : ${text}`;
// Ce qui rend caduc un message pas encore livré : l'utilisateur a repris la main, ou la session est finie.
const DROPS_MESSAGE = new Set(['UserPromptSubmit', 'Interrupt', 'StopFailure', 'SessionEnd']);

// Claude ne reçoit un texte qu'en réponse à un hook : après un outil, ou en refusant de le laisser s'arrêter.
function messageOutput(event, text) {
  if (event.hook_event_name === 'Stop') return { decision: 'block', reason: messageText(text) };
  return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: messageText(text) } };
}

// /hook est ouvert à tout processus local : une entrée mal formée ne doit pas faire tomber le desk.
function isValid(event) {
  const optionalText = (value) => value === undefined || typeof value === 'string';
  if (typeof event.session_id !== 'string' || typeof event.hook_event_name !== 'string') return false;
  if (!optionalText(event.cwd) || !optionalText(event.tool_name)) return false;
  if (event.tool_name !== QUESTION_TOOL) return true;
  const questions = event.tool_input?.questions;
  return Array.isArray(questions) && questions.every((q) => typeof q?.question === 'string'
    && Array.isArray(q.options) && q.options.every((o) => typeof o?.label === 'string'));
}

const stopAtTool = () => ({
  continue: false,
  stopReason: 'Arrêté depuis Agent Desk',
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Arrêt demandé' },
});

const permissionOutput = (decision) => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });

// Renvoie la réponse au hook, ou null si la décision ne convient pas à la demande.
function buildOutput({ kind, event }, decision) {
  if (decision?.type === 'pass') return {};
  // Répondre à un tour fini passe par le champ de message, pas par une décision.
  if (kind === 'reply') return null;
  if (kind === 'permission') {
    if (decision?.type === 'allow') {
      // Claude ignore « allow » sur un plan si l'entrée n'est pas renvoyée avec.
      const input = event.tool_name === 'ExitPlanMode' ? { updatedInput: event.tool_input } : {};
      return permissionOutput({ behavior: 'allow', ...input });
    }
    if (decision?.type === 'deny') return permissionOutput({ behavior: 'deny', message: 'Refusé depuis Agent Desk' });
    return null;
  }
  const { questions } = event.tool_input;
  const answers = decision?.type === 'answer' ? decision.answers : null;
  if (!questions.every((q) => typeof answers?.[q.question] === 'string' && answers[q.question])) return null;
  return {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { questions, answers } },
  };
}

export function createHookHandler({ registry, pending, hasViewers, onChange = () => {}, holdSeconds = () => 0, isLaunched = () => false, onPassed = () => {} }) {
  const messages = new Map(); // session → texte en attente de livraison
  const forget = (sessionId) => { if (messages.delete(sessionId)) onChange(); };
  const queued = (sessionId) => messages.get(sessionId) ?? null;

  function message(sessionId, text) {
    const agent = registry.get(sessionId);
    const clean = typeof text === 'string' ? text.trim() : '';
    // Retenu en fin de tour, l'agent attend justement ce texte : il part tout de suite.
    const held = pending.list().find((item) => item.sessionId === sessionId && item.kind === 'reply');
    if (held) {
      if (!clean || clean.length > MESSAGE_LIMIT) return false;
      registry.resume(sessionId);
      return pending.settle(held.id, messageOutput(held.event, clean));
    }
    // Un agent au repos ne déclenche plus de hook : le message resterait en attente sans fin.
    if (!clean || !agent || agent.stopRequested || !['working', 'waiting'].includes(agent.status)) return false;
    const whole = [queued(sessionId), clean].filter(Boolean).join('\n');
    if (whole.length > MESSAGE_LIMIT) return false;
    messages.set(sessionId, whole);
    onChange();
    return true;
  }

  // Si l'outil s'est exécuté ou si le tour est fini, la demande a été tranchée ailleurs (dans Claude).
  function releaseAnswered(event) {
    const name = event.hook_event_name;
    pending.releaseWhere((item) => {
      if (item.sessionId !== event.session_id) return false;
      const helper = item.event.agent_id;
      if (name === 'SubagentStop') return Boolean(helper) && helper === event.agent_id;
      if (SESSION_WIDE.has(name)) return !(helper && KEEPS_HELPERS.has(name));
      // Le même outil lancé par un autre agent de la session ne répond pas à cette demande.
      if (!TOOL_DONE.has(name) || item.event.tool_name !== event.tool_name || helper !== event.agent_id) return false;
      // L'entrée d'une question est réécrite avec les réponses : on ne peut pas la comparer.
      return item.kind === 'question' || isDeepStrictEqual(item.event.match ?? item.event.tool_input, event.match ?? event.tool_input);
    });
  }

  function hold(kind, event, respond, ttlMs) {
    const id = pending.hold({ sessionId: event.session_id, kind, event, respond, ttlMs });
    return { abort: () => pending.abandon(id) };
  }

  function handle(event, answer) {
    const { hook_event_name: name, tool_name: tool, session_id: session } = event;
    // Sans terminal, une demande que le desk ne tranche pas n'a personne d'autre pour le faire.
    let immediate = true;
    const respond = name === 'PermissionRequest' && isLaunched(session) ? (output) => {
      answer(output);
      if (!output.hookSpecificOutput) onPassed(session, tool, event.tool_input, { immediate });
    } : answer;
    if (!isValid(event)) {
      respond({});
      return { abort() {} };
    }
    if (DROPS_MESSAGE.has(name) && !isTaskNotice(event)) forget(session);
    // Les outils d'un sous-agent (agent_id) ne s'adressent pas à la session : on attend l'agent principal.
    const delivery = (name === 'PostToolUse' || name === 'Stop') && !event.agent_id ? queued(session) : null;
    // Un arrêt retenu pour livrer un message n'en est pas un : l'agent reste au travail.
    if (!(delivery && name === 'Stop')) registry.applyHook(event);
    releaseAnswered(event);
    if (delivery) {
      forget(session);
      // Livré en fin de tour, le message ouvre une nouvelle demande.
      if (name === 'Stop') registry.resume(session);
      respond(messageOutput(event, delivery));
      return { abort() {} };
    }

    let output = {};
    if (name === 'PreToolUse' && registry.get(session)?.stopRequested) {
      // L'arrêt reste actif jusqu'au prochain message : outils parallèles et sous-agents compris.
      output = stopAtTool();
    } else if (hasViewers() && name === 'PreToolUse' && tool === QUESTION_TOOL) {
      return hold('question', event, respond);
    } else if (hasViewers() && name === 'PermissionRequest' && tool !== QUESTION_TOOL) {
      const held = hold('permission', event, respond);
      immediate = false;
      return held;
    // Un agent lancé par le desk s'écoute à tout moment : le retenir retarderait justement ses messages.
    } else if (hasViewers() && name === 'Stop' && holdSeconds() && !isLaunched(session) && !event.agent_id && !registry.get(session)?.stopRequested) {
      return hold('reply', event, respond, holdSeconds() * 1000);
    }
    respond(output);
    return { abort() {} };
  }

  function decide(id, decision) {
    const item = pending.get(id);
    const output = item && buildOutput(item, decision);
    return output ? pending.settle(id, output) : false;
  }

  function stop(sessionId) {
    registry.requestStop(sessionId);
    forget(sessionId);
    const waiting = pending.list().filter((item) => item.sessionId === sessionId);
    for (const item of waiting) {
      if (item.kind === 'reply') pending.settle(item.id, {});
      else if (item.kind === 'permission') pending.settle(item.id, permissionOutput({ behavior: 'deny', message: 'Arrêt demandé', interrupt: true }));
      else pending.settle(item.id, stopAtTool());
    }
  }

  return { handle, decide, stop, message, queued };
}

// La question qui clôt la réponse, s'il y en a une : la dernière ligne, sans la mise en forme Markdown.
const closingQuestion = (text) => {
  if (typeof text !== 'string') return undefined;
  const last = text.trim().split('\n').pop().replace(/[*_`]+/g, '').trim();
  return last.endsWith('?') ? last.slice(-300) : undefined;
};

const rank = (agent) => (agent.requests.length ? 0 : agent.status === 'waiting' ? 1 : agent.status === 'ended' ? 3 : 2);

export function buildSnapshot(registry, pending, queued = () => null) {
  const waiting = pending.list();
  const agents = registry.list().map((agent) => {
    const requests = waiting
      .filter((item) => item.sessionId === agent.id)
      // Une autorisation ou une question bloque quelqu'un : elle passe avant l'attente de réponse.
      .sort((a, b) => (a.kind === 'reply') - (b.kind === 'reply'))
      .map(({ id, kind, event, expiresAt }) => ({ id, kind, toolName: event.tool_name, toolInput: event.tool_input, ...(kind === 'reply' && { expiresAt, question: closingQuestion(event.last_assistant_message) }), ...(event.agent_id && { helper: event.agent_type ?? 'sous-agent' }) }));
    let { status } = agent;
    if (requests.length) status = requests[0].kind;
    else if (agent.stopRequested && status === 'working') status = 'stopping';
    // Une demande en attente ou un agent au repos n'est pas « bloqué » : son silence s'explique.
    return { ...agent, status, requests, queued: queued(agent.id), stuck: agent.stuck && status === 'working' };
  });
  agents.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { agents };
}
