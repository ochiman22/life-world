// 乱数ユーティリティ
// 「同じシード＋同じ座標なら必ず同じ結果」になる関数を使い、
// 地形をサーバーとクライアントで同じように再現できるようにする。

/** 整数座標とシードから 0〜2^32-1 のハッシュ値を作る */
export function hash2(x, y, seed) {
  let h = (seed ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 座標ごとに決まる 0以上1未満 の値 */
export function rand01(x, y, seed) {
  return hash2(x, y, seed) / 4294967296;
}

/** なめらかに変化するノイズ（0〜1）。scale マスごとに値が変わる */
export function valueNoise(x, y, scale, seed) {
  const gx = Math.floor(x / scale);
  const gy = Math.floor(y / scale);
  const fx = smooth(x / scale - gx);
  const fy = smooth(y / scale - gy);
  const a = rand01(gx, gy, seed);
  const b = rand01(gx + 1, gy, seed);
  const c = rand01(gx, gy + 1, seed);
  const d = rand01(gx + 1, gy + 1, seed);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return top + (bottom - top) * fy;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

/** シード付きの乱数生成器（呼ぶたびに 0以上1未満 を返す） */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  return (Math.random() * 4294967296) >>> 0;
}

export function pick(list, rng) {
  return list[Math.floor(rng() * list.length) % list.length];
}
