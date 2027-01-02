import { bind, t } from './i18n/index.js';

// Le formulaire reste ouvert quand la langue change : ses libellés sont réécrits sans toucher à la
// saisie. Seul le premier texte de l'élément est lié, pour ne pas effacer le champ qu'il contient.
const say = (node, text) => {
  bind(node.firstChild ?? node, text);
  return node;
};

// « Nouvel agent » : la case de la grille et le formulaire de lancement.
export const newAgentSlot = (slots) => slots.findIndex((agent) => !agent);

// Entre apostrophes : un nom de dossier ne doit rien faire exécuter au collage.
export const resumeCommand = (cwd, id) => `cd '${cwd.replaceAll("'", "'\\''")}' && claude --resume ${id}`;

export function createNewAgent({ box, el, button, post, opening, launched }) {
  const tile = button(null, '', 'add', () => open());
  bind(tile, () => `+ ${t('launch.title')}`);
  // Change à chaque ouverture : une réponse arrivée trop tard ne remplit pas le formulaire suivant.
  let turn = 0;

  function close() {
    turn++;
    box.hidden = true;
    box.replaceChildren();
  }

  async function open() {
    opening();
    const current = ++turn;
    const form = el('form', null, '', 'launch');
    say(el('h2', form, t('launch.title')), () => t('launch.title'));
    const body = el('div', form);
    const error = el('p', form, '', 'error');
    const actions = el('div', form, '', 'choices');
    box.replaceChildren(form);
    box.hidden = false;
    form.onsubmit = (event) => event.preventDefault();

    const answer = await post('/api/folders', {});
    if (current !== turn) return;
    const cancel = () => say(button(actions, t('common.cancel'), '', close), () => t('common.cancel')).setAttribute('type', 'button');
    const blocked = !answer.ok ? 'launch.noAnswer'
      : !answer.ready ? 'launch.needHooks'
        : !answer.folders.length ? 'launch.noFolder' : '';
    if (blocked) {
      say(el('p', body, t(blocked)), () => t(blocked));
      return cancel();
    }

    const folderLabel = say(el('label', body, t('launch.folder')), () => t('launch.folder'));
    const select = el('select', folderLabel, '', 'folder');
    const choose = (list, value, text) => (el('option', list, text).value = value);
    for (const folder of answer.folders) choose(select, String(folder.id), `${folder.path.split('/').pop()} — ${folder.path}`);
    const create = el('option', select, `+ ${t('launch.newProject')}`);
    create.value = 'new';
    say(create, () => `+ ${t('launch.newProject')}`);
    select.value = String(answer.folders[0].id);

    const fields = el('div', body, '', 'new-project');
    fields.hidden = true;
    const parent = el('select', say(el('label', fields, t('launch.location')), () => t('launch.location')), '', 'parent');
    // Les emplacements sont les dossiers qui abritent déjà un projet : un seul choix par dossier.
    const parents = new Map();
    for (const folder of answer.folders) {
      const path = folder.path.slice(0, folder.path.lastIndexOf('/')) || '/';
      if (!parents.has(path)) parents.set(path, folder.id);
    }
    for (const [path, id] of parents) choose(parent, String(id), path);
    parent.value = String(parents.values().next().value);
    const name = el('input', say(el('label', fields, t('launch.projectName')), () => t('launch.projectName')));
    name.maxLength = 64;
    const promptLabel = say(el('label', body, t('launch.prompt')), () => t('launch.prompt'));
    const prompt = el('textarea', promptLabel);
    prompt.rows = 5;
    prompt.maxLength = 4000;
    const warning = el('div', body, '', 'warning');

    // Le dossier dont le chemin a été montré, et lui seul, peut être approuvé.
    let shown = null;
    const launch = button(actions, t('launch.go'), 'allow', async () => {
      if (!prompt.value.trim()) return void (error.textContent = t('launch.needPrompt'));
      const creating = select.value === 'new';
      if (creating && !name.value.trim()) return void (error.textContent = t('launch.needName'));
      const target = creating ? { newProject: { parentOf: Number(parent.value), name: name.value.trim() } } : { folderId: Number(select.value) };
      const asked = JSON.stringify(target);
      // Un double clic lancerait deux agents.
      const lock = (locked) => (launch.disabled = select.disabled = parent.disabled = name.disabled = locked);
      lock(true);
      error.textContent = '';
      const result = await post('/api/launch', { ...target, prompt: prompt.value, ...(shown === asked && { approve: true }) });
      if (current !== turn) return;
      lock(false);
      if (result.needsApproval) {
        shown = asked;
        warning.replaceChildren();
        el('p', warning, result.path, 'path');
        say(el('p', warning, t('launch.warning')), () => t('launch.warning'));
        bind(launch, () => t('launch.approve'));
      } else if (result.ok) {
        close();
        launched(result.sessionId);
      } else error.textContent = t('launch.failed', result.error ?? t('common.unknownError'));
    });
    bind(launch, () => t('launch.go'));
    launch.setAttribute('type', 'button');
    // Une approbation vaut pour le dossier montré : en changer la redemande.
    const reset = () => {
      shown = null;
      warning.replaceChildren();
      bind(launch, () => t('launch.go'));
    };
    select.onchange = () => {
      fields.hidden = select.value !== 'new';
      reset();
    };
    parent.onchange = name.oninput = reset;
    cancel();
    prompt.focus();
  }

  return {
    tile,
    open,
    close,
    get opened() {
      return !box.hidden;
    },
  };
}
