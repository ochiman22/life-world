// 保存先を選ぶ：環境変数 DATABASE_URL があればデータベース、なければメモリ（再起動で消える）

import { MemoryStore } from './MemoryStore.js';
import { PgStore, createPgPool } from './PgStore.js';

export async function createStore(env = process.env, log = console.log) {
  if (env.DATABASE_URL) {
    const store = new PgStore(await createPgPool(env.DATABASE_URL));
    await store.init();
    store.persistent = true;
    log('保存先: データベース');
    return store;
  }
  log('保存先: メモリ（DATABASE_URL が未設定のため、サーバーが止まるとデータは消えます）');
  return new MemoryStore();
}
