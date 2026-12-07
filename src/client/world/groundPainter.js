// 地形のピクセルアートをチャンク単位で描く
// 地形の種類は shared/terrain.js が決める。ここは「見た目」だけを担当する。

import { TILE_SIZE, CHUNK_TILES, CHUNK_PX } from '../../shared/constants.js';
import { rand01, valueNoise } from '../../shared/random.js';
import { T } from '../../shared/terrain.js';

const FLOWERS = ['#f2e7a0', '#f4f4f4', '#e79bb4', '#a9c4f2'];
const C = {
  grassDark: '#2f5a15', grassMid: '#3d6e1c', grassLight: '#7cb447', grassTip: '#9ccc5a',
  deep: '#1e5596', deepWave: '#2b6aad', deepDark: '#18487f',
  sea: '#2f7cc6', seaWave: '#58a3de', seaLight: '#8cc6ee', seaDark: '#266aae', foam: '#e3f3fb',
  sand: '#e2cd92', sandDark: '#c9b073', sandLight: '#f3e4b4',
  forest: '#3a6e23', forestDark: '#24481a', leaf: '#5d8f2e', leafBrown: '#7a6a2e',
  trunk: '#6b4a2b', trunkDark: '#523820', canopy: '#2f7a33', canopyLight: '#4c9a45', canopyDark: '#235e27',
  rocky: '#9a8f7e', rockyDark: '#7d7365', rockyLight: '#b5aa98',
  mount: '#6e6964', mountLight: '#8a847e', mountDark: '#4f4b47', cliff: '#45413d',
  river: '#3a8ad0', riverLight: '#72b6ea', riverBank: '#2a6aa6',
  ford: '#7fb4d8', stone: '#a9a296', stoneDark: '#8c8579',
};

const isWater = (t) => t === T.DEEP_SEA || t === T.SEA || t === T.RIVER;

// 草と森の地面は、1ドットずつ色を混ぜて（ディザ）なめらかな質感にする
const GRASS_RGB = ['#3b6c1d', '#447a21', '#4e8726', '#59942c', '#65a133'].map(hexToRgb);
const FOREST_RGB = ['#2c5a1b', '#33641f', '#3a6e23', '#427828'].map(hexToRgb);
const isGrassLike = (t) => t === T.GRASS || t === T.BUSH || t === T.TALL_GRASS;
const isForestLike = (t) => t === T.FOREST || t === T.TREE;
const SEA_RGB = ['#2f7cc6', '#2b74bb', '#3384cc'].map(hexToRgb);
const BARE = new Set([T.SAND, T.ROCKY, T.BOULDER, T.PLAZA, T.BEACON]);

/** 境目で、となりの地面の色をはみ出させるか（はみ出させる色の一覧を返す） */
function donorFor(here, there) {
  if (isGrassLike(there) && (BARE.has(here) || isForestLike(here))) return GRASS_RGB;
  if (isForestLike(there) && BARE.has(here) && here !== T.PLAZA && here !== T.BEACON) return FOREST_RGB;
  if (here === T.DEEP_SEA && there === T.SEA) return SEA_RGB;
  return null;
}

/** 1チャンク分の地形を描いた canvas を返す */
export function paintChunk(chunkX, chunkY, terrain, cropAt = () => null) {
  const canvas = document.createElement('canvas');
  canvas.width = CHUNK_PX;
  canvas.height = CHUNK_PX;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const data = terrain.chunk(chunkX, chunkY);

  // 1) 草と森の地面（ドット単位）
  paintSoftGround(ctx, chunkX, chunkY, data, terrain.seed);

  // 2) それ以外の地形と、草・森の上の細かい模様
  for (let ly = 0; ly < CHUNK_TILES; ly++) {
    for (let lx = 0; lx < CHUNK_TILES; lx++) {
      const tx = chunkX * CHUNK_TILES + lx;
      const ty = chunkY * CHUNK_TILES + ly;
      const px = lx * TILE_SIZE;
      const py = ly * TILE_SIZE;
      const p = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(px + x, py + y, w, h); };
      const r = (salt) => rand01(tx, ty, terrain.seed + salt);
      paintTile(p, r, data[ly * CHUNK_TILES + lx], tx, ty, terrain, cropAt);
    }
  }

  // 3) となりの地面が少しはみ出す（境目をギザギザにする）
  for (let ly = 0; ly < CHUNK_TILES; ly++) {
    for (let lx = 0; lx < CHUNK_TILES; lx++) {
      const type = data[ly * CHUNK_TILES + lx];
      const tx = chunkX * CHUNK_TILES + lx;
      const ty = chunkY * CHUNK_TILES + ly;
      softenEdges(ctx, lx * TILE_SIZE, ly * TILE_SIZE, tx, ty, type, terrain);
    }
  }
  return canvas;
}

function paintSoftGround(ctx, chunkX, chunkY, data, seed) {
  const img = ctx.createImageData(CHUNK_PX, CHUNK_PX);
  const d = img.data;
  for (let ly = 0; ly < CHUNK_TILES; ly++) {
    for (let lx = 0; lx < CHUNK_TILES; lx++) {
      const type = data[ly * CHUNK_TILES + lx];
      const forest = isForestLike(type);
      if (!forest && !isGrassLike(type)) continue;
      const pal = forest ? FOREST_RGB : GRASS_RGB;
      const tx = chunkX * CHUNK_TILES + lx;
      const ty = chunkY * CHUNK_TILES + ly;
      // マスの四隅のなめらかなノイズを、ドットごとに補間する
      const n00 = valueNoise(tx, ty, 9, seed);
      const n10 = valueNoise(tx + 1, ty, 9, seed);
      const n01 = valueNoise(tx, ty + 1, 9, seed);
      const n11 = valueNoise(tx + 1, ty + 1, 9, seed);
      for (let y = 0; y < TILE_SIZE; y++) {
        const fy = (y + 0.5) / TILE_SIZE;
        for (let x = 0; x < TILE_SIZE; x++) {
          const fx = (x + 0.5) / TILE_SIZE;
          const n = (n00 * (1 - fx) + n10 * fx) * (1 - fy) + (n01 * (1 - fx) + n11 * fx) * fy;
          const gx = tx * TILE_SIZE + x;
          const gy = ty * TILE_SIZE + y;
          const jitter = (pixelHash(gx, gy, seed) - 0.5) * 0.28;
          const v = Math.max(0, Math.min(0.999, (n - 0.2) * 1.6 + jitter));
          const c = pal[Math.floor(v * pal.length)];
          const i = ((ly * TILE_SIZE + y) * CHUNK_PX + lx * TILE_SIZE + x) * 4;
          d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** となりの地面の色を、その辺に沿って少しはみ出させる */
function softenEdges(ctx, px, py, tx, ty, type, terrain) {
  const seed = terrain.seed;
  const sides = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  for (const [dx, dy] of sides) {
    const donor = donorFor(type, terrain.tileAt(tx + dx, ty + dy));
    if (!donor) continue;
    for (let k = 0; k < TILE_SIZE; k++) {
      for (let depth = 0; depth < 3; depth++) {
        const x = dx === 0 ? k : dx < 0 ? depth : TILE_SIZE - 1 - depth;
        const y = dy === 0 ? k : dy < 0 ? depth : TILE_SIZE - 1 - depth;
        const gx = tx * TILE_SIZE + x;
        const gy = ty * TILE_SIZE + y;
        const h = pixelHash(gx, gy, seed + 7);
        if (h > [0.75, 0.45, 0.18][depth]) continue;
        const c = donor[Math.min(donor.length - 1, 1 + Math.floor(pixelHash(gx, gy, seed + 13) * (donor.length - 1)))];
        ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
        ctx.fillRect(px + x, py + y, 1, 1);
      }
    }
  }
}

/** ドット単位の軽い乱数（0〜1） */
function pixelHash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function paintTile(p, r, type, tx, ty, terrain, cropAt) {
  const seed = terrain.seed;
  const ox = Math.floor(r(1) * 10) + 2;
  const oy = Math.floor(r(2) * 10) + 2;

  switch (type) {
    case T.DEEP_SEA:
      p(0, 0, 16, 16, C.deep);
      p((ox + 7) % 13, (oy + 9) % 15, 2, 1, C.deepDark);
      if (r(3) < 0.55) { p(ox - 2, oy, 4, 1, C.deepWave); p(ox - 1, oy - 1, 2, 1, C.deepWave); }
      break;

    case T.SEA: {
      p(0, 0, 16, 16, C.sea);
      p((ox + 7) % 13, (oy + 9) % 15, 3, 1, C.seaDark);
      if (r(3) < 0.6) { p(ox - 2, oy, 5, 1, C.seaWave); p(ox - 1, oy - 1, 3, 1, C.seaLight); }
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
    case T.TALL_GRASS:
      paintGrass(p, r, tx, ty, seed, ox, oy);
      break;

    case T.WOOD_FLOOR:
      // 木の床：横に長い板
      p(0, 0, 16, 16, '#a8773f');
      for (const y of [0, 4, 8, 12]) {
        p(0, y + 3, 16, 1, '#7a5030');
        p(((y / 4) % 2) * 8 + 3, y, 1, 3, '#8a5c32');
        p(((y / 4) % 2) * 8 + 11, y, 1, 3, '#8a5c32');
      }
      p(0, 0, 16, 1, '#c08a50');
      p(5, 5, 2, 1, '#c08a50');
      break;

    case T.WOOD_WALL:
    case T.STONE_WALL:
    case T.DOOR:
    case T.WORKBENCH:
    case T.CAMPFIRE:
      // 建物の足元は踏み固めた土（上に物が立つので、ほとんど見えない）
      p(0, 0, 16, 16, '#6e5236');
      p(ox, oy, 2, 1, '#5a4129');
      p((ox + 7) % 14, (oy + 5) % 14, 1, 1, '#836345');
      break;

    case T.FARMLAND: {
      // 耕した土：うね（横の筋）。水をやった作物の土は濡れて濃くなる
      const crop = cropAt(tx, ty);
      const wet = !!(crop && crop.w);
      const base = wet ? '#4f3420' : '#7a5434';
      const ridge = wet ? '#634329' : '#946843';
      const furrow = wet ? '#3c2717' : '#5f402a';
      p(0, 0, 16, 16, base);
      for (const y of [1, 6, 11]) {
        p(1, y, 14, 2, ridge);
        p(1, y + 2, 14, 1, furrow);
        p(2 + (tx % 3), y, 2, 1, wet ? '#76523a' : '#a87b52');
      }
      p(0, 0, 16, 1, furrow);
      p(0, 15, 16, 1, furrow);
      break;
    }

    case T.FOREST:
      paintForestFloor(p, r, ox, oy);
      break;

    // 木・茂み・岩・旗は、地面の上に別の「物」として立てる（world/objectArt.js）。ここでは足元の地面だけ
    case T.TREE:
      paintForestFloor(p, r, ox, oy);
      break;

    case T.ROCKY:
      paintRocky(p, r, ox, oy);
      break;

    case T.BUSH:
      paintGrass(p, r, tx, ty, seed, ox, oy);
      break;

    case T.BOULDER:
      paintRocky(p, r, ox, oy);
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
      p(ox - 1, oy - 1, 2, 1, C.seaLight);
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
      break;

    default:
      p(0, 0, 16, 16, '#000');
  }
}

function paintGrass(p, r, tx, ty, seed, ox, oy) {
  // 地面の色は paintSoftGround で塗ってある。ここでは草の葉・草むら・花を描き込む
  for (let i = 0; i < 7; i++) {
    const x = Math.floor(r(20 + i) * 15);
    const y = Math.floor(r(40 + i) * 14) + 1;
    const len = 1 + Math.floor(r(60 + i) * 2);
    p(x, y, 1, len, i % 3 === 0 ? C.grassMid : C.grassDark);
    if (i % 2 === 0) p(x, y - 1, 1, 1, C.grassTip);
  }
  const k = r(4);
  if (k < 0.025) {
    // 小さな花
    const col = FLOWERS[Math.floor(r(5) * FLOWERS.length)];
    p(ox, oy + 2, 1, 2, C.grassDark);
    p(ox - 1, oy + 1, 3, 1, col);
    p(ox, oy, 1, 3, col);
    p(ox, oy + 1, 1, 1, '#f6d34a');
  } else if (k < 0.2) {
    // 草むら（Vの字に開いた葉）
    p(ox, oy, 1, 4, C.grassDark);
    p(ox - 1, oy + 1, 1, 3, C.grassDark);
    p(ox + 1, oy + 1, 1, 3, C.grassDark);
    p(ox - 2, oy + 2, 1, 2, C.grassMid);
    p(ox + 2, oy + 2, 1, 2, C.grassMid);
    p(ox, oy - 1, 1, 1, C.grassTip);
    p(ox - 1, oy, 1, 1, C.grassLight);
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



function paintForestFloor(p, r, ox, oy) {
  // 地面の色は paintSoftGround で塗ってある。ここでは落ち葉や草だけ
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(r(20 + i) * 15);
    const y = Math.floor(r(40 + i) * 14) + 1;
    p(x, y, 1, 2, C.forestDark);
  }
  if (r(4) < 0.5) p((ox + 6) % 13 + 1, (oy + 8) % 13 + 1, 2, 1, C.leaf);
  if (r(5) < 0.3) p((ox + 3) % 13 + 1, (oy + 2) % 13 + 1, 2, 1, C.leafBrown);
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

