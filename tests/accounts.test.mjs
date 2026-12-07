// ログイン・ログアウト・保存のテスト（実際にサーバーを起動し、WebSocketでつなぐ）
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer } from '../server/index.js';
import { MemoryStore } from '../server/store/MemoryStore.js';
import { PgStore } from '../server/store/PgStore.js';
import { psqlPoolFromEnv } from './helpers/psqlPool.mjs';
import { PROTOCOL_VERSION } from '../src/shared/protocol.js';
import { VANISH_AFTER_MS } from '../server/Accounts.js';
import { TILE_SIZE } from '../src/shared/constants.js';
import { T } from '../src/shared/terrain.js';

const quiet = () => {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    ws.inbox = [];
    ws.all = []; // 受け取ったすべてのメッセージ（消さずに残す）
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
    await wait(10);
  }
  throw new Error('timeout: ' + JSON.stringify(ws.inbox.slice(-3)));
}

/** ログインして、鍵と最初のメッセージ（welcome か dead）を返す */
async function login(port, token) {
  const ws = await connect(port);
  ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token }));
  const first = await waitFor(ws, (m) => m.t === 'welcome' || m.t === 'dead');
  const issued = ws.all.find((m) => m.t === 'token');
  return { ws, first, token: token || (issued && issued.token) };
}

async function closeAndSettle(ws) {
  ws.close();
  await wait(80);
}

/** 安全地帯の外で、歩ける場所 */
function wildSpot(world) {
  const t = world.terrain;
  for (let ty = 60; ty < 200; ty++) {
    for (let tx = 60; tx < 200; tx++) {
      const x = tx * TILE_SIZE + 8;
      const y = ty * TILE_SIZE + 8;
      if (t.tileAt(tx, ty) === T.GRASS && !t.footBlocked(x, y) && !world.isSafeAt({ x, y })) return { x, y };
    }
  }
  throw new Error('no spot');
}

function outpostSpot(world) {
  const o = world.terrain.outposts[0];
  return { x: o.tx * TILE_SIZE + 8, y: (o.ty + 2) * TILE_SIZE + 8 };
}

test('初めての端末には鍵が渡され、その鍵で同じキャラの続きから遊べる', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, store: new MemoryStore(), log: quiet });
  try {
    const a = await login(srv.port);
    assert.match(a.token, /^[A-Za-z0-9_-]{43}$/);
    const p = srv.world.players.get(a.first.id);
    Object.assign(p, outpostSpot(srv.world));
    p.inv.slots[5] = { id: 'wood', n: 7 };
    p.stats.food = 42;
    await closeAndSettle(a.ws);

    const b = await login(srv.port, a.token);
    assert.equal(b.ws.all.some((m) => m.t === 'token'), false); // 新しい鍵は渡されない
    assert.equal(b.first.t, 'welcome');
    assert.equal(b.first.you.x, outpostSpot(srv.world).x);
    assert.deepEqual(b.first.inv[5], ['wood', 7]);
    assert.equal(Math.round(srv.world.players.get(b.first.id).stats.food), 42);
    b.ws.close();
  } finally {
    await srv.close();
  }
});

test('安全地帯でログアウトすると世界から消え、外でログアウトすると眠って残る', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, store: new MemoryStore(), log: quiet });
  try {
    const watcher = await login(srv.port);
    const w = srv.world.players.get(watcher.first.id);

    // 安全地帯でログアウト
    const safe = await login(srv.port);
    Object.assign(srv.world.players.get(safe.first.id), outpostSpot(srv.world));
    await closeAndSettle(safe.ws);
    assert.equal(srv.world.players.has(safe.first.id), false);

    // 外でログアウト
    const wild = await login(srv.port);
    const spot = wildSpot(srv.world);
    const body = srv.world.players.get(wild.first.id);
    Object.assign(body, spot);
    body.stats.food = 50;
    await closeAndSettle(wild.ws);
    assert.equal(body.online, false);
    assert.equal(srv.world.count, 1); // 接続中の人数には数えない

    // 近くにいる人からは「眠っている」キャラとして見える。空腹は減らない
    Object.assign(w, { x: spot.x + 20, y: spot.y });
    watcher.ws.inbox.length = 0;
    const snap = await waitFor(watcher.ws, (m) => m.t === 's' && m.p.some((r) => r[0] === body.id));
    assert.equal(snap.p.find((r) => r[0] === body.id)[5], 1);
    await wait(300);
    assert.equal(body.stats.food, 50);

    // ログインすると、眠っていたキャラが起きる（同じキャラ）
    const back = await login(srv.port, wild.token);
    assert.equal(back.first.id, body.id);
    assert.equal(body.online, true);
    back.ws.close();
    watcher.ws.close();
  } finally {
    await srv.close();
  }
});

test('同じアカウントで別の画面から入ると、前の画面は切断される', async () => {
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, store: new MemoryStore(), log: quiet });
  try {
    const a = await login(srv.port);
    const b = await login(srv.port, a.token);
    await waitFor(a.ws, (m) => m.t === 'kicked');
    assert.equal(b.first.id, a.first.id); // 同じキャラを引き継ぐ
    assert.equal(srv.world.count, 1);
    await wait(80);
    assert.equal(srv.world.players.get(b.first.id).online, true); // 前の画面の切断でログアウトしない
    b.ws.close();
  } finally {
    await srv.close();
  }
});

test('7日間ログインしないと消滅し、次に入ると死亡画面のあと新しい人生', async () => {
  const store = new MemoryStore();
  const srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, store, log: quiet });
  try {
    const a = await login(srv.port);
    Object.assign(srv.world.players.get(a.first.id), wildSpot(srv.world));
    await closeAndSettle(a.ws);
    for (const c of store.characters.values()) c.lastOnlineMs -= VANISH_AFTER_MS + 1000;
    await srv.accounts.expire();
    assert.equal(srv.world.players.has(a.first.id), false);

    const b = await login(srv.port, a.token);
    assert.equal(b.first.t, 'dead');
    assert.equal(b.first.cause, 'vanished');
    b.ws.send(JSON.stringify({ t: 'respawn' }));
    const w = await waitFor(b.ws, (m) => m.t === 'welcome');
    assert.deepEqual(w.inv[0], ['bread', 3]);
    b.ws.close();
  } finally {
    await srv.close();
  }
});

const pgPool = psqlPoolFromEnv();
const restartStores = [['メモリ', () => new MemoryStore()]];
if (pgPool) restartStores.push(['PostgreSQL', () => new PgStore(pgPool)]);

for (const [name, make] of restartStores) {
  test(`サーバーを再起動しても続きから遊べる（${name}）`, async () => {
    const store = make();
    await store.init();
    const worldId = 'restart-' + Math.random().toString(36).slice(2);
    let srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, store, worldId, log: quiet });
    const seed = srv.world.seed;
    const a = await login(srv.port);
    const p = srv.world.players.get(a.first.id);
    const spot = wildSpot(srv.world);
    Object.assign(p, spot);
    p.inv.slots[1] = { id: 'stone', n: 4 };
    srv.world.terrain.setTile(100, 100, T.FOREST); // 地形の変化
    // 接続したまま再起動（更新のとき）：外にいたので眠って残る
    await srv.shutdown();

    srv = await createServer({ port: 0, defaultJob: 'citizen', wildlife: false, store, worldId, log: quiet });
    try {
      assert.equal(srv.world.seed, seed);
      assert.equal(srv.world.terrain.tileAt(100, 100), T.FOREST);
      const sleeping = [...srv.world.players.values()].filter((x) => !x.online);
      assert.equal(sleeping.length, 1);
      assert.equal(sleeping[0].x, spot.x);

      const b = await login(srv.port, a.token);
      assert.equal(b.first.t, 'welcome');
      assert.equal(b.first.you.x, spot.x);
      assert.deepEqual(b.first.inv[1], ['stone', 4]);
      b.ws.close();
    } finally {
      await srv.close();
    }
  });
}
