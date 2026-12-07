// ワールド画面：スポーン、移動、カメラ、チャンク読み込み

import { TILE_SIZE, WORLD_PX } from '../../shared/constants.js';
import { stepMovement } from '../../shared/movement.js';
import { pickSpawnPoint } from '../../shared/spawn.js';
import { randomAppearance } from '../../shared/appearance.js';
import { randomSeed } from '../../shared/random.js';
import { ChunkRenderer } from '../world/ChunkRenderer.js';
import { createCharacterTextures, charTextureKey } from '../player/characterTextures.js';

const WALK_FPS = 8;
const WALK_CYCLE = [1, 0, 2, 0];

export class WorldScene extends Phaser.Scene {
  constructor() {
    super('World');
  }

  /** main.js から操作入力とHUDを受け取る */
  init(data) {
    this.controls = data.controls;
    this.hud = data.hud;
  }

  create() {
    // オンライン化した後は、ワールドのシードとスポーン地点はサーバーから受け取る
    this.worldSeed = randomSeed();
    this.playerId = 'local';
    this.look = randomAppearance();
    createCharacterTextures(this, this.playerId, this.look);

    const spawn = pickSpawnPoint();
    this.state = { x: spawn.x, y: spawn.y, facing: 'down', moving: false };
    this.walkTime = 0;
    this.currentTexture = charTextureKey(this.playerId, 'down', 0);

    this.player = this.add.sprite(spawn.x, spawn.y, this.currentTexture)
      .setOrigin(0.5, 15 / 16); // 足元を位置の基準にする

    this.chunks = new ChunkRenderer(this, this.worldSeed);
    this.chunks.update(spawn.x, spawn.y);

    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD_PX, WORLD_PX);
    cam.startFollow(this.player, true);
    this.applyZoom();
    this.scale.on('resize', this.applyZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.applyZoom, this));

    this.hudTimer = 0;
    this.updateHud();
  }

  /** 画面サイズに合わせてピクセルが整数倍になるよう拡大率を決める */
  applyZoom() {
    const { width, height } = this.scale.gameSize;
    const zoom = Math.max(2, Math.min(5, Math.round(Math.min(width, height) / 150)));
    this.cameras.main.setZoom(zoom);
  }

  update(_time, delta) {
    this.state = stepMovement(this.state, this.controls.getVector(), delta / 1000);
    this.player.setPosition(this.state.x, this.state.y);
    this.player.setDepth(this.state.y); // 手前のものほど上に描く

    // 歩きアニメーション
    let frame = 0;
    if (this.state.moving) {
      this.walkTime += delta / 1000;
      frame = WALK_CYCLE[Math.floor(this.walkTime * WALK_FPS) % WALK_CYCLE.length];
    } else {
      this.walkTime = 0;
    }
    const key = charTextureKey(this.playerId, this.state.facing, frame);
    if (key !== this.currentTexture) {
      this.player.setTexture(key);
      this.currentTexture = key;
    }

    this.chunks.update(this.state.x, this.state.y);

    this.hudTimer += delta;
    if (this.hudTimer > 200) {
      this.hudTimer = 0;
      this.updateHud();
    }
  }

  updateHud() {
    if (!this.hud) return;
    const tx = Math.floor(this.state.x / TILE_SIZE);
    const ty = Math.floor(this.state.y / TILE_SIZE);
    this.hud.textContent = `X ${tx}  Y ${ty}`;
  }
}
