// Le personnage de l'utilisateur, un dessin par grade (dans heroes/).
// Au travail, quatre poses se succèdent : le personnage tape au clavier.
export const STATUSES = {
  working: { label: 'Travaille', color: '#3fbf6f' },
  permission: { label: 'Demande une autorisation', color: '#f2912b' },
  question: { label: 'Pose une question', color: '#4c8dff' },
  waiting: { label: 'Attend dans Claude', color: '#e5c32c' },
  reply: { label: 'Attend ta réponse', color: '#e5c32c' },
  idle: { label: 'Au repos', color: '#8b93a1' },
  stopping: { label: 'Arrêt demandé', color: '#e5484d' },
  ended: { label: 'Terminé', color: '#555b66' },
};

export const MOODS = {
  think: 'Réfléchit', read: 'Lit', edit: 'Modifie', run: 'Lance une commande',
  web: 'Cherche sur le web', delegate: 'Délègue', compact: 'Compacte', done: 'A terminé',
};

export const STAGES = ['curious', 'apprentice', 'developer', 'admin', 'devops', 'architect', 'security', 'master'];
export const STAGE_LABELS = {
  curious: 'Curieux', apprentice: 'Apprenti', developer: 'Développeur', admin: 'Administrateur',
  devops: 'DevOps', architect: 'Architecte IT', security: 'Expert Sécurité', master: 'Maître Tech',
};
export const STARS = { curious: 1, apprentice: 2, developer: 3, admin: 4, devops: 5, architect: 5, security: 5, master: 5 };

export const imagePath = (stage) => `/heroes/${stage}.png`;

// Quatre poses de frappe par grade : l'image de base, puis « -a », « -b » et « -c », alignées sur les pieds.
const POSES = ['', '-a', '-b', '-c'];
export const posePath = (stage, pose) => `/heroes/${stage}${pose}.png`;
// Les images en plus de celle du grade, à servir avec la page.
export const framePaths = (stage) => POSES.slice(1).map((pose) => posePath(stage, pose));
// Codex et Cursor ont chacun leur personnage, avec les mêmes grades, dans un sous-dossier de heroes/.
export const TOOL_LABELS = { codex: 'Codex', cursor: 'Cursor' };
// Les robots des sous-agents sont un jeu d'images de plus, sans nom d'outil.
const IMAGE_SETS = [...Object.keys(TOOL_LABELS), 'subagent'];
export const toolPaths = () => IMAGE_SETS.flatMap((tool) => STAGES.flatMap((stage) => POSES.map((pose) => posePath(`${tool}/${stage}`, pose))));

// Signes en haut à droite, sur une grille de 48 cases : assez petits pour ne pas cacher le personnage.
export const SIGNS = {
  permission: ['..s..', '..s..', '..s..', '.....', '..s..'],
  question: ['.sss.', '...s.', '..s..', '.....', '..s..'],
  // Deux « z » qui montent, au trait fin : voir FINE_SIGNS.
  idle: ['.....sssss', '........s.', '.......s..', '......s...', '.....sssss', 'ssss......', '..s.......', '.s........', 'ssss......'],
  think: ['.....', '.....', 's.s.s'],
  read: ['sssss', '.....', 'sssss', '.....', 'sss..'],
  edit: ['...ss', '..s..', '.s...', 's....'],
  run: ['s....', '.s...', 's.sss'],
  web: ['.ss..', 's..s.', 's..s.', '.ss..', '....s'],
  delegate: ['..s..', '.s.s.', 's...s'],
  compact: ['s...s', '.s.s.', '..s..', '.s.s.', 's...s'],
  done: ['....s', '...ss', 's.ss.', 'sss..', '.s...'],
};

const BADGE_COLORS = ['#ff6b9d', '#4ecdc4', '#06d6a0', '#c792ea', '#ef476f', '#8ecae6'];

// Même personnage partout : la couleur, toujours la même pour un dossier, fait reconnaître le projet.
export function badgeColor(folder) {
  let hash = 0;
  for (const c of String(folder)) hash = (hash * 31 + c.codePointAt(0)) >>> 0;
  return BADGE_COLORS[hash % BADGE_COLORS.length];
}

export function signFor(status, mood, frame) {
  // Un signe qui clignote attire l'œil quand on attend une réponse.
  if (status === 'permission' || status === 'question') return frame % 2 ? null : status;
  if (status === 'working') return mood;
  if (status === 'reply') return 'done';
  if (status === 'idle') return mood === 'done' ? 'done' : 'idle';
  return null;
}

// Va-et-vient d'une case autour de la position de repos.
const BOB = [0, -1, 0, 1];

// Le dessin d'un signe à un instant donné : ses lignes et son décalage vertical en cases.
export function signFrame(sign, frame) {
  const rows = SIGNS[sign];
  if (sign === 'idle') {
    // Le petit « z » naît seul, le grand le rejoint en montant, puis reste seul : on voit « s'envoler » le sommeil.
    const step = Math.floor(frame / 4) % 4;
    const shown = (y) => (step === 0 ? y >= 5 : step === 3 ? y < 5 : true);
    return { rows: rows.map((row, y) => (shown(y) ? row : '.'.repeat(row.length))), dy: -step * 0.5 };
  }
  if (sign === 'think') {
    // Les points de suspension s'ajoutent un à un.
    const count = (Math.floor(frame / 2) % 3) + 1;
    return { rows: rows.map((row) => { let seen = 0; return row.replace(/s/g, () => (++seen <= count ? 's' : '.')); }), dy: 0 };
  }
  // Une demande saute vite pour appeler ; les activités se balancent doucement.
  if (sign === 'permission' || sign === 'question') return { rows, dy: frame % 4 < 2 ? 0 : -1 };
  return { rows, dy: BOB[Math.floor(frame / 2) % BOB.length] };
}

const images = new Map();

function load(path) {
  if (!images.has(path)) {
    const image = new Image();
    image.src = path;
    images.set(path, image);
  }
  return images.get(path);
}

const ready = (image) => image.complete && image.naturalWidth;

// Les signes d'activité sont gros pour se voir de loin ; les « z » du repos restent discrets.
const FINE_SIGNS = { idle: { x: 36, y: 3, pixel: 1, margin: 0.5, color: '#dbe4ff' } };

function drawSign(context, sign, frame, statusColor, cell) {
  const { x: left, y: top, pixel: side, margin: edge, color } = { x: 37, y: 2, pixel: 2, margin: 1, color: statusColor, ...FINE_SIGNS[sign] };
  const { rows, dy } = signFrame(sign, frame);
  const pixels = rows.flatMap((row, y) => [...row].flatMap((value, x) => (value === 's' ? [[left + x * side, top + dy + y * side]] : [])));
  // Le contour sombre d'abord : le signe reste lisible par-dessus le dessin.
  for (const [fill, margin] of [['#000', edge], [color, 0]]) {
    context.fillStyle = fill;
    for (const [x, y] of pixels) context.fillRect((x - margin) * cell, (y - margin) * cell, (side + 2 * margin) * cell, (side + 2 * margin) * cell);
  }
}

// Places des étincelles, sur la grille de 48 cases : autour du personnage, sans couvrir le visage.
const SPARKS = [[7, 12], [39, 20], [10, 30], [36, 36], [14, 5], [33, 8]];

function drawSparks(context, frame, cell) {
  context.fillStyle = '#ffd23f';
  SPARKS.forEach(([x, y], index) => {
    // Chacune naît, grandit puis s'éteint, à tour de rôle.
    const size = [0, 1, 2, 1][(frame + index) % 4];
    if (!size) return;
    context.fillRect((x - size) * cell, y * cell, (2 * size + 1) * cell, cell);
    context.fillRect(x * cell, (y - size) * cell, cell, (2 * size + 1) * cell);
  });
}

export function drawSprite(canvas, status, frame, { stage = 'curious', mood = null, tool = null, sparks = false } = {}) {
  const context = canvas.getContext('2d');
  const size = canvas.width;
  context.clearRect(0, 0, size, size);
  // Toutes chargées d'avance : la première frappe ne clignote pas.
  // Tant que l'image de son outil n'est pas là, l'agent garde le personnage commun.
  const own = IMAGE_SETS.includes(tool) && ready(load(posePath(`${tool}/${stage}`, ''))) ? `${tool}/${stage}` : stage;
  const poses = POSES.map((pose) => load(posePath(own, pose)));
  // Un pas d'animation dure 125 ms : une pose tous les deux pas.
  const posed = poses[status === 'working' ? Math.floor(frame / 2) % poses.length : 0];
  const image = ready(posed) ? posed : poses[0];
  // Pas encore chargée : le prochain battement de l'animation la dessinera.
  if (ready(image)) {
    const room = size * 0.96;
    const scale = Math.min(room / image.naturalWidth, room / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const left = (size - width) / 2;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, left, size - height, width, height);
  }
  const sign = signFor(status, mood, Math.floor(frame / 4));
  if (SIGNS[sign]) drawSign(context, sign, frame, STATUSES[status].color, size / 48);
  if (sparks) drawSparks(context, frame, size / 48);
}
