// Essai : un flux continu traverse-t-il le tunnel sans être mis en tampon ? Aucune donnée du desk ici.
import http from 'node:http';

const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Essai de flux</title>
<h1>Essai de flux</h1><p>Le compteur doit avancer chaque seconde. Des arrivées par paquets signalent une mise en tampon.</p><pre id="log"></pre>
<script>
let last = Date.now();
new EventSource('/events').onmessage = (event) => {
  const now = Date.now();
  log.textContent = event.data + '  (+' + ((now - last) / 1000).toFixed(1) + ' s)\\n' + log.textContent.slice(0, 600);
  last = now;
};
</script>`;

const server = http.createServer((req, res) => {
  if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(PAGE);
  if (req.url !== '/events') return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
  let count = 0;
  const timer = setInterval(() => res.write(`data: ${++count}\n\n`), 1000);
  res.on('close', () => clearInterval(timer));
});
server.listen(4599, '127.0.0.1', () => console.log('Essai de flux sur http://127.0.0.1:4599 (Ctrl+C pour arrêter)'));
