// 生存の数値（体力・空腹・水分）と死亡の判定
// サーバーが計算し、クライアントは表示するだけ（オフライン時は手元で同じ計算をする）。

import { ITEMS } from './items.js';

export const STAT_MAX = 100;

// 仮の値（現実の時間）
export const SURVIVAL = {
  foodPerSec: STAT_MAX / (60 * 60),   // 空腹：約60分で0
  waterPerSec: STAT_MAX / (40 * 60),  // 水分：約40分で0
  damagePerSec: STAT_MAX / (5 * 60),  // 空腹か水分が0のとき：約5分で体力0（両方0なら倍）
  regenPerSec: STAT_MAX / (10 * 60),  // 体力の回復：約10分で満タン
  regenMin: 40,                       // 空腹・水分がどちらもこれ以上のときだけ回復する
  drinkAmount: 25,                    // 1回飲むと増える水分
};

export const DEATH_CAUSES = {
  starvation: '餓死',
  dehydration: '脱水',
  vanished: '消滅（7日間ログインしなかった）',
};

export function createStats() {
  return { hp: STAT_MAX, food: STAT_MAX, water: STAT_MAX };
}

/**
 * 時間を進める
 * @returns {string|null} 死亡したら死因（'starvation' | 'dehydration'）、生きていれば null
 */
export function tickSurvival(s, dtSec) {
  const dt = Math.max(0, Math.min(dtSec, 1));
  s.food = Math.max(0, s.food - SURVIVAL.foodPerSec * dt);
  s.water = Math.max(0, s.water - SURVIVAL.waterPerSec * dt);

  let damage = 0;
  if (s.food === 0) damage += SURVIVAL.damagePerSec * dt;
  if (s.water === 0) damage += SURVIVAL.damagePerSec * dt;
  if (damage > 0) {
    s.hp = Math.max(0, s.hp - damage);
  } else if (s.food >= SURVIVAL.regenMin && s.water >= SURVIVAL.regenMin) {
    s.hp = Math.min(STAT_MAX, s.hp + SURVIVAL.regenPerSec * dt);
  }
  if (s.hp > 0) return null;
  return s.water === 0 ? 'dehydration' : 'starvation';
}

/**
 * 持ち物のアイテムを使う（今は食べ物を食べるだけ）
 * @returns {{ok: true, item: string} | {ok: false, reason: 'empty'|'not_food'|'not_hungry'}}
 */
export function useItem(inv, index, stats) {
  const slot = inv.slots[index];
  if (!slot) return { ok: false, reason: 'empty' };
  const def = ITEMS[slot.id];
  if (!def || !def.food) return { ok: false, reason: 'not_food' };
  if (stats.food >= STAT_MAX - 1) return { ok: false, reason: 'not_hungry' };
  stats.food = Math.min(STAT_MAX, stats.food + def.food);
  slot.n -= 1;
  if (slot.n <= 0) inv.slots[index] = null;
  return { ok: true, item: slot.id };
}

export function drink(stats) {
  stats.water = Math.min(STAT_MAX, stats.water + SURVIVAL.drinkAmount);
}

/** 通信用：整数にまとめる */
export function packStats(s) {
  return [Math.ceil(s.hp), Math.ceil(s.food), Math.ceil(s.water)];
}
