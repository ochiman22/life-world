// データの保存（メモリ版）。データベースがないときに使う。
// サーバーが止まるとデータは消える。動作確認とテスト用。

export class MemoryStore {
  constructor() {
    this.worlds = new Map();
    this.accounts = new Map(); // id -> {id, tokenHash}
    this.characters = new Map(); // id -> character
    this.persistent = false;
  }

  async init() {}

  async loadWorld(id) {
    const w = this.worlds.get(id);
    return w ? clone(w) : null;
  }

  async saveWorld(id, seed, data) {
    this.worlds.set(id, clone({ seed, data }));
  }

  async findAccount(tokenHash) {
    for (const a of this.accounts.values()) if (a.tokenHash === tokenHash) return { id: a.id };
    return null;
  }

  async createAccount(id, tokenHash, nowMs) {
    this.accounts.set(id, { id, tokenHash, lastSeenMs: nowMs });
  }

  async touchAccount(id, nowMs) {
    const a = this.accounts.get(id);
    if (a) a.lastSeenMs = nowMs;
  }

  async getLatestCharacter(accountId) {
    let best = null;
    for (const c of this.characters.values()) {
      if (c.accountId === accountId && (!best || c.createdMs > best.createdMs)) best = c;
    }
    return best ? clone(best) : null;
  }

  async saveCharacter(c) {
    this.characters.set(c.id, clone(c));
  }

  async listWorldBodies(worldId) {
    return [...this.characters.values()].filter((c) => c.worldId === worldId && c.alive && !c.safe).map(clone);
  }

  async expireInactive(cutoffMs) {
    const out = [];
    for (const c of this.characters.values()) {
      if (c.alive && c.lastOnlineMs < cutoffMs) {
        Object.assign(c, { alive: false, deathCause: 'vanished', deathSeen: false });
        out.push(clone(c));
      }
    }
    return out;
  }

  async close() {}
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}
