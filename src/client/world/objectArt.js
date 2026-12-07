// 地面の上に立つ「物」のピクセルアート（木・岩・茂み・拠点の旗）
// 地面とは別のスプライトにして、足元のy座標で前後を決める。
// これで、木の後ろ（上側）に回るとキャラが葉に隠れ、手前では木の前に描かれる。
//
// 描き方の方針：光は左上から。葉は小さな房をいくつも重ね、房ごとに明るい面と暗い面を付ける。
// 縁取りは真っ黒ではなく、その物の一番暗い色にする。影は右下にずらして地面に落とす。

import { Pixels, shade } from '../art/Pixels.js';
import { T } from '../../shared/terrain.js';
import { rand01 } from '../../shared/random.js';

/** 種類ごとの絵。variants から1つを、マスごとに決まった乱数で選ぶ */
const OBJECTS = {
  [T.TREE]: { variants: ['tree-round-0', 'tree-round-1', 'tree-round-2', 'tree-pine-0', 'tree-pine-1'] },
  [T.BOULDER]: { variants: ['rock-0', 'rock-1', 'rock-2'] },
  [T.BUSH]: { variants: ['bush-0', 'bush-1'] },
  [T.BEACON]: { variants: ['beacon'] },
  [T.TALL_GRASS]: { variants: ['tallgrass-0', 'tallgrass-1'] },
};

const LEAF_A = { base: '#3f8f2c', dark: '#2a6a22', deep: '#1c4c18', light: '#5fb03a', hi: '#9ad55c', line: '#173a12' };
const LEAF_B = { base: '#4c9a2e', dark: '#337524', deep: '#225519', light: '#71bd40', hi: '#b2e06a', line: '#1a4013' };
const LEAF_C = { base: '#368434', dark: '#256229', deep: '#18461d', light: '#55a84a', hi: '#8fd070', line: '#123516' };
const PINE_A = { base: '#2d7253', dark: '#1e533e', deep: '#143b2d', light: '#43936a', hi: '#79c08e', line: '#0f2a21' };
const PINE_B = { base: '#336f4a', dark: '#224f35', deep: '#173a27', light: '#4a8e5f', hi: '#86c58a', line: '#11291c' };

const ART = {
  'tree-round-0': () => roundTree(LEAF_A, 0),
  'tree-round-1': () => roundTree(LEAF_B, 1),
  'tree-round-2': () => roundTree(LEAF_C, 2),
  'tree-pine-0': () => pineTree(PINE_A, 0),
  'tree-pine-1': () => pineTree(PINE_B, 1),
  'rock-0': () => rock(0),
  'rock-1': () => rock(1),
  'rock-2': () => rock(2),
  'bush-0': () => bush(0),
  'bush-1': () => bush(1),
  beacon: () => beacon(),
  'tallgrass-0': () => tallGrass(0),
  'tallgrass-1': () => tallGrass(1),
  'crop-wheat-0': () => sprout('#6fb84a'),
  'crop-wheat-1': () => wheat(1),
  'crop-wheat-2': () => wheat(2),
  'crop-wheat-3': () => wheat(3),
  'crop-carrot-0': () => sprout('#5fae4a'),
  'crop-carrot-1': () => carrot(1),
  'crop-carrot-2': () => carrot(2),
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

/** 作物のスプライト（段階ごとに絵が変わる） */
export function cropObjectFor(crop) {
  if (!crop) return null;
  const key = `crop-${crop.c}-${crop.s}`;
  if (!origins.has(key)) return null;
  return { key, originY: origins.get(key) };
}

// ---- 絵 ----

const SHADOW = 'rgba(10, 30, 5, 0.32)';

/** 葉の房：中を塗り、左上を明るく、右下を暗くする */
function leafCluster(p, cx, cy, r, c) {
  p.ellipse(cx, cy, r, r * 0.92, c.base);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = (x + 0.5 - cx) / r;
      const dy = (y + 0.5 - cy) / (r * 0.92);
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const lit = -dx * 0.6 - dy * 0.8; // 左上ほど大きい
      if (lit > 0.55 && d < 0.55) p.set(x, y, c.light);
      else if (lit < -0.45 && d > 0.35) p.set(x, y, c.dark);
    }
  }
  // 房の上のつや
  p.set(Math.round(cx - r * 0.35), Math.round(cy - r * 0.45), c.hi);
  if (r >= 4) p.set(Math.round(cx - r * 0.35) + 1, Math.round(cy - r * 0.45), c.hi);
}

/** 広葉樹（房が重なった丸い木） */
function roundTree(c, v) {
  const w = 30;
  const h = 38;
  const p = new Pixels(w, h);
  const baseY = h - 4;
  p.underEllipse(17, baseY + 1, 12, 3, SHADOW);
  // 幹と根元
  p.rect(13, baseY - 11, 4, 11, '#6e4a2a');
  p.rect(16, baseY - 11, 1, 11, '#4c321b');
  p.rect(13, baseY - 11, 1, 11, '#8d6338');
  p.rect(12, baseY - 1, 6, 1, '#5d3e22');
  p.set(11, baseY - 1, '#5d3e22');
  p.set(18, baseY - 1, '#4c321b');
  // 房（奥 → 手前の順に描く）
  const r = (i) => rand01(i, v, 313);
  const clusters = [
    [15, 9, 7], [8, 13, 6], [22, 13, 6], [11, 6, 5], [19, 6, 5],
    [6, 19, 5], [24, 19, 5], [15, 15, 7], [10, 21, 5], [20, 21, 5], [15, 22, 5],
  ];
  for (let i = 0; i < clusters.length; i++) {
    const [x, y, s] = clusters[i];
    leafCluster(p, x + (r(i) - 0.5) * 1.5, y + (r(i + 20) - 0.5) * 1.5, s, c);
  }
  // 下の方は奥まって暗い
  p.recolor((x, y) => y >= 24 && p.get(x, y) !== '#6e4a2a' && p.get(x, y) !== '#4c321b' && p.get(x, y) !== '#8d6338' && y < baseY - 5, c.dark);
  p.recolor((x, y) => y >= 26 && y < baseY - 6 && (x + y) % 2 === 0 && [c.dark, c.base].includes(p.get(x, y)), c.deep);
  p.outline(c.line);
  return { canvas: p.toCanvas(), baseY };
}

/** 針葉樹（ぎざぎざの段が重なる） */
function pineTree(c, v) {
  const w = 24;
  const h = 44;
  const p = new Pixels(w, h);
  const baseY = h - 4;
  const cx = 12;
  p.underEllipse(14, baseY + 1, 9, 2.5, SHADOW);
  p.rect(10, baseY - 6, 4, 6, '#6e4a2a');
  p.rect(13, baseY - 6, 1, 6, '#4c321b');
  p.rect(10, baseY - 6, 1, 6, '#8d6338');
  // 段：下から上へ。各段は下が広いぎざぎざの三角
  const tiers = [
    [baseY - 17, baseY - 5, 3, 11],
    [baseY - 25, baseY - 13, 3, 9],
    [baseY - 32, baseY - 21, 2, 7],
    [2, baseY - 28, 1, 4],
  ];
  tiers.forEach(([top, bottom, wTop, wBottom], ti) => {
    for (let y = top; y <= bottom; y++) {
      const t = (y - top) / Math.max(1, bottom - top);
      const half = wTop + (wBottom - wTop) * t;
      const jag = y === bottom ? 0 : (y - top) % 3 === 2 ? 1 : 0; // 段の途中のぎざぎざ
      for (let x = Math.round(cx - half - jag); x < Math.round(cx + half + jag); x++) {
        const rel = (x + 0.5 - cx) / half;
        let col = c.base;
        if (rel > 0.25) col = c.dark;
        if (rel > 0.7) col = c.deep;
        if (rel < -0.45) col = c.light;
        if (y >= bottom - 1) col = rel < -0.2 ? c.base : c.deep; // 段の下は影
        p.set(x, y, col);
      }
    }
    // 段の下の縁をぎざぎざに
    for (let x = Math.round(cx - wBottom); x < Math.round(cx + wBottom); x += 2) p.set(x, bottom + 1, c.deep);
    // 葉先のつや
    p.set(cx - 2, top + 2 + (ti % 2), c.hi);
    p.set(cx - 3, top + 4, c.hi);
    if (rand01(ti, v, 17) > 0.4) p.set(cx - 5 + ti, bottom - 3, c.hi);
  });
  p.outline(c.line);
  return { canvas: p.toCanvas(), baseY };
}

/** 岩 */
function rock(v) {
  const w = 22;
  const h = 18;
  const p = new Pixels(w, h);
  const baseY = h - 3;
  const base = '#8e8a84';
  const light = '#b4b0a8';
  const top = '#cfccc4';
  const dark = '#6c6862';
  const deep = '#4f4c48';
  p.underEllipse(12, baseY, 9, 2.5, 'rgba(10, 20, 5, 0.35)');
  if (v === 0) {
    p.ellipse(11, 9, 8, 6, base);
  } else if (v === 1) {
    p.ellipse(8, 10, 6, 5, base);
    p.ellipse(15, 11, 5, 4, base);
  } else {
    p.ellipse(11, 10, 7, 5, base);
    p.ellipse(9, 7, 4, 3, base);
  }
  // 面：上は明るく、下は暗く
  p.recolor((x, y) => y <= 6, light);
  p.recolor((x, y) => y >= 11, dark);
  p.recolor((x, y) => y >= 13, deep);
  p.recolor((x, y) => y <= 4 && x < 12, top);
  // ひびと小さな出っ張り
  const crack = [[13, 7], [14, 8], [14, 9], [15, 10]];
  for (const [x, y] of crack) if (p.get(x, y)) p.set(x, y, deep);
  if (p.get(6, 8)) p.set(6, 8, light);
  if (p.get(7, 9)) p.set(7, 9, light);
  p.outline('#2e2b28');
  return { canvas: p.toCanvas(), baseY };
}

/** 木の実の茂み */
function bush(v) {
  const w = 20;
  const h = 18;
  const p = new Pixels(w, h);
  const baseY = h - 3;
  const c = LEAF_B;
  p.underEllipse(11, baseY, 8, 2.5, SHADOW);
  leafCluster(p, 10, 10, 6, c);
  leafCluster(p, 5, 9, 4, c);
  leafCluster(p, 15, 9, 4, c);
  leafCluster(p, 8, 6, 4, c);
  leafCluster(p, 13, 6, 3.5, c);
  p.recolor((x, y) => y >= 13, c.dark);
  const berries = v ? [[4, 9], [8, 7], [12, 10], [15, 7], [10, 12], [6, 12]] : [[5, 8], [9, 10], [14, 9], [8, 5], [12, 12], [16, 11]];
  for (const [x, y] of berries) {
    p.set(x, y, '#d8324a');
    p.set(x + 1, y, '#a91f37');
    p.set(x, y + 1, '#a91f37');
    p.set(x, y - 1, '#ff9aaa');
  }
  p.outline(c.line);
  return { canvas: p.toCanvas(), baseY };
}

/** 公共拠点の旗 */
function beacon() {
  const w = 20;
  const h = 36;
  const p = new Pixels(w, h);
  const baseY = h - 4;
  p.underEllipse(11, baseY + 1, 8, 2, 'rgba(10, 20, 5, 0.35)');
  // 石の台座
  p.rect(4, baseY - 4, 11, 4, '#9a8f7e');
  p.rect(4, baseY - 4, 11, 1, '#c4b9a5');
  p.rect(4, baseY - 1, 11, 1, '#6f6656');
  p.rect(5, baseY - 6, 9, 2, '#b5aa98');
  // 柱
  p.rect(8, 3, 3, baseY - 8, '#7a5230');
  p.rect(10, 3, 1, baseY - 8, '#56391f');
  p.rect(8, 3, 1, baseY - 8, '#a0723f');
  p.rect(8, 1, 3, 2, '#f0c75e');
  // 旗（なびいている）
  for (let x = 0; x < 8; x++) {
    const wave = x % 4 === 3 ? 1 : 0;
    p.rect(11 + x, 4 + wave, 1, 9 - (x > 5 ? 1 : 0), x > 5 ? '#d4a845' : '#f0c75e');
  }
  p.rect(11, 11, 7, 2, '#c9963a');
  p.rect(13, 6, 3, 3, '#fff4c2');
  p.set(14, 7, '#c9963a');
  p.outline('#2a1a0c');
  return { canvas: p.toCanvas(), baseY };
}

/** 草むら（背の高い草の束。通れる） */
function tallGrass(v) {
  const w = 16;
  const h = 18;
  const p = new Pixels(w, h);
  const baseY = h - 3;
  p.underEllipse(8, baseY, 6, 1.5, 'rgba(10, 30, 5, 0.25)');
  const blades = v
    ? [[3, 8, -1], [5, 4, 0], [7, 2, 0], [9, 5, 1], [11, 7, 1], [6, 7, -1], [10, 9, 0]]
    : [[2, 9, -1], [4, 5, 0], [6, 3, -1], [8, 2, 0], [10, 4, 1], [12, 8, 1], [8, 7, 0]];
  blades.forEach(([x, top, lean], i) => {
    for (let y = top; y <= baseY; y++) {
      const bend = Math.round(lean * (baseY - y) / 6);
      const col = y < top + 2 ? '#a6d65e' : i % 2 ? '#4f8f26' : '#5fa32e';
      p.set(x + bend, y, col);
      if (y > baseY - 4) p.set(x + bend + 1, y, '#3c7420');
    }
  });
  p.outline('#1d3d10');
  return { canvas: p.toCanvas(), baseY };
}

/** 芽 */
function sprout(color) {
  const p = new Pixels(12, 12);
  const baseY = 10;
  p.rect(5, 6, 1, 4, '#4a8a2a');
  p.rect(3, 5, 2, 1, color);
  p.rect(2, 4, 2, 1, color);
  p.rect(6, 4, 2, 1, color);
  p.rect(7, 3, 2, 1, shade(color, 0.25));
  p.outline('#1d3d10');
  return { canvas: p.toCanvas(), baseY };
}

/** 小麦（1: 若い 2: 伸びた 3: 実った） */
function wheat(stage) {
  const w = 14;
  const h = stage === 1 ? 14 : 20;
  const p = new Pixels(w, h);
  const baseY = h - 2;
  const top = stage === 1 ? 6 : 3;
  const ripe = stage === 3;
  const stem = ripe ? '#c9a640' : '#5d9a34';
  const stemDark = ripe ? '#a6822c' : '#447a26';
  for (const [x, lean] of [[3, -1], [5, 0], [7, 0], [9, 1], [11, 1]]) {
    for (let y = top + 2; y <= baseY; y++) p.set(x + Math.round(lean * (baseY - y) / 8), y, (x + y) % 3 ? stem : stemDark);
    if (stage >= 2) {
      // 穂
      const hx = x + lean;
      const head = ripe ? ['#f2d36a', '#d8b04a'] : ['#9cc75a', '#7aa844'];
      for (let y = top - 1; y < top + 3; y++) p.set(hx, y, head[(y + x) % 2]);
      p.set(hx - 1, top + 1, head[1]);
      p.set(hx + 1, top, head[1]);
    }
  }
  p.outline(ripe ? '#4a3510' : '#1d3d10');
  return { canvas: p.toCanvas(), baseY };
}

/** にんじん（1: 葉が出た 2: 実った＝土からオレンジが見える） */
function carrot(stage) {
  const p = new Pixels(14, 14);
  const baseY = 12;
  const leaf = '#4f9e34';
  const leafLight = '#79c24c';
  for (const [x, top] of [[4, 4], [6, 2], [8, 3], [10, 5]]) {
    for (let y = top; y < 10; y++) p.set(x + (y < 6 ? (x < 7 ? -1 : 1) : 0), y, y < top + 2 ? leafLight : leaf);
  }
  p.rect(5, 8, 5, 2, leaf);
  if (stage >= 2) {
    p.rect(5, 10, 4, 2, '#e8822e');
    p.rect(5, 10, 2, 1, '#f6a650');
    p.set(9, 10, '#c96a20');
  }
  p.outline('#1d3d10');
  return { canvas: p.toCanvas(), baseY };
}

export { shade };
