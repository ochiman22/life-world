// 他のプレイヤーの表示
// サーバーから1秒に10回届く位置へ、毎フレームなめらかに近づけて描く。

import { codeToFacing } from '../../shared/protocol.js';
import { createCharacterTextures, charTextureKey, FACINGS, FRAMES, CHAR_ORIGIN_Y } from './characterTextures.js';
import { vehicleKey } from '../world/wildlifeArt.js';

const FOLLOW_SPEED = 12;  // 目標位置へ追いつく速さ
const SNAP_DIST = 64;     // これ以上離れていたら瞬間移動させる
const WALK_FPS = 8;
// 動いている人は、届いた位置より少し先（進む向きに）に描く。通信の遅れで画面の相手が実際より後ろに見えるのを減らす
export const LEAD_SEC = 0.12;
const WALK_CYCLE = [1, 0, 2, 0];

export class RemotePlayers {
  constructor(scene) {
    this.scene = scene;
    this.looks = new Map();   // id -> 外見（見えている間だけ）
    this.players = new Map(); // id -> {sprite, tx, ty, facing, moving, walk, key}
  }

  /** サーバーの状態を反映する */
  applySnapshot(msg) {
    if (msg.enter) for (const e of msg.enter) this.looks.set(e.id, e.look);
    if (msg.leave) for (const id of msg.leave) this.remove(id);

    for (const [id, x, y, f, m, z, k, v] of msg.p) {
      let r = this.players.get(id);
      if (!r) {
        const look = this.looks.get(id);
        if (!look) continue; // 外見がまだ届いていない
        r = this.add(id, look, x, y);
      }
      // 速さ（前のスナップショットとの差から）
      const now = performance.now();
      if (r.lastAt && m === 1) {
        const dt = Math.max(0.05, (now - r.lastAt) / 1000);
        r.vx = Math.max(-200, Math.min(200, (x - r.rx) / dt));
        r.vy = Math.max(-200, Math.min(200, (y - r.ry) / dt));
      } else {
        r.vx = 0;
        r.vy = 0;
      }
      r.lastAt = now;
      r.rx = x;
      r.ry = y;
      r.tx = x + r.vx * LEAD_SEC;
      r.ty = y + r.vy * LEAD_SEC;
      r.facing = codeToFacing(f);
      r.moving = m === 1;
      r.criminal = k === 1;
      r.vehicle = v || 0;
      // 眠っている（ログアウト中で世界に残っている）キャラは薄く表示する
      const sleeping = z === 1;
      if (r.sleeping !== sleeping) {
        r.sleeping = sleeping;
        r.sprite.setAlpha(sleeping ? 0.55 : 1);
      }
    }
  }

  add(id, look, x, y) {
    const texId = 'r' + id;
    createCharacterTextures(this.scene, texId, look);
    const key = charTextureKey(texId, 'down', 0);
    const sprite = this.scene.add.sprite(x, y, key).setOrigin(0.5, CHAR_ORIGIN_Y);
    const r = { texId, sprite, tx: x, ty: y, facing: 'down', moving: false, walk: 0, key };
    this.players.set(id, r);
    return r;
  }

  remove(id) {
    const r = this.players.get(id);
    this.looks.delete(id);
    if (!r) return;
    r.sprite.destroy();
    if (r.veh) r.veh.destroy();
    for (const f of FACINGS) for (const fr of FRAMES) this.scene.textures.remove(charTextureKey(r.texId, f, fr));
    this.players.delete(id);
  }

  clear() {
    for (const id of [...this.players.keys()]) this.remove(id);
    this.looks.clear();
  }

  /** 攻撃が当たった：少しの間点滅させる */
  flash(id) {
    const r = this.players.get(id);
    if (r) r.flash = 0.35;
  }

  update(dtSec) {
    const t = Math.min(1, dtSec * FOLLOW_SPEED);
    for (const r of this.players.values()) {
      const s = r.sprite;
      if (r.flash > 0) {
        r.flash -= dtSec;
        s.setAlpha(r.flash > 0 && Math.floor(r.flash * 20) % 2 === 0 ? 0.25 : r.sleeping ? 0.55 : 1);
      }
      const dx = r.tx - s.x;
      const dy = r.ty - s.y;
      if (Math.hypot(dx, dy) > SNAP_DIST) s.setPosition(r.tx, r.ty);
      else s.setPosition(s.x + dx * t, s.y + dy * t);
      s.setDepth(s.y);

      let frame = 0;
      if (r.moving) {
        r.walk += dtSec;
        frame = WALK_CYCLE[Math.floor(r.walk * WALK_FPS) % WALK_CYCLE.length];
      } else {
        r.walk = 0;
      }
      const key = charTextureKey(r.texId, r.facing, r.vehicle ? 0 : frame);
      if (key !== r.key) { s.setTexture(key); r.key = key; }
      r.veh = drawVehicle(this.scene, r.veh, r.vehicle, r.facing, s.x, s.y);
    }
  }

  get count() {
    return this.players.size;
  }
}

/**
 * 乗り物の絵を人の前に重ねる（なければ消す）。更新した sprite（または null）を返す
 * WorldScene の自分の表示でも使う
 */
export function drawVehicle(scene, sprite, code, facing, x, y) {
  if (!code) {
    if (sprite) sprite.destroy();
    return null;
  }
  const key = vehicleKey(code, facing);
  if (!sprite) {
    sprite = scene.add.sprite(x, y, key).setOrigin(0.5, 1);
    sprite.vkey = key;
  }
  if (sprite.vkey !== key) {
    sprite.setTexture(key);
    sprite.vkey = key;
  }
  sprite.setPosition(x, y + 2);
  sprite.setDepth(y + 0.5);
  return sprite;
}
