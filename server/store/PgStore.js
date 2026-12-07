// データの保存（PostgreSQL 版）。本番では Neon などのデータベースにつなぐ。
// 環境変数 DATABASE_URL があればこれを使う（server/store/index.js を参照）。
//
// 時刻はミリ秒の数値（double precision）、細かいデータは JSON（jsonb）で持つ。

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS worlds (
     id text PRIMARY KEY,
     seed double precision NOT NULL,
     data jsonb NOT NULL,
     updated_ms double precision NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS accounts (
     id text PRIMARY KEY,
     token_hash text UNIQUE NOT NULL,
     created_ms double precision NOT NULL,
     last_seen_ms double precision NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS characters (
     id text PRIMARY KEY,
     account_id text NOT NULL REFERENCES accounts(id),
     world_id text NOT NULL,
     alive boolean NOT NULL,
     safe boolean NOT NULL,
     data jsonb NOT NULL,
     last_online_ms double precision NOT NULL,
     death_cause text NOT NULL DEFAULT '',
     death_seen boolean NOT NULL DEFAULT true,
     created_ms double precision NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS characters_by_account ON characters (account_id, created_ms DESC)',
  'CREATE INDEX IF NOT EXISTS characters_in_world ON characters (world_id, alive, safe)',
];

export class PgStore {
  /** @param {{query: (text: string, params?: any[]) => Promise<{rows: any[]}>, end?: () => Promise<void>}} pool */
  constructor(pool) {
    this.pool = pool;
  }

  async init() {
    for (const sql of SCHEMA) await this.pool.query(sql);
  }

  async loadWorld(id) {
    const { rows } = await this.pool.query('SELECT seed, data FROM worlds WHERE id = $1', [id]);
    return rows[0] ? { seed: Number(rows[0].seed), data: rows[0].data } : null;
  }

  async saveWorld(id, seed, data, nowMs) {
    await this.pool.query(
      `INSERT INTO worlds (id, seed, data, updated_ms) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET seed = EXCLUDED.seed, data = EXCLUDED.data, updated_ms = EXCLUDED.updated_ms`,
      [id, seed, JSON.stringify(data), nowMs],
    );
  }

  async findAccount(tokenHash) {
    const { rows } = await this.pool.query('SELECT id FROM accounts WHERE token_hash = $1', [tokenHash]);
    return rows[0] ? { id: rows[0].id } : null;
  }

  async createAccount(id, tokenHash, nowMs) {
    await this.pool.query(
      'INSERT INTO accounts (id, token_hash, created_ms, last_seen_ms) VALUES ($1, $2, $3, $3)',
      [id, tokenHash, nowMs],
    );
  }

  async touchAccount(id, nowMs) {
    await this.pool.query('UPDATE accounts SET last_seen_ms = $2 WHERE id = $1', [id, nowMs]);
  }

  async getLatestCharacter(accountId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM characters WHERE account_id = $1 ORDER BY created_ms DESC LIMIT 1',
      [accountId],
    );
    return rows[0] ? fromRow(rows[0]) : null;
  }

  async saveCharacter(c) {
    await this.pool.query(
      `INSERT INTO characters
         (id, account_id, world_id, alive, safe, data, last_online_ms, death_cause, death_seen, created_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET
         world_id = EXCLUDED.world_id, alive = EXCLUDED.alive, safe = EXCLUDED.safe, data = EXCLUDED.data,
         last_online_ms = EXCLUDED.last_online_ms, death_cause = EXCLUDED.death_cause, death_seen = EXCLUDED.death_seen`,
      [c.id, c.accountId, c.worldId, c.alive, c.safe, JSON.stringify(c.data), c.lastOnlineMs,
        c.deathCause || '', c.deathSeen, c.createdMs],
    );
  }

  /** 安全地帯以外でログアウトして、世界に残っている（生きている）キャラ */
  async listWorldBodies(worldId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM characters WHERE world_id = $1 AND alive AND NOT safe',
      [worldId],
    );
    return rows.map(fromRow);
  }

  /** 最後にいた時刻が cutoffMs より前の生きているキャラを、消滅（死亡）にする */
  async expireInactive(cutoffMs) {
    const { rows } = await this.pool.query(
      `UPDATE characters SET alive = false, death_cause = 'vanished', death_seen = false
       WHERE alive AND last_online_ms < $1 RETURNING *`,
      [cutoffMs],
    );
    return rows.map(fromRow);
  }

  async close() {
    if (this.pool.end) await this.pool.end();
  }
}

function fromRow(r) {
  return {
    id: r.id,
    accountId: r.account_id,
    worldId: r.world_id,
    alive: r.alive,
    safe: r.safe,
    data: r.data,
    lastOnlineMs: Number(r.last_online_ms),
    deathCause: r.death_cause || '',
    deathSeen: r.death_seen,
    createdMs: Number(r.created_ms),
  };
}

/** 接続文字列から pg のプールを作る（Neon の接続文字列をそのまま貼り付けて使える） */
export async function createPgPool(databaseUrl) {
  const { default: pg } = await import('pg');
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get('sslmode');
  // pg が解釈しない・挙動が変わる指定は外して、TLS はここで明示する
  url.searchParams.delete('sslmode');
  url.searchParams.delete('channel_binding');
  const local = ['localhost', '127.0.0.1', ''].includes(url.hostname);
  const ssl = sslmode === 'disable' || (local && !sslmode) ? false : { rejectUnauthorized: true };
  const pool = new pg.Pool({ connectionString: url.toString(), ssl, max: 5 });
  pool.on('error', (e) => console.error('database error:', e.message));
  return pool;
}
