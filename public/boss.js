// Les boss : le visage d'une quête qui résiste. Leur vie est un jeu, personne ne sait quand un tour finira.
const LONG_MS = 3 * 60000;
const ENDLESS_MS = 15 * 60000;

const BOSSES = {
  golem: {
    name: 'Golem du long travail',
    colors: { a: '#8b93a1', b: '#5b6272', e: '#ffd23f' },
    rows: ['...aaaaaa...', '..aaaaaaaa..', '..aeaaaaea..', '..aaabbaaa..', 'bbaaaaaaaabb', 'bbbaaaaaabbb', 'bb.aaaaaa.bb', 'bb.abbbba.bb', '...aa..aa...', '..bbb..bbb..'],
  },
  goblin: {
    name: 'Gobelin des bugs',
    colors: { a: '#6fbf4a', b: '#3f7d2c', e: '#e5484d' },
    rows: ['a..........a', 'aa..aaaa..aa', '.aaaaaaaaaa.', '..aeeaaeea..', '..aaaaaaaa..', '..abwbwbba..', '...aaaaaa...', '...bbbbbb...', '...bb..bb...', '..aaa..aaa..'],
  },
  dragon: {
    name: 'Dragon de la quête sans fin',
    colors: { a: '#c0392b', b: '#7d2218', e: '#ffd23f' },
    rows: ['....a..a....', 'b...aaaa...b', 'bb.aeaaea.bb', 'bbbaaaaaabbb', 'bbbbabbabbbb', 'bb.aaaaaa.bb', 'b..awwwwa..b', '...aaaaaa...', '...aa..aaaa.', '..bbb..bbbaa'],
  },
};

export function bossFor(agent, now) {
  const quest = agent.quests?.at(-1);
  if (!quest || quest.endedAt !== null || agent.status === 'ended') return null;
  const age = now - quest.startedAt;
  if (!quest.failures && age < LONG_MS) return null;
  const kind = age >= ENDLESS_MS ? 'dragon' : quest.failures ? 'goblin' : 'golem';
  // Chaque action réussie porte un coup, un échec en annule trois ; il ne meurt qu'à la fin du tour.
  const hits = Math.max(0, (quest.actions ?? 0) - 3 * (quest.failures ?? 0));
  const hp = Math.min(100, Math.max(1, Math.round(100 * 0.97 ** hits)));
  return { kind, name: BOSSES[kind].name, hp };
}

export function drawBoss(canvas, kind, frame) {
  const context = canvas.getContext('2d');
  const { rows, colors } = BOSSES[kind];
  const cell = canvas.width / 12;
  // Il respire : une case de haut en bas.
  const lift = Math.floor(frame / 4) % 2;
  context.clearRect(0, 0, canvas.width, canvas.height);
  rows.forEach((row, y) => {
    [...row].forEach((value, x) => {
      if (value === '.') return;
      context.fillStyle = colors[value] ?? '#f4f6fb';
      context.fillRect(x * cell, (y + lift) * cell, cell, cell);
    });
  });
}
