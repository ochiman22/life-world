// 農業：作物の種類・成長・畑の管理（サーバーとオフライン時のクライアントで共通）
//
// 耕す → 種をまく → 水をやる → 日が変わると1段階育つ（水をやった日だけ）→ 実ったら収穫
// 何も植えていない畑は、1日たつと草地に戻る（あちこちを耕して荒らせないように）
// 数値は仮の値。遊びながら調整する。

import { T } from './terrain.js';

export const CROPS = {
  wheat: {
    name: '小麦', seed: 'seed_wheat', stages: 3,
    harvest: [['wheat', 2]], seedsBack: [1, 2], // 収穫で種が1〜2個戻る
  },
  carrot: {
    name: 'にんじん', seed: 'seed_carrot', stages: 2,
    harvest: [['carrot', 1]], bonus: ['carrot', 0.5], seedsBack: [0, 1],
  },
};

export const TILLABLE = new Set([T.GRASS, T.FOREST]);
export const FARMLAND_IDLE_DAYS = 1;

const key = (x, y) => x + ',' + y;

export class Farm {
  constructor() {
    this.crops = new Map(); // "x,y" -> {c, s, w}  c=作物, s=段階(0〜stages), w=今日水をやったか
    this.idle = new Map();  // "x,y" -> 何も植えていない畑になった日
    this.lastDay = null;
  }

  cropAt(x, y) {
    return this.crops.get(key(x, y)) || null;
  }

  isRipe(crop) {
    return !!crop && crop.s >= CROPS[crop.c].stages;
  }

  setCrop(x, y, crop) {
    if (crop) this.crops.set(key(x, y), crop);
    else this.crops.delete(key(x, y));
  }

  /** 畑を作った・収穫した：何も植えていない状態になった日を覚える */
  markIdle(x, y, day) {
    this.idle.set(key(x, y), day);
  }

  /**
   * 日が変わったときの処理
   * @returns {{crops: Array<[x, y, crop]>, tiles: Array<[x, y, type]>}} 変わったもの
   */
  newDay(terrain, day) {
    const out = { crops: [], tiles: [] };
    if (this.lastDay === null) {
      this.lastDay = day;
      return out;
    }
    if (day <= this.lastDay) return out;
    this.lastDay = day;
    // 水をやった作物だけ1段階育つ。水やりはリセット
    for (const [k, crop] of this.crops) {
      if (!crop.w) continue;
      const stages = CROPS[crop.c].stages;
      crop.s = Math.min(stages, crop.s + 1);
      crop.w = false;
      const [x, y] = k.split(',').map(Number);
      out.crops.push([x, y, { ...crop }]);
    }
    // 何も植えていない畑は草地に戻る
    for (const [k, since] of this.idle) {
      const [x, y] = k.split(',').map(Number);
      if (this.crops.has(k) || terrain.tileAt(x, y) !== T.FARMLAND) {
        this.idle.delete(k);
        continue;
      }
      if (day - since >= FARMLAND_IDLE_DAYS) {
        terrain.setTile(x, y, T.GRASS);
        this.idle.delete(k);
        out.tiles.push([x, y, T.GRASS]);
      }
    }
    return out;
  }

  /** 保存・送信用 */
  serialize() {
    const crops = [];
    for (const [k, c] of this.crops) {
      const [x, y] = k.split(',').map(Number);
      crops.push([x, y, c.c, c.s, c.w ? 1 : 0]);
    }
    const idle = [];
    for (const [k, d] of this.idle) {
      const [x, y] = k.split(',').map(Number);
      idle.push([x, y, d]);
    }
    return { crops, idle, lastDay: this.lastDay };
  }

  load(data) {
    if (!data) return;
    for (const [x, y, c, s, w] of data.crops || []) if (CROPS[c]) this.crops.set(key(x, y), { c, s, w: !!w });
    for (const [x, y, d] of data.idle || []) this.idle.set(key(x, y), d);
    if (Number.isFinite(data.lastDay)) this.lastDay = data.lastDay;
  }
}

/** 通信用の小さい形 */
export function packCrop(crop) {
  return crop ? [crop.c, crop.s, crop.w ? 1 : 0] : 0;
}

export function unpackCrop(packed) {
  return packed ? { c: packed[0], s: packed[1], w: !!packed[2] } : null;
}
