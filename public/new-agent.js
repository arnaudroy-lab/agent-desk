// « Nouvel agent » : la case de la grille et le formulaire de lancement.
export const newAgentSlot = (slots) => slots.findIndex((agent) => !agent);

// Entre apostrophes : un nom de dossier ne doit rien faire exécuter au collage.
export const resumeCommand = (cwd, id) => `cd '${cwd.replaceAll("'", "'\\''")}' && claude --resume ${id}`;

export function createNewAgent({ box, el, button, post, opening, launched }) {
  const tile = button(null, '+ Nouvel agent', 'add', () => open());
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
    el('h2', form, 'Nouvel agent');
    const body = el('div', form);
    const error = el('p', form, '', 'error');
    const actions = el('div', form, '', 'choices');
    box.replaceChildren(form);
    box.hidden = false;
    form.onsubmit = (event) => event.preventDefault();

    const answer = await post('/api/folders', {});
    if (current !== turn) return;
    const cancel = () => button(actions, 'Annuler', '', close).setAttribute('type', 'button');
    const blocked = !answer.ok ? 'Le desk n’a pas répondu.'
      : !answer.ready ? 'Installe d’abord les hooks Claude dans Réglages ⚙.'
        : !answer.folders.length ? 'Aucun dossier connu : ouvre d’abord un agent dans un projet.' : '';
    if (blocked) {
      el('p', body, blocked);
      return cancel();
    }

    const folderLabel = el('label', body, 'Dossier');
    const select = el('select', folderLabel, '', 'folder');
    const choose = (list, value, text) => (el('option', list, text).value = value);
    for (const folder of answer.folders) choose(select, String(folder.id), `${folder.path.split('/').pop()} — ${folder.path}`);
    choose(select, 'new', '+ Nouveau projet');
    select.value = String(answer.folders[0].id);

    const fields = el('div', body, '', 'new-project');
    fields.hidden = true;
    const parent = el('select', el('label', fields, 'Emplacement'), '', 'parent');
    // Les emplacements sont les dossiers qui abritent déjà un projet : un seul choix par dossier.
    const parents = new Map();
    for (const folder of answer.folders) {
      const path = folder.path.slice(0, folder.path.lastIndexOf('/')) || '/';
      if (!parents.has(path)) parents.set(path, folder.id);
    }
    for (const [path, id] of parents) choose(parent, String(id), path);
    parent.value = String(parents.values().next().value);
    const name = el('input', el('label', fields, 'Nom du projet'));
    name.maxLength = 64;
    const promptLabel = el('label', body, 'Premier message');
    const prompt = el('textarea', promptLabel);
    prompt.rows = 5;
    prompt.maxLength = 4000;
    const warning = el('div', body, '', 'warning');

    // Le dossier dont le chemin a été montré, et lui seul, peut être approuvé.
    let shown = null;
    const launch = button(actions, 'Lancer', 'allow', async () => {
      if (!prompt.value.trim()) return void (error.textContent = 'Écris un premier message.');
      const creating = select.value === 'new';
      if (creating && !name.value.trim()) return void (error.textContent = 'Donne un nom au projet.');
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
        el('p', warning, 'Les réglages de ce projet, hooks compris, s’exécuteront sans autre question.');
        launch.textContent = 'Approuver et lancer';
      } else if (result.ok) {
        close();
        launched(result.sessionId);
      } else error.textContent = `Agent non lancé : ${result.error ?? 'erreur inconnue'}`;
    });
    launch.setAttribute('type', 'button');
    // Une approbation vaut pour le dossier montré : en changer la redemande.
    const reset = () => {
      shown = null;
      warning.replaceChildren();
      launch.textContent = 'Lancer';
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
