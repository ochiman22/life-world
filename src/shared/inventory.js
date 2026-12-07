// 持ち物（インベントリ）
// 中身はサーバーが管理する。クライアントは届いた中身を表示するだけ。
// 形式: slots = [{ id: 'wood', n: 12 } | null, ...]

import { ITEMS } from './items.js';

export const INVENTORY_SIZE = 20; // 仮：持ち物の枠の数

export function createInventory(size = INVENTORY_SIZE) {
  return { slots: new Array(size).fill(null), weapon: null }; // weapon = 装備欄の武器 {id, n} か null
}

/** 装備欄を表す番号（持ち物の枠は 0〜） */
export const WEAPON_SLOT = -1;

/** 装備欄に入れられるか（武器・道具・銃） */
export function isEquippable(id) {
  const d = ITEMS[id];
  return !!d && (!!d.gun || d.damage > 0);
}

/**
 * 枠 a の中身を枠 b へ動かす（b に物があれば入れ替え。同じアイテムなら積み重ねる）
 * a・b には WEAPON_SLOT（装備欄）も使える
 * @returns {{ok: true} | {ok: false, reason: 'bad_slot'|'empty'|'not_weapon'}}
 */
export function moveItem(inv, a, b) {
  const valid = (i) => i === WEAPON_SLOT || (Number.isInteger(i) && i >= 0 && i < inv.slots.length);
  if (!valid(a) || !valid(b) || a === b) return { ok: false, reason: 'bad_slot' };
  const get = (i) => (i === WEAPON_SLOT ? inv.weapon || null : inv.slots[i]);
  const set = (i, v) => { if (i === WEAPON_SLOT) inv.weapon = v; else inv.slots[i] = v; };
  const from = get(a);
  const to = get(b);
  if (!from) return { ok: false, reason: 'empty' };
  // 装備欄に入るのは武器・道具だけ（入れ替えで装備欄に戻ってくる物も同じ）
  if (b === WEAPON_SLOT && !isEquippable(from.id)) return { ok: false, reason: 'not_weapon' };
  if (a === WEAPON_SLOT && to && !isEquippable(to.id)) return { ok: false, reason: 'not_weapon' };
  // 同じアイテム：入るだけ積み重ねる
  if (to && to.id === from.id && ITEMS[from.id].stack > 1) {
    const move = Math.min(from.n, ITEMS[from.id].stack - to.n);
    to.n += move;
    from.n -= move;
    if (from.n <= 0) set(a, null);
    return { ok: true };
  }
  set(a, to);
  set(b, from);
  return { ok: true };
}

/** 入れられるだけ入れて、実際に入った数を返す（同じアイテムの枠に先に積む） */
export function addItem(inv, id, n) {
  const def = ITEMS[id];
  if (!def || !(n > 0)) return 0;
  let left = Math.floor(n);
  for (const s of inv.slots) {
    if (left === 0) break;
    if (s && s.id === id && s.n < def.stack) {
      const put = Math.min(def.stack - s.n, left);
      s.n += put;
      left -= put;
    }
  }
  for (let i = 0; i < inv.slots.length && left > 0; i++) {
    if (inv.slots[i] === null) {
      const put = Math.min(def.stack, left);
      inv.slots[i] = { id, n: put };
      left -= put;
    }
  }
  return Math.floor(n) - left;
}

/** あといくつ入るか */
export function spaceFor(inv, id) {
  const def = ITEMS[id];
  if (!def) return 0;
  let space = 0;
  for (const s of inv.slots) {
    if (s === null) space += def.stack;
    else if (s.id === id) space += def.stack - s.n;
  }
  return space;
}

export function countItem(inv, id) {
  let total = 0;
  for (const s of inv.slots) if (s && s.id === id) total += s.n;
  return total;
}

/** 通信用の小さい形式に変換する */
export function packInventory(inv) {
  return inv.slots.map((s) => (s ? [s.id, s.n] : 0));
}

export function unpackInventory(packed, weapon = 0) {
  return { slots: packed.map((s) => (s ? { id: s[0], n: s[1] } : null)), weapon: weapon ? { id: weapon[0], n: weapon[1] } : null };
}
