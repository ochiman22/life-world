// プレイヤーの周りのチャンクだけを読み込み、離れたら破棄する
// 広大なマップでもメモリと処理を一定に保つための仕組み。
// オンライン化した後も「近くのチャンクだけ受け取る」設計にそのままつながる。
//
// 1つのチャンク = 地面の絵1枚 ＋ その上に立つ物（木・岩・茂み・旗）のスプライト

import { CHUNK_PX, CHUNK_TILES, WORLD_CHUNKS, CHUNK_LOAD_RADIUS, TILE_SIZE } from '../../shared/constants.js';
import { paintChunk } from './groundPainter.js';
import { ensureObjectTextures, objectFor, cropObjectFor } from './objectArt.js';

const GROUND_DEPTH = -100000;

export class ChunkRenderer {
  /**
   * @param {(tx: number, ty: number) => object|null} [cropAt] そのマスの作物（畑の絵と作物の絵に使う）
   */
  constructor(scene, terrain, cropAt = () => null) {
    this.scene = scene;
    this.terrain = terrain;
    this.cropAt = cropAt;
    this.seed = terrain.seed;
    this.loaded = new Map(); // key -> {image, objects: Map<"tx,ty", sprite>}
    this.lastCenter = null;
    ensureObjectTextures(scene);
  }

  /**
   * 見えている範囲（＋少しの余裕）のチャンクを読み込み、離れたものを破棄する
   * @param {number} worldX 画面の中心(px)
   * @param {number} worldY
   * @param {{w: number, h: number}} [half] 見えている範囲の半分の大きさ(px)。なければ周囲1チャンク
   */
  update(worldX, worldY, half = null) {
    const margin = TILE_SIZE * 6;
    const hw = half ? half.w + margin : CHUNK_PX * CHUNK_LOAD_RADIUS;
    const hh = half ? half.h + margin : CHUNK_PX * CHUNK_LOAD_RADIUS;
    const x0 = Math.max(0, Math.floor((worldX - hw) / CHUNK_PX));
    const x1 = Math.min(WORLD_CHUNKS - 1, Math.floor((worldX + hw) / CHUNK_PX));
    const y0 = Math.max(0, Math.floor((worldY - hh) / CHUNK_PX));
    const y1 = Math.min(WORLD_CHUNKS - 1, Math.floor((worldY + hh) / CHUNK_PX));
    const range = `${x0},${x1},${y0},${y1}`;
    if (range === this.lastCenter) return;
    this.lastCenter = range;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!this.loaded.has(chunkKey(x, y))) this.load(x, y);
      }
    }
    // 1チャンク分の余裕を持たせて破棄（境目を往復したときの読み直しを防ぐ）
    for (const key of [...this.loaded.keys()]) {
      const [x, y] = key.split('-').slice(1).map(Number);
      if (x < x0 - 1 || x > x1 + 1 || y < y0 - 1 || y > y1 + 1) this.unload(key);
    }
  }

  load(x, y) {
    const key = chunkKey(x, y);
    const image = this.paintGround(x, y);
    const objects = new Map();
    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const tx = x * CHUNK_TILES + lx;
        const ty = y * CHUNK_TILES + ly;
        const sprite = this.makeObject(tx, ty);
        if (sprite) objects.set(tx + ',' + ty, sprite);
      }
    }
    this.loaded.set(key, { image, objects });
  }

  paintGround(x, y) {
    const key = chunkKey(x, y);
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    this.scene.textures.addCanvas(key, paintChunk(x, y, this.terrain, this.cropAt));
    return this.scene.add.image(x * CHUNK_PX, y * CHUNK_PX, key).setOrigin(0, 0).setDepth(GROUND_DEPTH);
  }

  /** マスに立つ物のスプライト（足元の位置で前後を決める） */
  makeObject(tx, ty) {
    const obj = objectFor(this.terrain.tileAt(tx, ty), tx, ty, this.seed, this.terrain) || cropObjectFor(this.cropAt(tx, ty));
    if (!obj) return null;
    const baseY = ty * TILE_SIZE + TILE_SIZE - 2;
    return this.scene.add.image(tx * TILE_SIZE + TILE_SIZE / 2, baseY, obj.key)
      .setOrigin(0.5, obj.originY)
      .setDepth(baseY);
  }

  unload(key) {
    const c = this.loaded.get(key);
    if (!c) return;
    c.image.destroy();
    for (const s of c.objects.values()) s.destroy();
    this.scene.textures.remove(key);
    this.loaded.delete(key);
  }

  /** マスが変わったとき：地面を描き直し、そのマスの物を置き直す */
  refreshTile(tx, ty) {
    const x = Math.floor(tx / CHUNK_TILES);
    const y = Math.floor(ty / CHUNK_TILES);
    const c = this.loaded.get(chunkKey(x, y));
    if (!c) return; // 読み込んでいないチャンクは、次に読み込むときに新しい地形で描かれる
    c.image.destroy();
    c.image = this.paintGround(x, y);
    const k = tx + ',' + ty;
    const old = c.objects.get(k);
    if (old) old.destroy();
    c.objects.delete(k);
    const sprite = this.makeObject(tx, ty);
    if (sprite) c.objects.set(k, sprite);
    // 扉の向きは隣の壁で決まるので、上下左右の物も置き直す
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) this.refreshObject(tx + dx, ty + dy);
  }

  /** 1マスの物だけを置き直す（地面は描き直さない） */
  refreshObject(tx, ty) {
    const c = this.loaded.get(chunkKey(Math.floor(tx / CHUNK_TILES), Math.floor(ty / CHUNK_TILES)));
    if (!c) return;
    const k = tx + ',' + ty;
    const old = c.objects.get(k);
    if (old) old.destroy();
    c.objects.delete(k);
    const sprite = this.makeObject(tx, ty);
    if (sprite) c.objects.set(k, sprite);
  }

  /** すべてのチャンクを破棄する（ワールドが変わったとき用） */
  destroy() {
    for (const key of [...this.loaded.keys()]) this.unload(key);
    this.lastCenter = null;
  }

  get count() {
    return this.loaded.size;
  }
}

function chunkKey(x, y) {
  return 'chunk-' + x + '-' + y;
}
