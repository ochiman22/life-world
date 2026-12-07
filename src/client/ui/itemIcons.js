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
};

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
