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
import { createInventory, unpackInventory, moveItem, isEquippable } from '../../shared/inventory.js';
import { itemIconUrl } from '../ui/itemIcons.js';
import { Regrowth, GATHER_COOLDOWN_MS } from '../../shared/gather.js';
import { frontAction, performAction, ACTION_LABELS } from '../../shared/actions.js';
import { Farm, unpackCrop } from '../../shared/farming.js';
import { craft, nearWorkbench } from '../../shared/crafting.js';
import { ATTACK_COOLDOWN_MS, pickMeleeTarget } from '../../shared/combat.js';
import { aimShot } from '../../shared/weapons.js';
import { gameClock, darkness, phaseName } from '../../shared/time.js';
import { addItem } from '../../shared/inventory.js';
import { STARTING_ITEMS } from '../../shared/items.js';
import { JOBS } from '../../shared/jobs.js';
import { ITEMS } from '../../shared/items.js';
import { countItem } from '../../shared/inventory.js';
import { Animals } from '../player/Animals.js';
import { drawVehicle } from '../player/RemotePlayers.js';
import { createStats, tickSurvival, tickStamina, canRun, useItem, packStats } from '../../shared/survival.js';

// お知らせごとの効果音
const NOTICE_SOUND = {
  ate: 'eat', drank: 'drink', boiled: 'sizzle', cooked: 'sizzle', watered: 'water', planted: 'till',
};
const WARN_NOTICES = new Set(['inv_full', 'not_hungry', 'no_seed', 'no_water', 'salt_water', 'not_yours', 'cant_place',
  'need_bench', 'no_materials', 'safe_zone', 'job_full', 'job_only', 'no_ammo', 'no_fuel']);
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
    this.jobUI = data.jobUI || null;
    this.sound = data.sound || null;
    if (this.jobUI) this.jobUI.onPick = (job) => { if (this.net) this.net.pickJob(job); };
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
    this.animals = new Animals(this);
    this.effects = []; // 銃の弾の線・爆発
    this.hudTimer = 0;
    this.lastActAt = 0;
    this.dead = false;
    this.setupZoom();
    this.createCursor();
    // 攻撃ボタン（PCは F キー）
    if (this.ui.attackBtn) {
      this.ui.attackBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.attack();
      });
    }
    this.onAttackKey = (e) => { if (e.code === 'KeyF') this.attack(); };
    window.addEventListener('keydown', this.onAttackKey);
    this.events.once('shutdown', () => window.removeEventListener('keydown', this.onAttackKey));
    if (this.invUI) this.invUI.onUse = (i) => this.useSlot(i);
    // 手に持つ枠が変わったらサーバーに伝える（乗り物に乗る・降りる）
    if (this.invUI) this.invUI.onSelect = (i) => { this.sfx('ui'); if (this.net) this.net.hold(i); this.updateAttackIcon(); };
    // 持ち物の入れ替え・装備（オフラインは手元で同じルール）
    if (this.invUI) this.invUI.onMove = (a, b) => {
      this.sfx('ui');
      if (this.net) { this.net.move(a, b); return; }
      const r = moveItem(this.inv, a, b);
      if (r.ok) this.onEvent({ t: 'inv', s: this.inv.slots.map((x) => (x ? [x.id, x.n] : 0)), w: this.inv.weapon ? [this.inv.weapon.id, this.inv.weapon.n] : 0 });
      else if (r.reason === 'not_weapon') this.onEvent({ t: 'notice', c: 'not_weapon' });
    };
    if (this.lifeUI) this.lifeUI.onRespawn = () => this.respawn();
    if (this.craftUI) {
      this.craftUI.provider = () => (this.inv && this.state
        ? { inv: this.inv, nearBench: nearWorkbench(this.terrain, this.state.x, this.state.y) } : null);
      this.craftUI.onCraft = (id) => this.craftItem(id);
    }
    this.localStructures = new Map(); // オフライン用：置いた建物
    this.predStamina = { stamina: 100, exhausted: false, restSec: 0, water: 100 }; // オンライン用：手元で予測するスタミナ
    if (this.ui.worldMap) {
      this.ui.worldMap.provider = () => (this.terrain && this.state ? { terrain: this.terrain, me: this.state } : null);
    }

    if (this.serverUrl) {
      this.net = new NetClient(this.serverUrl, {
        onWelcome: (m) => { this.myId = m.id; this.setJob(m.job, m.jobs);
          if (this.invUI && this.invUI.selected >= 0) this.net.hold(this.invUI.selected); this.startWorld({
          id: m.id, seed: m.seed, x: m.you.x, y: m.you.y, facing: codeToFacing(m.you.f), look: m.you.look,
          tiles: m.tiles || [], crops: m.crops || [], now: m.now, inv: unpackInventory(m.inv || [], m.w),
        }, m.n); },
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
    this.animals.clear();
    this.serverVehicle = 0;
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

    this.predStamina = { stamina: 100, exhausted: false, restSec: 0, water: 100 };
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
    this.updateAttackIcon();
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
    if (msg.st) {
      this.lastStats = { hp: msg.st[0], food: msg.st[1], water: msg.st[2] };
      // スタミナは手元でも計算しているので、大きくずれたときだけサーバーの値に合わせる
      const server = msg.st[3];
      if (Number.isFinite(server) && Math.abs(server - this.predStamina.stamina) > 10) {
        this.predStamina.stamina = server;
        if (server <= 0) this.predStamina.exhausted = true;
      }
    }
    this.serverPos = { x: msg.you[0], y: msg.you[1], moving: msg.you[3] === 1 };
    // スタミナのゲージは手元の予測で毎フレーム描くので、ここでは体力・空腹・水分だけ
    if (msg.st && this.lifeUI) this.lifeUI.setStats(msg.st.slice(0, 3), (t) => this.invUI && this.invUI.toast(t, null, true));
    this.remotes.applySnapshot(msg);
    this.animals.apply(msg.a);
    this.serverVehicle = msg.you[4] || 0;
    this.amCriminal = msg.cr > 0;
    this.crimeHidden = msg.cr === 2; // キラーの罪：警官にしか見えない
  }

  /** サーバーからのできごと（マスの変化・持ち物・お知らせ） */
  onEvent(msg) {
    if (!this.started) return;
    if (msg.t === 'tile') {
      this.terrain.setTile(msg.x, msg.y, msg.v);
      this.chunks.refreshTile(msg.x, msg.y);
    } else if (msg.t === 'hit') {
      if (msg.id === this.myId) {
        this.hurt(msg.d);
        this.sfx('hurt');
      } else {
        this.sfx('hit', this.nearVolume(msg.id));
        if (this.animals.has(msg.id)) this.animals.flash(msg.id);
        else this.remotes.flash(msg.id);
      }
    } else if (msg.t === 'shot') {
      this.showShot(msg);
      const v = this.volumeAt(msg.x1, msg.y1);
      this.sfx('shot', v);
      if (msg.b) this.sfx('boom', this.volumeAt(msg.x2, msg.y2));
    } else if (msg.t === 'crop') {
      this.farm.setCrop(msg.x, msg.y, unpackCrop(msg.c));
      this.chunks.refreshTile(msg.x, msg.y);
    } else if (msg.t === 'inv') {
      this.inv = unpackInventory(msg.s, msg.w);
      if (this.invUI) this.invUI.setInventory(this.inv);
      this.updateAttackIcon();
      if (this.craftUI) this.craftUI.refresh();
    } else if (msg.t === 'gain') {
      if (this.invUI) this.invUI.gain(msg.i, msg.n);
      this.sfx('pickup');
    } else if (msg.t === 'notice') {
      if (this.invUI) this.invUI.notice(msg.c, msg.i);
      this.sfx(NOTICE_SOUND[msg.c] || (WARN_NOTICES.has(msg.c) ? 'warn' : null));
    } else if (msg.t === 'job') {
      this.setJob(msg.j);
      this.sfx('job');
      if (this.invUI) this.invUI.toast(`${JOBS[msg.j].name}として生きる`);
    } else if (msg.t === 'jobs') {
      if (this.jobUI) this.jobUI.update(msg.b);
    }
  }

  /** 職業（null ならまだ選んでいない → 選択画面） */
  setJob(job, board) {
    this.job = job || null;
    if (this.craftUI) { this.craftUI.job = this.job; this.craftUI.refresh(); }
    if (!this.jobUI) return;
    this.jobUI.setJob(this.job);
    if (this.job) this.jobUI.close();
    else this.jobUI.open(board);
  }

  /** 死亡した：その人生の持ち物はすべて失われる */
  die(cause, livedSec) {
    this.dead = true;
    this.sfx('death');
    this.job = null;
    if (this.jobUI) { this.jobUI.close(); this.jobUI.setJob(null); }
    // ログインしていない間に死亡（消滅など）していたときは、まだワールドを表示していない
    if (this.player) this.player.setVisible(false);
    this.vehicleSprite = drawVehicle(this, this.vehicleSprite, 0);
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
    this.sfx('chop', 0.6);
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

  /** 攻撃ボタン：目の前を攻撃する（当たったかどうかはサーバーが決める） */
  attack() {
    if (!this.started || this.dead || (this.net && !this.job)) return;
    const now = performance.now();
    if (now - (this.lastAttackAt || 0) < ATTACK_COOLDOWN_MS) return;
    this.lastAttackAt = now;
    const held = this.attackWeapon();
    if (!(held && ITEMS[held] && ITEMS[held].gun)) {
      this.showSlash();
      this.sfx('swing');
    }
    if (this.net) {
      // 自分の画面で狙った相手を一緒に送る（走りながらでも、見たとおりに当たるように）
      const target = this.screenTarget(held);
      this.net.attack(this.invUI ? this.invUI.selected : -1, target ? target.id : null, this.state.facing);
    }
  }

  /** 画面に見えている位置で、攻撃が当たる相手を選ぶ（サーバーと同じ決め方） */
  screenTarget(weapon) {
    const cands = [];
    for (const [id, r] of this.remotes.players) cands.push({ id, x: r.sprite.x, cy: r.sprite.y - 6 });
    for (const [id, a] of this.animals.list) {
      const y = a.kind === 'zombie' ? a.sprite.y : a.sprite.y - 2;
      cands.push({ id, x: a.sprite.x, cy: y - 4 });
    }
    const gun = weapon && ITEMS[weapon] ? ITEMS[weapon].gun : null;
    if (gun) {
      const r = aimShot(this.state, gun.rangeTiles, cands, this.terrain);
      return r.hit || null;
    }
    return pickMeleeTarget(this.state.x, this.state.y, this.state.facing, cands);
  }

  /** 攻撃のエフェクト（向いている方向に白い弧） */
  showSlash() {
    // 攻撃が届く範囲（約2マス・左右75度）に合わせた弧。右向きで描いて、向きに合わせて回す
    if (!this.textures.exists('slash2')) {
      const c = document.createElement('canvas');
      c.width = 40;
      c.height = 40;
      const g = c.getContext('2d');
      for (let a = -70; a <= 70; a += 3) {
        const r = (a * Math.PI) / 180;
        const fade = 1 - Math.abs(a) / 90;
        g.fillStyle = `rgba(255,255,255,${(0.95 * fade).toFixed(2)})`;
        g.fillRect(Math.round(20 + Math.cos(r) * 16) - 1, Math.round(20 + Math.sin(r) * 16) - 1, 3, 3);
        g.fillStyle = `rgba(255,236,190,${(0.5 * fade).toFixed(2)})`;
        g.fillRect(Math.round(20 + Math.cos(r) * 12), Math.round(20 + Math.sin(r) * 12), 2, 2);
      }
      this.textures.addCanvas('slash2', c);
    }
    const cx = this.state.x;
    const cy = this.state.y - 6; // 体の中心
    if (!this.slash) this.slash = this.add.image(cx, cy, 'slash2');
    const rot = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[this.state.facing] || 0;
    this.slash.setPosition(cx, cy).setDepth(1e9).setVisible(true).setAlpha(1);
    if (this.slash.setRotation) this.slash.setRotation(rot);
    this.slashTime = 0.15;
  }

  updateSlash(dt) {
    if (!this.slash || !(this.slashTime > 0)) return;
    this.slashTime -= dt;
    if (this.slashTime <= 0) this.slash.setVisible(false);
    else this.slash.setAlpha(this.slashTime / 0.15);
  }

  /** 自分が攻撃された：画面の縁を赤く光らせる */
  hurt(damage) {
    if (this.ui.hurt) {
      this.ui.hurt.classList.remove('on');
      void this.ui.hurt.offsetWidth; // アニメーションをやり直す
      this.ui.hurt.classList.add('on');
    }
    if (this.invUI) this.invUI.toast(`攻撃された！（-${damage}）`, null, true);
    const cam = this.cameras.main;
    if (cam.shake) cam.shake(120, 0.004);
  }

  /**
   * 今乗っている乗り物（手に持っている乗り物）。車は燃料があるときだけ速い
   * サーバーと同じ判定を手元でもして、先に動かす（ずれたらサーバーの位置に合わせる）
   */
  vehicleNow() {
    const id = this.invUI ? this.invUI.held : null;
    const v = id && ITEMS[id] ? ITEMS[id].vehicle : null;
    if (!v) return null;
    if (v.fuel && this.net && this.serverVehicle !== v.code && countItem(this.inv, v.fuel) < 1) return { code: v.code, mul: 1 };
    return v;
  }

  /** 攻撃に使う武器：装備欄の武器。空なら手に持っている武器（なければ素手 = null） */
  attackWeapon() {
    if (this.inv && this.inv.weapon) return this.inv.weapon.id;
    const held = this.invUI ? this.invUI.held : null;
    return held && isEquippable(held) ? held : null;
  }

  /** 攻撃ボタンに、使う武器の絵を出す */
  updateAttackIcon() {
    const btn = this.ui.attackBtn;
    if (!btn) return;
    const id = this.attackWeapon();
    if (btn.dataset.weapon === (id || '')) return;
    btn.dataset.weapon = id || '';
    btn.textContent = '';
    if (id) {
      const img = document.createElement('img');
      img.src = itemIconUrl(id);
      img.alt = '';
      btn.append(img);
    }
    const label = document.createElement('span');
    label.textContent = '攻撃';
    btn.append(label);
    btn.setAttribute('aria-label', id ? `攻撃（${ITEMS[id].name}）` : '攻撃（素手）');
  }

  /** 効果音（音の設定がオフなら鳴らない） */
  sfx(name, volume = 1) {
    if (name && this.sound) this.sound.play(name, volume);
  }

  /** その場所の音の大きさ（遠いほど小さい。約20マスで聞こえなくなる） */
  volumeAt(x, y) {
    if (!this.state) return 1;
    const d = Math.hypot(x - this.state.x, y - this.state.y) / TILE_SIZE;
    return Math.max(0, 1 - d / 20);
  }

  /** 人や動物のいる場所の音の大きさ */
  nearVolume(id) {
    const a = this.animals.list.get(id) || this.remotes.players.get(id);
    return a ? this.volumeAt(a.sprite.x, a.sprite.y) : 0.5;
  }

  /** 銃の弾の線と爆発 */
  showShot(m) {
    // 弾の線（狙いの補助で斜めにも飛ぶので、回転させて描く）
    const len = Math.max(2, Math.hypot(m.x2 - m.x1, m.y2 - m.y1));
    const line = this.add.sprite(m.x1, m.y1, 'fx-tracer').setOrigin(0, 0.5);
    if (line.setScale) line.setScale(len / 2, 0.6);
    if (line.setRotation) line.setRotation(Math.atan2(m.y2 - m.y1, m.x2 - m.x1));
    line.setDepth(1e6);
    this.effects.push({ sprite: line, life: 0.12, max: 0.12 });
    if (m.b) {
      const boom = this.add.sprite(m.x2, m.y2, 'fx-boom').setOrigin(0.5, 0.5);
      if (boom.setScale) boom.setScale(1.9);
      boom.setDepth(1e6);
      this.effects.push({ sprite: boom, life: 0.45, max: 0.45 });
      const cam = this.cameras.main;
      if (cam.shake && Math.hypot(m.x2 - this.state.x, m.y2 - this.state.y) < 160) cam.shake(150, 0.006);
    }
  }

  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      if (e.life <= 0) {
        e.sprite.destroy();
        this.effects.splice(i, 1);
      } else {
        e.sprite.setAlpha(e.life / e.max);
      }
    }
  }

  /** 頭の上の「犯罪者」表示（自分と、近くの人） */
  updateTags() {
    const box = this.ui.tags;
    if (!box) return;
    const want = [];
    if (this.amCriminal && !this.dead && this.state) want.push(['me', this.state.x, this.state.y]);
    for (const [id, r] of this.remotes.players) if (r.criminal) want.push([id, r.sprite.x, r.sprite.y]);
    this.tagEls = this.tagEls || new Map();
    const keep = new Set();
    for (const [id, x, y] of want) {
      keep.add(id);
      let el = this.tagEls.get(id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'tag-criminal';
        el.textContent = '犯罪者';
        el.dataset.base = '1';
        box.append(el);
        this.tagEls.set(id, el);
      }
      // 自分のキラーの罪：自分には見えるが、警官にしか見えないことを示す
      const hiddenMine = id === 'me' && this.crimeHidden;
      el.classList.toggle('hidden-crime', hiddenMine);
      el.textContent = hiddenMine ? '犯罪者（警官にだけ見える）' : '犯罪者';
      const p = this.worldToScreen(x, y - 25);
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
    }
    for (const [id, el] of this.tagEls) {
      if (!keep.has(id)) {
        el.remove();
        this.tagEls.delete(id);
      }
    }
  }

  /** ワールドの位置(px) → 画面上の位置（CSSのピクセル） */
  worldToScreen(x, y) {
    const cam = this.cameras.main;
    const z = cam.zoom || this.zoomLevel || 1;
    const wv = cam.worldView;
    if (wv && wv.width > 0) return { x: ((x - wv.x) * z) / this.dpr, y: ((y - wv.y) * z) / this.dpr };
    return {
      x: ((x - this.state.x) * z) / this.dpr + window.innerWidth / 2,
      y: ((y - this.state.y) * z) / this.dpr + window.innerHeight / 2,
    };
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
    // 枠はいつも目の前の1マスに出す（何もできないマスでは薄く）
    this.cursor.setVisible(true);
    this.cursor.setPosition(front.tx * TILE_SIZE, front.ty * TILE_SIZE);
    this.cursorIdle = !front.kind;
    // ボタンの文字：目の前でできること（採集・耕す・種まき・水やり・収穫・飲む・くむ）
    const label = ACTION_LABELS[front.kind] || '採集';
    if (this.ui.act && this.ui.act.textContent !== label) this.ui.act.textContent = label;
    this.cursorFlash = Math.max(0, this.cursorFlash - dt);
    this.cursor.setAlpha(this.cursorFlash > 0 ? 0.4 : this.cursorIdle ? 0.35 : 1);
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
    if (s !== 'online') { this.remotes.clear(); this.animals.clear(); }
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
      this.animals.update(dt);
      this.updateEffects(dt);
      this.updateTags();
      return;
    }
    this.updateSlash(dt);
    this.animals.update(dt);
    this.updateEffects(dt);
    // オフライン：生存の数値を手元で計算する
    if (!this.net && this.localStats) {
      const cause = tickSurvival(this.localStats, dt);
      this.lifeUI.setStats(packStats(this.localStats), (t) => this.invUI.toast(t, null, true));
      if (cause) {
        this.die(cause, Math.round((Date.now() - this.bornAt) / 1000));
        return;
      }
    }
    // 職業を選ぶまでは動けない（サーバーも動かさない）
    const input = this.net && !this.job ? { x: 0, y: 0 } : this.controls.getVector();
    const wantRun = this.controls.runHeld;
    if (this.net) {
      this.net.sendInput(input.x, input.y, performance.now(), this.state, wantRun);
      this.reconcile();
    }
    // 走る：スタミナがあるときだけ。オンラインでもサーバーと同じ計算で先に動かす（サーバーの値で補正）
    const stam = this.net ? this.predStamina : this.localStats;
    const veh = this.vehicleNow();
    const run = !veh && wantRun && canRun(stam); // 乗り物に乗っている間は走れない
    this.state = stepMovement(this.state, { ...input, run, mul: veh ? veh.mul : 1 }, dt, this.terrain);
    this.vehicleSprite = drawVehicle(this, this.vehicleSprite, veh ? veh.code : 0, this.state.facing, this.state.x, this.state.y);
    tickStamina(stam, run && this.state.moving, dt);
    if (this.net && this.lifeUI) this.lifeUI.setStamina(stam.stamina);
    if (this.ui.run) this.ui.run.classList.toggle('tired', !!stam.exhausted);
    this.player.setPosition(this.state.x, this.state.y);
    this.player.setDepth(this.state.y); // 手前のものほど上に描く

    // 歩きアニメーション
    let frame = 0;
    if (this.state.moving && !veh) {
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
    this.updateTags();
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
    if (this.sound) this.sound.setNight(darkness(clock.frac) >= 0.5);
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
