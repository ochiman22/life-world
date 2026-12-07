// 採集のルール（サーバーとオフライン時のクライアントで共通）
// 目の前のマスが採集できるものなら、1回ごとにアイテムを1つ得る。
// 取り尽くすとマスが変わり（木→森の地面、岩→岩場）、しばらくすると元に戻る。

import { TILE_SIZE } from './constants.js';
import { T, FOOT_HALF_W, FOOT_UP, FOOT_DOWN } from './terrain.js';
import { addItem, spaceFor } from './inventory.js';

// 仮の値：採集できる回数・再生までの秒数
export const GATHERABLE = {
  [T.TREE]: { item: 'wood', yields: 3, after: T.FOREST, regrowSec: 600 },
  // 岩：ときどき鉄鉱石が出る（2割）
  [T.BOULDER]: { item: 'stone', yields: 3, after: T.ROCKY, regrowSec: 900, extra: { chance: 0.2, pick: [['iron_ore', 1]] } },
  [T.BUSH]: { item: 'berry', yields: 2, after: T.GRASS, regrowSec: 300 },
  // 草むら：草が取れ、ときどき種が出る（小麦 6割・にんじん 4割）
  [T.TALL_GRASS]: {
    item: 'fiber', yields: 1, after: T.GRASS, regrowSec: 600,
    extra: { chance: 0.3, pick: [['seed_wheat', 0.6], ['seed_carrot', 0.4]] },
  },
};

export const GATHER_COOLDOWN_MS = 400; // 採集1回の間隔

/** 立っている位置と向きから、目の前のマスを求める */
export function gatherTarget(x, y, facing) {
  // 目の前のマス＝「足元のすぐ外側」の1マス。自分の足が重なっているマスは指さない
  // （置こうとして「人が立っている」と言われないように）
  const footTx = Math.floor(x / TILE_SIZE);
  const footTy = Math.floor((y - 1) / TILE_SIZE);
  if (facing === 'right') return { tx: Math.floor((x + FOOT_HALF_W) / TILE_SIZE) + 1, ty: footTy };
  if (facing === 'left') return { tx: Math.floor((x - FOOT_HALF_W) / TILE_SIZE) - 1, ty: footTy };
  if (facing === 'down') return { tx: footTx, ty: Math.floor((y + FOOT_DOWN) / TILE_SIZE) + 1 };
  return { tx: footTx, ty: Math.floor((y - FOOT_UP) / TILE_SIZE) - 1 };
}

export function isGatherable(type) {
  return Object.prototype.hasOwnProperty.call(GATHERABLE, type);
}

/**
 * 採集を1回試す
 * @param {object} ctx
 * @param {import('./terrain.js').Terrain} ctx.terrain
 * @param {Map<string, number>} ctx.remaining マスごとの残り回数
 * @param {{slots: Array}} ctx.inv 持ち物（成功すると増える）
 * @returns {{ok: false, reason: 'nothing'|'full'} | {ok: true, item, n, tx, ty, depleted, newType?, rule}}
 */
export function tryGather({ terrain, remaining, inv, x, y, facing, rng = Math.random }) {
  const { tx, ty } = gatherTarget(x, y, facing);
  const type = terrain.tileAt(tx, ty);
  const rule = GATHERABLE[type];
  if (!rule) return { ok: false, reason: 'nothing' };
  if (spaceFor(inv, rule.item) < 1) return { ok: false, reason: 'full' };

  addItem(inv, rule.item, 1);
  // おまけ（草むらの種など）
  const extras = [];
  if (rule.extra && rng() < rule.extra.chance) {
    let r = rng();
    for (const [id, w] of rule.extra.pick) {
      if (r < w || id === rule.extra.pick[rule.extra.pick.length - 1][0]) {
        if (addItem(inv, id, 1) > 0) extras.push(id);
        break;
      }
      r -= w;
    }
  }
  const key = tx + ',' + ty;
  const left = (remaining.has(key) ? remaining.get(key) : rule.yields) - 1;
  if (left > 0) {
    remaining.set(key, left);
    return { ok: true, item: rule.item, n: 1, extras, tx, ty, depleted: false, rule };
  }
  remaining.delete(key);
  terrain.setTile(tx, ty, rule.after);
  return { ok: true, item: rule.item, n: 1, extras, tx, ty, depleted: true, newType: rule.after, rule, oldType: type };
}

/** 取り尽くした資源を、時間がたったら元に戻す */
export class Regrowth {
  constructor() {
    this.queue = []; // {tx, ty, type, at}
  }

  schedule(tx, ty, type, atMs) {
    this.queue.push({ tx, ty, type, at: atMs });
  }

  /** そのマスの再生をやめる（耕したり、建物を置いたりしたとき） */
  cancel(tx, ty) {
    this.queue = this.queue.filter((r) => r.tx !== tx || r.ty !== ty);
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
