// 攻撃と犯罪のルール（サーバーが判定する。数値は仮の値）
//
// ・攻撃ボタンで、目の前の人を攻撃する。素手でも攻撃できる。武器や道具で強くなる
// ・公共拠点（安全地帯）の中では、攻撃する側もされる側も攻撃できない
// ・罪のない人を攻撃すると「犯罪者」になる（30分）。殺すと2時間
// ・犯罪者を攻撃しても罪にはならない（正当防衛・のちの警察や賞金首の土台）
// ・眠っているキャラ（安全地帯の外でログアウトしたキャラ）も攻撃できる

import { ITEMS } from './items.js';

export const ATTACK_COOLDOWN_MS = 600;
export const HAND_DAMAGE = 8;
export const HIT_RADIUS_PX = 14;
export const MELEE_RANGE_PX = 32; // 近接攻撃が届く距離（体の中心どうし。約2マス）
// 通信の遅れの分だけ許す距離。画面で狙った相手が、サーバーの位置でこの分まで離れていても当たりにする
// （走りながらだと、自分は画面の方が先に進み、相手は画面の方が遅れて見えるため）
export const LAG_ALLOW_PX = 40;

const FACE_VEC = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };

/**
 * 近接攻撃の相手を選ぶ（サーバーと画面で同じ決め方）
 * 体の中心から MELEE_RANGE_PX 以内で、向いている側（横75度くらいまで）の一番近い相手
 * @param {Array<{x: number, cy: number}>} cands cy = 体の中心の y
 */
export function pickMeleeTarget(x, y, facing, cands) {
  const [fx, fy] = FACE_VEC[facing] || FACE_VEC.down;
  const cx = x;
  const cy = y - 6;
  let best = null;
  let bestD = Infinity;
  for (const c of cands) {
    const vx = c.x - cx;
    const vy = c.cy - cy;
    const d = Math.hypot(vx, vy);
    if (d > MELEE_RANGE_PX) continue;
    if (d >= 1 && (vx * fx + vy * fy) / d < 0.25) continue; // 後ろには当たらない（左右75度くらいまで）
    if (d < bestD) { best = c; bestD = d; }
  }
  return best;
}
export const CRIME_MS = {
  assault: 30 * 60 * 1000, // 罪のない人を攻撃
  murder: 2 * 60 * 60 * 1000, // 罪のない人を殺す
};

/** 手に持っているもので与えるダメージ */
export function damageFor(held) {
  const d = held && ITEMS[held] ? ITEMS[held].damage : 0;
  return d || HAND_DAMAGE;
}

/** 攻撃が届く点（向いている方向の少し先。体の中心の高さ） */
export function attackPoint(x, y, facing) {
  if (facing === 'down') return { x, y: y + 6 };
  if (facing === 'up') return { x, y: y - 18 };
  if (facing === 'left') return { x: x - 13, y: y - 6 };
  return { x: x + 13, y: y - 6 };
}

/** 攻撃が当たる相手（一番近い人）。いなければ null */
export function findTarget(attacker, players) {
  const pt = attackPoint(attacker.x, attacker.y, attacker.facing);
  let best = null;
  let bestD = HIT_RADIUS_PX;
  for (const p of players) {
    if (p === attacker) continue;
    const d = Math.hypot(p.x - pt.x, p.y - 6 - pt.y); // 相手の体の中心
    if (d <= bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

export function isCriminal(p, nowMs) {
  return (p.criminalUntil || 0) > nowMs;
}
