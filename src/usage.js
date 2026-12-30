import { readdir, realpath, open } from 'node:fs/promises';
import { join, sep } from 'node:path';

// Lit les journaux de session. Seuls les compteurs et la dernière réponse sont gardés, en mémoire.
const REPLY_LIMIT = 4000;
const PARTS = ['input', 'output', 'cacheRead', 'cacheWrite'];
const zero = () => Object.fromEntries(PARTS.map((part) => [part, 0]));

export function createUsageReader({ root }) {
  const files = new Map(); // chemin → { offset, rest }
  const sessions = new Map(); // id → { messages: Map, context, reply }

  // Refuse tout lien qui mènerait hors du dossier des projets.
  async function inside(path) {
    const [base, target] = await Promise.all([realpath(root), realpath(path)]).catch(() => []);
    return target?.startsWith(base + sep) ? target : null;
  }

  async function find(id) {
    const found = [];
    for (const project of await readdir(root).catch(() => [])) {
      const main = await inside(join(root, project, `${id}.jsonl`));
      if (main) found.push({ path: main, isMain: true });
      const folder = join(root, project, id, 'subagents');
      for (const name of await readdir(folder).catch(() => [])) {
        const path = name.endsWith('.jsonl') && await inside(join(folder, name));
        if (path) found.push({ path, isMain: false });
      }
    }
    return found;
  }

  async function newLines(path) {
    const handle = await open(path, 'r');
    try {
      const { size } = await handle.stat();
      let state = files.get(path);
      if (!state || size < state.offset) files.set(path, (state = { offset: 0, rest: Buffer.alloc(0) }));
      const chunk = Buffer.alloc(size - state.offset);
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, state.offset);
      state.offset += bytesRead;
      // On découpe en octets : une ligne ou un caractère peut n'être écrit qu'à moitié.
      const data = Buffer.concat([state.rest, chunk.subarray(0, bytesRead)]);
      const end = data.lastIndexOf(10) + 1;
      state.rest = data.subarray(end);
      return data.subarray(0, end).toString('utf8').split('\n');
    } finally {
      await handle.close();
    }
  }

  // Une réponse est écrite bloc par bloc, parfois répétés : on réunit ses textes sans doublon.
  function keepReply(session, message, timestamp) {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) return;
    for (const block of message.content) {
      if (block?.type !== 'text' || typeof block.text !== 'string' || !block.text.trim()) continue;
      if (session.reply?.id !== message.id) session.reply = { id: message.id, blocks: [], at: 0 };
      if (!session.reply.blocks.includes(block.text)) session.reply.blocks.push(block.text);
      session.reply.at = Date.parse(timestamp) || 0;
    }
  }

  function count(session, line, isMain) {
    let message;
    let timestamp;
    try {
      ({ message, timestamp } = JSON.parse(line));
    } catch {
      return;
    }
    const usage = message?.usage;
    if (!usage || typeof message.id !== 'string') return;
    const number = (value) => (Number.isFinite(value) ? value : 0);
    const now = {
      input: number(usage.input_tokens),
      output: number(usage.output_tokens),
      cacheRead: number(usage.cache_read_input_tokens),
      cacheWrite: number(usage.cache_creation_input_tokens),
    };
    // La même réponse revient sur plusieurs lignes : on garde ses plus grandes valeurs.
    const known = session.messages.get(message.id);
    session.messages.set(message.id, known ? Object.fromEntries(PARTS.map((p) => [p, Math.max(now[p], known[p])])) : now);
    if (isMain) {
      session.context = now.input + now.cacheRead + now.cacheWrite;
      keepReply(session, message, timestamp);
    }
  }

  return {
    async read(id) {
      let session = sessions.get(id) ?? { messages: new Map(), context: 0, reply: null };
      if (/^[\w-]+$/.test(id)) {
        sessions.set(id, session);
        for (const { path, isMain } of await find(id)) {
          const lines = await newLines(path).catch(() => []);
          for (const line of lines) if (line) count(session, line, isMain);
        }
      }
      const detail = zero();
      for (const value of session.messages.values()) for (const part of PARTS) detail[part] += value[part];
      let reply = null;
      if (session.reply) {
        const text = session.reply.blocks.join('\n\n');
        reply = { text: text.length > REPLY_LIMIT ? `${text.slice(0, REPLY_LIMIT)}…` : text, at: session.reply.at };
      }
      return { tokens: detail.input + detail.output, context: session.context, detail, reply };
    },
  };
}
