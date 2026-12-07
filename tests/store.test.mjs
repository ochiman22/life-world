// 保存の仕組みのテスト。メモリ版は常に、PostgreSQL版は TEST_PG があるときに実行する。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../server/store/MemoryStore.js';
import { PgStore } from '../server/store/PgStore.js';
import { psqlPoolFromEnv } from './helpers/psqlPool.mjs';

const pgPool = psqlPoolFromEnv();
const stores = [['メモリ版', () => new MemoryStore()]];
if (pgPool) stores.push(['PostgreSQL版', () => new PgStore(pgPool)]);

for (const [name, make] of stores) {
  test(`${name}: ワールド・アカウント・キャラクターを保存して読み出せる`, async () => {
    const store = make();
    await store.init();
    const tag = Math.random().toString(36).slice(2);

    assert.equal(await store.loadWorld('w-' + tag), null);
    await store.saveWorld('w-' + tag, 4294967295, { tiles: [[1, 2, 3]], regrow: [] }, 1000);
    await store.saveWorld('w-' + tag, 4294967295, { tiles: [[1, 2, 4]], regrow: [] }, 2000);
    assert.deepEqual(await store.loadWorld('w-' + tag), { seed: 4294967295, data: { tiles: [[1, 2, 4]], regrow: [] } });

    assert.equal(await store.findAccount('h-' + tag), null);
    await store.createAccount('a-' + tag, 'h-' + tag, 1000);
    assert.deepEqual(await store.findAccount('h-' + tag), { id: 'a-' + tag });

    const c1 = {
      id: 'c1-' + tag, accountId: 'a-' + tag, worldId: 'w-' + tag, alive: true, safe: false,
      data: { x: 10.5, y: 20, look: { hair: '#fff' }, inv: [['bread', 3], 0] },
      lastOnlineMs: 5000, deathCause: '', deathSeen: true, createdMs: 1000,
    };
    await store.saveCharacter(c1);
    assert.deepEqual(await store.getLatestCharacter('a-' + tag), c1);

    // 更新と、新しい人生（後から作ったキャラが「最新」になる）
    await store.saveCharacter({ ...c1, alive: false, deathCause: 'starvation', deathSeen: false });
    const c2 = { ...c1, id: 'c2-' + tag, alive: true, safe: true, createdMs: 2000 };
    await store.saveCharacter(c2);
    assert.equal((await store.getLatestCharacter('a-' + tag)).id, c2.id);

    // 世界に残っているキャラ（安全地帯の外でログアウトした生きているキャラ）
    const c3 = { ...c1, id: 'c3-' + tag, accountId: 'a-' + tag, createdMs: 500, lastOnlineMs: 100 };
    await store.saveCharacter(c3);
    const bodies = await store.listWorldBodies('w-' + tag);
    assert.deepEqual(bodies.map((b) => b.id), [c3.id]);

    // 長くログインしていないキャラは消滅（死亡）になる
    const expired = await store.expireInactive(1000);
    const mine = expired.filter((c) => c.worldId === 'w-' + tag);
    assert.deepEqual(mine.map((c) => [c.id, c.alive, c.deathCause, c.deathSeen]), [[c3.id, false, 'vanished', false]]);
    assert.equal((await store.listWorldBodies('w-' + tag)).length, 0);
    await store.close();
  });
}
