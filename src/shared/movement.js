// 移動ロジック（画面描画に依存しない純粋な関数）
// 将来はサーバーでも同じ関数を使い、サーバー側で位置を判定する（チート対策）。

import {
  TILE_SIZE, WORLD_PX, PLAYER_SPEED_TILES, PLAYER_RADIUS_PX, MAX_STEP_SEC, RUN_MULTIPLIER,
} from './constants.js';

const DEAD_ZONE = 0.15; // スティックの遊び

/** 入力ベクトルを長さ1以下に整える。小さすぎる入力は0にする */
export function normalizeInput(ix, iy) {
  const len = Math.hypot(ix, iy);
  if (!Number.isFinite(len) || len < DEAD_ZONE) return { x: 0, y: 0 };
  const m = Math.min(len, 1);
  return { x: (ix / len) * m, y: (iy / len) * m };
}

/** 移動方向から向きを決める。止まっているときは前の向きのまま */
export function facingFrom(x, y, prev) {
  if (x === 0 && y === 0) return prev;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * 1回分の移動を計算する
 * @param {{x:number,y:number,facing:string}} state 現在の位置（px）と向き
 * @param {{x:number,y:number}} input -1〜1 の入力
 * @param {number} dtSec 経過秒
 * @param {import('./terrain.js').Terrain} [terrain] 渡すと、水・木・山などに入れなくなる
 */
export function stepMovement(state, input, dtSec, terrain = null) {
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, MAX_STEP_SEC);
  const dir = normalizeInput(input.x, input.y);
  // 走るかどうかは呼び出し側がスタミナを見て決める（input.run）
  // 乗り物は input.mul（自転車1.8倍・車2.8倍）。乗っている間は走れない
  const speed = PLAYER_SPEED_TILES * TILE_SIZE * (input.mul > 1 ? input.mul : input.run ? RUN_MULTIPLIER : 1);
  const nx = clamp(state.x + dir.x * speed * dt, PLAYER_RADIUS_PX, WORLD_PX - PLAYER_RADIUS_PX);
  const ny = clamp(state.y + dir.y * speed * dt, PLAYER_RADIUS_PX, WORLD_PX - PLAYER_RADIUS_PX);

  let x = nx;
  let y = ny;
  if (terrain) {
    // 横と縦を別々に判定するので、壁に沿って滑るように動ける。
    // すでに通れない場所に重なっている（埋まっている）ときは、抜け出せるように判定しない。
    const stuck = terrain.footBlocked(state.x, state.y);
    x = stuck || !terrain.footBlocked(nx, state.y) ? nx : state.x;
    y = stuck || !terrain.footBlocked(x, ny) ? ny : state.y;
  }
  return {
    x,
    y,
    facing: facingFrom(dir.x, dir.y, state.facing),
    moving: dir.x !== 0 || dir.y !== 0,
  };
}
