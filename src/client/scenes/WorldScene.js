// ワールド画面：スポーン、移動、カメラ、チャンク読み込み、他プレイヤーの表示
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
import { createCharacterTextures, charTextureKey } from '../player/characterTextures.js';
import { RemotePlayers } from '../player/RemotePlayers.js';
import { NetClient } from '../net/NetClient.js';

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
};

export class WorldScene extends Phaser.Scene {
  constructor() {
    super('World');
  }

  /** main.js から操作入力・画面表示・接続先を受け取る */
  init(data) {
    this.controls = data.controls;
    this.ui = data.ui;
    this.serverUrl = data.serverUrl;
  }

  create() {
    this.started = false;
    this.status = 'offline';
    this.onlineCount = 0;
    this.serverPos = null;
    this.remotes = new RemotePlayers(this);
    this.hudTimer = 0;

    if (this.serverUrl) {
      this.net = new NetClient(this.serverUrl, {
        onWelcome: (m) => this.startWorld({
          id: m.id, seed: m.seed, x: m.you.x, y: m.you.y, facing: codeToFacing(m.you.f), look: m.you.look,
        }, m.n),
        onSnapshot: (m) => this.onSnapshot(m),
        onStatus: (s) => this.setStatus(s),
      });
      this.net.connect();
    } else {
      const seed = randomSeed();
      const spawn = pickSpawnPoint(Math.random, new Terrain(seed));
      this.startWorld({
        id: 'local', seed, x: spawn.x, y: spawn.y, facing: 'down', look: randomAppearance(),
      }, 1);
    }
    this.scale.on('resize', this.applyZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.applyZoom, this));
  }

  /** ワールドを始める（再接続したときは作り直す） */
  startWorld(info, count) {
    this.remotes.clear();
    this.serverPos = null;
    this.onlineCount = count;
    this.playerId = 'me';
    createCharacterTextures(this, this.playerId, info.look);
    this.state = { x: info.x, y: info.y, facing: info.facing, moving: false };
    this.walkTime = 0;
    this.currentTexture = charTextureKey(this.playerId, info.facing, 0);

    if (!this.player) {
      this.player = this.add.sprite(info.x, info.y, this.currentTexture).setOrigin(0.5, 15 / 16);
      const cam = this.cameras.main;
      cam.setBounds(0, 0, WORLD_PX, WORLD_PX);
      cam.startFollow(this.player, true);
      this.applyZoom();
    } else {
      this.player.setTexture(this.currentTexture).setPosition(info.x, info.y);
    }

    if (!this.chunks || this.chunks.seed !== info.seed) {
      if (this.chunks) this.chunks.destroy();
      this.terrain = new Terrain(info.seed); // サーバーと同じシードから、同じ地形を作る
      this.chunks = new ChunkRenderer(this, this.terrain);
    }
    this.chunks.update(info.x, info.y);
    this.started = true;
    this.updateHud();
  }

  onSnapshot(msg) {
    if (!this.started) return;
    this.onlineCount = msg.n;
    this.serverPos = { x: msg.you[0], y: msg.you[1], moving: msg.you[3] === 1 };
    this.remotes.applySnapshot(msg);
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

  /** 画面サイズに合わせてピクセルが整数倍になるよう拡大率を決める */
  applyZoom() {
    const { width, height } = this.scale.gameSize;
    const zoom = Math.max(2, Math.min(5, Math.round(Math.min(width, height) / 150)));
    this.cameras.main.setZoom(zoom);
  }

  update(_time, delta) {
    if (!this.started) return;
    const dt = delta / 1000;
    const input = this.controls.getVector();
    if (this.net) {
      this.net.sendInput(input.x, input.y);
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

    this.remotes.update(dt);
    this.chunks.update(this.state.x, this.state.y);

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
  }
}
