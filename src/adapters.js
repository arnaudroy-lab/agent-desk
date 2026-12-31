// Traduit les hooks de Codex et de Cursor vers le format que le desk connaît (celui de Claude),
// puis la réponse du desk vers le format de l'outil. Rien n'est autorisé ici : on ne fait que recopier.
const CURSOR_EVENTS = {
  sessionStart: 'SessionStart', sessionEnd: 'SessionEnd', beforeSubmitPrompt: 'UserPromptSubmit',
  preToolUse: 'PreToolUse', postToolUse: 'PostToolUse', postToolUseFailure: 'PostToolUseFailure',
  subagentStart: 'SubagentStart', subagentStop: 'SubagentStop', preCompact: 'PreCompact', stop: 'Stop',
};
const STOP_STATUS = { aborted: 'Interrupt', error: 'StopFailure' };
const CODEX_EVENTS = new Set(['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'Stop', 'SubagentStart', 'SubagentStop', 'PreCompact', 'Interrupt']);

const number = (value) => (Number.isFinite(value) ? value : 0);
const nothing = { events: [], respond: () => ({}) };

// Comme pour Claude, les niveaux comptent l'entrée hors cache et la sortie.
function usageOf(event, { input_tokens: input, output_tokens: output }, cached, written, context) {
  return {
    id: event.session_id, tool: event.tool, cwd: event.cwd, context,
    input: Math.max(0, number(input) - number(cached)), output: number(output), cacheRead: number(cached), cacheWrite: number(written),
  };
}

function codex(raw) {
  const name = raw.hook_event_name;
  const event = { ...raw, tool: 'codex' };
  if (name === 'PostModelRequest') {
    const used = raw.token_usage;
    if (!used) return nothing;
    // La fenêtre d'un sous-agent n'est pas celle de la session.
    const context = raw.agent_id ? null : number(used.input_tokens);
    return { ...nothing, usage: usageOf(event, used, used.cached_input_tokens, used.cache_write_input_tokens, context) };
  }
  if (!CODEX_EVENTS.has(name)) return nothing;
  if (raw.tool_input && typeof raw.tool_input === 'object') {
    // Codex ajoute à la demande des champs absents de l'outil exécuté : on les compare sur la commande.
    event.match = { command: raw.tool_input.command ?? null };
    const { sandbox_permissions: sandbox, ...rest } = raw.tool_input;
    // Toute demande de Codex est une sortie du bac à sable : ce champ rendrait la commande illisible sur les écrans.
    if (name === 'PermissionRequest' && sandbox === 'require_escalated') event.tool_input = rest;
  }
  const respond = (output) => {
    const { continue: _, stopReason, ...kept } = output;
    const decision = kept.hookSpecificOutput?.decision;
    if (!decision) return kept;
    const { interrupt, ...plain } = decision;
    return { hookSpecificOutput: { ...kept.hookSpecificOutput, decision: plain } };
  };
  return { events: [event], respond };
}

function cursorResponse(name, output) {
  const specific = output.hookSpecificOutput ?? {};
  if (name === 'PreToolUse' && specific.permissionDecision === 'deny') {
    const reason = specific.permissionDecisionReason;
    return { permission: 'deny', user_message: reason, agent_message: reason };
  }
  if (name === 'PostToolUse' && specific.additionalContext) return { additional_context: specific.additionalContext };
  if (name === 'Stop' && output.decision === 'block') return { followup_message: output.reason };
  return {};
}

export function createAdapters() {
  // Cursor donne aux outils d'un sous-agent une autre conversation, sans dire de quel sous-agent il s'agit :
  // on l'attache au plus ancien lancement du même agent encore sans conversation.
  const helpers = new Map(); // identifiant du sous-agent → { parent, child }

  function helperFor(parent, child) {
    for (const [id, helper] of helpers) if (helper.child === child) return id;
    for (const [id, helper] of helpers) {
      if (helper.parent === parent && !helper.child) {
        helper.child = child;
        return id;
      }
    }
    return child;
  }

  function cursor(raw) {
    let name = CURSOR_EVENTS[raw.hook_event_name];
    if (name === 'Stop') name = STOP_STATUS[raw.status] ?? name;
    const own = raw.conversation_id ?? raw.session_id;
    if (!name || typeof own !== 'string') return nothing;
    const parent = raw.parent_agent_id;
    const inner = typeof parent === 'string' && parent !== own;
    const event = {
      tool: 'cursor', hook_event_name: name, session_id: inner ? parent : own, cwd: raw.workspace_roots?.[0] ?? raw.cwd ?? '',
      ...(raw.tool_name && { tool_name: raw.tool_name, tool_input: raw.tool_input }),
      ...(typeof raw.prompt === 'string' && { prompt: raw.prompt }),
    };
    if (name === 'SubagentStart' || name === 'SubagentStop') {
      event.session_id = raw.parent_conversation_id ?? event.session_id;
      event.agent_id = raw.subagent_id;
      event.agent_type = raw.subagent_type;
      if (name === 'SubagentStart') helpers.set(raw.subagent_id, { parent: event.session_id, child: null });
    } else if (inner) {
      event.agent_id = helperFor(parent, own);
      event.agent_type = raw.agent_type;
    }
    const events = [event];
    // Cursor n'annonce pas la fin d'un sous-agent : la fin de sa tâche en tient lieu.
    if ((name === 'PostToolUse' || name === 'PostToolUseFailure') && helpers.delete(raw.tool_use_id)) {
      events.push({ tool: 'cursor', hook_event_name: 'SubagentStop', session_id: event.session_id, cwd: event.cwd, agent_id: raw.tool_use_id });
    }
    const usage = raw.input_tokens === undefined || raw.hook_event_name !== 'stop' ? undefined
      : usageOf(event, raw, raw.cache_read_tokens, raw.cache_write_tokens, null);
    return { events, usage, respond: (output) => cursorResponse(name, output) };
  }

  return {
    translate(tool, raw) {
      if (tool === 'cursor') return cursor(raw);
      if (tool === 'codex' && typeof raw.session_id === 'string') return codex(raw);
      return nothing;
    },
  };
}
