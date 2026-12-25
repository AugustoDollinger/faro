// Sprites pixel-art (26x22) dos dois cachorrinhos espiando por cima da borda.
// Feitos para ficar nítidos, fofos e fiéis (orelhas caídas, bigodinho, barbicha branca e patinhas).

const PALETTES = {
  dark: {
    o: '#14100E', // contorno escuro
    f: '#26211E', // pelo preto/carvão
    h: '#3A322D', // destaque pelo topo
    m: '#825132', // bigode acastanhado
    l: '#9B6441', // destaque bigode
    w: '#FAF6F0', // barbicha branca + pontinha das patinhas
    s: '#DDD4C6', // sombra barbicha/pata
    n: '#0D0A09', // focinho
    e: '#090706', // olho
    g: '#FFFFFF', // brilho do olho
    r: '#6F4932', // aro quentinho sutil do olho (ajuda a destacar no pelo preto)
    t: '#F2839B', // linguinha rosa
    a: '#E8A855', // âmbar (faro / brilho)
    c: '#6EC89B', // verde suave (brilho feliz)
  },
  light: {
    o: '#4A3F36', // contorno suave marrom
    f: '#FAF6EE', // pelo branco/creme
    h: '#FFFFFF', // destaque branco puro
    m: '#FFFFFF', // focinho branco fofo
    l: '#EFE8DB', // sombra suave do focinho
    w: '#FAF6EE', // patinhas creme
    s: '#E2D6C3', // orelhas creme suave
    n: '#2A221D', // focinho escuro
    e: '#231D19', // olho escuro
    g: '#FFFFFF', // brilho do olho
    r: '#5E4B3E', // detalhe suave
    t: '#F2839B', // linguinha rosa
    a: '#E8A855', // âmbar (faro / brilho)
    c: '#6EC89B', // verde suave (brilho feliz)
  },
};

// 26 cols x 22 rows — olhinhos bem espaçados, orelhinhas caídas marcantes e patinhas espiando!
const BASE_GRID_DARK = [
  '..........................',
  '..........................',
  '.........oo.ooo.oo........',
  '.......oofhffhhfhfoo......',
  '......offhhhhhhhhhffo.....',
  '.....ofhfffffffffffhfo....',
  '....ooffffhfffffhffffoo...',
  '...osofffffffffffffffoso..',
  '..osofffffrfffffrfffffoso.',
  '..oofffffegefffegfffffooo.',
  '..oooffffeeefffeeeffffooo.',
  '..ooofffmmmmfffmmmmfffooo.',
  '..oooffmmllffnnfllmmffooo.',
  '...oooffmmfnnnnnnfmmffoo..',
  '...ooooffmffnnnnffmffoo...',
  '....oooffffwwwwwwfffoo....',
  '.....oofffffwwwwffffoo....',
  '......ooffffswwsfffoo.....',
  '......ooofffwwwwffooo.....',
  '.....owwwo..oooo..owwwo...',
  '.....owwwo........owwwo...',
  '......ooo..........ooo....',
];

const BASE_GRID_LIGHT = [
  '..........................',
  '..........................',
  '.........oo.ooo.oo........',
  '.......oohhhhhhhhhhoo.....',
  '......oohhhhhhhhhhhhoo....',
  '.....oohhhhhhhhhhhhhhoo...',
  '....osshhhhhhhhhhhhhhsso..',
  '...ossshhhhhhhhhhhhhhssso.',
  '..ossshhhheghffhgehhhssso.',
  '..ossshhhheehffheehhhssso.',
  '..ossshhffffffffffffhssso.',
  '..oossfhhhmmmmmmmmhhhfsoo.',
  '...ooofhhmmmfnnfmmmhhfoo..',
  '...oooffhmmnnnnnnmmhffoo..',
  '....ooffhmmffnnffmmhffoo..',
  '....ooffhmmmollommmhffoo..',
  '.....ooofhmmmmmmmmhfooo...',
  '......oofffffffffffooo....',
  '......ooofffssssfffooo....',
  '.....owwwo..oooo..owwwo...',
  '.....owwwo........owwwo...',
  '......ooo..........ooo....',
];

// Corrige alinhamento exato dos olhos e nariz (simétricos, super fofos!)
const CLEAN_DARK = applyExact(BASE_GRID_DARK, [
  // Eyebrow tufts / clean fur row 7-8
  [7, 8, 'f'], [7, 9, 'f'], [7, 10, 'f'], [7, 11, 'f'], [7, 12, 'f'], [7, 13, 'f'], [7, 14, 'f'], [7, 15, 'f'], [7, 16, 'f'], [7, 17, 'f'],
  [8, 7, 'f'], [8, 8, 'f'], [8, 9, 'f'], [8, 10, 'f'], [8, 11, 'f'], [8, 12, 'f'], [8, 13, 'f'], [8, 14, 'f'], [8, 15, 'f'], [8, 16, 'f'], [8, 17, 'f'], [8, 18, 'f'],
  // Wide-set eyes: left at cols 8-9, right at cols 16-17, rows 9-10!
  [9, 7, 'f'], [9, 8, 'e'], [9, 9, 'g'], [9, 10, 'f'], [9, 11, 'f'], [9, 12, 'f'], [9, 13, 'f'], [9, 14, 'f'], [9, 15, 'f'], [9, 16, 'e'], [9, 17, 'g'], [9, 18, 'f'],
  [10, 7, 'f'], [10, 8, 'e'], [10, 9, 'e'], [10, 10, 'f'], [10, 11, 'f'], [10, 12, 'f'], [10, 13, 'f'], [10, 14, 'f'], [10, 15, 'f'], [10, 16, 'e'], [10, 17, 'e'], [10, 18, 'f'],
  // Subtle warm eye arc below eyes
  [11, 8, 'r'], [11, 9, 'r'], [11, 16, 'r'], [11, 17, 'r'],
  // Clean warm brown mustache & cute button nose (centered at cols 12-13)
  [11, 10, 'm'], [11, 11, 'm'], [11, 12, 'm'], [11, 13, 'm'], [11, 14, 'm'], [11, 15, 'm'],
  [12, 7, 'm'], [12, 8, 'm'], [12, 9, 'l'], [12, 10, 'l'], [12, 11, 'n'], [12, 12, 'n'], [12, 13, 'n'], [12, 14, 'n'], [12, 15, 'l'], [12, 16, 'l'], [12, 17, 'm'], [12, 18, 'm'],
  [13, 7, 'm'], [13, 8, 'l'], [13, 9, 'm'], [13, 10, 'm'], [13, 11, 'm'], [13, 12, 'n'], [13, 13, 'n'], [13, 14, 'm'], [13, 15, 'm'], [13, 16, 'm'], [13, 17, 'l'], [13, 18, 'm'],
  [14, 8, 'm'], [14, 9, 'm'], [14, 10, 'm'], [14, 11, 'o'], [14, 12, 'o'], [14, 13, 'o'], [14, 14, 'o'], [14, 15, 'm'], [14, 16, 'm'], [14, 17, 'm'],
  // Crisp white goatee & tiny chest tuft
  [15, 9, 'f'], [15, 10, 'w'], [15, 11, 'w'], [15, 12, 'w'], [15, 13, 'w'], [15, 14, 'w'], [15, 15, 'w'], [15, 16, 'f'],
  [16, 10, 'f'], [16, 11, 'w'], [16, 12, 'w'], [16, 13, 'w'], [16, 14, 'w'], [16, 15, 'f'],
  [17, 11, 'f'], [17, 12, 'w'], [17, 13, 'w'], [17, 14, 'f'],
  [18, 10, 'f'], [18, 11, 'w'], [18, 12, 'w'], [18, 13, 'w'], [18, 14, 'w'], [18, 15, 'f'],
  // Make outer ear edge softer/more defined & remove stray highlight pixels
  [7, 3, 'f'], [7, 4, 'f'], [8, 2, 'o'], [8, 3, 'f'], [7, 22, 'f'], [8, 22, 'f'], [8, 23, 'o'],
  [17, 15, 'f'], [17, 10, 'f'], [16, 15, 'f'], [16, 10, 'f'], [18, 10, 'f'], [18, 15, 'f'],
  [15, 10, 'w'], [15, 15, 'w'], [16, 11, 'w'], [16, 14, 'w'],
  [17, 12, 'w'], [17, 13, 'w'], [18, 11, 'w'], [18, 14, 'w'],
  // Clean paw shadows on white tips (so no harsh gap under the yellow bar)
  [19, 6, 'w'], [19, 7, 'w'], [19, 8, 'w'], [19, 18, 'w'], [19, 19, 'w'], [19, 20, 'w'],
]);

const CLEAN_LIGHT = applyExact(BASE_GRID_LIGHT, [
  // Clean fluffy white face & soft cream floppy ears
  [6, 4, 's'], [6, 5, 's'], [6, 20, 's'], [6, 21, 's'],
  [7, 3, 's'], [7, 4, 's'], [7, 5, 's'], [7, 20, 's'], [7, 21, 's'], [7, 22, 's'],
  [8, 3, 's'], [8, 4, 's'], [8, 5, 's'], [8, 20, 's'], [8, 21, 's'], [8, 22, 's'],
  [9, 3, 's'], [9, 4, 's'], [9, 5, 's'], [9, 20, 's'], [9, 21, 's'], [9, 22, 's'],
  [10, 3, 's'], [10, 4, 's'], [10, 5, 's'], [10, 20, 's'], [10, 21, 's'], [10, 22, 's'],
  [11, 3, 's'], [11, 4, 's'], [11, 21, 's'], [11, 22, 's'],
  // Clean forehead
  [8, 6, 'f'], [8, 7, 'f'], [8, 8, 'f'], [8, 9, 'f'], [8, 10, 'f'], [8, 11, 'f'], [8, 12, 'f'], [8, 13, 'f'], [8, 14, 'f'], [8, 15, 'f'], [8, 16, 'f'], [8, 17, 'f'], [8, 18, 'f'], [8, 19, 'f'],
  // Wide-set sweet eyes: left at 8-9, right at 16-17, rows 9-10!
  [9, 6, 'f'], [9, 7, 'f'], [9, 8, 'e'], [9, 9, 'g'], [9, 10, 'f'], [9, 11, 'f'], [9, 12, 'f'], [9, 13, 'f'], [9, 14, 'f'], [9, 15, 'f'], [9, 16, 'e'], [9, 17, 'g'], [9, 18, 'f'], [9, 19, 'f'],
  [10, 6, 'f'], [10, 7, 'f'], [10, 8, 'e'], [10, 9, 'e'], [10, 10, 'f'], [10, 11, 'f'], [10, 12, 'f'], [10, 13, 'f'], [10, 14, 'f'], [10, 15, 'f'], [10, 16, 'e'], [10, 17, 'e'], [10, 18, 'f'], [10, 19, 'f'],
  // Cute fluffy white snout + centered dark nose + tiny gentle smile
  [11, 6, 'f'], [11, 7, 'f'], [11, 8, 'f'], [11, 9, 'm'], [11, 10, 'm'], [11, 11, 'm'], [11, 12, 'm'], [11, 13, 'm'], [11, 14, 'm'], [11, 15, 'm'], [11, 16, 'm'], [11, 17, 'f'], [11, 18, 'f'], [11, 19, 'f'],
  [12, 7, 'f'], [12, 8, 'm'], [12, 9, 'm'], [12, 10, 'm'], [12, 11, 'n'], [12, 12, 'n'], [12, 13, 'n'], [12, 14, 'n'], [12, 15, 'm'], [12, 16, 'm'], [12, 17, 'm'], [12, 18, 'f'],
  [13, 7, 'f'], [13, 8, 'm'], [13, 9, 'm'], [13, 10, 'm'], [13, 11, 'm'], [13, 12, 'n'], [13, 13, 'n'], [13, 14, 'm'], [13, 15, 'm'], [13, 16, 'm'], [13, 17, 'm'], [13, 18, 'f'],
  [14, 8, 'm'], [14, 9, 'm'], [14, 10, 'o'], [14, 11, 'm'], [14, 12, 'o'], [14, 13, 'o'], [14, 14, 'm'], [14, 15, 'o'], [14, 16, 'm'], [14, 17, 'm'],
  [15, 8, 'f'], [15, 9, 'm'], [15, 10, 'm'], [15, 11, 'o'], [15, 12, 'm'], [15, 13, 'm'], [15, 14, 'o'], [15, 15, 'm'], [15, 16, 'm'], [15, 17, 'f'],
  [16, 8, 'f'], [16, 9, 'f'], [16, 10, 'f'], [16, 11, 'f'], [16, 12, 'l'], [16, 13, 'l'], [16, 14, 'f'], [16, 15, 'f'], [16, 16, 'f'], [16, 17, 'f'],
  [17, 9, 'f'], [17, 10, 'f'], [17, 11, 'f'], [17, 12, 'f'], [17, 13, 'f'], [17, 14, 'f'], [17, 15, 'f'], [17, 16, 'f'],
  [18, 9, 'f'], [18, 10, 'f'], [18, 11, 'f'], [18, 12, 'f'], [18, 13, 'f'], [18, 14, 'f'], [18, 15, 'f'], [18, 16, 'f'],
]);

function applyExact(grid, patches) {
  const rows = grid.map((r) => r.split(''));
  for (const [y, x, ch] of patches) {
    if (rows[y] && x >= 0 && x < rows[y].length) rows[y][x] = ch;
  }
  return rows.map((r) => r.join(''));
}

function gridToRects(grid, palette, extraClass = '') {
  const parts = [];
  for (let y = 0; y < grid.length; y += 1) {
    const row = grid[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.' || !palette[ch]) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < row.length && row[end] === ch) end += 1;
      parts.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${palette[ch]}"/>`);
      x = end;
    }
  }
  return extraClass ? `<g class="${extraClass}">${parts.join('')}</g>` : parts.join('');
}

export function getPixelDogGrid(themeDog = 'dark', mood = 'calm') {
  const isDark = themeDog === 'dark';
  let grid = isDark ? CLEAN_DARK : CLEAN_LIGHT;

  if (mood === 'happy') {
    const eyeFill = 'f';
    const happyLine = isDark ? 'g' : 'e';
    grid = applyExact(grid, [
      // Clear default eyes (left 8-9, right 16-17, rows 9-10)
      [9, 8, eyeFill], [9, 9, eyeFill], [10, 8, eyeFill], [10, 9, eyeFill],
      [9, 16, eyeFill], [9, 17, eyeFill], [10, 16, eyeFill], [10, 17, eyeFill],
      // Joyful curved pixel eyes (^ ^)
      [9, 8, happyLine], [9, 9, happyLine], [10, 7, happyLine], [10, 10, happyLine],
      [9, 16, happyLine], [9, 17, happyLine], [10, 15, happyLine], [10, 18, happyLine],
      // Cute pink tongue peeking out!
      [14, 12, 't'], [14, 13, 't'],
      [15, 12, 't'], [15, 13, 't'],
      [16, 12, 't'], [16, 13, 't'],
    ]);
  } else if (mood === 'sniffing') {
    // Olhos espiando atentos pro ladinho + leve inclinação
    grid = applyExact(grid, [
      [9, 8, 'g'], [9, 9, 'e'], [10, 8, 'e'], [10, 9, 'e'],
      [9, 16, 'g'], [9, 17, 'e'], [10, 16, 'e'], [10, 17, 'e'],
    ]);
  }

  return grid;
}

export function renderPixelDogHtml(themeDog = 'dark', mood = 'calm', size = 78) {
  const isDark = themeDog === 'dark';
  const palette = isDark ? PALETTES.dark : PALETTES.light;
  const grid = getPixelDogGrid(themeDog, mood);

  let overlay = '';
  if (mood === 'calm') {
    const blinkColor = isDark ? '#FAF6F0' : '#231D19';
    const furCover = palette.f;
    overlay = `
      <g class="px-blink">
        <rect x="8" y="9" width="2" height="2" fill="${furCover}"/>
        <rect x="16" y="9" width="2" height="2" fill="${furCover}"/>
        <rect x="8" y="10" width="2" height="1" fill="${blinkColor}"/>
        <rect x="16" y="10" width="2" height="1" fill="${blinkColor}"/>
      </g>
    `;
  } else if (mood === 'sniffing') {
    overlay = `
      <g class="px-scent-a">
        <rect x="1" y="11" width="1" height="1" fill="${palette.a}"/>
        <rect x="0" y="12" width="1" height="1" fill="${palette.a}"/>
        <rect x="1" y="14" width="1" height="1" fill="${palette.a}"/>
      </g>
      <g class="px-scent-b">
        <rect x="0" y="10" width="1" height="1" fill="${palette.a}"/>
        <rect x="1" y="12" width="1" height="1" fill="${palette.a}"/>
        <rect x="0" y="14" width="1" height="1" fill="${palette.a}"/>
      </g>
    `;
  } else if (mood === 'happy') {
    overlay = `
      <g class="px-sparkle-a">
        <rect x="2" y="3" width="1" height="3" fill="${palette.a}"/>
        <rect x="1" y="4" width="3" height="1" fill="${palette.a}"/>
        <rect x="23" y="5" width="1" height="1" fill="${palette.c}"/>
        <rect x="22" y="2" width="1" height="1" fill="${palette.a}"/>
      </g>
      <g class="px-sparkle-b">
        <rect x="2" y="4" width="1" height="1" fill="${palette.a}"/>
        <rect x="23" y="3" width="1" height="3" fill="${palette.c}"/>
        <rect x="22" y="4" width="3" height="1" fill="${palette.c}"/>
        <rect x="3" y="1" width="1" height="1" fill="${palette.c}"/>
      </g>
    `;
  }

  // Separate paws layer so head can bob/tilt slightly while paws stay gripping the edge!
  const topRows = grid.slice(0, 19);
  const pawRows = [
    ...Array(19).fill('..........................'),
    ...grid.slice(19),
  ];

  const headSvg = gridToRects(topRows, palette);
  const pawsSvg = gridToRects(pawRows, palette);

  return `<svg class="pixel-svg px-mood-${mood}" viewBox="0 0 26 22" width="${size}" height="${Math.round(size * (22 / 26))}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <g class="px-head">${headSvg}${overlay}</g>
    <g class="px-paws">${pawsSvg}</g>
  </svg>`;
}
