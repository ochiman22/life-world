// 攻撃・犯罪・走るのテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { World } from '../server/World.js';
import { createServer } from '../server/index.js';
import { MemoryStore } from '../server/store/MemoryStore.js';
import { CRIME_MS, HAND_DAMAGE, isCriminal } from '../src/shared/combat.js';
import { PROTOCOL_VERSION } from '../src/shared/protocol.js';
import { TILE_SIZE, PLAYER_SPEED_TILES, RUN_MULTIPLIER } from '../src/shared/constants.js';
import { T } from '../src/shared/terrain.js';

/** 安全地帯の外の、まわりが歩ける場所（2人を横に並べる） */
function wildPair(world) {
  const t = world.terrain;
  for (let ty = 60; ty < 200; ty++) {
    for (let tx = 60; tx < 200; tx++) {
      let ok = true;
      for (let d = -1; d <= 3 && ok; d++) for (let e = -1; e <= 1 && ok; e++) if (t.isSolid(tx + d, ty + e)) ok = false;
      const x = tx * TILE_SIZE + 8;
      const y = ty * TILE_SIZE + 8;
      if (ok && !world.isSafeAt({ x, y }) && !world.isSafeAt({ x: x + 30, y })) return { x, y };
    }
  }
  throw new Error('no spot');
}

function setup() {
  const world = new World({ defaultJob: 'citizen', wildlife: false, seed: 42 });
  let now = 1_000_000;
  world.now = () => now;
  const a = world.join({ accountId: 'alice' });
  const b = world.join({ accountId: 'bob' });
  const s = wildPair(world);
  Object.assign(a, { x: s.x, y: s.y, facing: 'right' });
  Object.assign(b, { x: s.x + 13, y: s.y, facing: 'left' });
  return { world, a, b, tick: (ms) => (now += ms), get now() { return now; } };
}

test('攻撃：目の前の人に当たり、罪のない人を攻撃すると犯罪者になる', () => {
  const { world, a, b, tick } = setup();
  const out = world.attack(a.id, tick(1000));
  assert.deepEqual(out.all, [{ t: 'hit', id: b.id, by: a.id, d: HAND_DAMAGE }]);
  assert.equal(b.stats.hp, 100 - HAND_DAMAGE);
  assert.ok(isCriminal(a, world.now()));
  assert.ok(Math.abs(a.criminalUntil - (world.now() + CRIME_MS.assault)) < 2);
  // 間隔を守らない連打は無効
  assert.deepEqual(world.attack(a.id, tick(100)).all, []);
  // 犯罪者を攻撃しても罪にならない（正当防衛）
  world.attack(b.id, tick(1000));
  assert.equal(isCriminal(b, world.now()), false);
  // snapshot に犯罪者の印が出る
  const snap = world.buildSnapshots().get(b.id);
  assert.equal(snap.p.find((r) => r[0] === a.id)[6], 1);
  assert.equal(world.buildSnapshots().get(a.id).cr, 1);
});

test('攻撃：武器で強くなり、体力が0になると殺されて人生が終わる（殺人は2時間の犯罪者）', () => {
  const { world, a, b, tick } = setup();
  a.inv.slots[3] = { id: 'knife', n: 1 };
  let deaths = [];
  for (let i = 0; i < 10 && !deaths.length; i++) deaths = world.attack(a.id, tick(700), 3).deaths;
  assert.equal(deaths.length, 1);
  assert.equal(deaths[0].cause, 'killed');
  assert.equal(world.players.has(b.id), false);
  assert.ok(a.criminalUntil >= world.now() + CRIME_MS.murder - 2);
});

test('攻撃：公共拠点（安全地帯）の中では攻撃できない', () => {
  const { world, a, b, tick } = setup();
  const o = world.terrain.outposts[0];
  Object.assign(a, { x: o.tx * TILE_SIZE + 8, y: (o.ty + 2) * TILE_SIZE + 8, facing: 'right' });
  Object.assign(b, { x: a.x + 13, y: a.y });
  const out = world.attack(a.id, tick(1000));
  assert.deepEqual(out.self, [{ t: 'notice', c: 'safe_zone' }]);
  assert.equal(b.stats.hp, 100);
  assert.equal(isCriminal(a, world.now()), false);
});

test('走る：歩くより速く、スタミナが尽きると歩きに戻る', () => {
  const { world, a } = setup();
  const walkSpeed = PLAYER_SPEED_TILES * TILE_SIZE;
  const start = a.x;
  world.setInput(a.id, 1, 0, undefined, undefined, 1);
  world.tick(0.1);
  assert.ok(Math.abs(a.x - start - walkSpeed * RUN_MULTIPLIER * 0.1) < 0.01);
  assert.ok(a.stats.stamina < 100);
  // 走り続けるとスタミナが0になり、歩きの速さになる
  for (let i = 0; i < 80 && a.stats.stamina > 0; i++) { a.x = start; world.tick(0.1); }
  assert.equal(a.stats.stamina, 0);
  assert.equal(a.stats.exhausted, true);
  const x0 = a.x;
  world.tick(0.1);
  assert.ok(Math.abs(a.x - x0 - walkSpeed * 0.1) < 0.01);
  // 止まって休むと回復する
  world.setInput(a.id, 0, 0);
  for (let i = 0; i < 40; i++) world.tick(0.1);
  assert.ok(a.stats.stamina > 25 && !a.stats.exhausted);
});

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    ws.inbox = [];
    ws.all = [];
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); ws.inbox.push(m); ws.all.push(m); });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}
async function waitFor(ws, pred, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const i = ws.inbox.findIndex(pred);
    if (i >= 0) return ws.inbox.splice(0, i + 1)[i];
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timeout');
}
async function login(port, token) {
  const ws = await connect(port);
  ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token }));
  const first = await waitFor(ws, (m) => m.t === 'welcome' || m.t === 'dead');
  const issued = ws.all.find((m) => m.t === 'token');
  return { ws, first, token: token || (issued && issued.token) };
}

test('眠っているキャラも殺せる。次にログインすると死亡画面（他のプレイヤーに殺された）', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, store: new MemoryStore(), log: () => {} });
  try {
    const a = await login(srv.port);
    const b = await login(srv.port);
    const pa = srv.world.players.get(a.first.id);
    const pb = srv.world.players.get(b.first.id);
    const s = wildPair(srv.world);
    Object.assign(pb, { x: s.x + 13, y: s.y });
    b.ws.close(); // 安全地帯の外でログアウト → 眠って残る
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(pb.online, false);
    Object.assign(pa, { x: s.x, y: s.y, facing: 'right' });
    pa.inv.slots[2] = { id: 'knife', n: 1 };
    for (let i = 0; i < 6; i++) {
      a.ws.send(JSON.stringify({ t: 'atk', s: 2 }));
      await new Promise((r) => setTimeout(r, 650));
    }
    assert.equal(srv.world.players.has(pb.id), false);
    await new Promise((r) => setTimeout(r, 100));
    const back = await login(srv.port, b.token);
    assert.equal(back.first.t, 'dead');
    assert.equal(back.first.cause, 'killed');
    a.ws.close();
    back.ws.close();
  } finally {
    await srv.close();
  }
});

test('走りながら：画面で狙った相手は、通信の遅れの分まで離れていても当たる。遠すぎる相手には当たらない', () => {
  const world = new World({ seed: 42, defaultJob: 'citizen', wildlife: false });
  const a = world.join({ accountId: 'alice' });
  const b = world.join({ accountId: 'bob' });
  const t = world.terrain;
  let spot = null;
  for (let y = 40; y < 250 && !spot; y++) for (let x = 40; x < 250 && !spot; x++) {
    if ([0, 1, 2, 3].every((d) => t.tileAt(x + d, y) === T.GRASS) && !world.isSafeAt({ x: x * 16, y: y * 16 })) spot = [x, y];
  }
  Object.assign(a, { x: spot[0] * 16 + 8, y: spot[1] * 16 + 8, facing: 'down' });
  Object.assign(b, { x: a.x + 45, y: a.y }); // サーバーの位置では届かない（45px）
  assert.equal(world.attack(a.id, 1_000_000, -1).all.length, 0);
  // 画面では右を向いて目の前にいた（tg と f を送る）→ 当たる
  const out = world.attack(a.id, 1_001_000, -1, { tg: b.id, f: 'right' });
  assert.equal(out.all[0].id, b.id);
  assert.equal(a.facing, 'right');
  // 遠すぎる（80px）ならうそとみなして当たらない
  b.x = a.x + 80;
  assert.equal(world.attack(a.id, 1_002_000, -1, { tg: b.id, f: 'right' }).all.length, 0);
});
