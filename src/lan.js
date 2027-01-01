// L'accès depuis le réseau local : un second serveur, en HTTPS, qui n'existe que tant que ce mode est choisi.
import https from 'node:https';
import { execFile } from 'node:child_process';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { mkdir, readFile, chmod, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { hostname, networkInterfaces } from 'node:os';
import { promisify } from 'node:util';

const PORT = 4580;
// Au-delà, le certificat est refait plutôt que de servir une page que le téléphone refusera.
const RENEW_MS = 7 * 86400000;
const run = promisify(execFile);

// Refuse ce qui vient d'Internet, au cas où la box redirigerait le port.
export function isPrivate(address = '') {
  const a = address.replace(/^::ffff:/i, '').toLowerCase();
  if (a.includes(':')) return a === '::1' || /^(fe[89ab]|f[cd])/.test(a);
  return /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
}

const localAddresses = () => Object.values(networkInterfaces()).flat()
  .filter((i) => i.family === 'IPv4' && !i.internal && isPrivate(i.address)).map((i) => i.address);
const localName = () => `${hostname().replace(/\.local$/i, '')}.local`.toLowerCase();

export function createLan({ dir, port = PORT, bind = '0.0.0.0', addresses = localAddresses, name = localName }) {
  let server = null;
  let fingerprint = null;
  const keyPath = join(dir, 'lan-key.pem');
  const certPath = join(dir, 'lan-cert.pem');
  // La paire enregistrée si elle tient encore, null s'il faut la refaire.
  async function saved() {
    let key;
    let cert;
    try {
      [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)]);
    } catch (error) {
      // Une lecture refusée ne doit pas changer l'empreinte en silence.
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    try {
      const parsed = new X509Certificate(cert);
      const usable = parsed.checkPrivateKey(createPrivateKey(key)) && Date.parse(parsed.validTo) - Date.now() > RENEW_MS;
      return usable ? [key, cert] : null;
    } catch {
      return null;
    }
  }

  // Auto-signé : le téléphone avertit une fois, et on compare l'empreinte affichée sur le Mac.
  async function certificate() {
    const old = await saved();
    if (old) return old;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
    const names = [`DNS:${name()}`, ...addresses().map((a) => `IP:${a}`)].join(',');
    // Écrit à côté puis renommé : un arrêt en cours de route ne laisse pas une paire à moitié faite.
    // Celui de macOS : le PATH peut en désigner un autre, ou aucun dans l'app.
    await run('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '825', '-subj', '/CN=Agent Desk',
      '-addext', `subjectAltName=${names}`, '-addext', 'extendedKeyUsage=serverAuth', '-keyout', `${keyPath}.tmp`, '-out', `${certPath}.tmp`], { timeout: 20000 });
    await chmod(`${keyPath}.tmp`, 0o600);
    await rename(`${keyPath}.tmp`, keyPath);
    await rename(`${certPath}.tmp`, certPath);
    return saved();
  }

  // Ouvrir et fermer passent l'un après l'autre : éteindre pendant l'allumage doit gagner.
  let queue = Promise.resolve();
  const serial = (task) => () => (queue = queue.catch(() => {}).then(task));
  const sockets = new Set();

  async function open(handler) {
    if (server) return;
    const [key, cert] = await certificate();
    fingerprint = new X509Certificate(cert).fingerprint256;
    // Des limites contre un appareil du réseau qui voudrait épuiser le desk.
    const next = https.createServer({ key, cert, handshakeTimeout: 10000, requestTimeout: 30000 }, handler);
    next.maxConnections = 64;
    next.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise((resolve, reject) => {
      next.once('error', reject);
      next.listen(port, bind, resolve);
    });
    server = next;
  }

  async function close() {
    const old = server;
    if (!old) return;
    server = null;
    await new Promise((done) => {
      old.close(done);
      // Aussi les connexions qui n'ont pas fini leur poignée de main, inconnues du serveur HTTP.
      for (const socket of sockets) socket.destroy();
    });
  }

  const listening = () => server?.address()?.port;
  const hosts = () => (listening() ? [...addresses(), name()].map((a) => `${a}:${listening()}`) : []);

  return {
    hosts,
    info: () => (listening() ? { urls: hosts().map((h) => `https://${h}`), fingerprint } : null),
    start: (handler) => serial(() => open(handler))(),
    stop: serial(close),
  };
}
