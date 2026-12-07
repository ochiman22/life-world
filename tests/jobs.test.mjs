// 職業：選ぶまで動けない・上限・能力・犯罪者の札の見え方
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/World.js';
import { createServer } from '../server/index.js';
import { MemoryStore } from '../server/store/MemoryStore.js';
import { T } from '../src/shared/terrain.js';
import { JOBS } from '../src/shared/jobs.js';
import WebSocket from 'ws';
import { PROTOCOL_VERSION } from '../src/shared/protocol.js';

/** 安全地帯の外で、2人が向き合える草地に置く */
function face(world, a, b) {
  const t = world.terrain;
  for (let y = 40; y < 250; y++) for (let x = 40; x < 250; x++) {
    if ([0, 1].every((d) => t.tileAt(x + d, y) === T.GRASS)) {
      Object.assign(a, { x: x * 16 + 8, y: y * 16 + 8, facing: 'right' });
      Object.assign(b, { x: x * 16 + 21, y: y * 16 + 8, facing: 'left' });
      if (!world.isSafeAt(a) && !world.isSafeAt(b)) return;
    }
  }
}

test('職業：選ぶまでは動けず攻撃もできない。ない職業は選べない', () => {
  const world = new World({ seed: 42, wildlife: false });
  const a = world.join({ accountId: 'a' });
  assert.equal(a.job, null);
  const x0 = a.x;
  world.setInput(a.id, 1, 0);
  world.tick(1);
  assert.equal(a.x, x0);
  assert.deepEqual(world.pickJob(a.id, 'nope')[0], { t: 'notice', c: 'job_full' });
  assert.deepEqual(world.pickJob(a.id, 'farmer'), [{ t: 'job', j: 'farmer' }]);
  assert.deepEqual(world.pickJob(a.id, 'killer'), []); // 一度決めたら変えられない
  assert.equal(world.serializePlayer(a).job, 'farmer');
});

test('職業：キラーは1サーバー10人まで（眠っている体も数える）', () => {
  const world = new World({ seed: 42, wildlife: false });
  for (let i = 0; i < JOBS.killer.cap; i++) {
    const p = world.join({ accountId: 'k' + i });
    assert.equal(world.pickJob(p.id, 'killer')[0].t, 'job');
    if (i === 0) world.sleep(p.id);
  }
  const late = world.join({ accountId: 'late' });
  const r = world.pickJob(late.id, 'killer');
  assert.equal(r[0].c, 'job_full');
  const board = new Map(r[1].b.map(([id, n, cap]) => [id, [n, cap]]));
  assert.deepEqual(board.get('killer'), [10, 10]);
  assert.equal(world.pickJob(late.id, 'police')[0].t, 'job');
});

test('キラーの罪の札は警官にしか見えない。キラー以外の罪は全員に見える', () => {
  const world = new World({ seed: 42, wildlife: false });
  const make = (acc, job) => { const p = world.join({ accountId: acc }); world.pickJob(p.id, job); return p; };
  const killer = make('k', 'killer');
  const victim = make('v', 'citizen');
  const cop = make('c', 'police');
  const citizen = make('z', 'citizen');
  face(world, killer, victim);
  for (const p of [cop, citizen]) Object.assign(p, { x: killer.x - 40, y: killer.y });
  world.now = () => 1_000_000;
  const out = world.attack(killer.id, 1_000_000);
  assert.equal(out.all[0].d, 12); // 素手8 × 1.5
  const snaps = world.buildSnapshots();
  const tagOf = (viewer) => snaps.get(viewer.id).p.find((r) => r[0] === killer.id)[6];
  assert.equal(tagOf(cop), 1);
  assert.equal(tagOf(citizen), 0);
  assert.equal(tagOf(victim), 0);
  assert.equal(snaps.get(killer.id).cr, 2);

  // 市民が罪のない人を攻撃すると、全員に見える
  face(world, citizen, cop);
  for (const p of [killer, victim]) Object.assign(p, { x: citizen.x - 60, y: citizen.y });
  world.attack(citizen.id, 1_000_000);
  const s2 = world.buildSnapshots();
  assert.equal(s2.get(victim.id).p.find((r) => r[0] === citizen.id)[6], 1);
  assert.equal(s2.get(citizen.id).cr, 1);
});

test('警官は犯罪者に1.5倍。市民は減りが遅い。農家は収穫2倍', () => {
  const world = new World({ seed: 42, wildlife: false });
  const make = (acc, job) => { const p = world.join({ accountId: acc }); world.pickJob(p.id, job); return p; };
  const cop = make('c', 'police');
  const crook = make('x', 'citizen');
  face(world, cop, crook);
  crook.criminalUntil = Date.now() + 60_000;
  assert.equal(world.attack(cop.id, Date.now()).all[0].d, 12);
  assert.ok(!(cop.criminalUntil > Date.now()), '犯罪者を攻撃しても罪にならない');

  const c = make('m', 'citizen');
  const f = make('f', 'farmer');
  for (const p of [c, f]) Object.assign(p, { x: 99999, y: 99999 });
  world.tick(1); world.tick(1);
  assert.ok(c.stats.food > f.stats.food);
});

test('通信：職業を選ぶまでは選択画面の情報が届き、選ぶと job が返る', async () => {
  const srv = await createServer({ port: 0, wildlife: false, store: new MemoryStore(), log: () => {} });
  const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
  const msgs = [];
  const waitFor = (pred) => new Promise((res) => {
    const hit = msgs.find(pred); if (hit) return res(hit);
    ws.on('message', (d) => { const m = JSON.parse(d); if (pred(m)) res(m); });
  });
  ws.on('message', (d) => msgs.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION }));
  const w = await waitFor((m) => m.t === 'welcome');
  assert.equal(w.job, null);
  assert.ok(w.jobs.some(([id]) => id === 'killer'));
  ws.send(JSON.stringify({ t: 'job', j: 'police' }));
  assert.deepEqual(await waitFor((m) => m.t === 'job'), { t: 'job', j: 'police' });
  ws.close();
  await srv.close();
});
