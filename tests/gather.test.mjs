// 採集とインベントリのテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInventory, addItem, spaceFor, countItem, packInventory, unpackInventory } from '../src/shared/inventory.js';
import { tryGather, gatherTarget, Regrowth, GATHERABLE } from '../src/shared/gather.js';
import { Terrain, T } from '../src/shared/terrain.js';
import { World } from '../server/World.js';
import { TILE_SIZE } from '../src/shared/constants.js';

test('持ち物：同じアイテムは積み重なり、上限を超えると次の枠へ', () => {
  const inv = createInventory(3);
  assert.equal(addItem(inv, 'wood', 120), 120);
  assert.deepEqual(inv.slots[0], { id: 'wood', n: 99 });
  assert.deepEqual(inv.slots[1], { id: 'wood', n: 21 });
  assert.equal(addItem(inv, 'stone', 5), 5);
  assert.equal(countItem(inv, 'wood'), 120);
  assert.equal(spaceFor(inv, 'wood'), 78);
  assert.equal(addItem(inv, 'wood', 100), 78); // 入る分だけ
  assert.equal(addItem(inv, 'nothing', 1), 0);  // 知らないアイテムは入らない
  assert.deepEqual(unpackInventory(packInventory(inv)), inv);
});

/** テスト用の地形：指定したマスだけ種類を変える */
function fakeTerrain(tiles) {
  const t = new Terrain(1);
  const map = new Map(tiles.map(([x, y, v]) => [x + ',' + y, v]));
  t.tileAt = (x, y) => map.get(x + ',' + y) ?? T.GRASS;
  t.setTile = (x, y, v) => map.set(x + ',' + y, v);
  return t;
}

const at = (tx, ty) => ({ x: tx * TILE_SIZE + 8, y: ty * TILE_SIZE + 8 });

test('目の前のマス：向きによって変わる', () => {
  const p = at(10, 10);
  assert.deepEqual(gatherTarget(p.x, p.y, 'right'), { tx: 11, ty: 10 });
  assert.deepEqual(gatherTarget(p.x, p.y, 'left'), { tx: 9, ty: 10 });
  assert.deepEqual(gatherTarget(p.x, p.y, 'down'), { tx: 10, ty: 11 });
  assert.deepEqual(gatherTarget(p.x, p.y, 'up'), { tx: 10, ty: 9 });
});

test('木は3回で木材3つになり、森の地面に変わる', () => {
  const terrain = fakeTerrain([[11, 10, T.TREE]]);
  const remaining = new Map();
  const inv = createInventory();
  const ctx = { terrain, remaining, inv, ...at(10, 10), facing: 'right' };
  const yields = GATHERABLE[T.TREE].yields;
  for (let i = 0; i < yields - 1; i++) {
    const r = tryGather(ctx);
    assert.equal(r.ok, true);
    assert.equal(r.depleted, false);
  }
  const last = tryGather(ctx);
  assert.equal(last.depleted, true);
  assert.equal(terrain.tileAt(11, 10), T.FOREST);
  assert.equal(countItem(inv, 'wood'), yields);
  assert.equal(tryGather(ctx).reason, 'nothing'); // もう何もない
});

test('岩からは石が取れる。持ち物がいっぱいなら取れない', () => {
  const terrain = fakeTerrain([[10, 11, T.BOULDER]]);
  const inv = createInventory(1);
  addItem(inv, 'wood', 99);
  const ctx = { terrain, remaining: new Map(), inv, ...at(10, 10), facing: 'down' };
  assert.equal(tryGather(ctx).reason, 'full');
  inv.slots[0] = null;
  const r = tryGather(ctx);
  assert.equal(r.ok, true);
  assert.equal(r.item, 'stone');
});

test('取り尽くした資源は時間がたつと戻る。人がいたら待つ', () => {
  const terrain = fakeTerrain([[5, 5, T.FOREST]]);
  const g = new Regrowth();
  g.schedule(5, 5, T.TREE, 1000);
  assert.deepEqual(g.update(terrain, 500), []);
  assert.deepEqual(g.update(terrain, 1500, () => false), []); // 人がいる
  assert.equal(terrain.tileAt(5, 5), T.FOREST);
  assert.deepEqual(g.update(terrain, 1500 + 30000, () => true), [[5, 5, T.TREE]]);
  assert.equal(terrain.tileAt(5, 5), T.TREE);
});

test('マスの変化は記録され、元に戻ると記録から消える', () => {
  const t = new Terrain(42);
  let tree = null;
  for (let y = 0; y < 256 && !tree; y++) for (let x = 0; x < 256 && !tree; x++) if (t.tileAt(x, y) === T.TREE) tree = [x, y];
  t.setTile(tree[0], tree[1], T.FOREST);
  assert.deepEqual(t.listOverrides(), [[tree[0], tree[1], T.FOREST]]);
  t.setTile(tree[0], tree[1], T.TREE);
  assert.deepEqual(t.listOverrides(), []);
});

test('サーバー：採集の間隔を守らない連打は無視し、木を切り倒すと全員に知らせる', () => {
  const world = new World({ defaultJob: 'citizen', wildlife: false, seed: 42 });
  const p = world.join();
  // 木の左隣に立たせる
  let spot = null;
  const t = world.terrain;
  for (let y = 20; y < 236 && !spot; y++) {
    for (let x = 20; x < 236 && !spot; x++) {
      if (t.tileAt(x, y) === T.TREE && !t.isSolid(x - 1, y)) spot = [x - 1, y];
    }
  }
  Object.assign(p, at(spot[0], spot[1]), { facing: 'right' });

  let now = 10000;
  assert.equal(world.act(p.id, now).self.length, 2);   // 持ち物 + 表示
  assert.equal(world.act(p.id, now + 100).self.length, 0); // 速すぎる
  world.act(p.id, (now += 500));
  const last = world.act(p.id, (now += 500));
  assert.deepEqual(last.all, [{ t: 'tile', x: spot[0] + 1, y: spot[1], v: T.FOREST }]);
  assert.equal(countItem(p.inv, 'wood'), 3);

  // 再生の時間が来たら、元の木に戻る知らせが出る
  const regrow = world.update(now + GATHERABLE[T.TREE].regrowSec * 1000 + 1);
  assert.deepEqual(regrow, [{ t: 'tile', x: spot[0] + 1, y: spot[1], v: T.TREE }]);
});
