// ワールド画面：スポーン、移動、カメラ、チャンク読み込み、他プレイヤーの表示、採集・農業、昼と夜
//
// オンライン時：スポーン地点・外見・ワールドのシードはサーバーが決める。
//   自分の移動は手元ですぐ反映し（予測）、サーバーの位置とずれたら補正する。
// オフライン時：これまでどおり、手元でランダムに決めて1人で遊ぶ。

import { TILE_SIZE, WORLD_PX } from '../../shared/constants.js';
import { stepMovement } from '../../shared/movement.js';
import { pickSpawnPoint } from '../../shared/spawn.js';
import { randomAppearance } from '../../shared/appearance.js';
import { randomSeed } from '../../shared/random.js';
import { codeToFacing } from '../../shared/protocol.js';
import { Terrain } from '../../shared/terrain.js';
import { ChunkRenderer } from '../world/ChunkRenderer.js';
import { createCharacterTextures, charTextureKey, CHAR_ORIGIN_Y } from '../player/characterTextures.js';
import { RemotePlayers } from '../player/RemotePlayers.js';
import { NetClient } from '../net/NetClient.js';
import { createInventory, unpackInventory } from '../../shared/inventory.js';
import { Regrowth, GATHER_COOLDOWN_MS } from '../../shared/gather.js';
import { frontAction, performAction, ACTION_LABELS } from '../../shared/actions.js';
import { Farm, unpackCrop } from '../../shared/farming.js';
import { craft, nearWorkbench } from '../../shared/crafting.js';
import { gameClock, darkness, phaseName } from '../../shared/time.js';
import { addItem } from '../../shared/inventory.js';
import { STARTING_ITEMS } from '../../shared/items.js';
import { createStats, tickSurvival, useItem, packStats } from '../../shared/survival.js';
import { isInSafeZone, nearestOutpost, directionName } from '../../shared/outposts.js';

const WALK_FPS = 8;
const WALK_CYCLE = [1, 0, 2, 0];
const HARD_CORRECT_PX = 48; // サーバーとこれ以上ずれたら、すぐ合わせる
const SOFT_CORRECT = 0.25;  // 止まっているときに、ずれを埋める割合

const STATUS_TEXT = {
  offline: 'オフライン',
  connecting: 'サーバーに接続中…',
  reconnecting: '再接続中…',
  online: 'オンライン',
  full: 'サーバーが満員です。しばらく待って再接続します',
  bad_version: '新しいバージョンがあります。ページを再読み込みしてください',
  kicked: '別の画面でログインしたため切断しました',
};

export class WorldScene extends Phaser.Scene {
  constructor() {
    super('World');
  }

  /** main.js から操作入力・画面表示・接続先を受け取る */
  init(data) {
    this.controls = data.controls;
    this.ui = data.ui;
    this.invUI = data.invUI;
    this.craftUI = data.craftUI;
    this.lifeUI = data.lifeUI;
    this.serverUrl = data.serverUrl;
    this.dpr = data.dpr || 1;
  }

  /**
   * 見え方の大きさ（固定）：絵の1ドットを画面の何ピクセルで描くか（整数にしてドットを崩さない）
   * スマホは1マスが約21ポイント（iPhoneで横に約18マス）。大きい画面は1マス約32ピクセル
   */
  setupZoom() {
    const cssMin = Math.min(window.innerWidth, window.innerHeight);
    const target = cssMin < 600 ? 21.3 : 32;
    this.zoomLevel = Math.max(1, Math.round((this.dpr * target) / TILE_SIZE));
  }

  create() {
    this.started = false;
    this.status = 'offline';
    this.onlineCount = 0;
    this.serverPos = null;
    this.remotes = new RemotePlayers(this);
    this.hudTimer = 0;
    this.lastActAt = 0;
    this.dead = false;
    this.setupZoom();
    this.createCursor();
    if (this.invUI) this.invUI.onUse = (i) => this.useSlot(i);
    if (this.lifeUI) this.lifeUI.onRespawn = () => this.respawn();
    if (this.craftUI) {
      this.craftUI.provider = () => (this.inv && this.state
        ? { inv: this.inv, nearBench: nearWorkbench(this.terrain, this.state.x, this.state.y) } : null);
      this.craftUI.onCraft = (id) => this.craftItem(id);
    }
    this.localStructures = new Map(); // オフライン用：置いた建物
    if (this.ui.worldMap) {
      this.ui.worldMap.provider = () => (this.terrain && this.state ? { terrain: this.terrain, me: this.state } : null);
    }

    if (this.serverUrl) {
      this.net = new NetClient(this.serverUrl, {
        onWelcome: (m) => this.startWorld({
          id: m.id, seed: m.seed, x: m.you.x, y: m.you.y, facing: codeToFacing(m.you.f), look: m.you.look,
          tiles: m.tiles || [], crops: m.crops || [], now: m.now, inv: unpackInventory(m.inv || []),
        }, m.n),
        onSnapshot: (m) => this.onSnapshot(m),
        onEvent: (m) => this.onEvent(m),
        onDead: (m) => this.die(m.cause, m.lived),
        onStatus: (s) => this.setStatus(s),
      });
      this.net.connect();
    } else {
      // オフライン用：採集の残り回数と、資源の再生
      this.localRemaining = new Map();
      this.localRegrowth = new Regrowth();
      this.startLocalLife(randomSeed(), []);
    }
    this.scale.on('resize', this.applyZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.applyZoom, this));
  }

  /** オフライン：新しい人生を始める（地形はそのまま） */
  startLocalLife(seed, tiles) {
    const spawn = pickSpawnPoint(Math.random, new Terrain(seed));
    const inv = createInventory();
    for (const [id, n] of STARTING_ITEMS) addItem(inv, id, n);
    this.localStats = createStats();
    this.bornAt = Date.now();
    this.startWorld({
      id: 'local', seed, x: spawn.x, y: spawn.y, facing: 'down', look: randomAppearance(), tiles, inv,
      crops: this.farm ? this.farm.serialize().crops : [], keepFarm: true,
    }, 1);
  }

  /** ワールドを始める（再接続・新しい人生のときは作り直す） */
  startWorld(info, count) {
    this.dead = false;
    if (this.lifeUI) {
      this.lifeUI.hideDeath();
      this.lifeUI.setStats(this.localStats ? packStats(this.localStats) : [100, 100, 100]);
    }
    this.remotes.clear();
    this.serverPos = null;
    this.onlineCount = count;
    this.playerId = 'me';
    createCharacterTextures(this, this.playerId, info.look);
    this.state = { x: info.x, y: info.y, facing: info.facing, moving: false };
    this.walkTime = 0;
    this.currentTexture = charTextureKey(this.playerId, info.facing, 0);

    if (!this.player) {
      this.player = this.add.sprite(info.x, info.y, this.currentTexture).setOrigin(0.5, CHAR_ORIGIN_Y);
      const cam = this.cameras.main;
      cam.setBounds(0, 0, WORLD_PX, WORLD_PX);
      cam.startFollow(this.player, true);
      this.applyZoom();
    } else {
      this.player.setTexture(this.currentTexture).setPosition(info.x, info.y).setVisible(true);
    }

    // 時計：サーバーの時刻に合わせる（ゲーム内時間は現実の時刻から計算する）
    if (Number.isFinite(info.now)) this.timeOffset = info.now - Date.now();

    // サーバーと同じシードから同じ地形を作り、採集などで変わったマスと作物を反映する
    if (this.chunks) this.chunks.destroy();
    this.terrain = new Terrain(info.seed);
    for (const [tx, ty, v] of info.tiles) this.terrain.setTile(tx, ty, v);
    if (!(info.keepFarm && this.farm)) {
      this.farm = new Farm();
      this.farm.load({ crops: info.crops || [] });
    }
    this.chunks = new ChunkRenderer(this, this.terrain, (tx, ty) => this.farm.cropAt(tx, ty));
    this.chunks.update(info.x, info.y, this.viewHalfSize());
    this.inv = info.inv;
    if (this.invUI) this.invUI.setInventory(this.inv);
    this.started = true;
    this.updateHud();
  }

  /** 今の時刻（サーバーに合わせたもの） */
  gameNow() {
    return Date.now() + (this.timeOffset || 0);
  }

  onSnapshot(msg) {
    if (!this.started) return;
    this.onlineCount = msg.n;
    if (msg.st) this.lastStats = { hp: msg.st[0], food: msg.st[1], water: msg.st[2] };
    this.serverPos = { x: msg.you[0], y: msg.you[1], moving: msg.you[3] === 1 };
    if (msg.st && this.lifeUI) this.lifeUI.setStats(msg.st, (t) => this.invUI && this.invUI.toast(t, null, true));
    this.remotes.applySnapshot(msg);
  }

  /** サーバーからのできごと（マスの変化・持ち物・お知らせ） */
  onEvent(msg) {
    if (!this.started) return;
    if (msg.t === 'tile') {
      this.terrain.setTile(msg.x, msg.y, msg.v);
      this.chunks.refreshTile(msg.x, msg.y);
    } else if (msg.t === 'crop') {
      this.farm.setCrop(msg.x, msg.y, unpackCrop(msg.c));
      this.chunks.refreshTile(msg.x, msg.y);
    } else if (msg.t === 'inv') {
      this.inv = unpackInventory(msg.s);
      if (this.invUI) this.invUI.setInventory(this.inv);
      if (this.craftUI) this.craftUI.refresh();
    } else if (msg.t === 'gain') {
      if (this.invUI) this.invUI.gain(msg.i, msg.n);
    } else if (msg.t === 'notice') {
      if (this.invUI) this.invUI.notice(msg.c, msg.i);
    }
  }

  /** 死亡した：その人生の持ち物はすべて失われる */
  die(cause, livedSec) {
    this.dead = true;
    // ログインしていない間に死亡（消滅など）していたときは、まだワールドを表示していない
    if (this.player) this.player.setVisible(false);
    this.cursor.setVisible(false);
    this.inv = createInventory();
    if (this.invUI) {
      this.invUI.setInventory(this.inv);
      this.invUI.setOpen(false);
    }
    if (this.lifeUI) {
      this.lifeUI.setStats([0, 0, 0]);
      this.lifeUI.showDeath(cause, livedSec);
    }
  }

  /** 「新しい人生を始める」 */
  respawn() {
    if (!this.dead) return;
    if (this.net) this.net.respawn();
    else this.startLocalLife(this.terrain.seed, this.terrain.listOverrides());
  }

  /** 持ち物を使う（食べる） */
  useSlot(index) {
    if (this.dead) return;
    if (this.net) {
      this.net.use(index);
      return;
    }
    const r = useItem(this.inv, index, this.localStats);
    if (!r.ok) {
      if (r.reason === 'not_hungry') this.onEvent({ t: 'notice', c: 'not_hungry' });
      return;
    }
    this.onEvent({ t: 'inv', s: this.inv.slots.map((x) => (x ? [x.id, x.n] : 0)) });
    this.onEvent({ t: 'notice', c: 'ate', i: r.item });
    this.lifeUI.setStats(packStats(this.localStats));
  }

  /** 採集ボタンの行動（オンラインはサーバーに頼む。オフラインは手元で同じルールを使う） */
  gather(now) {
    if (now - this.lastActAt < GATHER_COOLDOWN_MS) return;
    this.lastActAt = now;
    this.flashCursor();
    const slot = this.invUI ? this.invUI.selected : -1;
    if (this.net) {
      this.net.act(slot);
      return;
    }
    const r = performAction({
      terrain: this.terrain, farm: this.farm, structures: this.localStructures, remaining: this.localRemaining,
      inv: this.inv, stats: this.localStats, x: this.state.x, y: this.state.y, facing: this.state.facing,
      held: this.heldItem(), me: 'local', isOccupied: () => false,
      day: gameClock(this.gameNow()).day,
    });
    for (const [tx, ty] of r.cancelRegrow) this.localRegrowth.cancel(tx, ty);
    if (r.invChanged) this.onEvent({ t: 'inv', s: this.inv.slots.map((x) => (x ? [x.id, x.n] : 0)) });
    for (const g of r.gains) this.onEvent({ t: 'gain', i: g.i, n: g.n });
    for (const n of r.notices) this.onEvent({ t: 'notice', ...n });
    for (const [tx, ty] of r.tiles) this.chunks.refreshTile(tx, ty);
    for (const [tx, ty] of r.crops) this.chunks.refreshTile(tx, ty);
    if (r.regrow) this.localRegrowth.schedule(r.regrow.tx, r.regrow.ty, r.regrow.type, Date.now() + r.regrow.afterSec * 1000);
    if (this.lifeUI) this.lifeUI.setStats(packStats(this.localStats));
  }

  /** 手に持っているもの（ホットバーで選んだ枠のアイテム。素手は null） */
  heldItem() {
    return this.invUI ? this.invUI.held : null;
  }

  /** クラフト（オンラインはサーバーに頼む。オフラインは手元で同じルール） */
  craftItem(recipeId) {
    if (this.dead) return;
    if (this.net) {
      this.net.craft(recipeId);
      return;
    }
    const r = craft(this.inv, recipeId, { nearBench: nearWorkbench(this.terrain, this.state.x, this.state.y) });
    if (!r.ok) {
      this.onEvent({ t: 'notice', c: r.reason });
      return;
    }
    this.onEvent({ t: 'inv', s: this.inv.slots.map((x) => (x ? [x.id, x.n] : 0)) });
    this.onEvent({ t: 'gain', i: r.item, n: r.n });
  }

  /** 目の前の採集できるマスに枠を出す */
  createCursor() {
    const key = 'gather-cursor';
    if (!this.textures.exists(key)) {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      const g = c.getContext('2d');
      g.fillStyle = '#fff4c2';
      for (const [x, y] of [[0, 0], [12, 0], [0, 15], [12, 15]]) g.fillRect(x, y, 4, 1);
      for (const [x, y] of [[0, 0], [15, 0], [0, 12], [15, 12]]) g.fillRect(x, y, 1, 4);
      this.textures.addCanvas(key, c);
    }
    this.cursor = this.add.image(0, 0, key).setOrigin(0, 0).setDepth(1e9);
    this.cursor.setVisible(false);
    this.cursorFlash = 0;
  }

  updateCursor(dt) {
    const front = frontAction({
      terrain: this.terrain, farm: this.farm, stats: this.net ? this.lastStats : this.localStats,
      x: this.state.x, y: this.state.y, facing: this.state.facing, held: this.heldItem(),
    });
    // 目の前で何かできるときだけ枠を出す
    const show = !!front.kind;
    this.cursor.setVisible(show);
    if (show) this.cursor.setPosition(front.tx * TILE_SIZE, front.ty * TILE_SIZE);
    // ボタンの文字：目の前でできること（採集・耕す・種まき・水やり・収穫・飲む・くむ）
    const label = ACTION_LABELS[front.kind] || '採集';
    if (this.ui.act && this.ui.act.textContent !== label) this.ui.act.textContent = label;
    this.cursorFlash = Math.max(0, this.cursorFlash - dt);
    this.cursor.setAlpha(this.cursorFlash > 0 ? 0.4 : 1);
  }

  flashCursor() {
    this.cursorFlash = 0.12;
  }

  /** サーバーの位置との差を補正する */
  reconcile() {
    const sp = this.serverPos;
    if (!sp) return;
    this.serverPos = null;
    const dx = sp.x - this.state.x;
    const dy = sp.y - this.state.y;
    const dist = Math.hypot(dx, dy);
    if (dist > HARD_CORRECT_PX) {
      this.state.x = sp.x;
      this.state.y = sp.y;
    } else if (!this.state.moving && !sp.moving) {
      // 歩いている間は通信の遅れの分だけ必ずずれるので、止まってから合わせる
      this.state.x += dx * SOFT_CORRECT;
      this.state.y += dy * SOFT_CORRECT;
    }
  }

  setStatus(s) {
    this.status = s;
    if (s !== 'online') this.remotes.clear();
    this.updateHud();
  }

  /** 拡大率を反映する（画面の実ピクセル単位の整数倍。＋／－ボタンで変えられる） */
  applyZoom() {
    this.cameras.main.setZoom(this.zoomLevel || 2);
    if (this.chunks) this.chunks.lastCenter = null; // 見える範囲が変わったので読み込み直す
  }

  /** 今見えている範囲の半分の大きさ（ワールドのpx） */
  viewHalfSize() {
    const { width, height } = this.scale.gameSize;
    const z = this.zoomLevel || 2;
    return { w: width / z / 2, h: height / z / 2 };
  }

  update(_time, delta) {
    if (!this.started) return;
    const dt = delta / 1000;
    if (this.dead) {
      this.remotes.update(dt);
      return;
    }
    // オフライン：生存の数値を手元で計算する
    if (!this.net && this.localStats) {
      const cause = tickSurvival(this.localStats, dt);
      this.lifeUI.setStats(packStats(this.localStats), (t) => this.invUI.toast(t, null, true));
      if (cause) {
        this.die(cause, Math.round((Date.now() - this.bornAt) / 1000));
        return;
      }
    }
    const input = this.controls.getVector();
    if (this.net) {
      this.net.sendInput(input.x, input.y, performance.now(), this.state);
      this.reconcile();
    }
    this.state = stepMovement(this.state, input, dt, this.terrain);
    this.player.setPosition(this.state.x, this.state.y);
    this.player.setDepth(this.state.y); // 手前のものほど上に描く

    // 歩きアニメーション
    let frame = 0;
    if (this.state.moving) {
      this.walkTime += dt;
      frame = WALK_CYCLE[Math.floor(this.walkTime * WALK_FPS) % WALK_CYCLE.length];
    } else {
      this.walkTime = 0;
    }
    const key = charTextureKey(this.playerId, this.state.facing, frame);
    if (key !== this.currentTexture) {
      this.player.setTexture(key);
      this.currentTexture = key;
    }

    // 押し続けている間は、押し始めたときと同じ種類の行動だけをくり返す
    // （木を切り倒したあと、そのまま足元を耕してしまう、などを防ぐ）
    if (this.controls.actionHeld) {
      const kind = frontAction({
        terrain: this.terrain, farm: this.farm, stats: this.net ? this.lastStats : this.localStats,
        x: this.state.x, y: this.state.y, facing: this.state.facing, held: this.heldItem(),
      }).kind;
      if (this.heldKind === undefined) this.heldKind = kind;
      if (kind && kind === this.heldKind) this.gather(performance.now());
    } else {
      this.heldKind = undefined;
    }
    if (!this.net && this.farm) {
      const changed = this.farm.newDay(this.terrain, gameClock(this.gameNow()).day);
      for (const [tx, ty] of changed.crops) this.chunks.refreshTile(tx, ty);
      for (const [tx, ty] of changed.tiles) this.chunks.refreshTile(tx, ty);
    }
    if (this.localRegrowth) {
      const onTile = (tx, ty) => Math.floor(this.state.x / TILE_SIZE) === tx && Math.floor(this.state.y / TILE_SIZE) === ty;
      for (const [tx, ty] of this.localRegrowth.update(this.terrain, Date.now(), (tx, ty) => !onTile(tx, ty))) {
        this.chunks.refreshTile(tx, ty);
      }
    }
    this.updateCursor(dt);

    this.remotes.update(dt);
    this.chunks.update(this.state.x, this.state.y, this.viewHalfSize());

    this.hudTimer += delta;
    if (this.hudTimer > 200) {
      this.hudTimer = 0;
      this.updateHud();
    }
  }

  updateHud() {
    if (!this.ui) return;
    if (this.state) {
      const tx = Math.floor(this.state.x / TILE_SIZE);
      const ty = Math.floor(this.state.y / TILE_SIZE);
      this.ui.coords.textContent = `X ${tx}  Y ${ty}`;
    }
    const label = STATUS_TEXT[this.status] || '';
    this.ui.status.textContent = this.status === 'online' ? `${label} ${this.onlineCount}人` : label;
    this.ui.status.dataset.state = this.status;
    this.updatePlace();
    this.updateTime();
    // 作業台に近づいた・離れたら、開いているクラフト画面を描き直す
    if (this.craftUI && this.terrain && this.state) {
      const near = nearWorkbench(this.terrain, this.state.x, this.state.y);
      if (near !== this.lastNearBench) {
        this.lastNearBench = near;
        this.craftUI.refresh();
      }
    }
    if (this.ui.minimap && this.state && this.terrain && !this.dead) {
      const others = [...this.remotes.players.values()].map((r) => ({ x: r.sprite.x, y: r.sprite.y, sleeping: r.sleeping }));
      this.ui.minimap.draw(this.terrain, this.state, others);
    }
  }

  /** 時刻の表示と、夜の暗さ */
  updateTime() {
    const clock = gameClock(this.gameNow());
    if (this.ui.clock) {
      const hh = String(clock.hour).padStart(2, '0');
      const mm = String(clock.minute - (clock.minute % 10)).padStart(2, '0');
      this.ui.clock.textContent = `${phaseName(clock.hour)} ${hh}:${mm}`;
    }
    if (this.ui.night) this.ui.night.style.opacity = (darkness(clock.frac) * 0.62).toFixed(3);
  }

  /** 安全地帯にいるか、いなければ一番近い拠点の方角と距離 */
  updatePlace() {
    const el = this.ui.place;
    if (!el || !this.state || !this.terrain || this.dead) {
      if (el) el.hidden = true;
      return;
    }
    el.hidden = false;
    const outposts = this.terrain.outposts;
    if (isInSafeZone(outposts, this.state.x, this.state.y)) {
      el.textContent = '安全地帯：ここでログアウトすると世界から消えて安全';
      el.dataset.safe = '1';
      return;
    }
    const near = nearestOutpost(outposts, this.state.x, this.state.y);
    el.dataset.safe = '0';
    el.textContent = near ? `最寄りの拠点：${directionName(near.dx, near.dy)} ${Math.round(near.dist)}マス` : '';
  }
}
