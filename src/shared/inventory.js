// 持ち物（インベントリ）
// 中身はサーバーが管理する。クライアントは届いた中身を表示するだけ。
// 形式: slots = [{ id: 'wood', n: 12 } | null, ...]

import { ITEMS } from './items.js';

export const INVENTORY_SIZE = 20; // 仮：持ち物の枠の数

export function createInventory(size = INVENTORY_SIZE) {
  return { slots: new Array(size).fill(null) };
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

export function unpackInventory(packed) {
  return { slots: packed.map((s) => (s ? { id: s[0], n: s[1] } : null)) };
}
