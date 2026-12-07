// 採集のルール（サーバーとオフライン時のクライアントで共通）
// 目の前のマスが採集できるものなら、1回ごとにアイテムを1つ得る。
// 取り尽くすとマスが変わり（木→森の地面、岩→岩場）、しばらくすると元に戻る。

import { TILE_SIZE } from './constants.js';
import { T, isWaterTile } from './terrain.js';
import { addItem, spaceFor } from './inventory.js';

// 仮の値：採集できる回数・再生までの秒数
export const GATHERABLE = {
  [T.TREE]: { item: 'wood', yields: 3, after: T.FOREST, regrowSec: 600 },
  [T.BOULDER]: { item: 'stone', yields: 3, after: T.ROCKY, regrowSec: 900 },
  [T.BUSH]: { item: 'berry', yields: 2, after: T.GRASS, regrowSec: 300 },
};

export const GATHER_COOLDOWN_MS = 400; // 採集1回の間隔

/** 立っている位置と向きから、目の前のマスを求める */
export function gatherTarget(x, y, facing) {
  let px = x;
  let py = y - 2;
  if (facing === 'down') py = y + 9;
  else if (facing === 'up') py = y - 11;
  else if (facing === 'left') px = x - 11;
  else if (facing === 'right') px = x + 11;
  return { tx: Math.floor(px / TILE_SIZE), ty: Math.floor(py / TILE_SIZE) };
}

export function isGatherable(type) {
  return Object.prototype.hasOwnProperty.call(GATHERABLE, type);
}

/** 目の前のマスで何ができるか：'gather'（採集）・'drink'（真水を飲む）・'salt'（海水：そのままでは飲めない）・null */
export function frontAction(terrain, x, y, facing) {
  const { tx, ty } = gatherTarget(x, y, facing);
  const type = terrain.tileAt(tx, ty);
  if (isGatherable(type)) return { kind: 'gather', tx, ty };
  if (terrain.isFreshWater(tx, ty)) return { kind: 'drink', tx, ty };
  if (isWaterTile(type)) return { kind: 'salt', tx, ty };
  return null;
}

/**
 * 採集を1回試す
 * @param {object} ctx
 * @param {import('./terrain.js').Terrain} ctx.terrain
 * @param {Map<string, number>} ctx.remaining マスごとの残り回数
 * @param {{slots: Array}} ctx.inv 持ち物（成功すると増える）
 * @returns {{ok: false, reason: 'nothing'|'full'} | {ok: true, item, n, tx, ty, depleted, newType?, rule}}
 */
export function tryGather({ terrain, remaining, inv, x, y, facing }) {
  const { tx, ty } = gatherTarget(x, y, facing);
  const type = terrain.tileAt(tx, ty);
  const rule = GATHERABLE[type];
  if (!rule) return { ok: false, reason: 'nothing' };
  if (spaceFor(inv, rule.item) < 1) return { ok: false, reason: 'full' };

  addItem(inv, rule.item, 1);
  const key = tx + ',' + ty;
  const left = (remaining.has(key) ? remaining.get(key) : rule.yields) - 1;
  if (left > 0) {
    remaining.set(key, left);
    return { ok: true, item: rule.item, n: 1, tx, ty, depleted: false, rule };
  }
  remaining.delete(key);
  terrain.setTile(tx, ty, rule.after);
  return { ok: true, item: rule.item, n: 1, tx, ty, depleted: true, newType: rule.after, rule, oldType: type };
}

/** 取り尽くした資源を、時間がたったら元に戻す */
export class Regrowth {
  constructor() {
    this.queue = []; // {tx, ty, type, at}
  }

  schedule(tx, ty, type, atMs) {
    this.queue.push({ tx, ty, type, at: atMs });
  }

  /**
   * 時間が来たものを元に戻し、戻したマスの一覧を返す
   * @param {(tx:number, ty:number) => boolean} canRestore 人が立っているなら false を返す
   */
  update(terrain, nowMs, canRestore = () => true) {
    const restored = [];
    for (const r of this.queue) {
      if (r.at > nowMs) continue;
      if (canRestore(r.tx, r.ty)) {
        terrain.setTile(r.tx, r.ty, r.type);
        restored.push([r.tx, r.ty, r.type]);
        r.done = true;
      } else {
        r.at = nowMs + 30000; // 人がいたら30秒後にもう一度
      }
    }
    this.queue = this.queue.filter((r) => !r.done);
    return restored;
  }
}
