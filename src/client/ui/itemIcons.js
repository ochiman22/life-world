// アイテムのアイコン（16x16のピクセルアート）を作り、画像URLとして使い回す

const cache = new Map();

const DRAW = {
  wood(p) {
    // 丸太2本
    p(2, 8, 11, 4, '#8a5a32');
    p(2, 8, 11, 1, '#a8733f');
    p(2, 11, 11, 1, '#6b4426');
    p(11, 8, 3, 4, '#d9b27a');
    p(12, 9, 1, 2, '#b08350');
    p(4, 4, 10, 4, '#7d5230');
    p(4, 4, 10, 1, '#9c6a3b');
    p(12, 4, 3, 4, '#d1a86f');
    p(13, 5, 1, 2, '#a97d4b');
  },
  bread(p) {
    p(2, 6, 12, 6, '#c98a45');
    p(3, 5, 10, 1, '#c98a45');
    p(3, 5, 10, 2, '#e0a862');
    p(2, 11, 12, 1, '#9a6530');
    p(5, 7, 1, 2, '#f3d08f');
    p(8, 7, 1, 2, '#f3d08f');
    p(11, 7, 1, 2, '#f3d08f');
  },
  berry(p) {
    p(7, 2, 2, 3, '#4c7a2e');
    p(9, 3, 3, 1, '#5f9a3a');
    p(3, 6, 4, 4, '#b8283c');
    p(8, 5, 4, 4, '#c93448');
    p(6, 9, 4, 4, '#a8223a');
    p(4, 7, 1, 1, '#f08b98');
    p(9, 6, 1, 1, '#f39aa6');
    p(7, 10, 1, 1, '#e7808e');
  },
  stone(p) {
    p(3, 6, 10, 7, '#8b857d');
    p(4, 5, 8, 1, '#8b857d');
    p(4, 6, 4, 2, '#aaa49b');
    p(3, 11, 10, 2, '#6f6a63');
    p(10, 7, 1, 3, '#5d5853');
  },
  fiber(p) {
    // 草の束（ひもで結んである）
    for (const [x, c] of [[4, '#5fa32e'], [6, '#4f8f26'], [8, '#6fb83a'], [10, '#4f8f26'], [12, '#5fa32e']]) p(x, 2, 1, 12, c);
    p(5, 3, 1, 3, '#86c84a');
    p(9, 2, 1, 3, '#86c84a');
    p(3, 8, 11, 2, '#b08a4a');
    p(3, 8, 11, 1, '#d1ab66');
  },
  seed_wheat(p) {
    seedBag(p, '#e9c46a');
  },
  seed_carrot(p) {
    seedBag(p, '#e8822e');
  },
  wheat(p) {
    for (const x of [4, 7, 10]) {
      p(x, 7, 1, 8, '#c9a640');
      p(x - 1, 2, 3, 5, '#f2d36a');
      p(x, 2, 1, 5, '#d8b04a');
    }
    p(3, 10, 10, 2, '#9a6c3e');
  },
  carrot(p) {
    p(7, 1, 1, 4, '#4f9e34');
    p(5, 2, 2, 2, '#79c24c');
    p(9, 2, 2, 2, '#79c24c');
    p(5, 5, 6, 3, '#e8822e');
    p(6, 8, 4, 3, '#e8822e');
    p(7, 11, 2, 3, '#e8822e');
    p(6, 5, 2, 2, '#f6a650');
    p(9, 7, 1, 1, '#c96a20');
    p(7, 10, 1, 1, '#c96a20');
  },
  water(p) {
    // 両手ですくった水
    p(2, 9, 12, 4, '#d29e74');
    p(3, 13, 10, 1, '#a8774f');
    p(3, 7, 10, 3, '#4fa3e3');
    p(4, 7, 4, 1, '#bfe1fb');
    p(2, 8, 1, 2, '#d29e74');
    p(13, 8, 1, 2, '#d29e74');
  },
};

/** 種の袋（口から種がのぞく） */
function seedBag(p, seedColor) {
  p(4, 5, 8, 9, '#c9a46e');
  p(5, 4, 6, 1, '#c9a46e');
  p(4, 5, 8, 1, '#e0c08a');
  p(4, 13, 8, 1, '#9a7a4a');
  p(6, 3, 4, 1, '#8a6a3a');
  p(6, 6, 1, 1, seedColor);
  p(8, 7, 1, 1, seedColor);
  p(10, 6, 1, 1, seedColor);
  p(7, 9, 2, 2, seedColor);
}

/** アイテムのアイコン画像（data URL）を返す */
export function itemIconUrl(id) {
  if (cache.has(id)) return cache.get(id);
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  const p = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  (DRAW[id] || ((q) => q(4, 4, 8, 8, '#c33')))(p);
  const url = canvas.toDataURL();
  cache.set(id, url);
  return url;
}
