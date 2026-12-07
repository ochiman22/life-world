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
import { packInventory } from '../src/shared/inventory.js';
import {
  PROTOCOL_VERSION, TICK_RATE, SNAPSHOT_RATE, MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SEC, facingToCode,
} from '../src/shared/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const PING_MS = 25000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
// 配信してよいのは画面用のファイルだけ（サーバーのコードなどは見せない）
const PUBLIC_PREFIXES = ['/index.html', '/src/'];

export function createServer({ port = PORT, world = new World(), log = console.log } = {}) {
  const httpServer = http.createServer((req, res) => {
    handleHttp(req, res, world).catch(() => {
      res.writeHead(500);
      res.end();
    });
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: MAX_MESSAGE_BYTES });
  const clients = new Map(); // id -> ws
  // 試作：地形の変化は全員に送る。人数や変化が増えたら「近くのチャンクの分だけ」送る形にする
  const broadcast = (msg) => {
    const text = JSON.stringify(msg);
    for (const ws of clients.values()) if (ws.readyState === 1) ws.send(text);
  };

  wss.on('connection', (ws) => {
    let player = null;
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

      if (msg.t === 'hello' && !player) {
        if (msg.v !== PROTOCOL_VERSION) { send(ws, { t: 'bad_version' }); ws.close(); return; }
        player = world.join();
        if (!player) { send(ws, { t: 'full' }); ws.close(); return; }
        clients.set(player.id, ws);
        send(ws, {
          t: 'welcome',
          id: player.id,
          seed: world.seed,
          you: { x: player.x, y: player.y, f: facingToCode(player.facing), look: player.look },
          n: world.count,
          tiles: world.terrain.listOverrides(),
          inv: packInventory(player.inv),
        });
        log(`join ${player.id} (${world.count}人)`);
      } else if (msg.t === 'in' && player) {
        world.setInput(player.id, msg.x, msg.y);
      } else if (msg.t === 'act' && player) {
        const out = world.act(player.id, Date.now());
        for (const m of out.self) send(ws, m);
        for (const m of out.all) broadcast(m);
      }
      // 'hb' は受け取るだけでよい（接続が生きていることがわかる）
    });

    ws.on('close', () => {
      if (!player) return;
      // 試作: 切断したら即退出。安全地帯でのログアウト・放置時の扱いは保存機能（第2期）で実装
      world.leave(player.id);
      clients.delete(player.id);
      log(`leave ${player.id} (${world.count}人)`);
    });
    ws.on('error', () => {});
  });

  // 位置の計算
  const tickMs = 1000 / TICK_RATE;
  let last = performance.now();
  const tickTimer = setInterval(() => {
    const now = performance.now();
    world.tick((now - last) / 1000);
    last = now;
    for (const m of world.update(Date.now())) broadcast(m);
  }, tickMs);

  // 状態の送信（近くのプレイヤーだけ）
  const snapTimer = setInterval(() => {
    if (clients.size === 0) return;
    for (const [id, msg] of world.buildSnapshots()) {
      const ws = clients.get(id);
      if (ws) send(ws, msg);
    }
  }, 1000 / SNAPSHOT_RATE);

  // 応答のない接続を掃除する
  const pingTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* 切断済み */ }
    }
  }, PING_MS);

  return new Promise((resolve) => {
    httpServer.listen(port, () => {
      const actualPort = httpServer.address().port;
      log(`LIFE WORLD server: http://localhost:${actualPort}`);
      resolve({
        port: actualPort,
        world,
        close: () => new Promise((done) => {
          clearInterval(tickTimer);
          clearInterval(snapTimer);
          clearInterval(pingTimer);
          for (const ws of wss.clients) ws.terminate();
          wss.close();
          httpServer.close(() => done());
        }),
      });
    });
  });
}

async function handleHttp(req, res, world) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, players: world.count }));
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
  createServer();
}
