// L'accès depuis le téléphone : saisie du code sur le téléphone, réglage sur le Mac.
import { qrImage } from './qr.js';
import { formatDate, t } from './i18n/index.js';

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
  el('h2', box, t('pairing.title'));
  el('p', box, t('pairing.hint'), 'muted');
  const input = el('input', box);
  input.placeholder = t('pairing.placeholder');
  input.autocapitalize = 'characters';
  input.autocomplete = 'off';
  const error = el('p', null, '', 'error');
  const submit = async () => {
    const result = await post('/api/session', { code: input.value });
    if (result.ok) return done();
    error.textContent = result.error ?? t('common.unreachable');
  };
  button(box, t('pairing.submit'), '', submit);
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

const FIELDS = ['host', 'team', 'aud', 'email'];

export function createPhonePane({ el, button, post }) {
  const pane = el('div', null, '', 'phone-pane');
  el('p', pane, t('phone.intro'), 'muted');
  const toggle = el('input', el('label', pane, t('phone.access'), 'check'));
  toggle.type = 'checkbox';
  const mode = el('select', el('label', pane, t('phone.how')));
  for (const [key, label] of [['cloudflare', t('phone.cloudflare')], ['local', t('phone.local')]]) el('option', mode, label).value = key;
  mode.value = 'cloudflare';
  const cloudflare = el('div', pane, '', 'cloudflare');
  el('p', cloudflare, t('phone.cloudflareHint'), 'muted');
  const local = el('div', pane, '', 'local');
  el('p', local, t('phone.localHint'), 'muted');
  const address = el('div', local);
  const choose = () => {
    local.hidden = mode.value !== 'local';
    cloudflare.hidden = !local.hidden;
  };
  mode.onchange = choose;
  choose();
  const inputs = {};
  for (const name of FIELDS) {
    const input = el('input', el('label', cloudflare, t(`phone.field.${name}`)));
    input.placeholder = t(`phone.example.${name}`);
    inputs[name] = input;
  }
  const message = el('p', null, '', 'muted');
  // Ce volet est dans le formulaire des réglages : Entrée ne doit pas l'envoyer.
  const fields = () => Object.fromEntries(FIELDS.map((name) => [name, inputs[name].value.trim()]));
  // En local, les champs Cloudflare remplis sont gardés pour un retour en arrière.
  const value = () => (mode.value === 'local'
    ? { enabled: Boolean(toggle.checked), mode: 'local', ...(Object.values(fields()).every(Boolean) && fields()) }
    : { enabled: Boolean(toggle.checked), ...fields() });
  const save = async () => {
    const result = await post('/api/phone', { phone: value() });
    message.textContent = result.ok ? t('phone.saved') : (result.error ?? t('phone.notSaved'));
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
  plain(button(pane, t('phone.save'), '', save));
  plain(button(pane, t('phone.pair'), '', async () => {
    const result = await post('/api/phone/code', {});
    message.textContent = result.ok
      ? t('phone.code', `${result.code.slice(0, 4)} ${result.code.slice(4)}`)
      : (result.error ?? t('common.unreachable'));
    const state = await list();
    // Le QR code porte l'adresse et le code : après « # », ils ne sont envoyés à aucun serveur.
    const base = state?.lan?.urls[0] ?? (state?.phone?.mode !== 'local' && state?.phone?.enabled ? `https://${state.phone.host}` : null);
    const source = result.ok && base ? qrImage(`${base}/#pair=${result.code}`) : null;
    qr.hidden = !source;
    if (source) qr.src = source;
  }));
  pane.append(message);
  const qr = el('img', pane, '', 'qr');
  qr.alt = t('phone.qr');
  qr.hidden = true;
  const devices = el('div', pane);

  async function list() {
    const result = await post('/api/phone', {});
    if (!result.ok) return void (message.textContent = t('common.unreachable'));
    address.replaceChildren();
    if (result.lanError) el('p', address, result.lanError, 'error');
    if (result.lan) {
      for (const url of result.lan.urls) el('p', address, url);
      el('p', address, t('phone.fingerprint', result.lan.fingerprint), 'muted fingerprint');
    }
    devices.replaceChildren(...result.devices.map((device) => {
      const row = el('div', null, '', 'hook-head');
      el('span', row, t('phone.device', formatDate(device.pairedAt), formatDate(device.seenAt)));
      plain(button(row, t('common.remove'), '', async () => {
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
    for (const name of FIELDS) inputs[name].value = result.phone[name] ?? '';
  }

  return { pane, load };
}
