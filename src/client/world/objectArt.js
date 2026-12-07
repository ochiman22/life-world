// 地面の上に立つ「物」のピクセルアート（木・岩・茂み・拠点の旗）
// 地面とは別のスプライトにして、足元のy座標で前後を決める。
// これで、木の後ろ（上側）に回るとキャラが葉に隠れ、手前では木の前に描かれる。

import { Pixels, shade } from '../art/Pixels.js';
import { T } from '../../shared/terrain.js';
import { rand01 } from '../../shared/random.js';

/** 種類ごとの絵（キー・原点）。variants から1つを、マスごとに決まった乱数で選ぶ */
const OBJECTS = {
  [T.TREE]: { variants: ['tree-pine-0', 'tree-pine-1', 'tree-round-0', 'tree-round-1'] },
  [T.BOULDER]: { variants: ['rock-0', 'rock-1'] },
  [T.BUSH]: { variants: ['bush-0', 'bush-1'] },
  [T.BEACON]: { variants: ['beacon'] },
};

const ART = {
  'tree-pine-0': () => pineTree(['#2f7a3a', '#1f5a2c', '#56a34c', '#86c766'], 40),
  'tree-pine-1': () => pineTree(['#3a8540', '#245f30', '#64ad54', '#9ad172'], 34),
  'tree-round-0': () => roundTree(['#3f8f3c', '#2a6a2e', '#67b552', '#9fd77a'], 0),
  'tree-round-1': () => roundTree(['#4c9a3a', '#33732c', '#79c055', '#b5e07c'], 1),
  'rock-0': () => rock(0),
  'rock-1': () => rock(1),
  'bush-0': () => bush(0),
  'bush-1': () => bush(1),
  beacon: () => beacon(),
};

let registered = false;
const origins = new Map(); // キー -> 原点のy（0〜1）

/** 絵をまとめてテクスチャに登録する（最初の1回だけ） */
export function ensureObjectTextures(scene) {
  if (registered && scene.textures.exists('beacon')) return;
  for (const [key, make] of Object.entries(ART)) {
    const { canvas, baseY } = make();
    if (scene.textures.exists(key)) scene.textures.remove(key);
    scene.textures.addCanvas(key, canvas);
    origins.set(key, baseY / canvas.height);
  }
  registered = true;
}

/** そのマスに立てる物（なければ null） */
export function objectFor(type, tx, ty, seed) {
  const def = OBJECTS[type];
  if (!def) return null;
  const key = def.variants[Math.floor(rand01(tx, ty, seed + 991) * def.variants.length)];
  return { key, originY: origins.get(key) ?? 1 };
}

// ---- 絵 ----

const OUTLINE = '#1d1410';

/** 針葉樹（3段の三角） */
function pineTree([base, dark, light, hi], h) {
  const w = 24;
  const p = new Pixels(w, h);
  const cx = 12;
  const baseY = h - 3;
  p.under(5, baseY - 1, 14, 1, 'rgba(0,0,0,0.22)');
  p.under(3, baseY, 18, 2, 'rgba(0,0,0,0.22)');
  // 幹
  p.rect(10, baseY - 7, 4, 7, '#6b4a2b');
  p.rect(13, baseY - 7, 1, 7, '#4f361f');
  p.rect(10, baseY - 7, 1, 7, '#8a6239');
  // 葉：下の段から描く（上の段が手前に重なる）
  const tiers = h >= 40
    ? [[baseY - 16, baseY - 5, 7, 11], [baseY - 24, baseY - 12, 5, 9], [2, baseY - 20, 1, 6]]
    : [[baseY - 14, baseY - 5, 6, 10], [baseY - 21, baseY - 11, 4, 8], [2, baseY - 17, 1, 5]];
  for (const [top, bottom, wTop, wBottom] of tiers) {
    for (let y = top; y <= bottom; y++) {
      const t = (y - top) / Math.max(1, bottom - top);
      const half = Math.round(wTop + (wBottom - wTop) * t);
      for (let x = cx - half; x < cx + half; x++) {
        let c = base;
        if (x >= cx + Math.floor(half / 3)) c = dark;           // 右側は影
        if (y === bottom || (y === bottom - 1 && (x + y) % 3 === 0)) c = dark; // 下の縁
        if (x < cx - half + 2 && y < bottom - 1) c = light;     // 左の縁は明るい
        p.set(x, y, c);
      }
      // 段の下の縁をぎざぎざに
      if (y === bottom) for (let x = cx - half; x < cx + half; x += 3) p.set(x, y + 1, dark);
    }
    p.set(cx - 2, top + 2, hi);
    p.set(cx - 3, top + 3, hi);
  }
  p.outline(OUTLINE);
  return { canvas: p.toCanvas(), baseY: baseY };
}

/** 広葉樹（丸い葉の固まり） */
function roundTree([base, dark, light, hi], v) {
  const w = 26;
  const h = 34;
  const p = new Pixels(w, h);
  const baseY = h - 3;
  p.under(4, baseY - 1, 18, 1, 'rgba(0,0,0,0.22)');
  p.under(3, baseY, 20, 2, 'rgba(0,0,0,0.22)');
  p.rect(11, baseY - 9, 4, 9, '#6b4a2b');
  p.rect(14, baseY - 9, 1, 9, '#4f361f');
  p.rect(11, baseY - 9, 1, 9, '#8a6239');
  p.set(10, baseY - 1, '#6b4a2b');
  p.set(15, baseY - 1, '#4f361f');
  // 葉の固まり
  p.ellipse(13, 12, 11, 10, base);
  p.ellipse(7, 15, 6, 6, base);
  p.ellipse(19, 15, 6, 6, base);
  p.ellipse(13, 18, 8, 4, base);
  // 影（右下）と光（左上）
  p.recolor((x, y) => p.get(x, y) === base && x + y * 1.2 > 30 + v, dark); // 幹は塗り替えない
  p.ellipse(9, 8, 5, 3.5, light);
  p.ellipse(6, 13, 2.5, 2, light);
  p.set(8, 6, hi); p.set(9, 6, hi); p.set(7, 7, hi); p.set(5, 12, hi);
  // 葉の模様
  for (let i = 0; i < 18; i++) {
    const x = 3 + Math.floor(rand01(i, v, 77) * 20);
    const y = 3 + Math.floor(rand01(v, i, 91) * 18);
    if (p.get(x, y) === base) p.set(x, y, dark);
    else if (p.get(x, y) === dark) p.set(x, y, shade(dark, -0.2));
  }
  p.outline(OUTLINE);
  return { canvas: p.toCanvas(), baseY };
}

/** 岩 */
function rock(v) {
  const w = 20;
  const h = 17;
  const p = new Pixels(w, h);
  const baseY = h - 2;
  p.under(2, baseY - 1, 16, 2, 'rgba(0,0,0,0.25)');
  if (v === 0) {
    p.ellipse(10, 9, 8, 6, '#8b857d');
  } else {
    p.ellipse(8, 10, 6, 5, '#8b857d');
    p.ellipse(14, 11, 4.5, 4, '#8b857d');
  }
  p.recolor((x, y) => y >= 11, '#6f6a63');
  p.recolor((x, y) => y >= 13, '#5d5853');
  p.ellipse(v ? 7 : 8, v ? 8 : 6, 4, 2, '#aaa49b');
  p.set(v ? 5 : 6, v ? 7 : 5, '#c9c3b9');
  p.set(12, 8, '#5d5853'); p.set(13, 9, '#5d5853'); p.set(13, 10, '#5d5853');
  p.outline(OUTLINE);
  return { canvas: p.toCanvas(), baseY };
}

/** 木の実の茂み */
function bush(v) {
  const w = 18;
  const h = 16;
  const p = new Pixels(w, h);
  const baseY = h - 2;
  p.under(2, baseY - 1, 14, 2, 'rgba(0,0,0,0.25)');
  p.ellipse(9, 9, 7, 5, '#3f8a3a');
  p.ellipse(5, 7, 3.5, 3.5, '#3f8a3a');
  p.ellipse(12, 6, 4, 3.5, '#3f8a3a');
  p.recolor((x, y) => y >= 11 || x + y > 21, '#2c6a2d');
  p.ellipse(6, 5, 2, 1.5, '#64b052');
  p.ellipse(11, 4, 2, 1.2, '#64b052');
  const berries = v ? [[4, 9], [8, 7], [12, 9], [14, 6], [9, 11]] : [[5, 8], [9, 9], [13, 8], [7, 5], [11, 11]];
  for (const [x, y] of berries) {
    p.set(x, y, '#d8324a');
    p.set(x + 1, y, '#a91f37');
    p.set(x, y - 1, '#ff8a9a');
  }
  p.outline(OUTLINE);
  return { canvas: p.toCanvas(), baseY };
}

/** 公共拠点の旗 */
function beacon() {
  const w = 18;
  const h = 34;
  const p = new Pixels(w, h);
  const baseY = h - 3;
  p.under(3, baseY, 12, 2, 'rgba(0,0,0,0.25)');
  // 石の台座
  p.rect(4, baseY - 4, 9, 4, '#9a8f7e');
  p.rect(4, baseY - 4, 9, 1, '#b5aa98');
  p.rect(4, baseY - 1, 9, 1, '#7d7365');
  // 柱
  p.rect(7, 3, 3, baseY - 6, '#7a5230');
  p.rect(9, 3, 1, baseY - 6, '#56391f');
  p.rect(7, 3, 1, baseY - 6, '#9a6c3e');
  p.rect(7, 1, 3, 2, '#e9c46a');
  // 旗
  p.rect(10, 4, 7, 9, '#e9c46a');
  p.rect(10, 11, 7, 2, '#c9a24a');
  p.rect(16, 4, 1, 9, '#c9a24a');
  p.rect(12, 6, 3, 3, '#fff4c2');
  p.set(13, 7, '#c9a24a');
  p.set(16, 13, '#c9a24a');
  p.outline(OUTLINE);
  return { canvas: p.toCanvas(), baseY };
}
