// 「採集ボタン」1つで行う行動を、目の前のものに合わせて決める（サーバーとオフライン時で共通）
//
// 優先順：採集 → 収穫 → 水やり → 種まき → 耕す → 飲む／水をくむ → 海水
// 結果は「何が変わったか」の一覧で返し、通信や画面の更新は呼び出し側が行う。

import { TILE_SIZE } from './constants.js';
import { T, isWaterTile } from './terrain.js';
import { ITEMS } from './items.js';
import { addItem, spaceFor, countItem } from './inventory.js';
import { gatherTarget, isGatherable, tryGather } from './gather.js';
import { CROPS, TILLABLE } from './farming.js';
import { drink } from './survival.js';

export const SCOOP_WHEN_WATER_AT_LEAST = 95; // のどが潤っていたら「飲む」ではなく「くむ」

export const ACTION_LABELS = {
  gather: '採集', harvest: '収穫', water: '水やり', plant: '種まき', till: '耕す',
  drink: '飲む', scoop: 'くむ', salt: '飲む', growing: '様子',
};

/**
 * 目の前で何ができるか
 * @param {{terrain, farm, inv, stats, x, y, facing}} ctx
 * @returns {{kind: string|null, tx: number, ty: number}}
 */
export function frontAction({ terrain, farm, stats, x, y, facing }) {
  const { tx, ty } = gatherTarget(x, y, facing);
  const type = terrain.tileAt(tx, ty);
  if (isGatherable(type)) return { kind: 'gather', tx, ty };
  if (type === T.FARMLAND) {
    const crop = farm ? farm.cropAt(tx, ty) : null;
    if (!crop) return { kind: 'plant', tx, ty };
    if (farm.isRipe(crop)) return { kind: 'harvest', tx, ty };
    if (!crop.w) return { kind: 'water', tx, ty };
    return { kind: 'growing', tx, ty };
  }
  if (TILLABLE.has(type)) return { kind: 'till', tx, ty };
  const here = terrain.tileAt(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE));
  if (terrain.isFreshWater(tx, ty) || here === T.FORD) {
    return { kind: stats && stats.water >= SCOOP_WHEN_WATER_AT_LEAST ? 'scoop' : 'drink', tx, ty };
  }
  if (isWaterTile(type)) return { kind: 'salt', tx, ty };
  return { kind: null, tx, ty };
}

/**
 * 行動する
 * @param {{terrain, farm, remaining, inv, stats, x, y, facing, day, rng}} ctx
 * @returns {{
 *   notices: Array<{c: string, i?: string}>, gains: Array<{i: string, n: number}>, invChanged: boolean,
 *   tiles: Array<[number, number, number]>, crops: Array<[number, number, object|null]>,
 *   regrow: null | {tx, ty, type, afterSec}
 * }}
 */
export function performAction(ctx) {
  const out = { notices: [], gains: [], invChanged: false, tiles: [], crops: [], regrow: null };
  const { terrain, farm, inv, stats, day } = ctx;
  const front = frontAction(ctx);
  const { tx, ty } = front;
  const gain = (id, n) => {
    if (n <= 0) return;
    const got = addItem(inv, id, n);
    if (got > 0) out.gains.push({ i: id, n: got });
    out.invChanged = true;
  };

  switch (front.kind) {
    case 'gather': {
      const r = tryGather({ ...ctx, remaining: ctx.remaining });
      if (!r.ok) {
        if (r.reason === 'full') out.notices.push({ c: 'inv_full' });
        return out;
      }
      out.invChanged = true;
      out.gains.push({ i: r.item, n: r.n });
      for (const id of r.extras || []) out.gains.push({ i: id, n: 1 });
      if (r.depleted) {
        out.tiles.push([r.tx, r.ty, r.newType]);
        out.regrow = { tx: r.tx, ty: r.ty, type: r.oldType, afterSec: r.rule.regrowSec };
      }
      return out;
    }

    case 'till':
      terrain.setTile(tx, ty, T.FARMLAND);
      farm.markIdle(tx, ty, day);
      out.tiles.push([tx, ty, T.FARMLAND]);
      return out;

    case 'plant': {
      // 持ち物の中で最初に見つかった種をまく
      const slot = inv.slots.findIndex((s) => s && ITEMS[s.id] && ITEMS[s.id].seed);
      if (slot < 0) {
        out.notices.push({ c: 'no_seed' });
        return out;
      }
      const seedId = inv.slots[slot].id;
      inv.slots[slot].n -= 1;
      if (inv.slots[slot].n <= 0) inv.slots[slot] = null;
      out.invChanged = true;
      const crop = { c: ITEMS[seedId].seed, s: 0, w: false };
      farm.setCrop(tx, ty, crop);
      out.crops.push([tx, ty, { ...crop }]);
      out.notices.push({ c: 'planted', i: seedId });
      return out;
    }

    case 'water': {
      if (countItem(inv, 'water') < 1) {
        out.notices.push({ c: 'no_water' });
        return out;
      }
      removeOne(inv, 'water');
      out.invChanged = true;
      const crop = farm.cropAt(tx, ty);
      crop.w = true;
      out.crops.push([tx, ty, { ...crop }]);
      out.notices.push({ c: 'watered' });
      return out;
    }

    case 'growing':
      out.notices.push({ c: 'growing' });
      return out;

    case 'harvest': {
      const crop = farm.cropAt(tx, ty);
      const def = CROPS[crop.c];
      const rng = ctx.rng || Math.random;
      const items = def.harvest.map(([id, n]) => [id, n]);
      if (def.bonus && rng() < def.bonus[1]) items.push([def.bonus[0], 1]);
      const [smin, smax] = def.seedsBack;
      const seeds = smin + Math.floor(rng() * (smax - smin + 1));
      if (seeds > 0) items.push([def.seed, seeds]);
      // 入りきらないなら収穫しない（作物は畑に残る）
      const need = {};
      for (const [id, n] of items) need[id] = (need[id] || 0) + n;
      if (Object.entries(need).some(([id, n]) => spaceFor(inv, id) < n)) {
        out.notices.push({ c: 'inv_full' });
        return out;
      }
      for (const [id, n] of items) gain(id, n);
      farm.setCrop(tx, ty, null);
      farm.markIdle(tx, ty, day);
      out.crops.push([tx, ty, null]);
      return out;
    }

    case 'drink':
      drink(stats);
      out.notices.push({ c: 'drank' });
      return out;

    case 'scoop':
      if (spaceFor(inv, 'water') < 1) {
        out.notices.push({ c: 'inv_full' });
        return out;
      }
      gain('water', 1);
      return out;

    case 'salt':
      out.notices.push({ c: 'salt_water' });
      return out;

    default:
      return out;
  }
}

function removeOne(inv, id) {
  for (let i = inv.slots.length - 1; i >= 0; i--) {
    const s = inv.slots[i];
    if (s && s.id === id) {
      s.n -= 1;
      if (s.n <= 0) inv.slots[i] = null;
      return true;
    }
  }
  return false;
}
