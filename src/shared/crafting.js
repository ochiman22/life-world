// クラフト（道具や建材を作る）のレシピ。数は仮の値。
// bench: true のものは、作業台の近く（3マス以内）でだけ作れる
// job: その職業の人だけが作れる（できた物は誰でも使える。売り買いもできる）

import { T } from './terrain.js';
import { countItem, addItem, spaceFor } from './inventory.js';

export const BENCH_RANGE_TILES = 3;

export const RECIPES = [
  { id: 'hoe', out: ['hoe', 1], need: [['wood', 2], ['stone', 2], ['fiber', 2]] },
  { id: 'axe', out: ['axe', 1], need: [['wood', 2], ['stone', 3], ['fiber', 2]] },
  { id: 'pickaxe', out: ['pickaxe', 1], need: [['wood', 2], ['stone', 3], ['fiber', 2]] },
  { id: 'knife', out: ['knife', 1], need: [['wood', 1], ['stone', 2], ['fiber', 1]] },
  { id: 'workbench', out: ['workbench', 1], need: [['wood', 6]] },
  { id: 'campfire', out: ['campfire', 1], need: [['wood', 3], ['stone', 3]] },
  { id: 'watering_can', out: ['watering_can', 1], need: [['wood', 4], ['fiber', 2]], bench: true },
  { id: 'bowl', out: ['bowl', 1], need: [['wood', 2]], bench: true },
  { id: 'wood_floor', out: ['wood_floor', 2], need: [['wood', 1]], bench: true },
  { id: 'wood_wall', out: ['wood_wall', 1], need: [['wood', 2]], bench: true },
  { id: 'stone_wall', out: ['stone_wall', 1], need: [['stone', 3]], bench: true },
  { id: 'door', out: ['door', 1], need: [['wood', 4]], bench: true },
  { id: 'fuel', out: ['fuel', 1], need: [['wood', 3], ['fiber', 2]], bench: true },
  // ハンター専用
  { id: 'rifle', out: ['rifle', 1], need: [['iron_ore', 6], ['wood', 3]], bench: true, job: 'hunter' },
  { id: 'ammo', out: ['ammo', 6], need: [['iron_ore', 1], ['stone', 1]], bench: true, job: 'hunter' },
  { id: 'grenade_launcher', out: ['grenade_launcher', 1], need: [['iron_ore', 10], ['wood', 2]], bench: true, job: 'hunter' },
  { id: 'grenade', out: ['grenade', 2], need: [['iron_ore', 1], ['stone', 2], ['fiber', 1]], bench: true, job: 'hunter' },
  // 発明家専用
  { id: 'bicycle', out: ['bicycle', 1], need: [['iron_ore', 4], ['wood', 4], ['fiber', 2]], bench: true, job: 'inventor' },
  { id: 'car', out: ['car', 1], need: [['iron_ore', 12], ['wood', 6], ['hide', 2]], bench: true, job: 'inventor' },
];

export function recipeById(id) {
  return RECIPES.find((r) => r.id === id) || null;
}

/** 位置(px)の近くに作業台があるか */
export function nearWorkbench(terrain, x, y, tileSize = 16) {
  const cx = Math.floor(x / tileSize);
  const cy = Math.floor(y / tileSize);
  for (let ty = cy - BENCH_RANGE_TILES; ty <= cy + BENCH_RANGE_TILES; ty++) {
    for (let tx = cx - BENCH_RANGE_TILES; tx <= cx + BENCH_RANGE_TILES; tx++) {
      if (terrain.tileAt(tx, ty) === T.WORKBENCH) return true;
    }
  }
  return false;
}

/** 材料が足りているか */
export function canAfford(inv, recipe) {
  return recipe.need.every(([id, n]) => countItem(inv, id) >= n);
}

/**
 * 作る
 * @returns {{ok: true, item: string, n: number} | {ok: false, reason: 'unknown'|'need_bench'|'no_materials'|'inv_full'}}
 */
export function craft(inv, recipeId, { nearBench, job = null }) {
  const r = recipeById(recipeId);
  if (!r) return { ok: false, reason: 'unknown' };
  if (r.job && r.job !== job) return { ok: false, reason: 'job_only' };
  if (r.bench && !nearBench) return { ok: false, reason: 'need_bench' };
  if (!canAfford(inv, r)) return { ok: false, reason: 'no_materials' };
  // 材料を使ったぶん空く枠も考えて、入るかを確かめる
  const trial = { slots: inv.slots.map((s) => (s ? { ...s } : null)) };
  for (const [id, n] of r.need) removeItems(trial, id, n);
  if (spaceFor(trial, r.out[0]) < r.out[1]) return { ok: false, reason: 'inv_full' };
  for (const [id, n] of r.need) removeItems(inv, id, n);
  addItem(inv, r.out[0], r.out[1]);
  return { ok: true, item: r.out[0], n: r.out[1] };
}

/** 後ろの枠から n 個取り除く */
export function removeItems(inv, id, n) {
  let left = n;
  for (let i = inv.slots.length - 1; i >= 0 && left > 0; i--) {
    const s = inv.slots[i];
    if (!s || s.id !== id) continue;
    const take = Math.min(s.n, left);
    s.n -= take;
    left -= take;
    if (s.n <= 0) inv.slots[i] = null;
  }
  return n - left;
}
