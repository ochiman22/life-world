// 動物とゾンビの表示。サーバーから届く位置へなめらかに近づけて描く
import { ANIMAL_BY_CODE } from '../../shared/animals.js';
import { registerWildlifeTextures, animalKey } from '../world/wildlifeArt.js';
import { charTextureKey, CHAR_ORIGIN_Y } from './characterTextures.js';
import { LEAD_SEC } from './RemotePlayers.js';

const FOLLOW_SPEED = 10;
const SNAP_DIST = 64;

export class Animals {
  constructor(scene) {
    this.scene = scene;
    this.list = new Map(); // id -> {kind, sprite, tx, ty, left, moving, walk, flash}
    registerWildlifeTextures(scene);
  }

  /** スナップショットの a（近くの動物）を反映。届かなかった動物は消す */
  apply(rows) {
    const seen = new Set();
    for (const [id, code, x, y, f, m] of rows || []) {
      seen.add(id);
      let a = this.list.get(id);
      if (!a) {
        const kind = ANIMAL_BY_CODE[code];
        if (!kind) continue;
        const sprite = kind === 'zombie'
          ? this.scene.add.sprite(x, y, charTextureKey('zombie', 'down', 0)).setOrigin(0.5, CHAR_ORIGIN_Y)
          : this.scene.add.sprite(x, y + 2, animalKey(kind, 0, false)).setOrigin(0.5, 1);
        a = { kind, sprite, tx: x, ty: y, left: false, moving: false, walk: 0, flash: 0, key: '' };
        this.list.set(id, a);
      }
      const now = performance.now();
      if (a.lastAt && m === 1) {
        const dt = Math.max(0.05, (now - a.lastAt) / 1000);
        a.vx = Math.max(-200, Math.min(200, (x - a.rx) / dt));
        a.vy = Math.max(-200, Math.min(200, (y - a.ry) / dt));
      } else {
        a.vx = 0;
        a.vy = 0;
      }
      a.lastAt = now;
      a.rx = x;
      a.ry = y;
      a.tx = x + a.vx * LEAD_SEC; // 動いている動物は少し先に描く（遅れを減らす）
      a.ty = y + a.vy * LEAD_SEC;
      a.left = f === 0;
      a.moving = m === 1;
    }
    for (const id of [...this.list.keys()]) if (!seen.has(id)) this.remove(id);
  }

  remove(id) {
    const a = this.list.get(id);
    if (!a) return;
    a.sprite.destroy();
    this.list.delete(id);
  }

  clear() {
    for (const id of [...this.list.keys()]) this.remove(id);
  }

  flash(id) {
    const a = this.list.get(id);
    if (a) a.flash = 0.35;
  }

  has(id) {
    return this.list.has(id);
  }

  update(dt) {
    const t = Math.min(1, dt * FOLLOW_SPEED);
    for (const a of this.list.values()) {
      const s = a.sprite;
      const oy = a.kind === 'zombie' ? 0 : 2;
      const dx = a.tx - s.x;
      const dy = a.ty + oy - s.y;
      if (Math.hypot(dx, dy) > SNAP_DIST) s.setPosition(a.tx, a.ty + oy);
      else s.setPosition(s.x + dx * t, s.y + dy * t);
      s.setDepth(s.y - oy);
      if (a.moving) a.walk += dt; else a.walk = 0;
      let key;
      if (a.kind === 'zombie') {
        const frame = a.moving ? [1, 0, 2, 0][Math.floor(a.walk * 6) % 4] : 0;
        key = charTextureKey('zombie', a.left ? 'left' : 'right', frame);
      } else {
        key = animalKey(a.kind, a.moving ? Math.floor(a.walk * 8) % 2 : 0, a.left);
      }
      if (key !== a.key) { s.setTexture(key); a.key = key; }
      if (a.flash > 0) {
        a.flash -= dt;
        s.setAlpha(a.flash > 0 && Math.floor(a.flash * 20) % 2 === 0 ? 0.25 : 1);
      }
    }
  }
}
