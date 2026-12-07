// クラフトと建築のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { Terrain, T, isSolidTile } from '../src/shared/terrain.js';
import { Farm } from '../src/shared/farming.js';
import { performAction, frontAction } from '../src/shared/actions.js';
import { craft, nearWorkbench } from '../src/shared/crafting.js';
import { createInventory, addItem, countItem } from '../src/shared/inventory.js';
import { createStats } from '../src/shared/survival.js';
import { mulberry32 } from '../src/shared/random.js';
import { World } from '../server/World.js';
import { TILE_SIZE } from '../src/shared/constants.js';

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
    terrain, farm: new Farm(), structures: new Map(), remaining: new Map(), inv: createInventory(),
    stats: createStats(), x: 10 * TILE_SIZE + 8, y: 10 * TILE_SIZE + 8, facing: 'right', day: 1,
    rng: mulberry32(1), held: null, me: 'alice', isOccupied: () => false, ...extra,
  };
}

test('クラフト：材料が足りれば作れ、作業台が必要なものは近くでだけ作れる', () => {
  const inv = createInventory();
  assert.equal(craft(inv, 'hoe', { nearBench: false }).reason, 'no_materials');
  addItem(inv, 'wood', 10);
  addItem(inv, 'stone', 5);
  addItem(inv, 'fiber', 2);
  const r = craft(inv, 'hoe', { nearBench: false });
  assert.deepEqual([r.ok, r.item], [true, 'hoe']);
  assert.deepEqual([countItem(inv, 'wood'), countItem(inv, 'stone'), countItem(inv, 'fiber')], [8, 3, 0]);
  assert.equal(craft(inv, 'wood_wall', { nearBench: false }).reason, 'need_bench');
  assert.equal(craft(inv, 'wood_wall', { nearBench: true }).ok, true);
  assert.equal(craft(inv, 'nothing', { nearBench: true }).reason, 'unknown');

  const t = fakeTerrain([[12, 10, T.WORKBENCH]]);
  assert.equal(nearWorkbench(t, 10 * 16 + 8, 10 * 16 + 8), true);
  assert.equal(nearWorkbench(t, 30 * 16, 30 * 16), false);
});

test('建築：置く → 通れなくなる → 自分は壊して回収できる、他人は壊せない', () => {
  const t = fakeTerrain();
  const p = person(t, { held: 'wood_wall' });
  addItem(p.inv, 'wood_wall', 2);
  assert.equal(frontAction(p).kind, 'place');
  const placed = performAction(p);
  assert.deepEqual(placed.tiles, [[11, 10, T.WOOD_WALL]]);
  assert.equal(countItem(p.inv, 'wood_wall'), 1);
  assert.ok(isSolidTile(t.tileAt(11, 10)));

  // 他人（素手）は壊せない
  const bob = { ...p, me: 'bob', held: null, inv: createInventory() };
  assert.equal(frontAction(bob).kind, 'break');
  assert.deepEqual(performAction(bob).notices, [{ c: 'not_yours' }]);
  assert.equal(t.tileAt(11, 10), T.WOOD_WALL);

  // 建材を持っていると壊さない（間違えて壊さないように）
  assert.notEqual(frontAction(p).kind, 'break');

  // 自分は素手で壊せ、アイテムが戻り、元の地面に戻る
  const mine = { ...p, held: null };
  const broken = performAction(mine);
  assert.deepEqual(broken.tiles, [[11, 10, T.GRASS]]);
  assert.equal(countItem(p.inv, 'wood_wall'), 2);
});

test('建築：人が立っているマスや水の上には置けない。床の上の壁を壊すと床が残る', () => {
  const t = fakeTerrain([[11, 10, T.SEA]]);
  const p = person(t, { held: 'wood_floor' });
  addItem(p.inv, 'wood_floor', 2);
  addItem(p.inv, 'stone_wall', 1);
  assert.notEqual(frontAction(p).kind, 'place'); // 海には置けない

  t.setTile(11, 10, T.GRASS);
  assert.deepEqual(performAction({ ...p, isOccupied: () => true }).notices, [{ c: 'cant_place' }]);
  performAction(p); // 床
  performAction({ ...p, held: 'stone_wall' }); // 床の上に石の壁
  assert.equal(t.tileAt(11, 10), T.STONE_WALL);
  performAction({ ...p, held: null }); // 壁を壊す
  assert.equal(t.tileAt(11, 10), T.WOOD_FLOOR);
  performAction({ ...p, held: null }); // 床を壊す
  assert.equal(t.tileAt(11, 10), T.GRASS);
  assert.equal(countItem(p.inv, 'wood_floor'), 2);
  assert.equal(countItem(p.inv, 'stone_wall'), 1);
});

test('道具：斧は木材2倍、じょうろは水5つ、木の器で海水をくみ焚き火で煮沸', () => {
  const t = fakeTerrain([[11, 10, T.TREE]]);
  const p = person(t, { held: 'axe' });
  performAction(p);
  assert.equal(countItem(p.inv, 'wood'), 2);

  t.setTile(11, 10, T.RIVER);
  performAction({ ...p, held: 'watering_can' });
  assert.equal(countItem(p.inv, 'water'), 5);

  t.setTile(11, 10, T.SEA);
  assert.equal(frontAction({ ...p, held: null }).kind, 'salt');
  performAction({ ...p, held: 'bowl' });
  performAction({ ...p, held: 'bowl' });
  assert.equal(countItem(p.inv, 'saltwater'), 2);

  t.setTile(11, 10, T.CAMPFIRE);
  assert.equal(frontAction({ ...p, held: 'saltwater' }).kind, 'boil');
  performAction({ ...p, held: 'saltwater' });
  assert.equal(countItem(p.inv, 'saltwater'), 0);
  assert.equal(countItem(p.inv, 'water'), 7);
});

test('サーバー：クラフト・置く・壊すと、建物の持ち主を保存して読み込める', () => {
  const world = new World({ defaultJob: 'citizen', wildlife: false, seed: 42 });
  const p = world.join({ accountId: 'alice' });
  const t = world.terrain;
  let spot = null;
  for (let y = 60; y < 200 && !spot; y++) {
    for (let x = 60; x < 200 && !spot; x++) {
      if (t.tileAt(x + 1, y) === T.GRASS && !t.footBlocked(x * 16 + 8, y * 16 + 8)) spot = [x, y];
    }
  }
  Object.assign(p, { x: spot[0] * 16 + 8, y: spot[1] * 16 + 8, facing: 'right' });
  addItem(p.inv, 'wood', 6);
  const made = world.craft(p.id, 'workbench');
  assert.equal(made[1].i, 'workbench');
  const slot = p.inv.slots.findIndex((s) => s && s.id === 'workbench');
  const placed = world.act(p.id, 10000, slot);
  assert.deepEqual(placed.all, [{ t: 'tile', x: spot[0] + 1, y: spot[1], v: T.WORKBENCH }]);
  assert.equal(world.craft(p.id, 'bowl')[0].c, 'no_materials'); // 作業台の近くなので「材料不足」

  const saved = JSON.parse(JSON.stringify(world.serializeWorld()));
  const again = new World({ defaultJob: 'citizen', wildlife: false, seed: 42 });
  again.loadWorld(saved);
  assert.equal(again.terrain.tileAt(spot[0] + 1, spot[1]), T.WORKBENCH);
  assert.equal(again.structures.get(`${spot[0] + 1},${spot[1]}`).owner, 'alice');
});
