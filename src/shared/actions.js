// 「行動ボタン」1つで行うことを、手に持っているものと目の前のものに合わせて決める
// （サーバーとオフライン時で共通）
//
// 優先順：
//   焚き火で煮沸 → 建物を壊す（素手か道具のとき・自分の物だけ）→ 採集 → 畑（収穫・水やり・種まき）
//   → 置く（建材を持っているとき）→ 耕す（クワを持っているとき）→ 飲む／水をくむ → 海水
// 結果は「何が変わったか」の一覧で返し、通信や画面の更新は呼び出し側が行う。

import { TILE_SIZE } from './constants.js';
import { T, isWaterTile, STRUCTURE_TILES } from './terrain.js';
import { ITEMS, ITEM_FOR_STRUCTURE } from './items.js';
import { addItem, spaceFor, countItem } from './inventory.js';
import { gatherTarget, isGatherable, tryGather } from './gather.js';
import { CROPS, TILLABLE } from './farming.js';
import { drink } from './survival.js';
import { removeItems } from './crafting.js';

export const SCOOP_WHEN_WATER_AT_LEAST = 95; // のどが潤っていたら「飲む」ではなく「くむ」
export const CAN_SCOOP_AMOUNT = 5;           // じょうろなら1回で水5つ

/** 建物を置ける地面 */
export const BUILDABLE = new Set([T.GRASS, T.TALL_GRASS, T.FOREST, T.SAND, T.ROCKY, T.WOOD_FLOOR]);

export const ACTION_LABELS = {
  gather: '採集', harvest: '収穫', water: '水やり', plant: '種まき', till: '耕す',
  drink: '飲む', scoop: 'くむ', scoop_salt: 'くむ', salt: '飲む', growing: '様子',
  place: '置く', break: '壊す', boil: '煮沸', cook: '焼く',
};

const toolOf = (held) => (held && ITEMS[held] ? ITEMS[held].tool || null : null);

/**
 * 目の前で何ができるか
 * @param {{terrain, farm, stats, x, y, facing, held}} ctx held = 手に持っているアイテムのid（素手は null）
 * @returns {{kind: string|null, tx: number, ty: number}}
 */
export function frontAction({ terrain, farm, stats, x, y, facing, held = null }) {
  const { tx, ty } = gatherTarget(x, y, facing);
  const type = terrain.tileAt(tx, ty);
  const def = held ? ITEMS[held] : null;
  const tool = toolOf(held);

  if (type === T.CAMPFIRE && held === 'saltwater') return { kind: 'boil', tx, ty };
  if (type === T.CAMPFIRE && held && ITEMS[held] && ITEMS[held].cook) return { kind: 'cook', tx, ty, item: held };
  if (STRUCTURE_TILES.has(type) && (!held || tool)) return { kind: 'break', tx, ty };
  if (isGatherable(type)) return { kind: 'gather', tx, ty };
  if (type === T.FARMLAND) {
    const crop = farm ? farm.cropAt(tx, ty) : null;
    if (!crop) return { kind: 'plant', tx, ty };
    if (farm.isRipe(crop)) return { kind: 'harvest', tx, ty };
    if (!crop.w) return { kind: 'water', tx, ty };
    return { kind: 'growing', tx, ty };
  }
  if (def && def.place !== undefined && BUILDABLE.has(type)) return { kind: 'place', tx, ty };
  if (tool === 'hoe' && TILLABLE.has(type)) return { kind: 'till', tx, ty };
  const here = terrain.tileAt(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE));
  if (terrain.isFreshWater(tx, ty) || here === T.FORD) {
    if (tool === 'watering_can') return { kind: 'scoop', tx, ty };
    return { kind: stats && stats.water >= SCOOP_WHEN_WATER_AT_LEAST ? 'scoop' : 'drink', tx, ty };
  }
  if (isWaterTile(type)) return { kind: tool === 'bowl' ? 'scoop_salt' : 'salt', tx, ty };
  return { kind: null, tx, ty };
}

/**
 * 行動する
 * @param {{terrain, farm, structures, remaining, inv, stats, x, y, facing, held, me, day, rng, isOccupied}} ctx
 *   structures: Map<"x,y", {owner, under}> 置かれた建物（持ち主と、置く前の地面）
 *   me: 自分のアカウントid / isOccupied(tx, ty): 誰かが立っているか
 * @returns {{
 *   notices: Array<{c: string, i?: string}>, gains: Array<{i: string, n: number}>, invChanged: boolean,
 *   tiles: Array<[number, number, number]>, crops: Array<[number, number, object|null]>,
 *   regrow: null | {tx, ty, type, afterSec}, cancelRegrow: Array<[number, number]>
 * }}
 */
export function performAction(ctx) {
  const out = { notices: [], gains: [], invChanged: false, tiles: [], crops: [], regrow: null, cancelRegrow: [] };
  const { terrain, farm, inv, stats, day, held } = ctx;
  const front = frontAction(ctx);
  const { tx, ty } = front;
  const tool = toolOf(held);
  const gain = (id, n) => {
    if (n <= 0) return;
    const got = addItem(inv, id, n);
    if (got > 0) out.gains.push({ i: id, n: got });
    out.invChanged = true;
  };

  switch (front.kind) {
    case 'gather': {
      const r = tryGather({ ...ctx });
      if (!r.ok) {
        if (r.reason === 'full') out.notices.push({ c: 'inv_full' });
        return out;
      }
      out.invChanged = true;
      out.gains.push({ i: r.item, n: r.n });
      // 斧なら木材、つるはしなら石がもう1つ
      const bonus = (tool === 'axe' && r.item === 'wood') || (tool === 'pickaxe' && r.item === 'stone');
      if (bonus) gain(r.item, 1);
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
      out.cancelRegrow.push([tx, ty]);
      return out;

    case 'plant': {
      // 手に持っている種をまく。持っていなければ、持ち物の中で最初に見つかった種
      let slot = held && ITEMS[held] && ITEMS[held].seed ? inv.slots.findIndex((s) => s && s.id === held) : -1;
      if (slot < 0) slot = inv.slots.findIndex((s) => s && ITEMS[s.id] && ITEMS[s.id].seed);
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
      removeItems(inv, 'water', 1);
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
      const farmer = ctx.job === 'farmer'; // 農家は収穫2倍・種+1
      const items = def.harvest.map(([id, n]) => [id, farmer ? n * 2 : n]);
      if (def.bonus && rng() < def.bonus[1]) items.push([def.bonus[0], 1]);
      const [smin, smax] = def.seedsBack;
      const seeds = smin + Math.floor(rng() * (smax - smin + 1)) + (farmer ? 1 : 0);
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

    case 'place': {
      if (ctx.isOccupied && ctx.isOccupied(tx, ty)) {
        out.notices.push({ c: 'cant_place' });
        return out;
      }
      const before = terrain.tileAt(tx, ty);
      const type = ITEMS[held].place;
      if (removeItems(inv, held, 1) < 1) return out;
      out.invChanged = true;
      terrain.setTile(tx, ty, type);
      // 床の上に置いたときは、壊すと床に戻る
      const prev = ctx.structures.get(tx + ',' + ty);
      ctx.structures.set(tx + ',' + ty, { owner: ctx.me ?? null, under: before, below: prev || null });
      out.tiles.push([tx, ty, type]);
      out.cancelRegrow.push([tx, ty]);
      return out;
    }

    case 'break': {
      const key = tx + ',' + ty;
      const s = ctx.structures.get(key);
      if (s && s.owner && s.owner !== ctx.me) {
        out.notices.push({ c: 'not_yours' });
        return out;
      }
      const itemId = ITEM_FOR_STRUCTURE[terrain.tileAt(tx, ty)];
      if (itemId && spaceFor(inv, itemId) < 1) {
        out.notices.push({ c: 'inv_full' });
        return out;
      }
      if (itemId) gain(itemId, 1);
      const under = s ? s.under : T.GRASS;
      terrain.setTile(tx, ty, under);
      if (s && s.below) ctx.structures.set(key, s.below);
      else ctx.structures.delete(key);
      out.tiles.push([tx, ty, under]);
      return out;
    }

    case 'boil': {
      const n = countItem(inv, 'saltwater');
      const room = spaceFor({ slots: inv.slots.map((x) => (x && x.id === 'saltwater' ? null : x)) }, 'water');
      const k = Math.min(n, room);
      if (k < 1) {
        out.notices.push({ c: 'inv_full' });
        return out;
      }
      removeItems(inv, 'saltwater', k);
      gain('water', k);
      out.notices.push({ c: 'boiled' });
      return out;
    }

    case 'cook': {
      const from = front.item;
      const to = ITEMS[from].cook;
      const n = countItem(inv, from);
      const room = spaceFor({ slots: inv.slots.map((x) => (x && x.id === from ? null : x)) }, to);
      const k = Math.min(n, room);
      if (k < 1) {
        out.notices.push({ c: 'inv_full' });
        return out;
      }
      removeItems(inv, from, k);
      gain(to, k);
      out.notices.push({ c: 'cooked', i: to });
      return out;
    }

    case 'drink':
      drink(stats);
      out.notices.push({ c: 'drank' });
      return out;

    case 'scoop': {
      const amount = tool === 'watering_can' ? CAN_SCOOP_AMOUNT : 1;
      const room = Math.min(amount, spaceFor(inv, 'water'));
      if (room < 1) {
        out.notices.push({ c: 'inv_full' });
        return out;
      }
      gain('water', room);
      return out;
    }

    case 'scoop_salt': {
      if (spaceFor(inv, 'saltwater') < 1) {
        out.notices.push({ c: 'inv_full' });
        return out;
      }
      gain('saltwater', 1);
      return out;
    }

    case 'salt':
      out.notices.push({ c: 'salt_water' });
      return out;

    default:
      return out;
  }
}
