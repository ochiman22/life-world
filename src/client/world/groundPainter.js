// 地面のピクセルアートをチャンク単位で描く
// 試作では草原のみ。川・海・山・森などの地形は次の段階で追加する。

import { TILE_SIZE, CHUNK_TILES, CHUNK_PX } from '../../shared/constants.js';
import { rand01, valueNoise } from '../../shared/random.js';

const GRASS = ['#55903f', '#5b9744', '#619d48', '#67a34d'];
const GRASS_DARK = '#3f7431';
const GRASS_LIGHT = '#86c06a';
const FLOWERS = ['#f2e7a0', '#f4f4f4', '#e79bb4', '#a9c4f2'];

/** 1チャンク分の地面を描いた canvas を返す */
export function paintChunk(chunkX, chunkY, seed) {
  const canvas = document.createElement('canvas');
  canvas.width = CHUNK_PX;
  canvas.height = CHUNK_PX;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  for (let ly = 0; ly < CHUNK_TILES; ly++) {
    for (let lx = 0; lx < CHUNK_TILES; lx++) {
      const tx = chunkX * CHUNK_TILES + lx;
      const ty = chunkY * CHUNK_TILES + ly;
      paintGrassTile(ctx, lx * TILE_SIZE, ly * TILE_SIZE, tx, ty, seed);
    }
  }
  return canvas;
}

function paintGrassTile(ctx, px, py, tx, ty, seed) {
  // 広い範囲でゆるやかに色が変わる「草の濃淡」
  // 境目はマスごとに少し揺らして、階段状の切れ目にならないようにする
  const jitter = (rand01(tx, ty, seed ^ 0x51ed27) - 0.5) * 0.3;
  const n = Math.max(0, Math.min(0.999, valueNoise(tx, ty, 9, seed) + jitter));
  const shade = Math.floor(n * GRASS.length);
  ctx.fillStyle = GRASS[shade];
  ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

  // マスごとの細かい模様
  const r = rand01(tx, ty, seed ^ 0x9e3779b9);
  const ox = Math.floor(rand01(tx, ty, seed + 1) * 10) + 2;
  const oy = Math.floor(rand01(tx, ty, seed + 2) * 10) + 2;

  if (r < 0.035) {
    // 花
    ctx.fillStyle = FLOWERS[Math.floor(rand01(tx, ty, seed + 3) * FLOWERS.length)];
    ctx.fillRect(px + ox, py + oy, 2, 2);
    ctx.fillStyle = GRASS_DARK;
    ctx.fillRect(px + ox, py + oy + 2, 1, 2);
  } else if (r < 0.22) {
    // 草の束
    ctx.fillStyle = GRASS_DARK;
    ctx.fillRect(px + ox, py + oy, 1, 3);
    ctx.fillRect(px + ox + 2, py + oy - 1, 1, 4);
    ctx.fillRect(px + ox + 4, py + oy + 1, 1, 2);
  } else if (r < 0.32) {
    // 明るい点
    ctx.fillStyle = GRASS_LIGHT;
    ctx.fillRect(px + ox, py + oy, 1, 1);
    ctx.fillRect(px + ox + 3, py + oy + 2, 1, 1);
  }
}
