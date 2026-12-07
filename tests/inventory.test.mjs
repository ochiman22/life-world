// 持ち物の入れ替え・装備欄
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInventory, addItem, moveItem, WEAPON_SLOT } from '../src/shared/inventory.js';
import { World } from '../server/World.js';
import { T } from '../src/shared/terrain.js';

test('持ち物：入れ替え・空いた枠へ移動・同じアイテムは積み重ねる', () => {
  const inv = createInventory();
  inv.slots[0] = { id: 'wood', n: 5 };
  inv.slots[1] = { id: 'stone', n: 3 };
  assert.ok(moveItem(inv, 0, 1).ok);
  assert.deepEqual(inv.slots.slice(0, 2), [{ id: 'stone', n: 3 }, { id: 'wood', n: 5 }]);
  assert.ok(moveItem(inv, 1, 10).ok);
  assert.equal(inv.slots[1], null);
  assert.deepEqual(inv.slots[10], { id: 'wood', n: 5 });
  inv.slots[2] = { id: 'wood', n: 97 };
  assert.ok(moveItem(inv, 10, 2).ok); // 99まで積んで残りは元の枠
  assert.deepEqual(inv.slots[2], { id: 'wood', n: 99 });
  assert.deepEqual(inv.slots[10], { id: 'wood', n: 3 });
  assert.equal(moveItem(inv, 5, 6).reason, 'empty');
  assert.equal(moveItem(inv, 0, 99).reason, 'bad_slot');
});

test('装備欄：武器・道具だけ入る。装備と外す', () => {
  const inv = createInventory();
  addItem(inv, 'knife', 1);
  addItem(inv, 'bread', 2);
  assert.equal(moveItem(inv, 1, WEAPON_SLOT).reason, 'not_weapon');
  assert.ok(moveItem(inv, 0, WEAPON_SLOT).ok);
  assert.deepEqual(inv.weapon, { id: 'knife', n: 1 });
  assert.equal(inv.slots[0], null);
  // パンの枠と入れ替えようとしても、装備欄にパンは入らない
  assert.equal(moveItem(inv, WEAPON_SLOT, 1).reason, 'not_weapon');
  assert.ok(moveItem(inv, WEAPON_SLOT, 5).ok);
  assert.equal(inv.weapon, null);
  assert.deepEqual(inv.slots[5], { id: 'knife', n: 1 });
});

test('サーバー：装備した武器で攻撃する（手に何も持っていなくても）。保存して戻せる', () => {
  const world = new World({ seed: 42, defaultJob: 'citizen', wildlife: false });
  const a = world.join({ accountId: 'a' });
  const b = world.join({ accountId: 'b' });
  const t = world.terrain;
  let spot = null;
  for (let y = 40; y < 250 && !spot; y++) for (let x = 40; x < 250 && !spot; x++) {
    if (t.tileAt(x, y) === T.GRASS && t.tileAt(x + 1, y) === T.GRASS && !world.isSafeAt({ x: x * 16, y: y * 16 })) spot = [x, y];
  }
  Object.assign(a, { x: spot[0] * 16 + 8, y: spot[1] * 16 + 8, facing: 'right' });
  Object.assign(b, { x: spot[0] * 16 + 21, y: spot[1] * 16 + 8 });
  addItem(a.inv, 'knife', 1);
  assert.deepEqual(world.moveItem(a.id, 9, WEAPON_SLOT), []); // 空の枠からは動かせない
  assert.deepEqual(world.moveItem(a.id, 0, WEAPON_SLOT), [{ t: 'notice', c: 'not_weapon' }]); // パン
  const [inv] = world.moveItem(a.id, 1, WEAPON_SLOT);
  assert.deepEqual(inv.w, ['knife', 1]);
  const out = world.attack(a.id, 1_000_000, -1);
  assert.equal(out.all[0].d, 22);
  const data = world.serializePlayer(a);
  const again = world.restore(data, { charId: 'x', accountId: 'a2', online: true });
  assert.deepEqual(again.inv.weapon, { id: 'knife', n: 1 });
});
