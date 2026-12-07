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
import { STARTING_ITEMS, ITEMS } from '../src/shared/items.js';
import { Wildlife } from './Wildlife.js';
import { ANIMALS } from '../src/shared/animals.js';
import { aimShot, clearLine, inBlast, HUNTER_GUN_DAMAGE, HUNTER_AMMO_SAVE } from '../src/shared/weapons.js';
import { MELEE_RANGE_PX, LAG_ALLOW_PX, pickMeleeTarget } from '../src/shared/combat.js';
import { countItem, moveItem, isEquippable } from '../src/shared/inventory.js';
import { removeItems } from '../src/shared/crafting.js';
import { createStats, tickSurvival, tickStamina, canRun, useItem, packStats } from '../src/shared/survival.js';
import { MAX_PLAYERS, VIEW_TILES, facingToCode, FACING_CODES } from '../src/shared/protocol.js';
import { isInSafeZone } from '../src/shared/outposts.js';

const VIEW_PX = VIEW_TILES * TILE_SIZE;
const STOP_SNAP_MAX_PX = TILE_SIZE * 2;
const CELL_RANGE = Math.ceil(VIEW_PX / CHUNK_PX);

export class World {
  /** @param {{defaultJob?: string}} opts defaultJob：新しい人生の職業を最初から決めておく（テスト用。null なら本人が選ぶ） */
  constructor({ seed = randomSeed(), rng = Math.random, defaultJob = null, wildlife = true } = {}) {
    this.seed = seed;
    this.defaultJob = defaultJob;
    this.outbox = [];   // 全員に送るできごと（動物の噛みつきなど）。update() で取り出す
    this.privateOut = []; // 本人だけに送るもの [[id, msg]]。takePrivate() で取り出す
    this.rng = rng;
    this.terrain = new Terrain(seed); // サーバーもクライアントと同じ地形を計算して、移動を判定する
    this.players = new Map(); // id -> player
    this.nextId = 1;
    this.remaining = new Map(); // 採集中のマスの残り回数
    this.regrowth = new Regrowth();
    this.farm = new Farm();      // 作物と畑
    this.structures = new Map(); // "x,y" -> {owner, under, below} 置かれた建物（持ち主・置く前の地面）
    this.now = () => Date.now(); // テストで時刻を進められるように
    this.wildlife = new Wildlife(this); // 動物とゾンビ
    if (wildlife) this.wildlife.populate();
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
    if (data.weapon && ITEMS[data.weapon[0]]) inv.weapon = { id: data.weapon[0], n: data.weapon[1] };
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
      nextAttackAt: 0,
      heldSlot: -1,     // ホットバーで選んでいる枠（乗り物に乗っているかの判定に使う）
      fuelSec: data.fuelSec || 0, // 車の燃料の残り（秒）
      vehicle: 0,       // 今乗っている乗り物（0=なし 1=自転車 2=車）
    };
    this.players.set(player.id, player);
    return player;
  }

  /** 保存用のデータ（位置・外見・持ち物・生存の数値・生まれた時刻） */
  serializePlayer(p) {
    return {
      x: round1(p.x), y: round1(p.y), facing: p.facing, look: p.look,
      inv: packInventory(p.inv), weapon: p.inv.weapon ? [p.inv.weapon.id, p.inv.weapon.n] : 0,
      stats: { ...p.stats }, bornAt: p.bornAt,
      criminalUntil: p.criminalUntil || 0,
      crimeHidden: !!p.crimeHidden,
      job: p.job,
      fuelSec: Math.round(p.fuelSec || 0),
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
    if (r.invChanged) out.self.push(this.invMsg(p));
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
  attack(id, nowMs, slot = -1, hint = {}) {
    const out = { self: [], all: [], deaths: [] };
    const p = this.players.get(id);
    if (!p || !p.online || !p.job || nowMs < (p.nextAttackAt || 0)) return out;
    // 向き：画面での向きを使う（サーバーの向きは少し遅れていることがある）
    if (hint && FACING_CODES.includes(hint.f)) p.facing = hint.f;
    hint = hint || {};
    // 使う武器：装備欄の武器。空なら手に持っている武器（なければ素手）
    const i = Number.isInteger(slot) && slot >= 0 && slot < p.inv.slots.length ? slot : -1;
    const inHand = i >= 0 && p.inv.slots[i] && isEquippable(p.inv.slots[i].id) ? p.inv.slots[i].id : null;
    const held = p.inv.weapon ? p.inv.weapon.id : inHand;
    const def = held ? ITEMS[held] : null;
    if (def && def.gun) return this.shoot(p, def.gun, nowMs, out, hint);
    p.nextAttackAt = nowMs + ATTACK_COOLDOWN_MS;
    p.lastAttackAt = nowMs;

    // 相手：画面で狙った相手（通信の遅れの分まで許す）。なければサーバーの位置で一番近い相手
    const best = this.hintedTarget(p, hint.tg, MELEE_RANGE_PX + LAG_ALLOW_PX) || this.meleeTarget(p);
    if (!best) return out;
    if (best.animal) {
      if (this.isSafeAt(p)) { out.self.push({ t: 'notice', c: 'safe_zone' }); return out; }
      this.hitAnimal(p, best.animal, Math.round(damageFor(held) * jobDamageMultiplier(p.job, false)), nowMs, out);
      return out;
    }
    const target = best.player;
    if (this.isSafeAt(p) || this.isSafeAt(target)) {
      out.self.push({ t: 'notice', c: 'safe_zone' });
      return out;
    }
    const mul = jobDamageMultiplier(p.job, isCriminal(target, nowMs));
    this.hitPlayer(p, target, Math.round(damageFor(held) * mul), nowMs, out);
    return out;
  }

  /** 攻撃が当たりうる相手の一覧（{x, cy, player} か {x, cy, animal}） */
  attackCandidates(p, rangePx) {
    const out = [];
    for (const o of this.players.values()) {
      if (o !== p && Math.abs(o.x - p.x) <= rangePx && Math.abs(o.y - p.y) <= rangePx) out.push({ x: o.x, cy: o.y - 6, player: o, id: o.id });
    }
    for (const a of this.wildlife.near(p.x, p.y, rangePx)) out.push({ x: a.x, cy: a.y - 4, animal: a, id: a.id });
    return out;
  }

  /** 近接攻撃の相手（サーバーの位置で決める） */
  meleeTarget(p) {
    return pickMeleeTarget(p.x, p.y, p.facing, this.attackCandidates(p, 40));
  }

  /**
   * 画面で狙った相手（hint.tg）を使えるか確かめる。遠すぎる・いない相手なら null
   * @param {number} maxPx 体の中心どうしの距離の上限
   */
  hintedTarget(p, tg, maxPx) {
    if (typeof tg !== 'string') return null;
    const c = this.attackCandidates(p, maxPx + 20).find((x) => x.id === tg);
    if (!c) return null;
    return Math.hypot(c.x - p.x, c.cy - (p.y - 6)) <= maxPx ? c : null;
  }

  /** 人に当たった（罪・死亡の判定も） */
  hitPlayer(p, target, dmg, nowMs, out) {
    if (!this.players.has(target.id)) return;
    const innocent = !isCriminal(target, nowMs);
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
  }

  /** 動物に当たった。倒したら肉や毛皮が手に入る（ハンターは肉+1） */
  hitAnimal(p, a, dmg, nowMs, out) {
    if (!this.wildlife.animals.has(a.id)) return;
    out.all.push({ t: 'hit', id: a.id, by: p.id, d: dmg });
    if (!this.wildlife.damage(a, dmg, p, nowMs)) return;
    let changed = false;
    for (const [item, n0] of ANIMALS[a.kind].drops) {
      const n = n0 + (p.job === 'hunter' && item === 'raw_meat' ? 1 : 0);
      const got = addItem(p.inv, item, n); // 実際に入った数
      if (got > 0) { out.self.push({ t: 'gain', i: item, n: got }); changed = true; }
      if (got < n) out.self.push({ t: 'notice', c: 'inv_full' });
    }
    if (changed) out.self.push(this.invMsg(p));
  }

  /** 銃を撃つ（弾を1つ使う。ハンターは半分の確率で使わない） */
  shoot(p, gun, nowMs, out, hint = {}) {
    p.nextAttackAt = nowMs + gun.cooldownMs;
    if (this.isSafeAt(p)) { out.self.push({ t: 'notice', c: 'safe_zone' }); return out; }
    if (countItem(p.inv, gun.ammo) < 1) { out.self.push({ t: 'notice', c: 'no_ammo', i: gun.ammo }); return out; }
    const hunter = p.job === 'hunter';
    if (!(hunter && this.rng() < HUNTER_AMMO_SAVE)) {
      removeItems(p.inv, gun.ammo, 1);
      out.self.push(this.invMsg(p));
    }
    const targets = [];
    for (const o of this.players.values()) {
      if (o === p || this.isSafeAt(o)) continue;
      targets.push({ x: o.x, cy: o.y - 6, player: o });
    }
    for (const a of this.wildlife.near(p.x, p.y, (gun.rangeTiles + 2) * TILE_SIZE)) targets.push({ x: a.x, cy: a.y - 4, animal: a });
    // 画面で狙った相手がいて、届く距離・壁越しでなければその相手を撃つ。なければ自動で狙う
    let r = null;
    const want = typeof hint.tg === 'string' ? targets.find((t) => (t.player ? t.player.id : t.animal.id) === hint.tg) : null;
    if (want) {
      const x1 = p.x;
      const y1 = p.y - 8;
      const d = Math.hypot(want.x - x1, want.cy - y1);
      if (d <= gun.rangeTiles * TILE_SIZE + LAG_ALLOW_PX && clearLine(x1, y1, want.x, want.cy, this.terrain)) {
        r = { x1, y1, x2: want.x, y2: want.cy, hit: want };
      }
    }
    if (!r) r = aimShot(p, gun.rangeTiles, targets, this.terrain); // 向いている方向の近くの相手を自動で狙う
    out.all.push({ t: 'shot', by: p.id, x1: round1(r.x1), y1: round1(r.y1), x2: round1(r.x2), y2: round1(r.y2), b: gun.blastPx ? 1 : 0 });
    const victims = gun.blastPx ? inBlast(r.x2, r.y2, gun.blastPx, targets) : r.hit ? [r.hit] : [];
    const base = gun.damage * (hunter ? HUNTER_GUN_DAMAGE : 1);
    for (const v of victims) {
      if (v.animal) this.hitAnimal(p, v.animal, Math.round(base * jobDamageMultiplier(p.job, false)), nowMs, out);
      else this.hitPlayer(p, v.player, Math.round(base * jobDamageMultiplier(p.job, isCriminal(v.player, nowMs))), nowMs, out);
    }
    return out;
  }

  /** 乗り物の速さの倍率。車は燃料がないと動かない（歩く速さ）。発明家の車は燃料が2倍もつ */
  vehicleMul(p, v) {
    if (!v.fuel) return v.mul;
    if (p.fuelSec <= 0) {
      if (countItem(p.inv, v.fuel) < 1) {
        if (!p.noFuelWarned) {
          p.noFuelWarned = true;
          this.privateOut.push([p.id, { t: 'notice', c: 'no_fuel' }]);
        }
        return 1;
      }
      removeItems(p.inv, v.fuel, 1);
      p.fuelSec += v.fuelSec * (p.job === 'inventor' ? 2 : 1);
      p.noFuelWarned = false;
      this.privateOut.push([p.id, this.invMsg(p)]);
    }
    return v.mul;
  }

  /** 本人だけに送るもの（燃料を使った、など）を取り出す */
  takePrivate() {
    const out = this.privateOut;
    this.privateOut = [];
    return out;
  }

  /** 持ち物の送り方（枠と装備欄） */
  invMsg(p) {
    return { t: 'inv', s: packInventory(p.inv), w: p.inv.weapon ? [p.inv.weapon.id, p.inv.weapon.n] : 0 };
  }

  /** 持ち物の入れ替え・装備（a → b。-1 は装備欄）。本人に送るメッセージを返す */
  moveItem(id, a, b) {
    const p = this.players.get(id);
    if (!p) return [];
    const r = moveItem(p.inv, a, b);
    if (!r.ok) return r.reason === 'not_weapon' ? [{ t: 'notice', c: 'not_weapon' }] : [];
    return [this.invMsg(p)];
  }

  /** ホットバーで選んだ枠（乗り物に乗るかどうか） */
  setHeld(id, slot) {
    const p = this.players.get(id);
    if (!p) return;
    p.heldSlot = Number.isInteger(slot) && slot >= 0 && slot < p.inv.slots.length ? slot : -1;
  }

  /** 手に持っている乗り物の定義（なければ null） */
  vehicleOf(p) {
    const s = p.heldSlot >= 0 ? p.inv.slots[p.heldSlot] : null;
    const d = s && ITEMS[s.id];
    return d && d.vehicle ? d.vehicle : null;
  }

  /** クラフト。本人に送るメッセージを返す */
  craft(id, recipeId) {
    const p = this.players.get(id);
    if (!p || !p.job || typeof recipeId !== 'string') return [];
    const r = craft(p.inv, recipeId, { nearBench: nearWorkbench(this.terrain, p.x, p.y), job: p.job });
    if (!r.ok) return [{ t: 'notice', c: r.reason }];
    return [this.invMsg(p), { t: 'gain', i: r.item, n: r.n }];
  }

  /** 持ち物を使う（食べる）。本人に送るメッセージを返す */
  use(id, index) {
    const p = this.players.get(id);
    if (!p || !Number.isInteger(index) || index < 0 || index >= p.inv.slots.length) return [];
    const r = useItem(p.inv, index, p.stats);
    if (!r.ok) return r.reason === 'not_hungry' ? [{ t: 'notice', c: 'not_hungry' }] : [];
    return [this.invMsg(p), { t: 'notice', c: 'ate', i: r.item }];
  }

  /** 時間で起きること（資源の再生・日の変わり目の作物の成長）。全員に送るメッセージを返す */
  update(nowMs) {
    const restored = this.regrowth.update(this.terrain, nowMs, (tx, ty) => !this.someoneOn(tx, ty));
    const msgs = restored.map(([x, y, v]) => ({ t: 'tile', x, y, v }));
    msgs.push(...this.outbox);
    this.outbox = [];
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
      const v = this.vehicleOf(p);
      const mul = v ? this.vehicleMul(p, v) : 1;
      const run = !v && p.input.run && canRun(p.stats); // 乗り物に乗っている間は走れない
      const next = stepMovement(p, { ...p.input, run, mul }, dtSec, this.terrain);
      p.x = next.x;
      p.y = next.y;
      p.facing = next.facing;
      p.moving = next.moving;
      p.vehicle = v ? v.code : 0;
      if (v && v.fuel && next.moving && mul > 1) p.fuelSec -= dtSec;
      tickStamina(p.stats, run && next.moving, dtSec);
    }
    for (const d of deaths) this.leave(d.id); // 死亡：その人生の持ち物はすべて失われる

    // 動物とゾンビ。噛まれて死ぬこともある
    for (const b of this.wildlife.update(dtSec, this.now())) {
      const t = b.player;
      if (!this.players.has(t.id) || b.d <= 0) continue;
      t.stats.hp = Math.max(0, t.stats.hp - b.d);
      this.outbox.push({ t: 'hit', id: t.id, by: b.animal.id, d: b.d });
      if (t.stats.hp <= 0) {
        deaths.push({
          id: t.id, charId: t.charId, cause: b.animal.kind === 'zombie' ? 'zombie' : 'animal', player: t,
          livedSec: Math.round((Date.now() - t.bornAt) / 1000),
        });
        this.leave(t.id);
      }
    }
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
              tagVisibleTo(o, me, nowMs) ? 1 : 0, o.vehicle || 0]);
            if (!me.visible.has(o.id)) enter.push({ id: o.id, look: o.look });
          }
        }
      }
      const leave = [];
      for (const id of me.visible) if (!near.has(id)) leave.push(id);
      me.visible = near;

      const msg = {
        t: 's',
        you: [round1(me.x), round1(me.y), facingToCode(me.facing), me.moving ? 1 : 0, me.vehicle || 0],
        st: packStats(me.stats),
        cr: isCriminal(me, nowMs) ? (me.crimeHidden ? 2 : 1) : 0, // 2 = 警官にしか見えない
        p: rows,
        n: online,
        // 近くの動物 [id, 種類, x, y, 向き(0=左 1=右), 動いているか]
        a: this.wildlife.near(me.x, me.y, VIEW_PX).map((a) => [a.id, ANIMALS[a.kind].code, round1(a.x), round1(a.y),
          a.facing === 'left' ? 0 : 1, a.moving ? 1 : 0]),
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
