#!/usr/bin/env node
// Relais des hooks de Codex et de Cursor vers le desk. Au moindre problème il se tait et sort avec 0 :
// l'outil se comporte alors exactement comme sans Agent Desk.
import http from 'node:http';

const tool = process.argv[2];
const port = Number(process.env.AGENT_DESK_PORT ?? 4517);

let input = '';
for await (const chunk of process.stdin) input += chunk;

try {
  const event = JSON.parse(input);
  delete event.user_email; // le desk n'en a pas l'usage
  const body = JSON.stringify(event);
  // http.request plutôt que fetch : fetch abandonne à 5 minutes, or le desk peut retenir une demande 10 minutes.
  const request = http.request({
    host: '127.0.0.1', port, method: 'POST', path: `/hook?tool=${encodeURIComponent(tool)}`,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
  }, (response) => {
    let data = '';
    response.on('data', (chunk) => (data += chunk));
    response.on('end', () => {
      // Une réponse vide ou inattendue ne doit rien dire à l'outil.
      if (response.statusCode !== 200) return;
      try {
        if (Object.keys(JSON.parse(data)).length) process.stdout.write(data);
      } catch {
        // Ce n'est pas le desk qui a répondu.
      }
    });
  });
  request.on('error', () => {});
  request.end(body);
} catch {
  // Entrée illisible : rien à transmettre.
}
