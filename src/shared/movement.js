// 移動ロジック（画面描画に依存しない純粋な関数）
// 将来はサーバーでも同じ関数を使い、サーバー側で位置を判定する（チート対策）。

import {
  TILE_SIZE, WORLD_PX, PLAYER_SPEED_TILES, PLAYER_RADIUS_PX, MAX_STEP_SEC,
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
 */
export function stepMovement(state, input, dtSec) {
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, MAX_STEP_SEC);
  const dir = normalizeInput(input.x, input.y);
  const speed = PLAYER_SPEED_TILES * TILE_SIZE;
  return {
    x: clamp(state.x + dir.x * speed * dt, PLAYER_RADIUS_PX, WORLD_PX - PLAYER_RADIUS_PX),
    y: clamp(state.y + dir.y * speed * dt, PLAYER_RADIUS_PX, WORLD_PX - PLAYER_RADIUS_PX),
    facing: facingFrom(dir.x, dir.y, state.facing),
    moving: dir.x !== 0 || dir.y !== 0,
  };
}
