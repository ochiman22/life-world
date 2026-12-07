// 銃（猟銃・グレネードランチャー）の弾道。サーバーが判定し、クライアントは見た目だけ描く
//
// ・向いている方向にまっすぐ飛び、最初に当たった人・動物にダメージ
// ・壁・木・岩などの通れないマスで止まる
// ・グレネードは当たった場所（または届いた先）で爆発し、まわりの全員にダメージ
// ・ハンターは銃のダメージ1.25倍、弾を使わないことがある（半分の確率）

import { TILE_SIZE } from './constants.js';
import { attackPoint } from './combat.js';

export const HUNTER_GUN_DAMAGE = 1.25;
export const HUNTER_AMMO_SAVE = 0.5;
const STEP_PX = 4;
const HIT_PX = 9;

const DIR = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };

/**
 * 弾道を調べる
 * @param {{x, y, facing}} shooter
 * @param {Array<{x, y, cy}>} targets 当たる候補（cy = 体の中心の y）
 * @returns {{x1, y1, x2, y2, hit: object|null}}
 */
export function traceShot(shooter, rangeTiles, targets, terrain) {
  const start = attackPoint(shooter.x, shooter.y, shooter.facing);
  const [dx, dy] = DIR[shooter.facing] || DIR.down;
  const x1 = shooter.x + dx * 6;
  const y1 = shooter.y - 8 + dy * 6;
  const max = rangeTiles * TILE_SIZE;
  let x = start.x;
  let y = start.y;
  for (let d = 0; d <= max; d += STEP_PX) {
    x = x1 + dx * d;
    y = y1 + dy * d;
    for (const t of targets) {
      if (t.self) continue;
      if (Math.abs(t.x - x) <= HIT_PX && Math.abs(t.cy - y) <= HIT_PX + 2) return { x1, y1, x2: x, y2: y, hit: t };
    }
    if (terrain && terrain.isSolid(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE))) {
      return { x1, y1, x2: x, y2: y, hit: null };
    }
  }
  return { x1, y1, x2: x, y2: y, hit: null };
}

/** 爆発に巻き込まれる相手 */
export function inBlast(x, y, radius, targets) {
  return targets.filter((t) => !t.self && Math.hypot(t.x - x, t.cy - y) <= radius);
}
