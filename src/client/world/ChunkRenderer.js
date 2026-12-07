// プレイヤーの周りのチャンクだけを読み込み、離れたら破棄する
// 広大なマップでもメモリと処理を一定に保つための仕組み。
// オンライン化した後も「近くのチャンクだけ受け取る」設計にそのままつながる。

import { CHUNK_PX, CHUNK_TILES, WORLD_CHUNKS, CHUNK_LOAD_RADIUS } from '../../shared/constants.js';
import { paintChunk } from './groundPainter.js';

export class ChunkRenderer {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.seed = terrain.seed;
    this.loaded = new Map(); // key -> image
    this.lastCenter = null;
  }

  /** ワールド座標(px)を中心に、必要なチャンクを読み込む */
  update(worldX, worldY) {
    const cx = Math.floor(worldX / CHUNK_PX);
    const cy = Math.floor(worldY / CHUNK_PX);
    const center = cx + ',' + cy;
    if (center === this.lastCenter) return;
    this.lastCenter = center;

    const R = CHUNK_LOAD_RADIUS;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= WORLD_CHUNKS || y >= WORLD_CHUNKS) continue;
        if (!this.loaded.has(chunkKey(x, y))) this.load(x, y);
      }
    }
    // 1チャンク分の余裕を持たせて破棄（境目を往復したときの読み直しを防ぐ）
    for (const [key, image] of this.loaded) {
      const [x, y] = key.split('-').slice(1).map(Number);
      if (Math.abs(x - cx) > R + 1 || Math.abs(y - cy) > R + 1) {
        image.destroy();
        this.scene.textures.remove(key);
        this.loaded.delete(key);
      }
    }
  }

  load(x, y) {
    const key = chunkKey(x, y);
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    this.scene.textures.addCanvas(key, paintChunk(x, y, this.terrain));
    const image = this.scene.add.image(x * CHUNK_PX, y * CHUNK_PX, key)
      .setOrigin(0, 0)
      .setDepth(-100000);
    this.loaded.set(key, image);
  }

  /** マスが変わったとき、そのマスを含むチャンクを描き直す */
  refreshTile(tx, ty) {
    const x = Math.floor(tx / CHUNK_TILES);
    const y = Math.floor(ty / CHUNK_TILES);
    const key = chunkKey(x, y);
    const image = this.loaded.get(key);
    if (!image) return; // 読み込んでいないチャンクは、次に読み込むときに新しい地形で描かれる
    image.destroy();
    this.scene.textures.remove(key);
    this.loaded.delete(key);
    this.load(x, y);
  }

  /** すべてのチャンクを破棄する（ワールドが変わったとき用） */
  destroy() {
    for (const [key, image] of this.loaded) {
      image.destroy();
      this.scene.textures.remove(key);
    }
    this.loaded.clear();
    this.lastCenter = null;
  }

  get count() {
    return this.loaded.size;
  }
}

function chunkKey(x, y) {
  return 'chunk-' + x + '-' + y;
}
