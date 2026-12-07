// テスト用：psql コマンドを使って、pg の Pool と同じ形（query(text, params)）でデータベースを操作する。
// 作業環境に pg パッケージがないため、本物の PostgreSQL に対して SQL を確かめるのに使う。
// 環境変数 TEST_PG（例: "-h /tmp/pg -p 55432 -U postgres -d lifeworld_test"）があるときだけ使う。

import { spawnSync } from 'node:child_process';

export function psqlPoolFromEnv() {
  const args = process.env.TEST_PG;
  if (!args) return null;
  return new PsqlPool(args.split(/\s+/));
}

class PsqlPool {
  constructor(connArgs) {
    this.connArgs = connArgs;
  }

  async query(text, params = []) {
    const returnsRows = /^\s*select\b/i.test(text) || /\breturning\b/i.test(text);
    const sql = returnsRows ? `WITH q AS (${text}) SELECT coalesce(json_agg(q), '[]'::json) FROM q` : text;
    const bind = params.map((p) => "'" + String(p).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'").join(' ');
    const input = `${sql.replace(/\s+/g, ' ')} \\bind ${bind} \\g\n`;
    const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', ...this.connArgs], { input, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr.trim());
    return { rows: returnsRows ? JSON.parse(r.stdout.trim() || '[]') : [] };
  }

  async end() {}
}
