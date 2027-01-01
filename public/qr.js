// Un QR code sans bibliothèque : octets, correction « M », versions 1 à 6 (106 caractères), assez pour une adresse.

// Par version : octets de données, octets de correction par bloc, nombre de blocs.
const VERSIONS = [[16, 10, 1], [28, 16, 1], [44, 26, 1], [64, 18, 2], [86, 24, 2], [108, 16, 4]];

// Corps fini à 256 éléments imposé par la norme (polynôme 0x11d).
const EXP = [];
const LOG = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const multiply = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function correction(data, length) {
  let divisor = [1];
  for (let i = 0; i < length; i++) {
    divisor = [...divisor, 0].map((c, j) => c ^ (j ? multiply(divisor[j - 1], EXP[i]) : 0));
  }
  const rest = new Array(length).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    for (let j = 0; j < length; j++) rest[j] ^= multiply(divisor[j + 1], factor);
  }
  return rest;
}

// Mode octet, longueur, texte, fin puis bourrage ; les blocs sont ensuite entrelacés.
function codewords(bytes, [size, ecc, count]) {
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.slice(0, size * 8);
  const data = bits.match(/.{1,8}/g).map((b) => parseInt(b.padEnd(8, '0'), 2));
  for (let i = 0; data.length < size; i++) data.push(i % 2 ? 0x11 : 0xec);
  const blocks = Array.from({ length: count }, (_, i) => data.slice((i * size) / count, ((i + 1) * size) / count));
  const checks = blocks.map((block) => correction(block, ecc));
  const weave = (rows) => rows[0].flatMap((_, i) => rows.map((row) => row[i]));
  return [...weave(blocks), ...weave(checks)];
}

// Rend la grille (true = noir), ou null si le texte est trop long.
export function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const version = VERSIONS.findIndex(([size]) => bytes.length <= size - 2) + 1;
  if (!version) return null;
  const n = 17 + 4 * version;
  const grid = Array.from({ length: n }, () => new Array(n).fill(null));
  const set = (row, col, dark) => {
    if (row >= 0 && col >= 0 && row < n && col < n) grid[row][col] = dark;
  };
  // Motifs fixes : les trois repères (avec leur marge), les pointillés, le repère d'alignement.
  for (const [top, left] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        set(top + r, left + c, ring !== 2 && ring !== 4);
      }
    }
  }
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  if (version > 1) {
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) set(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    }
  }
  // Format : niveau M (00) et masque 0, protégés par un code BCH, écrits en double.
  let bch = 0;
  for (let i = 4; i >= 0; i--) if ((bch >> (i + 9)) & 1) bch ^= 0x537 << i;
  const format = bch ^ 0x5412;
  const bit = (i) => Boolean((format >> i) & 1);
  for (let i = 0; i < 15; i++) {
    set(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, bit(i));
    set(8, i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i, bit(i));
  }
  set(n - 8, 8, true);
  // Les données remontent et redescendent par paires de colonnes, depuis la droite.
  const stream = codewords(bytes, VERSIONS[version - 1]);
  let index = 0;
  let up = true;
  for (let col = n - 1; col > 0; col -= 2, up = !up) {
    if (col === 6) col--;
    for (let i = 0; i < n; i++) {
      const row = up ? n - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (grid[row][c] !== null) continue;
        const dark = index < stream.length * 8 && Boolean((stream[index >> 3] >> (7 - (index % 8))) & 1);
        grid[row][c] = dark !== ((row + c) % 2 === 0);
        index++;
      }
    }
  }
  return grid;
}

// Image vectorielle en noir sur blanc, avec la marge de 4 modules que les lecteurs attendent.
export function qrImage(text) {
  const grid = qrMatrix(text);
  if (!grid) return null;
  const size = grid.length + 8;
  const path = grid.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
