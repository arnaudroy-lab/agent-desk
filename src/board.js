import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { open, constants } from 'node:fs/promises';
import { promisify } from 'node:util';
import { helperStage } from '../public/levels.js';

const NAME_LIMIT = 24;
const AGENT_LIMIT = 16;
const HEARTBEAT_MS = 2000;
// Ce qui tient en entier sur l'écran rond : au-delà, on renvoie vers le Mac.
const TEXT_LIMIT = 200;
const LINE_LIMIT = 6;
// Une demande à peine affichée n'a pas pu être lue.
const READ_MS = 1000;
// L'écran rond montre quatre robots ; le total dit s'il y en a d'autres.
const TEAM_SHOWN = 4;

// La police de la carte n'a ni accents ni guillemets français : on envoie de l'ASCII simple.
const TYPOGRAPHY = { '’': "'", '‘': "'", '“': '"', '”': '"', '«': '"', '»': '"', '…': '...', '—': '-', '–': '-', 'œ': 'oe', 'Œ': 'OE' };
const translit = (text) => String(text).replace(/[’‘“”«»…—–œŒ]/g, (c) => TYPOGRAPHY[c]);
const plain = (text) => translit(text).normalize('NFD').replace(/\s+/g, ' ').replace(/[^\x20-\x7e]/g, '').replace(/ +/g, ' ').trim();
export const keyOf = (agent) => plain(agent.id).replace(/:/g, '').slice(0, 8);

// Autoriser n'a de sens que si l'écran montre exactement ce qui s'exécutera : jamais de texte coupé ni nettoyé.
export function permissionView({ toolName, toolInput }, limits = { length: TEXT_LIMIT, lines: LINE_LIMIT }) {
  const onlyCommand = toolName === 'Bash' && typeof toolInput?.command === 'string'
    && Object.keys(toolInput).every((key) => ['command', 'description', 'timeout'].includes(key));
  const text = onlyCommand ? toolInput.command : JSON.stringify(toolInput ?? {});
  const readable = (limits.pattern ?? /^[\x20-\x7e\n]*$/).test(text) && text.length <= limits.length && text.split('\n').length <= limits.lines;
  return { readable, text: readable ? text : '' };
}

// Un choix se valide seulement si l'écran le montre en entier : seuls les accents peuvent se perdre.
function readableChoices({ toolInput }) {
  const fits = (text, limit) => {
    const bare = translit(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ');
    return /^[\x20-\x7e]+$/.test(bare) && bare.length <= limit;
  };
  const questions = toolInput?.questions;
  return Array.isArray(questions) && questions.length > 0 && questions.length <= 4
    && questions.every((q) => fits(q.question, 160) && q.options?.length >= 1 && q.options.length <= 4 && q.options.every((o) => fits(o.label, 40)));
}

// Les rangs cochés, une liste par question, deviennent les libellés d'origine ; null si la réponse ne tient pas.
export function answersFor({ toolInput }, fields) {
  const { questions } = toolInput;
  if (fields.length !== questions.length) return null;
  const entries = questions.map((question, index) => {
    const picked = /^\d(,\d)*$/.test(fields[index]) ? [...new Set(fields[index].split(',').map(Number))] : [];
    const valid = picked.length && (question.multiSelect || picked.length === 1) && picked.every((i) => i < question.options.length);
    return [question.question, valid ? picked.map((i) => question.options[i].label).join(', ') : ''];
  });
  return entries.every(([, value]) => value) ? Object.fromEntries(entries) : null;
}

const clip = (text, limit) => (text.length > limit ? `${text.slice(0, limit - 3)}...` : text);

function requestLine(agent, request, run) {
  const choices = request.kind === 'question' && readableChoices(request);
  const view = request.kind === 'permission' ? permissionView(request) : { readable: choices, text: '' };
  const title = plain([request.toolName ?? '', request.helper ? `(${request.helper})` : ''].join(' ')).slice(0, NAME_LIMIT);
  const head = ['RQ', `${run}-${request.id}`, keyOf(agent), request.kind, view.readable ? 1 : 0, title, view.text.replaceAll('\n', '\x1f')].join('\t');
  const details = choices ? request.toolInput.questions.flatMap((q) => [
    ['Q', q.multiSelect ? 1 : 0, plain(q.question)].join('\t'),
    ...q.options.map((o) => ['O', plain(o.label), clip(plain(o.description ?? ''), 80)].join('\t')),
  ]) : [];
  return [head, ...details].join('\n');
}

function teamLine(agent) {
  const team = [...(agent.helpers ?? []), ...(agent.departed ?? [])];
  if (!team.length) return [];
  const members = team.slice(0, TEAM_SHOWN).map((helper) => `${helperStage(helper.actions ?? 0)}:${helper.endedAt ? 1 : 0}:${plain(helper.type).replace(/:/g, '').replace(/ +/g, ' ').trim().slice(0, 16)}`);
  return [['SA', keyOf(agent), team.length, ...members].join('\t')];
}

// Le strict nécessaire à l'affichage : ni chemins ni réponses, et une commande seulement quand elle attend ton accord.
// Des lignes « RQ » (une par agent en attente, suivie de ses « Q » et « O » pour une question) puis une ligne « AD1 » qui les valide, champs séparés par des tabulations :
// la carte les découpe sans bibliothèque JSON.
export function boardFrame({ agents }, run = '0') {
  const shown = agents.slice(0, AGENT_LIMIT);
  const requests = shown.flatMap((agent) => (agent.requests?.length ? [requestLine(agent, agent.requests[0], run)] : []));
  const fields = shown.map((agent) => [
    agent.status, agent.pet?.level ?? 1, agent.pet?.stage ?? 'curious', keyOf(agent), plain(agent.name).slice(0, NAME_LIMIT).trim(),
  ].join(':'));
  // Lignes à part : un programme flashé avant elles les ignore et continue de fonctionner.
  const tools = shown.filter((agent) => agent.tool && agent.tool !== 'claude').map((agent) => `${keyOf(agent)}:${agent.tool}`);
  const extras = [...(tools.length ? [['TL', ...tools].join('\t')] : []), ...shown.flatMap(teamLine)];
  return `${[...requests, ...extras, ['AD1', ...fields].join('\t')].join('\n')}\n`;
}

// Ce que la carte demande. Le desk revérifie tout : il ne se fie pas à ce que l'écran a proposé.
export function createBoardActions({ run, snapshot, handler, now = Date.now }) {
  const seen = new Map(); // référence → moment du premier envoi

  const current = () => snapshot().agents.slice(0, AGENT_LIMIT)
    .flatMap((agent) => (agent.requests?.length ? [[`${run}-${agent.requests[0].id}`, agent.requests[0]]] : []));

  return {
    sent() {
      for (const [ref] of current()) if (!seen.has(ref)) seen.set(ref, now());
    },
    command(line) {
      const [verb, target, ...rest] = line.split('\t');
      if (verb === 'STOP') {
        const matches = snapshot().agents.filter((agent) => keyOf(agent) === target && agent.status === 'working');
        if (matches.length === 1) handler.stop(matches[0].id);
        return;
      }
      const request = new Map(current()).get(target);
      if (!request || !(now() - seen.get(target) >= READ_MS)) return;
      if (verb === 'OK' && request.kind === 'permission' && permissionView(request).readable) handler.decide(request.id, { type: 'allow' });
      else if (verb === 'NO' && request.kind === 'permission') handler.decide(request.id, { type: 'deny' });
      else if (verb === 'END' && request.kind === 'reply') handler.decide(request.id, { type: 'pass' });
      else if (verb === 'ANS' && request.kind === 'question' && readableChoices(request)) {
        const answers = answersFor(request, rest);
        if (answers) handler.decide(request.id, { type: 'answer', answers });
      }
    },
  };
}

// Le chemin vient d'un fichier de réglages : on n'écrit que sur un port USB série.
export const isBoardPath = (path) => typeof path === 'string' && /^\/dev\/cu\.usbmodem[A-Za-z0-9]+$/.test(path);

// Sans « raw », le terminal série transformerait les octets échangés.
const sttyRaw = (path) => promisify(execFile)('stty', ['-f', path, '115200', 'raw', '-echo'], { timeout: 3000 });

// Non bloquant : un port muet ne doit pas figer le desk.
const openSerial = (path) => open(path, constants.O_RDWR | constants.O_APPEND | constants.O_NOCTTY | constants.O_NONBLOCK);

const pause = () => new Promise((resolve) => setTimeout(resolve, 10));

export function createBoardLink({ path, snapshot, run = '0', render = () => boardFrame(snapshot(), run), configure = sttyRaw, openPort = openSerial, now = Date.now, onCommand, onSent = () => {} }) {
  let port = null;
  let last = '';
  let sentAt = 0;
  let received = '';
  const buffer = Buffer.alloc(256);

  async function close() {
    const current = port;
    port = null;
    last = '';
    received = '';
    await current?.close().catch(() => {});
  }

  // Un port non bloquant peut ne prendre qu'une partie de la trame.
  async function write(frame) {
    const data = Buffer.from(frame);
    let offset = 0;
    for (let attempts = 0; offset < data.length; attempts++) {
      try {
        offset += (await port.write(data, offset)).bytesWritten;
      } catch (error) {
        if (error.code !== 'EAGAIN' || attempts > 100) throw error;
        await pause();
      }
    }
  }

  async function read() {
    for (;;) {
      let bytesRead;
      try {
        ({ bytesRead } = await port.read(buffer, 0, buffer.length, null));
      } catch (error) {
        if (error.code === 'EAGAIN') return;
        throw error;
      }
      if (!bytesRead) return;
      received += buffer.toString('utf8', 0, bytesRead);
      const lines = received.split('\n');
      // La dernière partie n'est pas terminée ; bornée pour qu'un bavardage sans fin ne s'accumule pas.
      received = lines.pop().slice(-200);
      lines.forEach((line) => onCommand(line.trim()));
    }
  }

  async function tick() {
    try {
      const frame = render();
      // Le rappel périodique rattrape une carte qu'on vient de rebrancher ou de redémarrer.
      const due = !port || frame !== last || now() - sentAt >= HEARTBEAT_MS;
      if (!port) {
        port = await openPort(path);
        await configure(path);
      }
      if (onCommand) await read();
      if (!due) return;
      await write(frame);
      last = frame;
      sentAt = now();
      onSent();
    } catch {
      // Débranchée ou occupée (flashage en cours) : on réessaiera au prochain tour.
      await close();
    }
  }

  return { tick, close };
}

// Propre à ce lancement : un appui resté d'un desk précédent ne vise aucune demande d'aujourd'hui.
export const newRun = () => randomBytes(3).toString('hex');

export function startBoard({ path, snapshot, handler }, intervalMs = 200) {
  const run = newRun();
  const actions = createBoardActions({ run, snapshot, handler });
  return startLink(createBoardLink({ path, snapshot, run, onCommand: actions.command, onSent: actions.sent }), intervalMs);
}

export function startLink(link, intervalMs = 200) {
  let timer;
  let stopped = false;
  // Chaque tour programme le suivant : jamais deux écritures en même temps.
  async function loop() {
    await link.tick();
    if (!stopped) timer = setTimeout(loop, intervalMs).unref();
  }
  loop();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await link.close();
  };
}
