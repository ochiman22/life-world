// 1つのワールド（＝1サーバー、最大100人）の状態を持ち、位置をサーバー側で判定する
// 通信手段（ws）には依存しない。テストしやすく、将来の差し替えもしやすくするため。

import { TILE_SIZE, CHUNK_PX } from '../src/shared/constants.js';
import { stepMovement, clamp } from '../src/shared/movement.js';
import { pickSpawnPoint } from '../src/shared/spawn.js';
import { randomAppearance } from '../src/shared/appearance.js';
import { randomSeed } from '../src/shared/random.js';
import { Terrain } from '../src/shared/terrain.js';
import { MAX_PLAYERS, VIEW_TILES, facingToCode } from '../src/shared/protocol.js';

const VIEW_PX = VIEW_TILES * TILE_SIZE;
const CELL_RANGE = Math.ceil(VIEW_PX / CHUNK_PX);

export class World {
  constructor({ seed = randomSeed(), rng = Math.random } = {}) {
    this.seed = seed;
    this.rng = rng;
    this.terrain = new Terrain(seed); // サーバーもクライアントと同じ地形を計算して、移動を判定する
    this.players = new Map(); // id -> player
    this.nextId = 1;
  }

  get count() {
    return this.players.size;
  }

  get isFull() {
    return this.players.size >= MAX_PLAYERS;
  }

  /** プレイヤーを参加させる。スポーン地点と外見はサーバーが決める */
  join() {
    if (this.isFull) return null;
    const spawn = pickSpawnPoint(this.rng, this.terrain);
    const player = {
      id: String(this.nextId++),
      x: spawn.x,
      y: spawn.y,
      facing: 'down',
      moving: false,
      look: randomAppearance(this.rng),
      input: { x: 0, y: 0 },
      visible: new Set(), // このプレイヤーに見えている他プレイヤーのid
    };
    this.players.set(player.id, player);
    return player;
  }

  leave(id) {
    this.players.delete(id);
  }

  /** 入力を受け取る。値はここで必ず検査する（クライアントは信用しない） */
  setInput(id, x, y) {
    const p = this.players.get(id);
    if (!p) return;
    const nx = Number(x);
    const ny = Number(y);
    p.input = {
      x: Number.isFinite(nx) ? clamp(nx, -1, 1) : 0,
      y: Number.isFinite(ny) ? clamp(ny, -1, 1) : 0,
    };
  }

  /** 全員の位置を dtSec 秒だけ進める */
  tick(dtSec) {
    for (const p of this.players.values()) {
      const next = stepMovement(p, p.input, dtSec, this.terrain);
      p.x = next.x;
      p.y = next.y;
      p.facing = next.facing;
      p.moving = next.moving;
    }
  }

  /**
   * 各プレイヤーに送る状態を作る（近くのプレイヤーだけ）
   * @returns {Map<string, object>} id -> 送るメッセージ
   */
  buildSnapshots() {
    const grid = this.buildGrid();
    const out = new Map();
    for (const me of this.players.values()) {
      const near = new Set();
      const rows = [];
      const enter = [];
      const cx = Math.floor(me.x / CHUNK_PX);
      const cy = Math.floor(me.y / CHUNK_PX);
      for (let gy = cy - CELL_RANGE; gy <= cy + CELL_RANGE; gy++) {
        for (let gx = cx - CELL_RANGE; gx <= cx + CELL_RANGE; gx++) {
          const cell = grid.get(gx + ',' + gy);
          if (!cell) continue;
          for (const o of cell) {
            if (o === me) continue;
            if (Math.abs(o.x - me.x) > VIEW_PX || Math.abs(o.y - me.y) > VIEW_PX) continue;
            near.add(o.id);
            rows.push([o.id, round1(o.x), round1(o.y), facingToCode(o.facing), o.moving ? 1 : 0]);
            if (!me.visible.has(o.id)) enter.push({ id: o.id, look: o.look });
          }
        }
      }
      const leave = [];
      for (const id of me.visible) if (!near.has(id)) leave.push(id);
      me.visible = near;

      const msg = {
        t: 's',
        you: [round1(me.x), round1(me.y), facingToCode(me.facing), me.moving ? 1 : 0],
        p: rows,
        n: this.players.size,
      };
      if (enter.length) msg.enter = enter;
      if (leave.length) msg.leave = leave;
      out.set(me.id, msg);
    }
    return out;
  }

  /** 位置をチャンク単位のマス目に振り分ける（近くの人を速く探すため） */
  buildGrid() {
    const grid = new Map();
    for (const p of this.players.values()) {
      const key = Math.floor(p.x / CHUNK_PX) + ',' + Math.floor(p.y / CHUNK_PX);
      let cell = grid.get(key);
      if (!cell) grid.set(key, (cell = []));
      cell.push(p);
    }
    return grid;
  }
}

function round1(v) {
  return Math.round(v * 10) / 10;
}
