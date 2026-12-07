// 動物とゾンビ（サーバーだけが動かす）
// 保存はしない：サーバーが起動するたびに、決まった数をランダムな場所に出す。

import { TILE_SIZE, WORLD_PX } from '../src/shared/constants.js';
import { mulberry32 } from '../src/shared/random.js';
import { isInSafeZone } from '../src/shared/outposts.js';
import { gameClock, darkness } from '../src/shared/time.js';
import {
  ANIMALS, BITE_RANGE_PX, BITE_COOLDOWN_MS, ZOMBIES_PER_PLAYER, ZOMBIE_CAP, ACTIVE_RANGE_TILES, RESPAWN_SEC,
} from '../src/shared/animals.js';

const ACTIVE_PX = ACTIVE_RANGE_TILES * TILE_SIZE;

export class Wildlife {
  /** @param {import('./World.js').World} world */
  constructor(world) {
    this.world = world;
    this.terrain = world.terrain;
    this.rng = mulberry32((world.seed ^ 0x5eed) >>> 0); // 地形の乱数とは別にする
    this.animals = new Map(); // id -> animal
    this.nextId = 1;
    this.respawn = [];        // [{kind, at}]
    this.zombieTry = new Map(); // プレイヤーid -> 次にゾンビを出してよい時刻
  }

  /** 最初の動物を出す */
  populate() {
    for (const [kind, def] of Object.entries(ANIMALS)) {
      if (!def.count) continue;
      for (let i = 0; i < def.count; i++) {
        const spot = this.randomSpot();
        if (spot) this.spawn(kind, spot.x, spot.y);
      }
    }
  }

  spawn(kind, x, y) {
    const def = ANIMALS[kind];
    const a = {
      id: 'a' + this.nextId++, kind, x, y, hp: def.hp, facing: 'right', moving: false,
      mode: 'wander', until: 0, vx: 0, vy: 0, target: null, lastBite: 0,
    };
    this.animals.set(a.id, a);
    return a;
  }

  /** 動物が立てる場所か（通れる・安全地帯の外） */
  okSpot(x, y) {
    return x > 8 && y > 8 && x < WORLD_PX - 8 && y < WORLD_PX - 8
      && !this.terrain.footBlocked(x, y) && !isInSafeZone(this.terrain.outposts, x, y);
  }

  /** ランダムな場所（near を渡すと、その周り minR〜maxR マス） */
  randomSpot(near = null, minR = 0, maxR = 0) {
    for (let i = 0; i < 40; i++) {
      let x;
      let y;
      if (near) {
        const ang = this.rng() * Math.PI * 2;
        const r = (minR + this.rng() * (maxR - minR)) * TILE_SIZE;
        x = near.x + Math.cos(ang) * r;
        y = near.y + Math.sin(ang) * r;
      } else {
        x = this.rng() * WORLD_PX;
        y = this.rng() * WORLD_PX;
      }
      x = Math.floor(x / TILE_SIZE) * TILE_SIZE + 8;
      y = Math.floor(y / TILE_SIZE) * TILE_SIZE + 8;
      if (this.okSpot(x, y)) return { x, y };
    }
    return null;
  }

  isNight(nowMs) {
    return darkness(gameClock(nowMs).frac) >= 0.5;
  }

  /**
   * 時間を進める
   * @returns {Array<{player, animal, d}>} 噛みつかれた人
   */
  update(dtSec, nowMs) {
    const bites = [];
    const awake = [];
    for (const p of this.world.players.values()) if (p.online && p.job) awake.push(p);

    // 倒された動物は、しばらくして別の場所に現れる
    for (let i = this.respawn.length - 1; i >= 0; i--) {
      if (this.respawn[i].at > nowMs) continue;
      const spot = this.randomSpot();
      if (spot) this.spawn(this.respawn[i].kind, spot.x, spot.y);
      this.respawn.splice(i, 1);
    }

    // ゾンビ：夜だけ。朝になったら消える
    const night = this.isNight(nowMs);
    let zombies = 0;
    for (const a of this.animals.values()) {
      if (a.kind !== 'zombie') continue;
      if (!night) this.animals.delete(a.id);
      else zombies++;
    }
    if (night) {
      for (const p of awake) {
        if (zombies >= ZOMBIE_CAP) break;
        if ((this.zombieTry.get(p.id) || 0) > nowMs || this.world.isSafeAt(p)) continue;
        this.zombieTry.set(p.id, nowMs + 5000);
        let near = 0;
        for (const a of this.animals.values()) {
          if (a.kind === 'zombie' && Math.hypot(a.x - p.x, a.y - p.y) < 30 * TILE_SIZE) near++;
        }
        if (near >= ZOMBIES_PER_PLAYER) continue;
        const spot = this.randomSpot(p, 14, 22);
        if (spot) { this.spawn('zombie', spot.x, spot.y); zombies++; }
      }
    }

    for (const a of this.animals.values()) {
      // 近くに起きている人がいない動物は止めておく
      let nearest = null;
      let nd = Infinity;
      for (const p of awake) {
        const d = Math.hypot(p.x - a.x, p.y - a.y);
        if (d < nd) { nd = d; nearest = p; }
      }
      if (nd > ACTIVE_PX) { a.moving = false; continue; }
      const bite = this.think(a, nearest, nd, dtSec, nowMs);
      if (bite) bites.push(bite);
    }
    return bites;
  }

  /** 1匹ぶんの行動。噛みついたら {player, animal, d} を返す */
  think(a, nearest, nd, dt, nowMs) {
    const def = ANIMALS[a.kind];

    // ゾンビ：近くの人（安全地帯の外）を追う
    if (a.kind === 'zombie' && a.mode !== 'chase' && nearest && nd < def.sight * TILE_SIZE && !this.world.isSafeAt(nearest)) {
      a.mode = 'chase';
      a.target = nearest.id;
      a.until = Infinity;
    }
    // 臆病な動物：人が近いと逃げる
    if (def.fear && nearest && nd < def.fear * TILE_SIZE && a.mode !== 'flee') {
      a.mode = 'flee';
      a.target = nearest.id;
      a.until = nowMs + 3000;
    }
    if (a.mode !== 'wander' && nowMs > a.until) { a.mode = 'wander'; a.target = null; a.until = 0; }

    if (a.mode === 'flee' || a.mode === 'chase') {
      const t = this.world.players.get(a.target);
      if (!t || (a.mode === 'chase' && (!t.online || this.world.isSafeAt(t)))) {
        a.mode = 'wander';
        a.target = null;
        a.until = 0;
      } else {
        const dx = t.x - a.x;
        const dy = t.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const s = a.mode === 'flee' ? -1 : 1;
        if (a.mode === 'chase' && d < BITE_RANGE_PX) {
          a.moving = false;
          if (nowMs - a.lastBite >= BITE_COOLDOWN_MS) {
            a.lastBite = nowMs;
            return { player: t, animal: a, d: def.bite || 0 };
          }
          return null;
        }
        this.move(a, (dx / d) * s, (dy / d) * s, def.fast, dt);
        return null;
      }
    }

    // うろうろ（歩く・止まる）
    if (nowMs > a.until) {
      a.until = nowMs + 1500 + this.rng() * 3000;
      if (this.rng() < 0.45) { a.vx = 0; a.vy = 0; } else {
        const ang = this.rng() * Math.PI * 2;
        a.vx = Math.cos(ang);
        a.vy = Math.sin(ang);
      }
    }
    if (a.vx || a.vy) this.move(a, a.vx, a.vy, def.walk, dt);
    else a.moving = false;
    return null;
  }

  move(a, vx, vy, speedTiles, dt) {
    const step = speedTiles * TILE_SIZE * Math.min(dt, 0.25);
    const nx = a.x + vx * step;
    const ny = a.y + vy * step;
    let moved = false;
    if (this.okSpot(nx, a.y)) { a.x = nx; moved = true; }
    if (this.okSpot(a.x, ny)) { a.y = ny; moved = true; }
    if (!moved && a.mode === 'wander') a.until = 0; // 行き止まり：向きを変える
    if (Math.abs(vx) > 0.15) a.facing = vx < 0 ? 'left' : 'right';
    a.moving = moved;
  }

  /**
   * 攻撃を受けた
   * @returns {boolean} 倒れたか
   */
  damage(a, dmg, attacker, nowMs) {
    const def = ANIMALS[a.kind];
    a.hp -= dmg;
    if (a.hp <= 0) {
      this.animals.delete(a.id);
      if (def.count) this.respawn.push({ kind: a.kind, at: nowMs + RESPAWN_SEC * 1000 });
      return true;
    }
    if (attacker) {
      a.target = attacker.id;
      if (def.angry || def.monster) { a.mode = 'chase'; a.until = nowMs + 15000; }
      else { a.mode = 'flee'; a.until = nowMs + 4000; }
    }
    return false;
  }

  /** 近くの動物 */
  near(x, y, rangePx) {
    const out = [];
    for (const a of this.animals.values()) {
      if (Math.abs(a.x - x) <= rangePx && Math.abs(a.y - y) <= rangePx) out.push(a);
    }
    return out;
  }
}
