// スポーン地点の決定
// オンラインではサーバーが決めて送る。オフラインではブラウザ側で決める。

import { TILE_SIZE, WORLD_TILES, SPAWN_MARGIN_TILES } from './constants.js';
import { T } from './terrain.js';

const MIN_REACHABLE = 1500; // 歩いて行ける範囲がこのマス数より狭い場所には出さない（閉じ込め防止）
const ATTEMPTS = 400;

function center(tx, ty) {
  return { x: tx * TILE_SIZE + TILE_SIZE / 2, y: ty * TILE_SIZE + TILE_SIZE / 2 };
}

/**
 * ワールド内のランダムなマスの中心（px）を返す
 * terrain を渡すと、草原か砂浜で、広い範囲につながっている場所だけを選ぶ
 */
export function pickSpawnPoint(rng = Math.random, terrain = null) {
  const range = WORLD_TILES - SPAWN_MARGIN_TILES * 2;
  const randomTile = () => [
    SPAWN_MARGIN_TILES + Math.floor(rng() * range),
    SPAWN_MARGIN_TILES + Math.floor(rng() * range),
  ];
  if (!terrain) return center(...randomTile());

  for (let i = 0; i < ATTEMPTS; i++) {
    const [tx, ty] = randomTile();
    const type = terrain.tileAt(tx, ty);
    if (type !== T.GRASS && type !== T.SAND) continue;
    if (terrain.reachableCount(tx, ty, MIN_REACHABLE) >= MIN_REACHABLE) return center(tx, ty);
  }
  // 見つからなかったとき（まず起きない）：中央から外側へ、歩けるマスを探す
  const mid = Math.floor(WORLD_TILES / 2);
  for (let r = 0; r < WORLD_TILES / 2; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (!terrain.isSolid(mid + dx, mid + dy)) return center(mid + dx, mid + dy);
      }
    }
  }
  return center(mid, mid);
}
