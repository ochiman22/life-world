// ハンター・発明家：動物・ゾンビ・銃・乗り物・焼き肉
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/World.js';
import { T } from '../src/shared/terrain.js';
import { addItem, countItem } from '../src/shared/inventory.js';
import { craft } from '../src/shared/crafting.js';
import { createInventory } from '../src/shared/inventory.js';
import { DAY_REAL_MS } from '../src/shared/time.js';

const NOON = 1000 * DAY_REAL_MS + DAY_REAL_MS / 2;
const MIDNIGHT = 1000 * DAY_REAL_MS + 1000;

/** 安全地帯の外の、横に長い草地 */
function field(world, len = 12) {
  const t = world.terrain;
  for (let y = 40; y < 250; y++) for (let x = 40; x < 240; x++) {
    let ok = true;
    for (let d = -1; d <= len && ok; d++) for (let e = -1; e <= 1 && ok; e++) if (t.tileAt(x + d, y + e) !== T.GRASS) ok = false;
    if (ok && !world.isSafeAt({ x: x * 16, y: y * 16 }) && !world.isSafeAt({ x: (x + len) * 16, y: y * 16 })) return { x: x * 16 + 8, y: y * 16 + 8 };
  }
  throw new Error('no field');
}
function make(world, job) {
  const p = world.join({ accountId: job + Math.random() });
  world.pickJob(p.id, job);
  return p;
}

test('動物は最初から世界にいて、近くに人がいると動く', () => {
  const world = new World({ seed: 42 });
  world.now = () => NOON;
  const n = world.wildlife.animals.size;
  assert.ok(n >= 80, `動物の数 ${n}`);
  const p = make(world, 'citizen');
  const a = [...world.wildlife.animals.values()].find((x) => x.kind === 'deer');
  Object.assign(p, { x: a.x + 40, y: a.y }); // シカのすぐ近く → 逃げる
  const x0 = a.x;
  for (let i = 0; i < 20; i++) world.tick(0.05);
  assert.ok(a.x < x0, 'シカは人から離れる方向へ逃げる');
  const snap = world.buildSnapshots().get(p.id);
  assert.ok(snap.a.some((r) => r[0] === a.id && r[1] === 1));
});

test('素手でうさぎを倒すと、生肉と毛皮が手に入る。ハンターは肉+1', () => {
  for (const job of ['citizen', 'hunter']) {
    const world = new World({ seed: 42, wildlife: false });
    world.now = () => NOON;
    const p = make(world, job);
    const f = field(world);
    Object.assign(p, { x: f.x, y: f.y, facing: 'right' });
    const r = world.wildlife.spawn('rabbit', f.x + 13, f.y + 2);
    let t = 1_000_000;
    const self = [];
    for (let i = 0; i < 3 && world.wildlife.animals.has(r.id); i++) {
      r.x = f.x + 13; r.y = f.y + 2;
      self.push(...world.attack(p.id, (t += 1000)).self);
    }
    assert.ok(!self.some((m) => m.c === 'inv_full'), '空きがあるのに「いっぱい」と出ない');
    assert.ok(self.some((m) => m.t === 'gain' && m.i === 'raw_meat'));
    assert.ok(!world.wildlife.animals.has(r.id), 'うさぎは倒れる');
    assert.equal(countItem(p.inv, 'raw_meat'), job === 'hunter' ? 2 : 1);
    assert.equal(countItem(p.inv, 'hide'), 1);
    assert.equal(world.wildlife.respawn.length, 1, 'しばらくすると別の場所に現れる');
    assert.ok(!(p.criminalUntil > 0), '動物を倒しても罪にならない');
  }
});

test('イノシシは攻撃されると追いかけて噛みつく。噛まれて死ぬと死因は「動物」', () => {
  const world = new World({ seed: 42, wildlife: false });
  world.now = () => NOON;
  const p = make(world, 'citizen');
  const f = field(world);
  Object.assign(p, { x: f.x, y: f.y, facing: 'right' });
  const b = world.wildlife.spawn('boar', f.x + 13, f.y);
  world.attack(p.id, NOON);
  assert.equal(b.mode, 'chase');
  let now = NOON;
  world.now = () => now;
  p.stats.hp = 15;
  let deaths = [];
  for (let i = 0; i < 80 && !deaths.length; i++) { now += 50; deaths = world.tick(0.05); }
  assert.equal(deaths.length, 1);
  assert.equal(deaths[0].cause, 'animal');
  assert.ok(!world.players.has(p.id));
});

test('ゾンビは夜だけ人の近くに現れ、朝になると消える。安全地帯には入らない', () => {
  const world = new World({ seed: 42, wildlife: false });
  const p = make(world, 'citizen');
  const f = field(world);
  Object.assign(p, { x: f.x, y: f.y });
  world.now = () => MIDNIGHT;
  world.tick(0.05);
  const zs = [...world.wildlife.animals.values()].filter((a) => a.kind === 'zombie');
  assert.equal(zs.length, 1);
  assert.ok(Math.hypot(zs[0].x - p.x, zs[0].y - p.y) > 13 * 16);
  world.now = () => NOON;
  world.tick(0.05);
  assert.equal([...world.wildlife.animals.values()].filter((a) => a.kind === 'zombie').length, 0);
});

test('猟銃：弾を使って遠くの相手に当たる。弾がなければ撃てない。壁で止まる', () => {
  const world = new World({ seed: 42, wildlife: false });
  world.now = () => NOON;
  const p = make(world, 'citizen');
  const q = make(world, 'citizen');
  const f = field(world);
  Object.assign(p, { x: f.x, y: f.y, facing: 'right' });
  Object.assign(q, { x: f.x + 16 * 6, y: f.y });
  addItem(p.inv, 'rifle', 1);
  const slot = p.inv.slots.findIndex((s) => s && s.id === 'rifle');
  assert.deepEqual(world.attack(p.id, 1_000_000, slot).self, [{ t: 'notice', c: 'no_ammo', i: 'ammo' }]);
  addItem(p.inv, 'ammo', 3);
  const out = world.attack(p.id, 1_010_000, slot);
  assert.equal(out.all[0].t, 'shot');
  assert.deepEqual(out.all[1], { t: 'hit', id: q.id, by: p.id, d: 30 });
  assert.equal(countItem(p.inv, 'ammo'), 2);
  assert.ok(p.criminalUntil > 0, '人を撃つと犯罪者');
  // 間に壁
  const tx = Math.floor((f.x + 40) / 16);
  world.terrain.setTile(tx, Math.floor((f.y - 8) / 16), T.STONE_WALL);
  const blocked = world.attack(p.id, 1_020_000, slot);
  assert.equal(blocked.all.length, 1);
  assert.ok(blocked.all[0].x2 < q.x - 20);
});

test('グレネード：爆発でまわりの全員にダメージ', () => {
  const world = new World({ seed: 42, wildlife: false });
  world.now = () => NOON;
  const p = make(world, 'hunter');
  const q = make(world, 'citizen');
  const f = field(world);
  Object.assign(p, { x: f.x, y: f.y, facing: 'right' });
  Object.assign(q, { x: f.x + 16 * 4, y: f.y });
  const r1 = world.wildlife.spawn('rabbit', f.x + 16 * 4 + 14, f.y + 6);
  addItem(p.inv, 'grenade_launcher', 1);
  addItem(p.inv, 'grenade', 2);
  const slot = p.inv.slots.findIndex((s) => s && s.id === 'grenade_launcher');
  const out = world.attack(p.id, 1_000_000, slot);
  assert.equal(out.all[0].b, 1);
  const hits = out.all.filter((m) => m.t === 'hit').map((m) => m.id);
  assert.ok(hits.includes(q.id) && hits.includes(r1.id));
  assert.equal(out.all.find((m) => m.id === q.id).d, 50); // 40 × ハンター1.25
});

test('職業専用のクラフト：猟銃はハンターだけ、自転車は発明家だけ', () => {
  const inv = createInventory();
  addItem(inv, 'iron_ore', 20); addItem(inv, 'wood', 20); addItem(inv, 'fiber', 5);
  assert.equal(craft(inv, 'rifle', { nearBench: true, job: 'citizen' }).reason, 'job_only');
  assert.equal(craft(inv, 'rifle', { nearBench: true, job: 'hunter' }).ok, true);
  assert.equal(craft(inv, 'bicycle', { nearBench: true, job: 'hunter' }).reason, 'job_only');
  assert.equal(craft(inv, 'bicycle', { nearBench: true, job: 'inventor' }).ok, true);
});

test('乗り物：自転車を手に持つと速い。車は燃料を使い、なければ歩く速さ', () => {
  const world = new World({ seed: 42, wildlife: false });
  world.now = () => NOON;
  const p = make(world, 'citizen');
  const f = field(world, 14);
  const ride = (item) => {
    Object.assign(p, { x: f.x, y: f.y });
    const slot = item ? p.inv.slots.findIndex((s) => s && s.id === item) : -1;
    world.setHeld(p.id, slot);
    world.setInput(p.id, 1, 0);
    for (let i = 0; i < 10; i++) world.tick(0.05);
    world.setInput(p.id, 0, 0);
    return p.x - f.x;
  };
  addItem(p.inv, 'bicycle', 1);
  addItem(p.inv, 'car', 1);
  const walk = ride(null);
  const bike = ride('bicycle');
  assert.ok(Math.abs(bike / walk - 1.8) < 0.05, `自転車 ${bike / walk}`);
  assert.equal(p.vehicle, 1);
  const noFuel = ride('car');
  assert.ok(Math.abs(noFuel / walk - 1) < 0.05, '燃料がないと歩く速さ');
  assert.deepEqual(world.takePrivate(), [[p.id, { t: 'notice', c: 'no_fuel' }]]);
  addItem(p.inv, 'fuel', 1);
  const car = ride('car');
  assert.ok(Math.abs(car / walk - 2.8) < 0.05, `車 ${car / walk}`);
  assert.equal(countItem(p.inv, 'fuel'), 0);
  assert.ok(p.fuelSec > 85);
  const snap = world.buildSnapshots().get(p.id);
  assert.equal(snap.you[4], 2);
});

test('焚き火の前で生肉を持って「焼く」と焼き肉になる。岩からときどき鉄鉱石', async () => {
  const { performAction } = await import('../src/shared/actions.js');
  const { Farm } = await import('../src/shared/farming.js');
  const world = new World({ seed: 42, wildlife: false });
  const f = field(world);
  const inv = createInventory();
  addItem(inv, 'raw_meat', 3);
  const tx = Math.floor(f.x / 16) + 1;
  const ty = Math.floor(f.y / 16);
  world.terrain.setTile(tx, ty, T.CAMPFIRE);
  const r = performAction({
    terrain: world.terrain, farm: new Farm(), structures: new Map(), remaining: new Map(), inv,
    stats: { hp: 100, food: 50, water: 50 }, x: f.x, y: f.y, facing: 'right', held: 'raw_meat', day: 0,
  });
  assert.deepEqual(r.notices, [{ c: 'cooked', i: 'cooked_meat' }]);
  assert.equal(countItem(inv, 'cooked_meat'), 3);
  // 鉄鉱石
  let iron = 0;
  for (let i = 0; i < 200; i++) {
    world.terrain.setTile(tx, ty, T.BOULDER);
    const inv2 = createInventory();
    performAction({
      terrain: world.terrain, farm: new Farm(), structures: new Map(), remaining: new Map(), inv: inv2,
      stats: { hp: 100, food: 50, water: 50 }, x: f.x, y: f.y, facing: 'right', held: null, day: 0, rng: Math.random,
    });
    iron += countItem(inv2, 'iron_ore');
  }
  assert.ok(iron > 15 && iron < 70, `鉄鉱石 ${iron}/200`);
});

test('狙いの補助：銃は向いている方向の斜めにいる相手も狙う。近接は少し横でも当たる', () => {
  const world = new World({ seed: 42, wildlife: false });
  world.now = () => NOON;
  const p = make(world, 'citizen');
  const f = field(world, 14);
  Object.assign(p, { x: f.x, y: f.y, facing: 'right' });
  const r = world.wildlife.spawn('deer', f.x + 16 * 10, f.y + 16 * 3); // 右に10マス・下に3マス
  addItem(p.inv, 'rifle', 1);
  addItem(p.inv, 'ammo', 5);
  const slot = p.inv.slots.findIndex((s) => s && s.id === 'rifle');
  const out = world.attack(p.id, 1_000_000, slot);
  assert.ok(out.all.some((m) => m.t === 'hit' && m.id === r.id), '斜めのシカに当たる');
  // 後ろの相手は狙わない
  const back = world.wildlife.spawn('deer', f.x - 16 * 3, f.y);
  const out2 = world.attack(p.id, 1_010_000, slot);
  assert.ok(!out2.all.some((m) => m.t === 'hit' && m.id === back.id));
  // 近接：右向きで、右下に少しずれた相手にも当たる
  const q = make(world, 'citizen');
  Object.assign(q, { x: f.x + 14, y: f.y + 9 });
  const out3 = world.attack(p.id, 1_020_000, -1);
  assert.ok(out3.all.some((m) => m.t === 'hit' && m.id === q.id));
});
