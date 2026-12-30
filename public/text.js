// Caractères de contrôle et de format (inversion du sens de lecture, espaces invisibles…) :
// affichés tels quels, ils feraient lire une commande différente de celle qui s'exécute.
const HIDDEN = /(?![\n\t])[\p{Cc}\p{Cf}\u2028\u2029]/gu;

export const visible = (text) => String(text).replace(HIDDEN,
  (c) => `⟨U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`);
