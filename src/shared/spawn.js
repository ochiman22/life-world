// スポーン地点の決定
// 試作ではブラウザ側で決めるが、オンライン化した後はサーバーが決めて送る。

import { TILE_SIZE, WORLD_TILES, SPAWN_MARGIN_TILES } from './constants.js';

/** ワールド内のランダムなマスの中心（px）を返す */
export function pickSpawnPoint(rng = Math.random) {
  const range = WORLD_TILES - SPAWN_MARGIN_TILES * 2;
  const tx = SPAWN_MARGIN_TILES + Math.floor(rng() * range);
  const ty = SPAWN_MARGIN_TILES + Math.floor(rng() * range);
  return { x: tx * TILE_SIZE + TILE_SIZE / 2, y: ty * TILE_SIZE + TILE_SIZE / 2 };
}
