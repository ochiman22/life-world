// 地形の生成と、通れる・通れないの判定
// 同じシードからは必ず同じ地形ができる。サーバーとクライアントが同じ地形を別々に計算できるので、
// 地形そのものを通信で送る必要がない（地形が変わる「採集・建築」の差分だけを、後で送るようにする）。

import { CHUNK_TILES, WORLD_TILES, TILE_SIZE } from './constants.js';
import { valueNoise, rand01 } from './random.js';
import { computeOutposts, outpostPart } from './outposts.js';

export const T = {
  DEEP_SEA: 0,
  SEA: 1,
  SAND: 2,
  GRASS: 3,
  FOREST: 4,   // 森の地面（通れる）
  TREE: 5,     // 木（通れない。後で伐採して木材にする）
  ROCKY: 6,    // 岩場（通れる。後で石や鉱石を採る）
  MOUNTAIN: 7, // 山・崖（通れない）
  RIVER: 8,    // 川（通れない）
  FORD: 9,     // 浅瀬（川を渡れる場所）
  BOULDER: 10, // 岩（通れない。砕いて石にする）
  BUSH: 11,    // 木の実の茂み（通れない。木の実が取れる）
  PLAZA: 12,   // 公共拠点の石畳（安全地帯）
  BEACON: 13,  // 公共拠点の旗（通れない）
  TALL_GRASS: 14, // 草むら（通れる。採集すると草と、ときどき種）
  FARMLAND: 15,   // 耕した土（通れる。種をまける）
  // ここから下はプレイヤーが置く建物（置いた人だけが壊せる）
  WOOD_FLOOR: 16, // 木の床（通れる）
  WOOD_WALL: 17,  // 木の壁（通れない）
  STONE_WALL: 18, // 石の壁（通れない）
  DOOR: 19,       // 木の扉（通れる。鍵は「土地と家」で追加）
  WORKBENCH: 20,  // 作業台（通れない。近くで道具や建材を作れる）
  CAMPFIRE: 21,   // 焚き火（通れない。海水を煮沸できる）
};

/** プレイヤーが置いた建物のマス */
export const STRUCTURE_TILES = new Set([T.WOOD_FLOOR, T.WOOD_WALL, T.STONE_WALL, T.DOOR, T.WORKBENCH, T.CAMPFIRE]);

export const TILE_NAMES = ['深い海', '海', '砂浜', '草原', '森', '木', '岩場', '山', '川', '浅瀬', '岩', '木の実の茂み', '拠点の広場', '拠点の旗', '草むら', '畑', '木の床', '木の壁', '石の壁', '木の扉', '作業台', '焚き火'];

/** 水のマスか（海・川・浅瀬）。飲めるかどうかは Terrain.isFreshWater で判定する */
export function isWaterTile(type) {
  return type === T.DEEP_SEA || type === T.SEA || type === T.RIVER || type === T.FORD;
}

const SOLID = new Uint8Array(32);
for (const t of [T.DEEP_SEA, T.SEA, T.TREE, T.MOUNTAIN, T.RIVER, T.BOULDER, T.BUSH, T.BEACON,
  T.WOOD_WALL, T.STONE_WALL, T.WORKBENCH, T.CAMPFIRE]) SOLID[t] = 1;

export function isSolidTile(type) {
  return SOLID[type] === 1;
}

// 足元の当たり判定（位置 = 足元の中心）
export const FOOT_HALF_W = 4;
export const FOOT_UP = 3;
export const FOOT_DOWN = 1;

const EDGE_FALLOFF_TILES = 40; // ワールドの端からこのマス数で海になる

/** 標高（0〜1くらい）。端に近いほど低くなり、外周は海になる */
export function elevation(tx, ty, seed) {
  const n = valueNoise(tx, ty, 48, seed) * 0.5
    + valueNoise(tx, ty, 24, seed + 11) * 0.25
    + valueNoise(tx, ty, 12, seed + 23) * 0.15
    + valueNoise(tx, ty, 6, seed + 37) * 0.1;
  const edge = Math.min(tx, ty, WORLD_TILES - 1 - tx, WORLD_TILES - 1 - ty);
  const d = Math.max(0, Math.min(1, edge / EDGE_FALLOFF_TILES));
  const falloff = 1 - d * d * (3 - 2 * d);
  return n * 0.85 + 0.15 - falloff * 0.6;
}

/** 1マスの地形の種類を決める（純粋な計算） */
export function generateTile(tx, ty, seed) {
  if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return T.DEEP_SEA;
  const e = elevation(tx, ty, seed);
  if (e < 0.30) return T.DEEP_SEA;
  if (e < 0.37) return T.SEA;
  if (e < 0.40) return T.SAND;
  if (e > 0.74) return T.MOUNTAIN;
  if (e > 0.67) return rand01(tx, ty, seed + 131) < 0.16 ? T.BOULDER : T.ROCKY;

  // 川：なめらかなノイズの「0.5の等高線」に沿って細く流れる
  const r = valueNoise(tx + valueNoise(tx, ty, 10, seed + 71) * 6, ty, 34, seed + 53);
  if (Math.abs(r - 0.5) < 0.011) {
    return valueNoise(tx, ty, 5, seed + 89) > 0.68 ? T.FORD : T.RIVER;
  }

  // 湿り気が多いところは森
  const m = valueNoise(tx, ty, 28, seed + 101) * 0.7 + valueNoise(tx, ty, 9, seed + 113) * 0.3;
  if (m > 0.57) {
    if (rand01(tx, ty, seed + 127) < 0.42) return T.TREE;
    return rand01(tx, ty, seed + 157) < 0.04 ? T.TALL_GRASS : T.FOREST;
  }
  // 草原：ところどころに木の実の茂み（森の近くほど多い）
  const bushChance = m > 0.5 ? 0.03 : 0.012;
  if (rand01(tx, ty, seed + 149) < bushChance) return T.BUSH;
  return rand01(tx, ty, seed + 163) < 0.05 ? T.TALL_GRASS : T.GRASS;
}

export class Terrain {
  constructor(seed) {
    this.seed = seed;
    this.chunks = new Map(); // "cx,cy" -> Uint8Array(32*32)
    this.overrides = new Map(); // "tx,ty" -> 種類（採集や建築で、生成時から変わったマス）
    // 公共拠点（安全地帯）の位置。地形から決まるので、サーバーとクライアントで同じになる
    this.outposts = computeOutposts(
      seed,
      (x, y) => generateTile(x, y, seed),
      isSolidTile,
      (t) => isWaterTile(t) || t === T.MOUNTAIN,
    );
  }

  /** 生成したときの地形（拠点を含む。採集や建築による変化は含まない） */
  naturalTile(tx, ty) {
    const part = outpostPart(this.outposts, tx, ty);
    if (part === 'center') return T.BEACON;
    if (part === 'plaza') return T.PLAZA;
    return generateTile(tx, ty, this.seed);
  }

  /**
   * 飲める真水か：川・浅瀬・湖（外の海とつながっていない水）は真水。外の海は塩水。
   * 海水は、将来のクラフト（焚き火と容器で煮沸）で飲み水にできるようにする予定。
   */
  isFreshWater(tx, ty) {
    const type = this.tileAt(tx, ty);
    if (type === T.RIVER || type === T.FORD) return true;
    if (type !== T.SEA && type !== T.DEEP_SEA) return false;
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return false;
    return this.waterBodyKind(tx, ty) === 1;
  }

  /** 水のかたまりの種類：1 = 湖（真水）、2 = 外の海（塩水）。調べた結果は覚えておく */
  waterBodyKind(tx, ty) {
    if (!this.bodyKind) this.bodyKind = new Uint8Array(WORLD_TILES * WORLD_TILES);
    const start = ty * WORLD_TILES + tx;
    if (this.bodyKind[start]) return this.bodyKind[start];
    const isSea = (x, y) => {
      const t = this.tileAt(x, y);
      return t === T.SEA || t === T.DEEP_SEA;
    };
    const seen = [start];
    const visited = new Set([start]);
    let touchesEdge = false;
    for (let i = 0; i < seen.length; i++) {
      const x = seen[i] % WORLD_TILES;
      const y = (seen[i] - x) / WORLD_TILES;
      if (x === 0 || y === 0 || x === WORLD_TILES - 1 || y === WORLD_TILES - 1) touchesEdge = true;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= WORLD_TILES || ny >= WORLD_TILES) continue;
        const k = ny * WORLD_TILES + nx;
        if (visited.has(k) || !isSea(nx, ny)) continue;
        visited.add(k);
        seen.push(k);
      }
    }
    const kind = touchesEdge ? 2 : 1;
    for (const k of seen) this.bodyKind[k] = kind;
    return kind;
  }

  /** マスの種類を変える（採集・再生・将来の建築） */
  setTile(tx, ty, type) {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return;
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    this.chunk(cx, cy)[(ty - cy * CHUNK_TILES) * CHUNK_TILES + (tx - cx * CHUNK_TILES)] = type;
    const key = tx + ',' + ty;
    if (type === this.naturalTile(tx, ty)) this.overrides.delete(key);
    else this.overrides.set(key, type);
  }

  /** 生成時から変わったマスの一覧 [[tx, ty, type], ...]（参加したプレイヤーに送る） */
  listOverrides() {
    const out = [];
    for (const [key, type] of this.overrides) {
      const [tx, ty] = key.split(',').map(Number);
      out.push([tx, ty, type]);
    }
    return out;
  }

  /** チャンク1つ分の地形（計算結果は覚えておく） */
  chunk(cx, cy) {
    const key = cx + ',' + cy;
    let data = this.chunks.get(key);
    if (!data) {
      data = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
      for (let ly = 0; ly < CHUNK_TILES; ly++) {
        for (let lx = 0; lx < CHUNK_TILES; lx++) {
          data[ly * CHUNK_TILES + lx] = this.naturalTile(cx * CHUNK_TILES + lx, cy * CHUNK_TILES + ly);
        }
      }
      this.chunks.set(key, data);
    }
    return data;
  }

  tileAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return T.DEEP_SEA;
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    return this.chunk(cx, cy)[(ty - cy * CHUNK_TILES) * CHUNK_TILES + (tx - cx * CHUNK_TILES)];
  }

  isSolid(tx, ty) {
    return isSolidTile(this.tileAt(tx, ty));
  }

  /** 位置(px)に立ったとき、足元が通れない場所に重なるか */
  footBlocked(x, y) {
    const x0 = Math.floor((x - FOOT_HALF_W) / TILE_SIZE);
    const x1 = Math.floor((x + FOOT_HALF_W) / TILE_SIZE);
    const y0 = Math.floor((y - FOOT_UP) / TILE_SIZE);
    const y1 = Math.floor((y + FOOT_DOWN) / TILE_SIZE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (this.isSolid(tx, ty)) return true;
      }
    }
    return false;
  }

  /** (tx,ty) から歩いて行けるマス数を数える（limit で打ち切り）。閉じ込めスポーン防止用 */
  reachableCount(tx, ty, limit) {
    if (this.isSolid(tx, ty)) return 0;
    const seen = new Set([tx + ',' + ty]);
    const queue = [[tx, ty]];
    for (let i = 0; i < queue.length && seen.size < limit; i++) {
      const [x, y] = queue[i];
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const k = nx + ',' + ny;
        if (seen.has(k) || this.isSolid(nx, ny)) continue;
        seen.add(k);
        queue.push([nx, ny]);
      }
    }
    return Math.min(seen.size, limit);
  }
}
