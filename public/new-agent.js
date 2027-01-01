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
        : !answer.folders.length ? 'Aucun dossier connu : ouvre d’abord un agent dans le projet.' : '';
    if (blocked) {
      el('p', body, blocked);
      return cancel();
    }

    const folderLabel = el('label', body, 'Dossier');
    const select = el('select', folderLabel);
    for (const folder of answer.folders) {
      const option = el('option', select, `${folder.path.split('/').pop()} — ${folder.path}`);
      option.value = String(folder.id);
    }
    const promptLabel = el('label', body, 'Premier message');
    const prompt = el('textarea', promptLabel);
    prompt.rows = 5;
    prompt.maxLength = 4000;
    const warning = el('div', body, '', 'warning');

    // Le dossier dont le chemin a été montré, et lui seul, peut être approuvé.
    let shown = null;
    const launch = button(actions, 'Lancer', 'allow', async () => {
      if (!prompt.value.trim()) return void (error.textContent = 'Écris un premier message.');
      // Un double clic lancerait deux agents.
      launch.disabled = select.disabled = true;
      error.textContent = '';
      const folderId = Number(select.value);
      const result = await post('/api/launch', { folderId, prompt: prompt.value, ...(shown === folderId && { approve: true }) });
      if (current !== turn) return;
      launch.disabled = select.disabled = false;
      if (result.needsApproval) {
        shown = folderId;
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
    select.onchange = () => {
      shown = null;
      warning.replaceChildren();
      launch.textContent = 'Lancer';
    };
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
