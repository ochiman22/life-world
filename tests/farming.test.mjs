// 時間と農業のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { Terrain, T } from '../src/shared/terrain.js';
import { Farm, CROPS } from '../src/shared/farming.js';
import { performAction, frontAction } from '../src/shared/actions.js';
import { createInventory, addItem, countItem } from '../src/shared/inventory.js';
import { createStats } from '../src/shared/survival.js';
import { gameClock, darkness, DAY_REAL_MS } from '../src/shared/time.js';
import { mulberry32 } from '../src/shared/random.js';
import { World } from '../server/World.js';
import { TILE_SIZE } from '../src/shared/constants.js';

/** テスト用の地形：指定したマスだけ種類を変え、ほかは草地 */
function fakeTerrain(tiles = []) {
  const t = new Terrain(1);
  const map = new Map(tiles.map(([x, y, v]) => [x + ',' + y, v]));
  t.tileAt = (x, y) => map.get(x + ',' + y) ?? T.GRASS;
  t.setTile = (x, y, v) => map.set(x + ',' + y, v);
  t.isFreshWater = (x, y) => t.tileAt(x, y) === T.RIVER;
  return t;
}

/** (10,10) に立って右（11,10）を向いている人 */
function person(terrain, extra = {}) {
  return {
    terrain, farm: new Farm(), remaining: new Map(), inv: createInventory(), stats: createStats(),
    x: 10 * TILE_SIZE + 8, y: 10 * TILE_SIZE + 8, facing: 'right', day: 100, rng: mulberry32(1),
    held: 'hoe', structures: new Map(), ...extra,
  };
}

test('時計：48分で1日、夜は暗い', () => {
  assert.equal(gameClock(0).hour, 0);
  assert.equal(gameClock(DAY_REAL_MS / 2).hour, 12);
  assert.equal(gameClock(DAY_REAL_MS * 3 + 1).day, 3);
  assert.equal(darkness(12 / 24), 0);   // 昼
  assert.equal(darkness(0), 1);         // 真夜中
  assert.ok(darkness(21 / 24) > 0.4 && darkness(21 / 24) < 1); // 夕方は途中
});

test('草むら：草が取れ、ときどき種が出る', () => {
  let seeds = 0;
  const rng = mulberry32(7);
  for (let i = 0; i < 200; i++) {
    const p = person(fakeTerrain([[11, 10, T.TALL_GRASS]]), { rng });
    const r = performAction(p);
    assert.equal(r.gains[0].i, 'fiber');
    assert.deepEqual(r.tiles, [[11, 10, T.GRASS]]);
    seeds += countItem(p.inv, 'seed_wheat') + countItem(p.inv, 'seed_carrot');
  }
  assert.ok(seeds > 30 && seeds < 90, `種の出た回数 ${seeds}/200（約3割の予定）`);
});

test('耕す → 種まき → 水をくむ → 水やり → 日が変わると育つ → 収穫', () => {
  const t = fakeTerrain([[11, 10, T.GRASS], [10, 11, T.RIVER]]);
  const p = person(t);

  // クワを持っていないと耕せない
  assert.equal(frontAction({ ...p, held: null }).kind, null);
  assert.equal(frontAction(p).kind, 'till');
  assert.deepEqual(performAction(p).tiles, [[11, 10, T.FARMLAND]]);

  // 種がないとまけない
  assert.equal(frontAction(p).kind, 'plant');
  assert.deepEqual(performAction(p).notices, [{ c: 'no_seed' }]);
  addItem(p.inv, 'seed_carrot', 2);
  const planted = performAction(p);
  assert.deepEqual(planted.crops, [[11, 10, { c: 'carrot', s: 0, w: false }]]);
  assert.equal(countItem(p.inv, 'seed_carrot'), 1);

  // 水がないと水やりできない → 川で水をくむ（のどが潤っているとき）
  assert.deepEqual(performAction(p).notices, [{ c: 'no_water' }]);
  const atRiver = { ...p, facing: 'down', held: null };
  p.stats.water = 50;
  assert.equal(frontAction(atRiver).kind, 'drink');
  p.stats.water = 100;
  assert.equal(frontAction(atRiver).kind, 'scoop');
  performAction(atRiver);
  assert.equal(countItem(p.inv, 'water'), 1);
  const watered = performAction(p);
  assert.equal(watered.crops[0][2].w, true);
  assert.equal(countItem(p.inv, 'water'), 0);
  assert.equal(frontAction(p).kind, 'growing');

  // 日が変わる：水をやった作物は育つ。水やりはリセット
  p.farm.lastDay = 100;
  const d1 = p.farm.newDay(t, 101);
  assert.deepEqual(d1.crops, [[11, 10, { c: 'carrot', s: 1, w: false }]]);
  // 水をやらない日は育たない
  assert.deepEqual(p.farm.newDay(t, 102).crops, []);
  // もう一度水をやって育てると実る（にんじんは2段階）
  p.farm.cropAt(11, 10).w = true;
  p.farm.newDay(t, 103);
  assert.equal(p.farm.cropAt(11, 10).s, CROPS.carrot.stages);
  assert.equal(frontAction(p).kind, 'harvest');
  const h = performAction(p);
  assert.ok(countItem(p.inv, 'carrot') >= 1);
  assert.deepEqual(h.crops, [[11, 10, null]]);
  assert.equal(t.tileAt(11, 10), T.FARMLAND);
});

test('持ち物がいっぱいなら収穫しない（作物は残る）', () => {
  const t = fakeTerrain([[11, 10, T.FARMLAND]]);
  const p = person(t, { inv: createInventory(1) });
  addItem(p.inv, 'stone', 99);
  p.farm.setCrop(11, 10, { c: 'wheat', s: 3, w: false });
  assert.deepEqual(performAction(p).notices, [{ c: 'inv_full' }]);
  assert.ok(p.farm.cropAt(11, 10));
});

test('何も植えていない畑は、1日たつと草地に戻る', () => {
  const t = fakeTerrain();
  const p = person(t);
  performAction(p); // 耕す（day 100）
  assert.equal(t.tileAt(11, 10), T.FARMLAND);
  p.farm.lastDay = 100;
  const r = p.farm.newDay(t, 101);
  assert.deepEqual(r.tiles, [[11, 10, T.GRASS]]);
  assert.equal(t.tileAt(11, 10), T.GRASS);
});

test('サーバー：作物の変化を全員に知らせ、日の変わり目に育ち、保存して読み込める', () => {
  const world = new World({ defaultJob: 'citizen', wildlife: false, seed: 42, rng: mulberry32(3) });
  let now = DAY_REAL_MS * 1000 + DAY_REAL_MS / 2; // ある日の昼
  world.now = () => now;
  const p = world.join();
  // 右が草地の、歩ける場所
  const t = world.terrain;
  let spot = null;
  for (let y = 60; y < 200 && !spot; y++) {
    for (let x = 60; x < 200 && !spot; x++) {
      if (t.tileAt(x + 1, y) === T.GRASS && !t.footBlocked(x * 16 + 8, y * 16 + 8)) spot = [x, y];
    }
  }
  Object.assign(p, { x: spot[0] * 16 + 8, y: spot[1] * 16 + 8, facing: 'right' });
  world.update(now); // 今日を覚える
  p.inv.slots[5] = { id: 'hoe', n: 1 };
  assert.deepEqual(world.act(p.id, now, -1).all, []); // 素手では耕せない
  now += 500;
  const tilled = world.act(p.id, now, 5);
  assert.deepEqual(tilled.all, [{ t: 'tile', x: spot[0] + 1, y: spot[1], v: T.FARMLAND }]);
  addItem(p.inv, 'seed_wheat', 1);
  addItem(p.inv, 'water', 1);
  const planted = world.act(p.id, (now += 500), -1);
  assert.deepEqual(planted.all, [{ t: 'crop', x: spot[0] + 1, y: spot[1], c: ['wheat', 0, 0] }]);
  const watered = world.act(p.id, (now += 500), -1);
  assert.deepEqual(watered.all, [{ t: 'crop', x: spot[0] + 1, y: spot[1], c: ['wheat', 0, 1] }]);

  // 翌日になると育った知らせが出る
  now += DAY_REAL_MS;
  const msgs = world.update(now);
  assert.deepEqual(msgs, [{ t: 'crop', x: spot[0] + 1, y: spot[1], c: ['wheat', 1, 0] }]);

  // 保存して別のワールドに読み込む
  const saved = JSON.parse(JSON.stringify(world.serializeWorld()));
  const again = new World({ defaultJob: 'citizen', wildlife: false, seed: 42 });
  again.loadWorld(saved);
  assert.deepEqual(again.farm.cropAt(spot[0] + 1, spot[1]), { c: 'wheat', s: 1, w: false });
  assert.equal(again.terrain.tileAt(spot[0] + 1, spot[1]), T.FARMLAND);
});
