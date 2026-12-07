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
