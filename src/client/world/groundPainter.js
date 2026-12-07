// 地形のピクセルアートをチャンク単位で描く
// 地形の種類は shared/terrain.js が決める。ここは「見た目」だけを担当する。

import { TILE_SIZE, CHUNK_TILES, CHUNK_PX } from '../../shared/constants.js';
import { rand01, valueNoise } from '../../shared/random.js';
import { T } from '../../shared/terrain.js';

const GRASS = ['#55903f', '#5b9744', '#619d48', '#67a34d'];
const FLOWERS = ['#f2e7a0', '#f4f4f4', '#e79bb4', '#a9c4f2'];
const C = {
  grassDark: '#3f7431', grassLight: '#86c06a',
  deep: '#1f4f8f', deepWave: '#2d64a8',
  sea: '#2f6fb4', seaWave: '#4a8ccc', foam: '#cfe6f2',
  sand: '#dcc993', sandDark: '#c9b47a', sandLight: '#efe0b0',
  forest: '#447d38', forestDark: '#33682b', leaf: '#5a8f3e',
  trunk: '#6b4a2b', trunkDark: '#523820', canopy: '#2f7a33', canopyLight: '#4c9a45', canopyDark: '#235e27',
  rocky: '#9a8f7e', rockyDark: '#7d7365', rockyLight: '#b5aa98',
  mount: '#6e6964', mountLight: '#8a847e', mountDark: '#4f4b47', cliff: '#45413d',
  river: '#3f86cc', riverLight: '#6aa8e0', riverBank: '#2c6aa8',
  ford: '#7fb4d8', stone: '#a9a296', stoneDark: '#8c8579',
};

const isWater = (t) => t === T.DEEP_SEA || t === T.SEA || t === T.RIVER;

/** 1チャンク分の地形を描いた canvas を返す */
export function paintChunk(chunkX, chunkY, terrain) {
  const canvas = document.createElement('canvas');
  canvas.width = CHUNK_PX;
  canvas.height = CHUNK_PX;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const data = terrain.chunk(chunkX, chunkY);

  for (let ly = 0; ly < CHUNK_TILES; ly++) {
    for (let lx = 0; lx < CHUNK_TILES; lx++) {
      const tx = chunkX * CHUNK_TILES + lx;
      const ty = chunkY * CHUNK_TILES + ly;
      const px = lx * TILE_SIZE;
      const py = ly * TILE_SIZE;
      const p = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(px + x, py + y, w, h); };
      const r = (salt) => rand01(tx, ty, terrain.seed + salt);
      paintTile(p, r, data[ly * CHUNK_TILES + lx], tx, ty, terrain);
    }
  }
  return canvas;
}

function paintTile(p, r, type, tx, ty, terrain) {
  const seed = terrain.seed;
  const ox = Math.floor(r(1) * 10) + 2;
  const oy = Math.floor(r(2) * 10) + 2;

  switch (type) {
    case T.DEEP_SEA:
      p(0, 0, 16, 16, C.deep);
      if (r(3) < 0.35) p(ox - 2, oy, 4, 1, C.deepWave);
      break;

    case T.SEA: {
      p(0, 0, 16, 16, C.sea);
      if (r(3) < 0.4) p(ox - 2, oy, 4, 1, C.seaWave);
      // 陸に接する辺に白い波
      if (!isWater(terrain.tileAt(tx, ty - 1))) p(0, 0, 16, 1, C.foam);
      if (!isWater(terrain.tileAt(tx, ty + 1))) p(0, 15, 16, 1, C.foam);
      if (!isWater(terrain.tileAt(tx - 1, ty))) p(0, 0, 1, 16, C.foam);
      if (!isWater(terrain.tileAt(tx + 1, ty))) p(15, 0, 1, 16, C.foam);
      break;
    }

    case T.SAND:
      p(0, 0, 16, 16, C.sand);
      p(ox, oy, 1, 1, C.sandDark);
      p((ox + 5) % 14 + 1, (oy + 7) % 14 + 1, 1, 1, C.sandDark);
      if (r(3) < 0.4) p((ox + 3) % 14 + 1, (oy + 3) % 14 + 1, 2, 1, C.sandLight);
      break;

    case T.GRASS:
      paintGrass(p, r, tx, ty, seed, ox, oy);
      break;

    case T.FOREST:
      paintForestFloor(p, r, ox, oy);
      break;

    case T.TREE:
      paintForestFloor(p, r, ox, oy);
      paintTree(p, r);
      break;

    case T.ROCKY:
      paintRocky(p, r, ox, oy);
      break;

    case T.BUSH:
      paintGrass(p, r, tx, ty, seed, ox, oy);
      paintBush(p, r);
      break;

    case T.BOULDER:
      paintRocky(p, r, ox, oy);
      paintBoulder(p, r);
      break;

    case T.MOUNTAIN: {
      p(0, 0, 16, 16, C.mount);
      p(ox - 1, oy - 1, 4, 1, C.mountLight);
      p(ox - 1, oy, 1, 2, C.mountLight);
      p((ox + 5) % 12 + 2, (oy + 6) % 12 + 2, 1, 3, C.mountDark);
      p((ox + 5) % 12 + 3, (oy + 6) % 12 + 4, 2, 1, C.mountDark);
      // 下が山でなければ崖の面を描く
      if (terrain.tileAt(tx, ty + 1) !== T.MOUNTAIN) {
        p(0, 11, 16, 5, C.cliff);
        p(0, 11, 16, 1, C.mountDark);
        p(3 + (ox % 4), 12, 1, 3, C.mountDark);
        p(10 + (oy % 4), 13, 1, 2, C.mountDark);
      }
      break;
    }

    case T.RIVER:
      p(0, 0, 16, 16, C.river);
      p(ox - 2, oy, 4, 1, C.riverLight);
      if (r(3) < 0.5) p((ox + 6) % 12, (oy + 7) % 14 + 1, 3, 1, C.riverLight);
      if (!isWater(terrain.tileAt(tx, ty - 1)) && terrain.tileAt(tx, ty - 1) !== T.FORD) p(0, 0, 16, 1, C.riverBank);
      if (!isWater(terrain.tileAt(tx - 1, ty)) && terrain.tileAt(tx - 1, ty) !== T.FORD) p(0, 0, 1, 16, C.riverBank);
      if (!isWater(terrain.tileAt(tx + 1, ty)) && terrain.tileAt(tx + 1, ty) !== T.FORD) p(15, 0, 1, 16, C.riverBank);
      break;

    case T.FORD:
      p(0, 0, 16, 16, C.ford);
      p(ox - 1, oy - 1, 3, 2, C.stone);
      p(ox - 1, oy, 3, 1, C.stoneDark);
      p((ox + 6) % 12 + 1, (oy + 5) % 12 + 1, 2, 2, C.stone);
      p((ox + 6) % 12 + 1, (oy + 5) % 12 + 2, 2, 1, C.stoneDark);
      break;

    case T.PLAZA:
      paintPlaza(p, tx, ty);
      break;

    case T.BEACON:
      paintPlaza(p, tx, ty);
      paintBeacon(p);
      break;

    default:
      p(0, 0, 16, 16, '#000');
  }
}

function paintGrass(p, r, tx, ty, seed, ox, oy) {
  // 広い範囲でゆるやかに色が変わる。境目はマスごとに揺らして階段状にしない
  const jitter = (rand01(tx, ty, seed ^ 0x51ed27) - 0.5) * 0.3;
  const n = Math.max(0, Math.min(0.999, valueNoise(tx, ty, 9, seed) + jitter));
  p(0, 0, 16, 16, GRASS[Math.floor(n * GRASS.length)]);
  const k = r(4);
  if (k < 0.035) {
    p(ox, oy, 2, 2, FLOWERS[Math.floor(r(5) * FLOWERS.length)]);
    p(ox, oy + 2, 1, 2, C.grassDark);
  } else if (k < 0.22) {
    p(ox, oy, 1, 3, C.grassDark);
    p(ox + 2, oy - 1, 1, 4, C.grassDark);
    p(ox + 4, oy + 1, 1, 2, C.grassDark);
  } else if (k < 0.32) {
    p(ox, oy, 1, 1, C.grassLight);
    p(ox + 3, oy + 2, 1, 1, C.grassLight);
  }
}

function paintRocky(p, r, ox, oy) {
  p(0, 0, 16, 16, C.rocky);
  p(ox, oy, 2, 2, C.rockyDark);
  p(ox, oy, 1, 1, C.rockyLight);
  p((ox + 6) % 13 + 1, (oy + 5) % 13 + 1, 3, 2, C.rockyDark);
  p((ox + 6) % 13 + 1, (oy + 5) % 13 + 1, 2, 1, C.rockyLight);
  if (r(3) < 0.3) p((ox + 9) % 14 + 1, (oy + 10) % 14 + 1, 1, 2, C.grassDark);
}

function paintBush(p, r) {
  p(2, 13, 12, 2, 'rgba(0,0,0,0.25)');
  p(3, 5, 10, 8, '#3f8a3a');
  p(2, 7, 12, 5, '#3f8a3a');
  p(4, 4, 8, 1, '#4f9c45');
  p(3, 11, 10, 2, '#2f6d2c');
  p(4, 5, 3, 2, '#5fae52');
  // 木の実
  const dots = [[4, 8], [9, 6], [7, 10], [11, 9], [6, 6]];
  const shift = Math.floor(r(8) * 2);
  for (const [x, y] of dots) {
    p(x + shift, y, 2, 2, '#c93448');
    p(x + shift, y, 1, 1, '#f39aa6');
  }
}

function paintBoulder(p, r) {
  const w = r(7) < 0.5 ? 0 : 1;
  p(2, 13, 12, 2, 'rgba(0,0,0,0.28)');           // 影
  p(4 - w, 4, 8 + w * 2, 1, C.mountLight);
  p(3 - w, 5, 10 + w * 2, 7, '#8b857d');
  p(2, 7, 12, 5, '#8b857d');
  p(3, 12, 10, 1, C.mountDark);
  p(4 - w, 5, 4, 2, '#aaa49b');                    // 光が当たる面
  p(4, 7, 2, 1, '#aaa49b');
  p(10, 6, 1, 3, C.mountDark);                     // ひび
  p(9, 9, 2, 1, C.mountDark);
  p(2, 10, 12, 2, '#726c65');                      // 下側の暗い面
}

function paintForestFloor(p, r, ox, oy) {
  p(0, 0, 16, 16, C.forest);
  p(ox, oy, 1, 3, C.forestDark);
  p(ox + 2, oy - 1, 1, 3, C.forestDark);
  if (r(4) < 0.5) p((ox + 6) % 13 + 1, (oy + 8) % 13 + 1, 2, 1, C.leaf);
}

function paintTree(p, r) {
  const big = r(6) < 0.5;
  // 影と幹
  p(3, 14, 10, 2, 'rgba(0,0,0,0.25)');
  p(7, 10, 2, 5, C.trunk);
  p(8, 10, 1, 5, C.trunkDark);
  // 葉（丸みのある形）
  const top = big ? 0 : 2;
  p(5, top, 6, 1, C.canopy);
  p(3, top + 1, 10, 2, C.canopy);
  p(2, top + 3, 12, 4, C.canopy);
  p(3, top + 7, 10, 2, C.canopy);
  p(5, top + 9, 6, 1, C.canopyDark);
  p(2, top + 6, 12, 1, C.canopyDark);
  p(3, top + 8, 10, 1, C.canopyDark);
  // ハイライト
  p(5, top + 1, 3, 1, C.canopyLight);
  p(4, top + 2, 2, 2, C.canopyLight);
  p(9, top + 3, 2, 1, C.canopyLight);
}

/** 拠点の石畳 */
function paintPlaza(p, tx, ty) {
  p(0, 0, 16, 16, '#b8ab90');
  // 石の目地（行ごとにずらす）
  const shift = (ty % 2) * 4;
  p(0, 7, 16, 1, '#9b8e74');
  p(0, 15, 16, 1, '#9b8e74');
  p((shift + 3) % 16, 0, 1, 7, '#9b8e74');
  p((shift + 11) % 16, 0, 1, 7, '#9b8e74');
  p((shift + 7) % 16, 8, 1, 7, '#9b8e74');
  p((shift + 15) % 16, 8, 1, 7, '#9b8e74');
  // 明るい角
  p((shift + 4) % 16, 1, 2, 1, '#cdc2a8');
  p((shift + 8) % 16, 9, 2, 1, '#cdc2a8');
  if ((tx * 7 + ty * 3) % 5 === 0) p(5, 11, 1, 1, '#8a7e66');
}

/** 拠点の旗（安全地帯の目印） */
function paintBeacon(p) {
  p(3, 14, 10, 2, 'rgba(0,0,0,0.25)');   // 影
  p(5, 13, 6, 2, '#7d7365');              // 台座
  p(5, 13, 6, 1, '#9a8f7e');
  p(7, 1, 2, 13, '#6b4a2b');              // 柱
  p(8, 1, 1, 13, '#523820');
  p(9, 1, 6, 5, '#e9c46a');               // 旗
  p(9, 5, 5, 1, '#c9a24a');
  p(11, 2, 2, 2, '#fff4c2');              // 紋章
  p(7, 0, 2, 1, '#e9c46a');               // 先端
}
