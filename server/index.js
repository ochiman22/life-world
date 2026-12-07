// LIFE WORLD ゲームサーバー
// ・ゲーム画面のファイル（index.html, src/）を配信する
// ・/ws で WebSocket 接続を受け付け、ワールドの状態を管理する
// 起動: npm start（環境変数 PORT で待ち受けポートを変更できる）

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { World } from './World.js';
import { Accounts, welcomeMessage } from './Accounts.js';
import { MemoryStore } from './store/MemoryStore.js';
import { createStore } from './store/index.js';
import { randomSeed } from '../src/shared/random.js';
import {
  PROTOCOL_VERSION, TICK_RATE, SNAPSHOT_RATE, MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SEC,
} from '../src/shared/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const PING_MS = 25000;
const WORLD_ID = process.env.WORLD_ID || 'w1';  // 将来、サーバーを複数にするときに分ける
const SAVE_EVERY_MS = 30 * 1000;
const EXPIRE_EVERY_MS = 60 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};
// 配信してよいのは画面用のファイルだけ（サーバーのコードなどは見せない）
const PUBLIC_PREFIXES = ['/index.html', '/src/', '/icons/', '/manifest.webmanifest', '/sw.js'];

export async function createServer({
  port = PORT, world = null, store = new MemoryStore(), worldId = WORLD_ID, log = console.log, defaultJob = null,
  wildlife = true,
} = {}) {
  // ワールドを読み込む（保存がなければ新しく作って保存する）
  if (!world) {
    const saved = await store.loadWorld(worldId);
    world = new World({ seed: saved ? saved.seed : randomSeed(), defaultJob, wildlife });
    if (saved) world.loadWorld(saved.data);
  }
  const accounts = new Accounts(world, store, worldId);
  const sleeping = await accounts.boot();
  await accounts.saveWorld();
  log(`ワールド ${worldId}（シード ${world.seed}）、眠っているキャラ ${sleeping}人`);

  const httpServer = http.createServer((req, res) => {
    handleHttp(req, res, world, store).catch(() => {
      res.writeHead(500);
      res.end();
    });
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: MAX_MESSAGE_BYTES });
  const clients = new Map(); // プレイヤーid -> ws（接続中のキャラだけ）
  const byAccount = new Map(); // アカウントid -> ws（同じアカウントの二重接続を防ぐ）
  // 試作：地形の変化は全員に送る。人数や変化が増えたら「近くのチャンクの分だけ」送る形にする
  const broadcast = (msg) => {
    const text = JSON.stringify(msg);
    for (const ws of clients.values()) if (ws.readyState === 1) ws.send(text);
  };
  const report = (e) => log('保存エラー: ' + (e && e.message ? e.message : e));

  /** 死亡の処理（餓死・脱水・殺された）。眠っていたキャラは、次に入ったときに死亡画面を見せる */
  const handleDeath = (d) => {
    const ws = clients.get(d.id);
    clients.delete(d.id);
    if (ws) {
      ws.player = null;
      send(ws, { t: 'dead', cause: d.cause, lived: d.livedSec });
    }
    accounts.died(d.player, d.cause, !!ws).catch(report);
    log(`death ${d.id} ${d.cause} (${world.count}人)`);
  };

  /** キャラを接続に結びつけて、最初の状態を送る */
  const attach = (ws, player) => {
    ws.player = player;
    clients.set(player.id, ws);
    send(ws, welcomeMessage(world, player));
    log(`join ${player.id} (${world.count}人)`);
  };

  /** 同じアカウントの古い接続を切る（キャラは新しい接続に引き継ぐ） */
  const takeOver = (ws, accountId) => {
    const old = byAccount.get(accountId);
    if (old && old !== ws) {
      if (old.player) clients.delete(old.player.id);
      old.player = null;
      old.accountId = null;
      send(old, { t: 'kicked' });
      old.close();
    }
    byAccount.set(accountId, ws);
    ws.accountId = accountId;
  };

  wss.on('connection', (ws) => {
    ws.player = null;     // 今操作しているキャラクター（死亡中は null）
    ws.accountId = null;
    ws.greeted = false;   // あいさつ（バージョン確認）済みか
    ws.busy = false;      // ログインや新しい人生の準備中
    let msgCount = 0;
    let msgWindow = Date.now();
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (data, isBinary) => {
      // 送りすぎる接続は切る（荒らし・負荷対策）
      const now = Date.now();
      if (now - msgWindow > 1000) { msgWindow = now; msgCount = 0; }
      if (++msgCount > MAX_MESSAGES_PER_SEC) { ws.close(1008, 'too many messages'); return; }
      if (isBinary) return;

      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (!msg || typeof msg.t !== 'string') return;
      const player = ws.player;

      if (msg.t === 'hello' && !ws.greeted) {
        if (msg.v !== PROTOCOL_VERSION) { send(ws, { t: 'bad_version' }); ws.close(); return; }
        ws.greeted = true;
        ws.busy = true;
        accounts.login(msg.token).then((r) => {
          ws.busy = false;
          if (ws.readyState !== 1) {
            // ログイン中に切断された：起こしたキャラをもう一度ログアウトさせる
            if (r.player) accounts.logout(r.player).catch(report);
            return;
          }
          if (r.token) send(ws, { t: 'token', token: r.token });
          takeOver(ws, r.accountId);
          if (r.full) { send(ws, { t: 'full' }); ws.close(); return; }
          if (r.dead) { send(ws, { t: 'dead', cause: r.dead.cause, lived: r.dead.lived }); return; }
          attach(ws, r.player);
        }).catch((e) => { report(e); ws.close(1011, 'login failed'); });
      } else if (msg.t === 'respawn' && ws.accountId && !player && !ws.busy) {
        ws.busy = true;
        accounts.newLife(ws.accountId).then((p) => {
          ws.busy = false;
          if (!p) { send(ws, { t: 'full' }); ws.close(); return; }
          if (ws.readyState !== 1) { accounts.logout(p).catch(report); return; }
          attach(ws, p);
        }).catch((e) => { report(e); ws.close(1011, 'respawn failed'); });
      } else if (msg.t === 'in' && player) {
        world.setInput(player.id, msg.x, msg.y, msg.px, msg.py, msg.r);
      } else if (msg.t === 'act' && player) {
        const out = world.act(player.id, Date.now(), msg.s);
        for (const m of out.self) send(ws, m);
        for (const m of out.all) broadcast(m);
      } else if (msg.t === 'atk' && player) {
        const out = world.attack(player.id, Date.now(), msg.s, { tg: msg.tg, f: msg.f });
        for (const m of out.self) send(ws, m);
        for (const m of out.all) broadcast(m);
        for (const d of out.deaths) handleDeath(d);
      } else if (msg.t === 'mv' && player) {
        for (const m of world.moveItem(player.id, msg.a, msg.b)) send(ws, m);
      } else if (msg.t === 'hold' && player) {
        world.setHeld(player.id, msg.s);
      } else if (msg.t === 'job' && player) {
        for (const m of world.pickJob(player.id, msg.j)) send(ws, m);
      } else if (msg.t === 'craft' && player) {
        for (const m of world.craft(player.id, msg.r)) send(ws, m);
      } else if (msg.t === 'use' && player) {
        for (const m of world.use(player.id, msg.i)) send(ws, m);
      }
      // 'hb' は受け取るだけでよい（接続が生きていることがわかる）
    });

    ws.on('close', () => {
      if (ws.accountId && byAccount.get(ws.accountId) === ws) byAccount.delete(ws.accountId);
      const player = ws.player;
      if (!player) return;
      ws.player = null;
      if (clients.get(player.id) === ws) clients.delete(player.id);
      accounts.logout(player)
        .then((safe) => log(`leave ${player.id} ${safe ? '（安全地帯）' : '（世界に残る）'} (${world.count}人)`))
        .catch(report);
    });
    ws.on('error', () => {});
  });

  // 位置と生存の数値の計算
  const tickMs = 1000 / TICK_RATE;
  let last = performance.now();
  const tickTimer = setInterval(() => {
    const now = performance.now();
    const deaths = world.tick((now - last) / 1000);
    last = now;
    for (const d of deaths) handleDeath(d);
    for (const m of world.update(Date.now())) broadcast(m);
    for (const [id, m] of world.takePrivate()) {
      const ws = clients.get(id);
      if (ws) send(ws, m);
    }
  }, tickMs);

  // 状態の送信（近くのプレイヤーだけ）
  const snapTimer = setInterval(() => {
    if (clients.size === 0) return;
    for (const [id, msg] of world.buildSnapshots()) {
      const ws = clients.get(id);
      if (ws) send(ws, msg);
    }
  }, 1000 / SNAPSHOT_RATE);

  // 定期的な保存（遊んでいる人のキャラとワールド）
  const saveAll = async () => {
    for (const p of world.players.values()) if (p.online) await accounts.save(p, { safe: false });
    await accounts.saveWorld();
  };
  const saveTimer = setInterval(() => { saveAll().catch(report); }, SAVE_EVERY_MS);
  const expireTimer = setInterval(() => { accounts.expire().catch(report); }, EXPIRE_EVERY_MS);

  // 応答のない接続を掃除する
  const pingTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* 切断済み */ }
    }
  }, PING_MS);

  const stopTimers = () => {
    for (const t of [tickTimer, snapTimer, saveTimer, expireTimer, pingTimer]) clearInterval(t);
  };

  return new Promise((resolve) => {
    httpServer.listen(port, () => {
      const actualPort = httpServer.address().port;
      log(`LIFE WORLD server: http://localhost:${actualPort}`);
      resolve({
        port: actualPort,
        world,
        accounts,
        /** すぐに止める（テスト用） */
        close: () => new Promise((done) => {
          stopTimers();
          for (const ws of wss.clients) { ws.player = null; ws.terminate(); }
          wss.close();
          httpServer.close(() => done());
        }),
        /** 全員をログアウトさせ、保存してから止める（サーバーの再起動・更新のとき） */
        shutdown: async () => {
          stopTimers();
          for (const ws of wss.clients) {
            const p = ws.player;
            ws.player = null;
            if (p) await accounts.logout(p).catch(report);
            ws.terminate();
          }
          await accounts.saveWorld().catch(report);
          wss.close();
          await new Promise((done) => httpServer.close(() => done()));
          if (store.close) await store.close();
        },
      });
    });
  });
}

async function handleHttp(req, res, world, store) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, players: world.count, saved: !!store.persistent }));
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    res.end();
    return;
  }
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.resolve(ROOT, '.' + pathname);
  const allowed = PUBLIC_PREFIXES.some((p) => pathname === p || (p.endsWith('/') && pathname.startsWith(p)));
  if (!allowed || !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  try {
    const body = await fs.readFile(filePath);
    res.writeHead(200, {
      'content-type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

// 直接実行されたときだけ起動する（テストから読み込んだときは起動しない）
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const store = await createStore();
  const server = await createServer({ store });
  // Render がサーバーを止める・更新するときは SIGTERM が届く。全員を保存してから終了する
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      console.log('保存して終了します…');
      await server.shutdown();
      process.exit(0);
    });
  }
}
