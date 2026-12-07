// 公共拠点（安全地帯）
// 各地に小さな広場（石畳）と旗を置く。拠点の中ではログアウトしても安全（キャラは世界から消える）。
// 位置はシードから決まるので、サーバーとクライアントで同じ場所になる。
// 第3期で、ここに買取所（お金の入口）を追加する予定。

import { WORLD_TILES, TILE_SIZE } from './constants.js';
import { rand01 } from './random.js';

export const OUTPOST_RADIUS = 4;  // 石畳の広場の半径（マス）
export const SAFE_RADIUS = 6;     // 安全地帯の半径（マス）
const GRID = 3;                   // ワールドを 3x3 に分け、それぞれに1つずつ置く
const MARGIN = 48;                // 外周の海を避ける
const ATTEMPTS = 60;
const MIN_REACHABLE = 1500;

/**
 * 拠点の中心のマス一覧を求める
 * @param {number} seed
 * @param {(tx:number, ty:number) => number} baseTile 拠点を置く前の地形
 * @param {(type:number) => boolean} isSolid
 * @param {(type:number) => boolean} isUnbuildable 拠点を置けない地形（水・山）
 */
export function computeOutposts(seed, baseTile, isSolid, isUnbuildable) {
  const cache = new Map();
  const tile = (x, y) => {
    const k = x * 4096 + y;
    let v = cache.get(k);
    if (v === undefined) { v = baseTile(x, y); cache.set(k, v); }
    return v;
  };
  const inPlaza = (x, y, cx, cy) => (x - cx) ** 2 + (y - cy) ** 2 <= (OUTPOST_RADIUS + 0.5) ** 2;

  const result = [];
  const span = (WORLD_TILES - MARGIN * 2) / GRID;
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      for (let i = 0; i < ATTEMPTS; i++) {
        const cx = Math.floor(MARGIN + span * (gx + 0.15 + 0.7 * rand01(gx * 97 + i, gy, seed + 211)));
        const cy = Math.floor(MARGIN + span * (gy + 0.15 + 0.7 * rand01(gx, gy * 89 + i, seed + 223)));
        if (!plazaFits(cx, cy, tile, isUnbuildable)) continue;
        if (reachable(cx, cy, tile, isSolid, (x, y) => inPlaza(x, y, cx, cy)) < MIN_REACHABLE) continue;
        result.push({ tx: cx, ty: cy });
        break;
      }
    }
  }
  return result;
}

function plazaFits(cx, cy, tile, isUnbuildable) {
  for (let y = cy - OUTPOST_RADIUS - 1; y <= cy + OUTPOST_RADIUS + 1; y++) {
    for (let x = cx - OUTPOST_RADIUS - 1; x <= cx + OUTPOST_RADIUS + 1; x++) {
      if (isUnbuildable(tile(x, y))) return false;
    }
  }
  return true;
}

/** 広場から歩いて行けるマス数（広場の中は通れるものとして数える） */
function reachable(cx, cy, tile, isSolid, inPlaza) {
  const seen = new Set([cx * 4096 + cy]);
  const queue = [[cx, cy]];
  for (let i = 0; i < queue.length && seen.size < MIN_REACHABLE; i++) {
    const [x, y] = queue[i];
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const k = nx * 4096 + ny;
      if (seen.has(k)) continue;
      if (!inPlaza(nx, ny) && isSolid(tile(nx, ny))) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  return seen.size;
}

/** マスが拠点の広場に入るなら 'center' か 'plaza'、入らなければ null */
export function outpostPart(outposts, tx, ty) {
  for (const o of outposts) {
    const d2 = (tx - o.tx) ** 2 + (ty - o.ty) ** 2;
    if (d2 === 0) return 'center';
    if (d2 <= (OUTPOST_RADIUS + 0.5) ** 2) return 'plaza';
  }
  return null;
}

/** 位置(px)が安全地帯の中か */
export function isInSafeZone(outposts, x, y) {
  const r = (SAFE_RADIUS + 0.5) * TILE_SIZE;
  for (const o of outposts) {
    const dx = x - (o.tx * TILE_SIZE + TILE_SIZE / 2);
    const dy = y - (o.ty * TILE_SIZE + TILE_SIZE / 2);
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}

/** 一番近い拠点までの方角と距離（マス） */
export function nearestOutpost(outposts, x, y) {
  let best = null;
  for (const o of outposts) {
    const dx = o.tx + 0.5 - x / TILE_SIZE;
    const dy = o.ty + 0.5 - y / TILE_SIZE;
    const dist = Math.hypot(dx, dy);
    if (!best || dist < best.dist) best = { dx, dy, dist, outpost: o };
  }
  return best;
}

const DIRS = ['東', '南東', '南', '南西', '西', '北西', '北', '北東'];

/** 方角を日本語で（上が北） */
export function directionName(dx, dy) {
  const angle = Math.atan2(dy, dx); // 右が0、下が正
  const i = Math.round(angle / (Math.PI / 4));
  return DIRS[(i + 8) % 8];
}
