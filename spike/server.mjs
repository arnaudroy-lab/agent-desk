// ESSAI JETABLE : vérifie ce que les hooks de Claude Code permettent. Ne pas réutiliser tel quel.
import http from 'node:http';
import { appendFileSync } from 'node:fs';

const PORT = 4517;
const HOST = `127.0.0.1:${PORT}`;
const LOG_FILE = new URL('./events.jsonl', import.meta.url);

const pending = new Map(); // demandes retenues en attente d'un clic
const stopRequested = new Set(); // sessions à arrêter au prochain appel d'outil
let nextId = 1;

const log = (entry) => appendFileSync(LOG_FILE, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');

const reply = (res, body) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

// Retient la réponse HTTP : Claude attend tant que personne n'a cliqué.
function hold(res, event) {
  const id = nextId++;
  pending.set(id, { id, event, res });
  // Si Claude abandonne (réponse donnée dans son propre dialogue, délai, arrêt), on retire la demande.
  res.on('close', () => {
    if (pending.delete(id)) log({ kind: 'abandoned', id });
  });
}

function handleHook(event, res) {
  log({ kind: 'hook', event });
  const { hook_event_name: name, tool_name: tool, session_id: session } = event;

  if (name === 'PreToolUse' && stopRequested.delete(session)) {
    return reply(res, {
      continue: false,
      stopReason: 'Arrêté depuis Agent Desk',
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Arrêt demandé' },
    });
  }
  if (name === 'PreToolUse' && tool === 'AskUserQuestion') return hold(res, event);
  if (name === 'PermissionRequest' && tool !== 'AskUserQuestion') return hold(res, event);
  return reply(res, {}); // réponse vide : Claude suit son comportement habituel
}

function decide({ id, behavior, answers }) {
  const item = pending.get(id);
  if (!item) return false;
  pending.delete(id);
  const { event, res } = item;
  let output;
  if (behavior === 'pass') output = {};
  else if (event.hook_event_name === 'PermissionRequest') {
    output = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior } } };
    if (behavior === 'deny') output.hookSpecificOutput.decision.message = 'Refusé depuis Agent Desk';
  } else {
    output = {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: { questions: event.tool_input.questions, answers },
      },
    };
  }
  log({ kind: 'decision', id, output });
  reply(res, output);
  return true;
}

const PAGE = `<!doctype html><meta charset="utf-8"><title>Essai des hooks</title>
<style>body{font:15px system-ui;max-width:760px;margin:24px auto;padding:0 12px}article{border:1px solid #999;border-radius:8px;padding:12px;margin:12px 0}pre{white-space:pre-wrap;word-break:break-all}button{margin:4px;padding:6px 12px}</style>
<h1>Essai des hooks</h1><div id="list"></div>
<script>
const list = document.getElementById('list');
let last = '';
const send = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
function el(tag, text, parent) { const n = document.createElement(tag); n.textContent = text; parent.append(n); return n; }
function button(label, parent, action) { el('button', label, parent).onclick = action; }
async function refresh() {
  const raw = await (await fetch('/pending')).text();
  if (raw === last) return;
  last = raw;
  const items = JSON.parse(raw);
  list.replaceChildren();
  if (!items.length) el('p', 'Aucune demande en attente.', list);
  for (const { id, event } of items) {
    const card = el('article', '', list);
    el('strong', event.tool_name + ' — ' + event.cwd, card);
    const questions = event.tool_name === 'AskUserQuestion' ? event.tool_input.questions : null;
    if (questions) {
      const answers = {};
      for (const q of questions) {
        el('p', q.question, card);
        for (const option of q.options) button(option.label, card, () => {
          answers[q.question] = option.label;
          if (Object.keys(answers).length === questions.length) send('/decide', { id, answers });
        });
      }
    } else {
      el('pre', JSON.stringify(event.tool_input, null, 2), card);
      button('Autoriser', card, () => send('/decide', { id, behavior: 'allow' }));
      button('Refuser', card, () => send('/decide', { id, behavior: 'deny' }));
    }
    button('Laisser Claude demander', card, () => send('/decide', { id, behavior: 'pass' }));
    // L'arrêt ne prend effet qu'à l'outil suivant : sans ce retour, le clic paraît sans effet.
    const stop = el('button', 'Arrêter au prochain outil', card);
    stop.onclick = () => {
      send('/stop', { session: event.session_id });
      stop.textContent = 'Arrêt demandé : réponds à la demande ci-dessus';
      stop.disabled = true;
    };
  }
}
setInterval(refresh, 1000);
refresh();
</script>`;

http.createServer((req, res) => {
  // Bloque le DNS rebinding : seul l'accès par l'adresse locale exacte est accepté.
  if (req.headers.host !== HOST) return res.writeHead(403).end();

  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(PAGE);
  }
  if (req.method === 'GET' && req.url === '/pending') {
    return reply(res, [...pending.values()].map(({ id, event }) => ({ id, event })));
  }

  const origin = req.headers.origin;
  // Un autre site ouvert dans le navigateur ne doit pas pouvoir autoriser une commande.
  const isJson = req.headers['content-type']?.startsWith('application/json');
  if (req.method !== 'POST' || !isJson || (origin && origin !== `http://${HOST}`)) return res.writeHead(403).end();

  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return res.writeHead(400).end();
    }
    if (req.url === '/hook') return handleHook(body, res);
    if (req.url === '/decide') return reply(res, { ok: decide(body) });
    if (req.url === '/stop') {
      stopRequested.add(body.session);
      return reply(res, { ok: true });
    }
    res.writeHead(404).end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Essai des hooks : http://${HOST}`));
