// 共通ロジックのテスト（実行: node --test tests/shared.test.mjs）
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepMovement, normalizeInput, facingFrom } from '../src/shared/movement.js';
import { pickSpawnPoint } from '../src/shared/spawn.js';
import { randomAppearance, SKIN_TONES, HAIR_STYLES } from '../src/shared/appearance.js';
import { rand01, valueNoise, mulberry32 } from '../src/shared/random.js';
import {
  TILE_SIZE, WORLD_PX, PLAYER_SPEED_TILES, SPAWN_MARGIN_TILES, PLAYER_RADIUS_PX,
} from '../src/shared/constants.js';

const SPEED = PLAYER_SPEED_TILES * TILE_SIZE;

test('右に1秒の10分の1だけ進む', () => {
  const s = stepMovement({ x: 100, y: 100, facing: 'down' }, { x: 1, y: 0 }, 0.1);
  assert.ok(Math.abs(s.x - (100 + SPEED * 0.1)) < 1e-9);
  assert.equal(s.y, 100);
  assert.equal(s.facing, 'right');
  assert.equal(s.moving, true);
});

test('斜め移動は速くならない', () => {
  const s = stepMovement({ x: 100, y: 100, facing: 'down' }, { x: 1, y: 1 }, 0.1);
  const dist = Math.hypot(s.x - 100, s.y - 100);
  assert.ok(Math.abs(dist - SPEED * 0.1) < 1e-9);
});

test('大きすぎる入力や経過時間は制限される（チート・ワープ防止）', () => {
  const s = stepMovement({ x: 500, y: 500, facing: 'down' }, { x: 50, y: 0 }, 10);
  assert.ok(Math.abs(s.x - (500 + SPEED * 0.1)) < 1e-9);
});

test('不正な値でも壊れない', () => {
  const s = stepMovement({ x: 500, y: 500, facing: 'up' }, { x: NaN, y: Infinity }, NaN);
  assert.equal(s.x, 500);
  assert.equal(s.y, 500);
  assert.equal(s.facing, 'up');
  assert.equal(s.moving, false);
});

test('ワールドの外には出られない', () => {
  let s = { x: 10, y: 10, facing: 'down' };
  for (let i = 0; i < 100; i++) s = stepMovement(s, { x: -1, y: -1 }, 0.1);
  assert.equal(s.x, PLAYER_RADIUS_PX);
  assert.equal(s.y, PLAYER_RADIUS_PX);
  s = { x: WORLD_PX - 10, y: WORLD_PX - 10, facing: 'down' };
  for (let i = 0; i < 100; i++) s = stepMovement(s, { x: 1, y: 1 }, 0.1);
  assert.equal(s.x, WORLD_PX - PLAYER_RADIUS_PX);
});

test('止まったら向きを保つ・遊びの範囲は止まる', () => {
  assert.equal(facingFrom(0, 0, 'left'), 'left');
  assert.deepEqual(normalizeInput(0.05, 0.05), { x: 0, y: 0 });
  assert.equal(facingFrom(0, -1, 'down'), 'up');
});

test('スポーン地点は端から離れたマスの中心', () => {
  const rng = mulberry32(42);
  for (let i = 0; i < 2000; i++) {
    const p = pickSpawnPoint(rng);
    assert.ok(p.x >= SPAWN_MARGIN_TILES * TILE_SIZE);
    assert.ok(p.x <= WORLD_PX - SPAWN_MARGIN_TILES * TILE_SIZE);
    assert.equal((p.x - TILE_SIZE / 2) % TILE_SIZE, 0);
  }
});

test('外見はリストの中からランダムに選ばれる', () => {
  const rng = mulberry32(7);
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const a = randomAppearance(rng);
    assert.ok(SKIN_TONES.includes(a.skin));
    assert.ok(HAIR_STYLES.includes(a.hairStyle));
    seen.add(a.hairStyle);
  }
  assert.equal(seen.size, HAIR_STYLES.length);
});

test('地形の乱数は同じシード・座標なら同じ値', () => {
  assert.equal(rand01(12, 34, 99), rand01(12, 34, 99));
  assert.notEqual(rand01(12, 34, 99), rand01(12, 34, 100));
  for (let i = 0; i < 500; i++) {
    const v = valueNoise(i * 1.7, i * 0.3, 9, 5);
    assert.ok(v >= 0 && v < 1);
  }
});

test('接続先の決め方：Render・GitHub Pages・その他', async () => {
  const { resolveServerUrl } = await import('../src/client/config.js');
  const loc = (protocol, host) => ({ protocol, host, hostname: host.split(':')[0] });
  assert.equal(resolveServerUrl(loc('https:', 'life-world.onrender.com')), 'wss://life-world.onrender.com/ws');
  assert.equal(resolveServerUrl(loc('http:', 'localhost:8080')), 'ws://localhost:8080/ws');
  assert.equal(resolveServerUrl(loc('https:', 'ochiman22.github.io')), 'wss://life-world-uhjt.onrender.com/ws');
  assert.equal(resolveServerUrl(loc('https:', 'example.com')), null);
});

// ---- 地形 ----
import { Terrain, T, generateTile, isSolidTile } from '../src/shared/terrain.js';
import { WORLD_TILES } from '../src/shared/constants.js';

test('地形は同じシードなら必ず同じになる', () => {
  const a = new Terrain(1234);
  const b = new Terrain(1234);
  for (let i = 0; i < 3000; i++) {
    const x = (i * 37) % WORLD_TILES;
    const y = (i * 91) % WORLD_TILES;
    assert.equal(a.tileAt(x, y), b.tileAt(x, y));
    assert.equal(a.tileAt(x, y), a.naturalTile(x, y));
  }
  assert.deepEqual(a.outposts, b.outposts); // 公共拠点の位置も同じ
  assert.ok(a.outposts.length >= 5);
});

test('ワールドの外周は海、内側にはいろいろな地形がある', () => {
  for (const seed of [1, 42, 777, 2024]) {
    const t = new Terrain(seed);
    const seen = new Set();
    for (let y = 0; y < WORLD_TILES; y++) for (let x = 0; x < WORLD_TILES; x++) seen.add(t.tileAt(x, y));
    for (const type of [T.SEA, T.SAND, T.GRASS, T.FOREST, T.TREE, T.ROCKY, T.MOUNTAIN, T.RIVER]) {
      assert.ok(seen.has(type), `seed ${seed} に ${type} がない`);
    }
    assert.equal(t.tileAt(0, 0), T.DEEP_SEA);
    assert.equal(t.tileAt(WORLD_TILES - 1, 100), T.DEEP_SEA);
    assert.equal(t.tileAt(-5, 10), T.DEEP_SEA);
  }
});

test('スポーン地点は歩ける場所で、閉じ込められていない', () => {
  for (const seed of [1, 42, 777, 2024, 99]) {
    const t = new Terrain(seed);
    const rng = mulberry32(seed);
    for (let i = 0; i < 20; i++) {
      const p = pickSpawnPoint(rng, t);
      const tx = Math.floor(p.x / TILE_SIZE);
      const ty = Math.floor(p.y / TILE_SIZE);
      assert.ok([T.GRASS, T.SAND].includes(t.tileAt(tx, ty)));
      assert.equal(t.footBlocked(p.x, p.y), false);
      assert.ok(t.reachableCount(tx, ty, 1500) >= 1500);
    }
  }
});

/** テスト用の地形：指定したマスだけ通れない */
function fakeTerrain(solidTiles) {
  const set = new Set(solidTiles.map(([x, y]) => x + ',' + y));
  const t = new Terrain(1);
  t.tileAt = (x, y) => (set.has(x + ',' + y) ? T.MOUNTAIN : T.GRASS);
  return t;
}

test('通れない場所には入れず、壁に沿って滑る', () => {
  const t = fakeTerrain([[11, 10], [11, 9], [11, 11]]); // 右側に縦の壁
  let s = { x: 10 * 16 + 8, y: 10 * 16 + 8, facing: 'down' };
  for (let i = 0; i < 30; i++) s = stepMovement(s, { x: 1, y: 0 }, 0.1, t);
  assert.ok(s.x < 11 * 16, `壁を抜けた: ${s.x}`);
  const xAtWall = s.x;
  // 斜め右下に進むと、横は止まり縦だけ進む
  const before = s.y;
  s = stepMovement(s, { x: 1, y: 1 }, 0.1, t);
  assert.equal(s.x, xAtWall);
  assert.ok(s.y > before);
});

test('埋まってしまっても抜け出せる', () => {
  const t = fakeTerrain([[10, 10]]);
  let s = { x: 10 * 16 + 8, y: 10 * 16 + 8, facing: 'down' };
  for (let i = 0; i < 10; i++) s = stepMovement(s, { x: -1, y: 0 }, 0.1, t);
  assert.ok(s.x < 10 * 16 - 4);
});

test('海・川・木・山は通れず、浅瀬・森の地面・岩場・砂浜は通れる', () => {
  for (const s of [T.DEEP_SEA, T.SEA, T.RIVER, T.TREE, T.MOUNTAIN]) assert.ok(isSolidTile(s));
  for (const s of [T.FORD, T.FOREST, T.ROCKY, T.SAND, T.GRASS]) assert.ok(!isSolidTile(s));
});
