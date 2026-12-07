// 1つのワールド（＝1サーバー、最大100人）の状態を持ち、位置をサーバー側で判定する
// 通信手段（ws）には依存しない。テストしやすく、将来の差し替えもしやすくするため。

import { JOBS, CITIZEN_DRAIN, canPickJob, countJobs, jobBoard, jobDamageMultiplier, tagVisibleTo } from '../src/shared/jobs.js';
import { TILE_SIZE, CHUNK_PX } from '../src/shared/constants.js';
import { stepMovement, clamp } from '../src/shared/movement.js';
import { pickSpawnPoint } from '../src/shared/spawn.js';
import { randomAppearance } from '../src/shared/appearance.js';
import { randomSeed } from '../src/shared/random.js';
import { Terrain, FOOT_HALF_W, FOOT_UP, FOOT_DOWN } from '../src/shared/terrain.js';
import { createInventory, packInventory, addItem } from '../src/shared/inventory.js';
import { Regrowth, GATHER_COOLDOWN_MS } from '../src/shared/gather.js';
import { performAction } from '../src/shared/actions.js';
import { Farm, packCrop } from '../src/shared/farming.js';
import { craft, nearWorkbench } from '../src/shared/crafting.js';
import {
  ATTACK_COOLDOWN_MS, CRIME_MS, damageFor, findTarget, isCriminal,
} from '../src/shared/combat.js';
import { gameClock } from '../src/shared/time.js';
import { STARTING_ITEMS } from '../src/shared/items.js';
import { createStats, tickSurvival, tickStamina, canRun, useItem, packStats } from '../src/shared/survival.js';
import { MAX_PLAYERS, VIEW_TILES, facingToCode } from '../src/shared/protocol.js';
import { isInSafeZone } from '../src/shared/outposts.js';

const VIEW_PX = VIEW_TILES * TILE_SIZE;
const STOP_SNAP_MAX_PX = TILE_SIZE * 2;
const CELL_RANGE = Math.ceil(VIEW_PX / CHUNK_PX);

export class World {
  /** @param {{defaultJob?: string}} opts defaultJob：新しい人生の職業を最初から決めておく（テスト用。null なら本人が選ぶ） */
  constructor({ seed = randomSeed(), rng = Math.random, defaultJob = null } = {}) {
    this.seed = seed;
    this.defaultJob = defaultJob;
    this.rng = rng;
    this.terrain = new Terrain(seed); // サーバーもクライアントと同じ地形を計算して、移動を判定する
    this.players = new Map(); // id -> player
    this.nextId = 1;
    this.remaining = new Map(); // 採集中のマスの残り回数
    this.regrowth = new Regrowth();
    this.farm = new Farm();      // 作物と畑
    this.structures = new Map(); // "x,y" -> {owner, under, below} 置かれた建物（持ち主・置く前の地面）
    this.now = () => Date.now(); // テストで時刻を進められるように
  }

  /** 今日（ゲーム内の日付） */
  get day() {
    return gameClock(this.now()).day;
  }

  /** 接続中の人数（上限100人の対象。眠っているキャラは数えない） */
  get count() {
    let n = 0;
    for (const p of this.players.values()) if (p.online) n++;
    return n;
  }

  get isFull() {
    return this.count >= MAX_PLAYERS;
  }

  /**
   * 新しい人生を始める。スポーン地点と外見はサーバーが決める
   * @param {{charId?: string, accountId?: string}} [owner]
   */
  join(owner = {}) {
    if (this.isFull) return null;
    const spawn = pickSpawnPoint(this.rng, this.terrain);
    const inv = createInventory();
    for (const [id, n] of STARTING_ITEMS) addItem(inv, id, n);
    return this.addPlayer({
      x: spawn.x, y: spawn.y, facing: 'down', look: randomAppearance(this.rng),
      inv: inv.slots.map((s) => (s ? [s.id, s.n] : 0)), stats: createStats(), bornAt: Date.now(),
      job: this.defaultJob,
    }, { ...owner, online: true });
  }

  /**
   * 保存しておいたキャラクターをワールドに戻す
   * @param {object} data serializePlayer() の結果
   * @param {{charId, accountId, online}} owner online=false なら眠っている（ログアウト中で世界に残っている）
   */
  restore(data, owner) {
    if (owner.online && this.isFull) return null;
    return this.addPlayer(data, owner);
  }

  addPlayer(data, { charId = null, accountId = null, online = true, createdMs = Date.now() }) {
    const inv = createInventory();
    (data.inv || []).forEach((s, i) => { if (s && i < inv.slots.length) inv.slots[i] = { id: s[0], n: s[1] }; });
    const player = {
      id: String(this.nextId++),
      charId,
      accountId,
      createdMs,
      online,
      x: data.x,
      y: data.y,
      facing: data.facing || 'down',
      moving: false,
      look: data.look,
      input: { x: 0, y: 0 },
      visible: new Set(), // このプレイヤーに見えている他プレイヤーのid
      inv,
      stats: { ...createStats(), ...data.stats },
      bornAt: data.bornAt || Date.now(),
      criminalUntil: data.criminalUntil || 0,
      crimeHidden: !!data.crimeHidden, // キラーの罪：札は警官にしか見えない
      job: JOBS[data.job] ? data.job : null, // null = まだ選んでいない（選ぶまで動けない）
      lastActAt: 0,
      lastAttackAt: 0,
    };
    this.players.set(player.id, player);
    return player;
  }

  /** 保存用のデータ（位置・外見・持ち物・生存の数値・生まれた時刻） */
  serializePlayer(p) {
    return {
      x: round1(p.x), y: round1(p.y), facing: p.facing, look: p.look,
      inv: packInventory(p.inv), stats: { ...p.stats }, bornAt: p.bornAt,
      criminalUntil: p.criminalUntil || 0,
      crimeHidden: !!p.crimeHidden,
      job: p.job,
    };
  }

  /** 職業を選ぶ（まだ選んでいないときだけ）。本人に送るメッセージを返す */
  pickJob(id, job) {
    const p = this.players.get(id);
    if (!p || p.job) return [];
    if (typeof job !== 'string' || !canPickJob(job, countJobs(this.players.values()))) {
      return [{ t: 'notice', c: 'job_full' }, { t: 'jobs', b: jobBoard(this.players.values()) }];
    }
    p.job = job;
    return [{ t: 'job', j: job }];
  }

  /** ログアウトした場所が安全地帯か */
  isSafeAt(p) {
    return isInSafeZone(this.terrain.outposts, p.x, p.y);
  }

  /** 眠らせる（安全地帯の外でログアウト：世界に残り、空腹・水分は減らない） */
  sleep(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.online = false;
    p.input = { x: 0, y: 0 };
    p.moving = false;
  }

  findByCharId(charId) {
    for (const p of this.players.values()) if (p.charId === charId) return p;
    return null;
  }

  /** ワールドの保存用データ（変わったマスと、再生待ちの資源） */
  serializeWorld() {
    return {
      tiles: this.terrain.listOverrides(),
      regrow: this.regrowth.queue.map((r) => ({ ...r })),
      farm: this.farm.serialize(),
      structures: [...this.structures.entries()],
    };
  }

  /** 保存しておいたワールドの状態を反映する */
  loadWorld(data) {
    for (const [tx, ty, v] of data.tiles || []) this.terrain.setTile(tx, ty, v);
    for (const r of data.regrow || []) this.regrowth.schedule(r.tx, r.ty, r.type, r.at);
    this.farm.load(data.farm);
    for (const [k, v] of data.structures || []) this.structures.set(k, v);
  }

  leave(id) {
    this.players.delete(id);
  }

  /**
   * 入力を受け取る。値はここで必ず検査する（クライアントは信用しない）
   * 止まったとき（入力0）は、画面で止まった位置 (px, py) も届く。
   * 通信の遅れでサーバー側だけ少し進みすぎるのを防ぐため、近くて通り抜けのない位置なら合わせる。
   */
  setInput(id, x, y, px, py, run = false) {
    const p = this.players.get(id);
    if (!p || !p.job) return;
    const nx = Number(x);
    const ny = Number(y);
    p.input = {
      x: Number.isFinite(nx) ? clamp(nx, -1, 1) : 0,
      y: Number.isFinite(ny) ? clamp(ny, -1, 1) : 0,
      run: run === 1 || run === true, // 走りたい（実際に走れるかはスタミナで決まる）
    };
    if (p.input.x === 0 && p.input.y === 0 && px !== undefined) this.acceptStop(p, Number(px), Number(py));
  }

  /** 画面で止まった位置を受け入れるか（2マス以内・通れる場所・途中に壁がない） */
  acceptStop(p, px, py) {
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    const dist = Math.hypot(px - p.x, py - p.y);
    if (dist > STOP_SNAP_MAX_PX || this.terrain.footBlocked(px, py)) return false;
    const steps = Math.ceil(dist / 4);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.terrain.footBlocked(p.x + (px - p.x) * t, p.y + (py - p.y) * t)) return false;
    }
    p.x = px;
    p.y = py;
    p.moving = false;
    return true;
  }

  /**
   * 採集ボタンの行動（採集・耕す・種まき・水やり・収穫・飲む・水をくむ）。送るメッセージを返す
   * このクラスは通信をしない。self = 本人だけに、all = 全員に送る
   * @returns {{self: object[], all: object[]}}
   */
  act(id, nowMs, slot = -1) {
    const out = { self: [], all: [] };
    const p = this.players.get(id);
    if (!p || !p.job || nowMs - p.lastActAt < GATHER_COOLDOWN_MS) return out;
    p.lastActAt = nowMs;
    // 手に持っているもの（ホットバーで選んだ枠）。範囲外・空の枠は素手
    const i = Number.isInteger(slot) && slot >= 0 && slot < p.inv.slots.length ? slot : -1;
    const held = i >= 0 && p.inv.slots[i] ? p.inv.slots[i].id : null;
    const r = performAction({
      terrain: this.terrain, farm: this.farm, structures: this.structures, remaining: this.remaining,
      inv: p.inv, stats: p.stats, x: p.x, y: p.y, facing: p.facing, held, me: p.accountId, job: p.job,
      day: this.day, rng: this.rng, isOccupied: (tx, ty) => this.someoneOn(tx, ty),
    });
    for (const [tx, ty] of r.cancelRegrow) this.regrowth.cancel(tx, ty);
    if (r.invChanged) out.self.push({ t: 'inv', s: packInventory(p.inv) });
    for (const g of r.gains) out.self.push({ t: 'gain', i: g.i, n: g.n });
    for (const n of r.notices) out.self.push({ t: 'notice', ...n });
    for (const [x, y, v] of r.tiles) out.all.push({ t: 'tile', x, y, v });
    for (const [x, y, crop] of r.crops) out.all.push({ t: 'crop', x, y, c: packCrop(crop) });
    if (r.regrow) this.regrowth.schedule(r.regrow.tx, r.regrow.ty, r.regrow.type, nowMs + r.regrow.afterSec * 1000);
    return out;
  }

  /**
   * 攻撃する（目の前の人。素手でもよい）
   * @returns {{self: object[], all: object[], deaths: object[]}}
   *   deaths: 殺された人（tick の deaths と同じ形。online=false なら眠っていたキャラ）
   */
  attack(id, nowMs, slot = -1) {
    const out = { self: [], all: [], deaths: [] };
    const p = this.players.get(id);
    if (!p || !p.online || !p.job || nowMs - p.lastAttackAt < ATTACK_COOLDOWN_MS) return out;
    p.lastAttackAt = nowMs;
    const i = Number.isInteger(slot) && slot >= 0 && slot < p.inv.slots.length ? slot : -1;
    const held = i >= 0 && p.inv.slots[i] ? p.inv.slots[i].id : null;
    const target = findTarget(p, this.players.values());
    if (!target) return out;
    if (this.isSafeAt(p) || this.isSafeAt(target)) {
      out.self.push({ t: 'notice', c: 'safe_zone' });
      return out;
    }
    const innocent = !isCriminal(target, nowMs);
    const dmg = Math.round(damageFor(held) * jobDamageMultiplier(p.job, !innocent));
    target.stats.hp = Math.max(0, target.stats.hp - dmg);
    if (innocent) {
      p.crimeHidden = p.job === 'killer'; // キラーの罪は、警官にしか見えない
      p.criminalUntil = Math.max(p.criminalUntil || 0, nowMs + CRIME_MS.assault);
    }
    out.all.push({ t: 'hit', id: target.id, by: p.id, d: dmg });
    if (target.stats.hp <= 0) {
      if (innocent) p.criminalUntil = Math.max(p.criminalUntil, nowMs + CRIME_MS.murder);
      out.deaths.push({
        id: target.id, charId: target.charId, cause: 'killed', online: target.online, player: target,
        livedSec: Math.round((nowMs - target.bornAt) / 1000),
      });
      this.leave(target.id); // 死亡：その人生の持ち物はすべて失われる
    }
    return out;
  }

  /** クラフト。本人に送るメッセージを返す */
  craft(id, recipeId) {
    const p = this.players.get(id);
    if (!p || !p.job || typeof recipeId !== 'string') return [];
    const r = craft(p.inv, recipeId, { nearBench: nearWorkbench(this.terrain, p.x, p.y) });
    if (!r.ok) return [{ t: 'notice', c: r.reason }];
    return [{ t: 'inv', s: packInventory(p.inv) }, { t: 'gain', i: r.item, n: r.n }];
  }

  /** 持ち物を使う（食べる）。本人に送るメッセージを返す */
  use(id, index) {
    const p = this.players.get(id);
    if (!p || !Number.isInteger(index) || index < 0 || index >= p.inv.slots.length) return [];
    const r = useItem(p.inv, index, p.stats);
    if (!r.ok) return r.reason === 'not_hungry' ? [{ t: 'notice', c: 'not_hungry' }] : [];
    return [{ t: 'inv', s: packInventory(p.inv) }, { t: 'notice', c: 'ate', i: r.item }];
  }

  /** 時間で起きること（資源の再生・日の変わり目の作物の成長）。全員に送るメッセージを返す */
  update(nowMs) {
    const restored = this.regrowth.update(this.terrain, nowMs, (tx, ty) => !this.someoneOn(tx, ty));
    const msgs = restored.map(([x, y, v]) => ({ t: 'tile', x, y, v }));
    const changed = this.farm.newDay(this.terrain, gameClock(nowMs).day);
    for (const [x, y, crop] of changed.crops) msgs.push({ t: 'crop', x, y, c: packCrop(crop) });
    for (const [x, y, v] of changed.tiles) msgs.push({ t: 'tile', x, y, v });
    return msgs;
  }

  /** そのマスに誰かの足元が重なっているか（重なっていたら木や岩を戻さない） */
  someoneOn(tx, ty) {
    for (const p of this.players.values()) {
      const x0 = Math.floor((p.x - FOOT_HALF_W) / TILE_SIZE);
      const x1 = Math.floor((p.x + FOOT_HALF_W) / TILE_SIZE);
      const y0 = Math.floor((p.y - FOOT_UP) / TILE_SIZE);
      const y1 = Math.floor((p.y + FOOT_DOWN) / TILE_SIZE);
      if (tx >= x0 && tx <= x1 && ty >= y0 && ty <= y1) return true;
    }
    return false;
  }

  /**
   * 全員の位置と生存の数値を dtSec 秒だけ進める
   * @returns {Array<{id, cause, livedSec}>} この間に死亡したプレイヤー（ワールドからは取り除かれる）
   */
  tick(dtSec) {
    const deaths = [];
    for (const p of this.players.values()) {
      if (!p.online) continue; // 眠っているキャラは時間が止まっている
      if (!p.job) continue; // 職業を選ぶまでは時間が止まっている
      const cause = tickSurvival(p.stats, dtSec, p.job === 'citizen' ? CITIZEN_DRAIN : 1);
      if (cause) {
        deaths.push({ id: p.id, charId: p.charId, cause, livedSec: Math.round((Date.now() - p.bornAt) / 1000), player: p });
        continue;
      }
      const run = p.input.run && canRun(p.stats);
      const next = stepMovement(p, { ...p.input, run }, dtSec, this.terrain);
      p.x = next.x;
      p.y = next.y;
      p.facing = next.facing;
      p.moving = next.moving;
      tickStamina(p.stats, run && next.moving, dtSec);
    }
    for (const d of deaths) this.leave(d.id); // 死亡：その人生の持ち物はすべて失われる
    return deaths;
  }

  /**
   * 各プレイヤーに送る状態を作る（近くのプレイヤーだけ）
   * @returns {Map<string, object>} id -> 送るメッセージ
   */
  buildSnapshots() {
    const grid = this.buildGrid();
    const out = new Map();
    const online = this.count;
    const nowMs = this.now();
    for (const me of this.players.values()) {
      if (!me.online) continue;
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
            rows.push([o.id, round1(o.x), round1(o.y), facingToCode(o.facing), o.moving ? 1 : 0, o.online ? 0 : 1,
              tagVisibleTo(o, me, nowMs) ? 1 : 0]);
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
        st: packStats(me.stats),
        cr: isCriminal(me, nowMs) ? (me.crimeHidden ? 2 : 1) : 0, // 2 = 警官にしか見えない
        p: rows,
        n: online,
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
