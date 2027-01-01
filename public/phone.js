// L'accès depuis le téléphone : saisie du code sur le téléphone, réglage sur le Mac.
import { qrImage } from './qr.js';

// Le flux ne reste ouvert que page visible : un téléphone en veille retiendrait des demandes que personne ne voit.
export function createStreamGuard({ open, visible, schedule = setTimeout }) {
  let stream = null;
  let delay = 1000;
  const guard = {
    update() {
      if (visible()) stream ??= open();
      else {
        stream?.close();
        stream = null;
      }
    },
    // Après une erreur HTTP du tunnel, le navigateur abandonne le flux pour de bon : on le rouvre nous-mêmes.
    lost() {
      stream?.close();
      stream = null;
      schedule(() => guard.update(), delay);
      delay = Math.min(delay * 2, 30000);
    },
    alive: () => (delay = 1000),
  };
  return guard;
}

// Recharger renvoie vers la connexion Access quand la session a expiré ; jamais en boucle.
export function createReloader({ storage, now = Date.now, reload }) {
  return () => {
    if (now() - Number(storage.getItem('reloadedAt') ?? 0) < 60000) return;
    storage.setItem('reloadedAt', now());
    reload();
  };
}

export function createPairing({ el, button, post, done, code }) {
  const box = el('div', null, '', 'pairing');
  el('h2', box, 'Associer ce téléphone');
  el('p', box, 'Sur le Mac : Réglages, onglet Téléphone, « Associer un téléphone ». Tape ici le code affiché.', 'muted');
  const input = el('input', box);
  input.placeholder = 'Code à 8 caractères';
  input.autocapitalize = 'characters';
  input.autocomplete = 'off';
  const error = el('p', null, '', 'error');
  const submit = async () => {
    const result = await post('/api/session', { code: input.value });
    if (result.ok) return done();
    error.textContent = result.error ?? 'Desk injoignable.';
  };
  button(box, 'Associer', '', submit);
  input.onkeydown = (event) => {
    if (event.key === 'Enter') submit();
  };
  box.append(error);
  // Arrivé par le QR code : rien à taper.
  if (code) {
    input.value = code;
    submit();
  }
  return box;
}

const FIELDS = [['host', 'Adresse publique', 'desk.mondomaine.fr'], ['team', 'Équipe Cloudflare', 'mon-equipe'],
  ['aud', 'Identifiant d’application (AUD)', '64 caractères'], ['email', 'E-mail autorisé', 'moi@mondomaine.fr']];
const day = (time) => new Date(time).toLocaleDateString('fr-FR');

export function createPhonePane({ el, button, post }) {
  const pane = el('div', null, '', 'phone-pane');
  el('p', pane, 'Voir les agents et répondre depuis le téléphone.', 'muted');
  const toggle = el('input', el('label', pane, 'Accès téléphone', 'check'));
  toggle.type = 'checkbox';
  const mode = el('select', el('label', pane, 'Comment le téléphone se connecte'));
  for (const [key, label] of [['cloudflare', 'Par Cloudflare (partout)'], ['local', 'Réseau local seulement']]) el('option', mode, label).value = key;
  mode.value = 'cloudflare';
  const cloudflare = el('div', pane, '', 'cloudflare');
  el('p', cloudflare, 'Par un tunnel protégé par Access. Crée la règle Access avant d’ouvrir le tunnel.', 'muted');
  const local = el('div', pane, '', 'local');
  el('p', local, 'Le Mac et le téléphone sur le même Wi-Fi. Rien à installer. Le téléphone avertit la première fois que le certificat est inconnu : compare son empreinte avec celle affichée ici avant de continuer.', 'muted');
  const address = el('div', local);
  const choose = () => {
    local.hidden = mode.value !== 'local';
    cloudflare.hidden = !local.hidden;
  };
  mode.onchange = choose;
  choose();
  const inputs = {};
  for (const [name, label, hint] of FIELDS) {
    const input = el('input', el('label', cloudflare, label));
    input.placeholder = hint;
    inputs[name] = input;
  }
  const message = el('p', null, '', 'muted');
  // Ce volet est dans le formulaire des réglages : Entrée ne doit pas l'envoyer.
  const fields = () => Object.fromEntries(FIELDS.map(([name]) => [name, inputs[name].value.trim()]));
  // En local, les champs Cloudflare remplis sont gardés pour un retour en arrière.
  const value = () => (mode.value === 'local'
    ? { enabled: Boolean(toggle.checked), mode: 'local', ...(Object.values(fields()).every(Boolean) && fields()) }
    : { enabled: Boolean(toggle.checked), ...fields() });
  const save = async () => {
    const result = await post('/api/phone', { phone: value() });
    message.textContent = result.ok ? 'Enregistré.' : (result.error ?? 'Réglage non enregistré.');
    await list();
  };
  for (const input of [toggle, ...Object.values(inputs)]) {
    input.onkeydown = (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      save();
    };
  }
  const plain = (node) => Object.assign(node, { type: 'button' });
  plain(button(pane, 'Enregistrer l’accès', '', save));
  plain(button(pane, 'Associer un téléphone', '', async () => {
    const result = await post('/api/phone/code', {});
    message.textContent = result.ok
      ? `Code : ${result.code.slice(0, 4)} ${result.code.slice(4)} — valable 5 minutes. Scanne le QR code avec le téléphone, ou tape ce code.`
      : (result.error ?? 'Desk injoignable.');
    const state = await list();
    // Le QR code porte l'adresse et le code : après « # », ils ne sont envoyés à aucun serveur.
    const base = state?.lan?.urls[0] ?? (state?.phone?.mode !== 'local' && state?.phone?.enabled ? `https://${state.phone.host}` : null);
    const source = result.ok && base ? qrImage(`${base}/#pair=${result.code}`) : null;
    qr.hidden = !source;
    if (source) qr.src = source;
  }));
  pane.append(message);
  const qr = el('img', pane, '', 'qr');
  qr.alt = 'QR code à scanner avec le téléphone';
  qr.hidden = true;
  const devices = el('div', pane);

  async function list() {
    const result = await post('/api/phone', {});
    if (!result.ok) return void (message.textContent = 'Desk injoignable.');
    address.replaceChildren();
    if (result.lanError) el('p', address, result.lanError, 'error');
    if (result.lan) {
      for (const url of result.lan.urls) el('p', address, url);
      el('p', address, `Empreinte du certificat (SHA-256) : ${result.lan.fingerprint}`, 'muted fingerprint');
    }
    devices.replaceChildren(...result.devices.map((device) => {
      const row = el('div', null, '', 'hook-head');
      el('span', row, `Téléphone associé le ${day(device.pairedAt)}, vu le ${day(device.seenAt)}`);
      plain(button(row, 'Retirer', '', async () => {
        await post('/api/phone/remove', { id: device.id });
        await list();
      }));
      return row;
    }));
    return result;
  }

  async function load() {
    const result = await list();
    if (!result?.phone) return;
    toggle.checked = result.phone.enabled;
    mode.value = result.phone.mode === 'local' ? 'local' : 'cloudflare';
    choose();
    for (const [name] of FIELDS) inputs[name].value = result.phone[name] ?? '';
  }

  return { pane, load };
}
