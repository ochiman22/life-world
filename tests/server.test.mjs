// サーバーのテスト（実行: npm test）
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer } from '../server/index.js';
import { World } from '../server/World.js';
import { mulberry32 } from '../src/shared/random.js';
import { PROTOCOL_VERSION, MAX_PLAYERS } from '../src/shared/protocol.js';
import { TILE_SIZE, PLAYER_SPEED_TILES } from '../src/shared/constants.js';
import { T } from '../src/shared/terrain.js';

const quiet = () => {};

/** 接続して、届いたメッセージを順にためておく */
function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    ws.inbox = [];
    ws.on('message', (d) => ws.inbox.push(JSON.parse(d.toString())));
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

async function waitFor(ws, pred, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const i = ws.inbox.findIndex(pred);
    if (i >= 0) return ws.inbox.splice(0, i + 1)[i];
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timeout');
}

/** 右へ20マス、上下1マスも含めて通れる場所を探す */
function findOpenRow(terrain) {
  for (let ty = 20; ty < 236; ty++) {
    for (let tx = 20; tx < 210; tx++) {
      let ok = true;
      for (let dx = 0; dx < 20 && ok; dx++) {
        for (let dy = -1; dy <= 1 && ok; dy++) if (terrain.isSolid(tx + dx, ty + dy)) ok = false;
      }
      if (ok) return { x: tx * TILE_SIZE + 8, y: ty * TILE_SIZE + 8 };
    }
  }
  throw new Error('open row not found');
}

async function join(port) {
  const ws = await connect(port);
  ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION }));
  const welcome = await waitFor(ws, (m) => m.t === 'welcome');
  return { ws, welcome };
}

test('参加するとサーバーがスポーン地点と外見を決めて返す', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, log: quiet });
  try {
    const { ws, welcome } = await join(srv.port);
    assert.equal(typeof welcome.id, 'string');
    assert.equal(typeof welcome.seed, 'number');
    assert.ok(welcome.you.x > 0 && welcome.you.look.skin);
    assert.equal(welcome.n, 1);
    ws.close();
  } finally {
    await srv.close();
  }
});

test('入力するとサーバー側で位置が進み、速度の上限を超えない', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, log: quiet });
  try {
    const { ws, welcome } = await join(srv.port);
    // 右に障害物のない場所へ移す（地形によって結果が変わらないように）
    const open = findOpenRow(srv.world.terrain);
    const p = srv.world.players.get(welcome.id);
    p.x = open.x; p.y = open.y;
    ws.send(JSON.stringify({ t: 'in', x: 99, y: 0 })); // 不正に大きい入力
    await new Promise((r) => setTimeout(r, 500));
    ws.inbox.length = 0; // 古い状態を捨てて、最新の状態を待つ
    const snap = await waitFor(ws, (m) => m.t === 's');
    const moved = snap.you[0] - open.x;
    const maxPossible = PLAYER_SPEED_TILES * TILE_SIZE * 0.8; // 0.8秒分を上限の目安に
    assert.ok(moved > 10, `動いていない: ${moved}`);
    assert.ok(moved < maxPossible, `速すぎる: ${moved}`);
    assert.equal(snap.you[2], 3); // 右向き
    ws.close();
  } finally {
    await srv.close();
  }
});

test('近くのプレイヤーは見え、離れると見えなくなる', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, log: quiet });
  try {
    const a = await join(srv.port);
    const b = await join(srv.port);
    const pa = srv.world.players.get(a.welcome.id);
    const pb = srv.world.players.get(b.welcome.id);
    pa.x = 1000; pa.y = 1000;
    pb.x = 1100; pb.y = 1000;
    const seen = await waitFor(a.ws, (m) => m.t === 's' && m.p.length === 1);
    assert.equal(seen.p[0][0], b.welcome.id);
    assert.equal(seen.n, 2);

    pb.x = 3500; pb.y = 3500; // 遠くへ
    const gone = await waitFor(a.ws, (m) => m.t === 's' && m.leave && m.leave.includes(b.welcome.id));
    assert.equal(gone.p.length, 0);

    b.ws.close();
    a.ws.close();
  } finally {
    await srv.close();
  }
});

test('外見は初めて見えたときだけ送られる', () => {
  const world = new World({ defaultJob: 'citizen', wildlife: false, seed: 1, rng: mulberry32(1) });
  const a = world.join();
  const b = world.join();
  a.x = 500; a.y = 500; b.x = 520; b.y = 500;
  const first = world.buildSnapshots().get(a.id);
  assert.equal(first.enter.length, 1);
  assert.ok(first.enter[0].look.hair);
  const second = world.buildSnapshots().get(a.id);
  assert.equal(second.enter, undefined);
});

test('100人で満員になり、101人目は断られる', async () => {
  const world = new World({ defaultJob: 'citizen', wildlife: false });
  for (let i = 0; i < MAX_PLAYERS; i++) assert.ok(world.join());
  assert.equal(world.join(), null);
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, world, log: quiet });
  try {
    const ws = await connect(srv.port);
    ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION }));
    const msg = await waitFor(ws, (m) => m.t === 'full');
    assert.equal(msg.t, 'full');
  } finally {
    await srv.close();
  }
});

test('100人いても状態の作成は十分速い', () => {
  const world = new World({ defaultJob: 'citizen', wildlife: false, rng: mulberry32(3) });
  for (let i = 0; i < MAX_PLAYERS; i++) world.join();
  const start = performance.now();
  for (let i = 0; i < 100; i++) { world.tick(0.05); world.buildSnapshots(); }
  const perTick = (performance.now() - start) / 100;
  assert.ok(perTick < 5, `1回あたり ${perTick.toFixed(2)}ms`);
});

test('バージョン違い・壊れたメッセージ・送りすぎに耐える', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, log: quiet });
  try {
    const old = await connect(srv.port);
    old.send(JSON.stringify({ t: 'hello', v: 0 }));
    await waitFor(old, (m) => m.t === 'bad_version');

    const { ws } = await join(srv.port);
    ws.send('{壊れたJSON');
    ws.send(JSON.stringify({ t: 'in', x: 'abc', y: null }));
    const closed = new Promise((r) => ws.on('close', (code) => r(code)));
    for (let i = 0; i < 60; i++) ws.send(JSON.stringify({ t: 'hb' }));
    assert.equal(await closed, 1008);
    await new Promise((r) => setTimeout(r, 50)); // サーバー側の退出処理を待つ
    assert.equal(srv.world.count, 0);
  } finally {
    await srv.close();
  }
});

test('画面のファイルは配信し、サーバーのコードは配信しない', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, log: quiet });
  try {
    const base = `http://localhost:${srv.port}`;
    assert.equal((await fetch(base + '/')).status, 200);
    assert.equal((await fetch(base + '/src/shared/movement.js')).status, 200);
    assert.equal((await fetch(base + '/server/index.js')).status, 404);
    assert.equal((await fetch(base + '/package.json')).status, 404);
    assert.equal((await fetch(base + '/src/../server/World.js')).status, 404);
    const health = await (await fetch(base + '/healthz')).json();
    assert.equal(health.ok, true);
  } finally {
    await srv.close();
  }
});

test('止まった位置：近くて通り抜けがなければ合わせ、遠い・壁越しなら無視する', () => {
  const world = new World({ defaultJob: 'citizen', wildlife: false, seed: 42 });
  const p = world.join();
  const open = findOpenRow(world.terrain);
  Object.assign(p, open);

  // 近い（1マス先）：合わせる
  world.setInput(p.id, 0, 0, open.x + 16, open.y);
  assert.equal(p.x, open.x + 16);

  // 遠い（5マス先）：無視
  world.setInput(p.id, 0, 0, open.x + 16 * 6, open.y);
  assert.equal(p.x, open.x + 16);

  // 歩いている間の位置は受け取らない
  world.setInput(p.id, 1, 0, open.x, open.y);
  assert.equal(p.x, open.x + 16);

  // 壁越し：途中に通れないマスがあれば無視
  const t = world.terrain;
  const tx = Math.floor((open.x + 16) / 16) + 1;
  const ty = Math.floor(open.y / 16);
  const original = t.tileAt.bind(t);
  t.tileAt = (x, y) => (x === tx && y === ty ? T.MOUNTAIN : original(x, y));
  world.setInput(p.id, 0, 0, open.x + 16 * 3, open.y);
  assert.equal(p.x, open.x + 16);
  t.tileAt = original;

  // 不正な値：無視
  world.setInput(p.id, 0, 0, 'abc', null);
  assert.equal(p.x, open.x + 16);
});
