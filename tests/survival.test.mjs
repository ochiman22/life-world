// 空腹・水分・死亡のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createStats, tickSurvival, useItem, drink, SURVIVAL, STAT_MAX } from '../src/shared/survival.js';
import { createInventory, addItem, countItem } from '../src/shared/inventory.js';
import { frontAction } from '../src/shared/gather.js';
import { Terrain, T } from '../src/shared/terrain.js';
import { World } from '../server/World.js';
import { createServer } from '../server/index.js';
import { PROTOCOL_VERSION } from '../src/shared/protocol.js';
import { TILE_SIZE } from '../src/shared/constants.js';

/** 長い時間を1秒ずつ進める */
function run(s, seconds) {
  for (let i = 0; i < seconds; i++) {
    const cause = tickSurvival(s, 1);
    if (cause) return { cause, at: i + 1 };
  }
  return null;
}

test('空腹は約60分、水分は約40分で0になる', () => {
  const s = createStats();
  run(s, 40 * 60);
  assert.ok(s.water < 0.01, `水分 ${s.water}`);
  assert.ok(Math.abs(s.food - STAT_MAX / 3) < 0.5, `空腹 ${s.food}`);
});

test('水分が0のまま約5分で脱水で死ぬ', () => {
  const s = createStats();
  s.water = 0;
  const r = run(s, 600);
  assert.equal(r.cause, 'dehydration');
  assert.ok(r.at >= 295 && r.at <= 305, `${r.at}秒`);
});

test('何も食べず飲まなければ、約40分＋5分で死ぬ', () => {
  const r = run(createStats(), 3 * 60 * 60);
  assert.equal(r.cause, 'dehydration');
  assert.ok(r.at > 44 * 60 && r.at < 46 * 60, `${r.at}秒`);
});

test('食べて飲んでいれば体力は回復する', () => {
  const s = createStats();
  s.hp = 50;
  run(s, 60);
  assert.ok(s.hp > 50);
});

test('パンを食べると空腹が回復し、1つ減る。満腹なら食べない', () => {
  const inv = createInventory();
  addItem(inv, 'bread', 3);
  addItem(inv, 'wood', 1);
  const s = createStats();
  assert.equal(useItem(inv, 0, s).reason, 'not_hungry');
  s.food = 50;
  assert.equal(useItem(inv, 0, s).ok, true);
  assert.equal(s.food, 80);
  assert.equal(countItem(inv, 'bread'), 2);
  assert.equal(useItem(inv, 1, s).reason, 'not_food');
  assert.equal(useItem(inv, 5, s).reason, 'empty');
});

test('水を飲むと水分が増える。水辺の前なら「飲む」になる', () => {
  const s = createStats();
  s.water = 10;
  drink(s);
  assert.equal(s.water, 10 + SURVIVAL.drinkAmount);
  const t = new Terrain(1);
  t.tileAt = (x, y) => (x === 11 && y === 10 ? T.RIVER : T.GRASS);
  assert.equal(frontAction(t, 10 * TILE_SIZE + 8, 10 * TILE_SIZE + 8, 'right').kind, 'drink');
  assert.equal(frontAction(t, 10 * TILE_SIZE + 8, 10 * TILE_SIZE + 8, 'left'), null);
});

test('人生の始まりにパンを3つ持っている', () => {
  const world = new World({ seed: 5 });
  const p = world.join();
  assert.equal(countItem(p.inv, 'bread'), 3);
});

test('サーバー：死亡を知らせ、新しい人生では持ち物が初期状態に戻る', async () => {
  const srv = await createServer({ port: 0, log: () => {} });
  try {
    const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
    const inbox = [];
    ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.on('open', r));
    const waitFor = async (pred) => {
      for (let i = 0; i < 300; i++) {
        const m = inbox.find(pred);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('timeout');
    };
    ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION }));
    const first = await waitFor((m) => m.t === 'welcome');
    const p = srv.world.players.get(first.id);
    addItem(p.inv, 'wood', 10);

    // 体力をほぼ0にして水分を0にする → すぐ死ぬ
    p.stats.water = 0;
    p.stats.hp = 0.01;
    const dead = await waitFor((m) => m.t === 'dead');
    assert.equal(dead.cause, 'dehydration');
    assert.equal(srv.world.players.has(first.id), false);

    // 死亡中は行動できない
    ws.send(JSON.stringify({ t: 'act' }));
    ws.send(JSON.stringify({ t: 'respawn' }));
    const second = await waitFor((m) => m.t === 'welcome' && m.id !== first.id);
    const items = second.inv.filter(Boolean);
    assert.deepEqual(items, [['bread', 3]]); // 木材は失われている
    ws.close();
  } finally {
    await srv.close();
  }
});
