// ログイン・ログアウト・保存のルール（通信手段には依存しない）
//
// ・ログイン：端末に保存した「鍵」で自動ログインする。鍵がなければ新しく作って渡す
// ・続きから遊ぶ：生きているキャラがいれば、その続きから
// ・ログアウト：安全地帯（公共拠点）なら世界から消える。それ以外なら眠った状態で世界に残る
//              どちらの場合も、ログアウト中は空腹・水分は減らない
// ・消滅：7日間ログインしないと死亡扱い
// ・死亡：持ち物はすべて失われ、新しい人生から

import { jobBoard } from '../src/shared/jobs.js';
import crypto from 'node:crypto';
import { facingToCode } from '../src/shared/protocol.js';
import { packInventory } from '../src/shared/inventory.js';

export const VANISH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export class Accounts {
  /**
   * @param {import('./World.js').World} world
   * @param {object} store 保存先（MemoryStore / PgStore）
   * @param {string} worldId
   */
  constructor(world, store, worldId, now = () => Date.now()) {
    this.world = world;
    this.store = store;
    this.worldId = worldId;
    this.now = now;
  }

  /** 起動時：消滅の判定と、世界に残っているキャラ（眠っている）の配置 */
  async boot() {
    await this.store.expireInactive(this.now() - VANISH_AFTER_MS);
    const bodies = await this.store.listWorldBodies(this.worldId);
    for (const c of bodies) {
      this.world.restore(c.data, { charId: c.id, accountId: c.accountId, online: false, createdMs: c.createdMs });
    }
    return bodies.length;
  }

  /**
   * ログイン
   * @returns {{accountId, token?, player?, dead?, full?}}
   *   token: 新しく作った鍵（端末に保存してもらう）
   *   player: 操作するキャラ / dead: 前のキャラが死んでいた（死亡画面を出す）
   */
  async login(token) {
    const nowMs = this.now();
    let account = typeof token === 'string' && TOKEN_RE.test(token) ? await this.store.findAccount(hashToken(token)) : null;
    let issued;
    if (!account) {
      issued = newToken();
      account = { id: crypto.randomUUID() };
      await this.store.createAccount(account.id, hashToken(issued), nowMs);
    } else {
      await this.store.touchAccount(account.id, nowMs);
    }
    const result = { accountId: account.id, token: issued };

    const last = await this.store.getLatestCharacter(account.id);
    if (last && last.alive) {
      // 世界で眠っている（または別の画面で操作中の）キャラなら、それを起こす
      const existing = this.world.findByCharId(last.id);
      if (existing) {
        if (!existing.online && this.world.isFull) return { ...result, full: true };
        existing.online = true;
        result.player = existing;
        return result;
      }
      // 安全地帯でログアウトしていたキャラを、ログアウトした場所に戻す
      const player = this.world.restore(last.data, { charId: last.id, accountId: account.id, online: true, createdMs: last.createdMs });
      if (!player) return { ...result, full: true };
      result.player = player;
      return result;
    }
    if (last && !last.alive && !last.deathSeen) {
      // ログインしていない間に死亡（消滅・眠っている間に殺された、など）していた
      await this.store.saveCharacter({ ...last, deathSeen: true });
      result.dead = { cause: last.deathCause || 'vanished', lived: Math.round((last.lastOnlineMs - (last.data.bornAt || last.createdMs)) / 1000) };
      return result;
    }
    const player = await this.newLife(account.id);
    if (!player) return { ...result, full: true };
    result.player = player;
    return result;
  }

  /** 新しい人生を始める */
  async newLife(accountId) {
    const player = this.world.join({ charId: crypto.randomUUID(), accountId, createdMs: this.now() });
    if (!player) return null;
    await this.save(player, { safe: false });
    return player;
  }

  /** ログアウト（切断）。安全地帯なら世界から消え、それ以外なら眠って残る */
  async logout(player) {
    const safe = this.world.isSafeAt(player);
    if (safe) this.world.leave(player.id);
    else this.world.sleep(player.id);
    await this.save(player, { safe });
    return safe;
  }

  /** 死亡 */
  /**
   * 死亡を保存する
   * @param {boolean} seen 本人が死亡画面を見たか（眠っている間に殺されたときは false → 次に入ったときに見せる）
   */
  async died(player, cause, seen = true) {
    if (!player.charId) return;
    await this.store.saveCharacter({
      id: player.charId, accountId: player.accountId, worldId: this.worldId, alive: false, safe: true,
      data: this.world.serializePlayer(player), lastOnlineMs: this.now(), deathCause: cause, deathSeen: seen,
      createdMs: player.createdMs,
    });
  }

  /** キャラクターを保存する（遊んでいる間も定期的に呼ぶ） */
  async save(player, { safe = false } = {}) {
    if (!player.charId) return;
    await this.store.saveCharacter({
      id: player.charId, accountId: player.accountId, worldId: this.worldId, alive: true, safe,
      data: this.world.serializePlayer(player), lastOnlineMs: this.now(), deathCause: '', deathSeen: true,
      createdMs: player.createdMs,
    });
  }

  /** 定期的な消滅の判定。消えたキャラはワールドからも取り除く */
  async expire() {
    const gone = await this.store.expireInactive(this.now() - VANISH_AFTER_MS);
    for (const c of gone) {
      const p = this.world.findByCharId(c.id);
      if (p && !p.online) this.world.leave(p.id);
    }
    return gone.length;
  }

  async saveWorld() {
    await this.store.saveWorld(this.worldId, this.world.seed, this.world.serializeWorld(), this.now());
  }
}

/** 参加したプレイヤーに送る最初のメッセージ */
export function welcomeMessage(world, player) {
  return {
    t: 'welcome',
    id: player.id,
    seed: world.seed,
    you: { x: player.x, y: player.y, f: facingToCode(player.facing), look: player.look },
    n: world.count,
    tiles: world.terrain.listOverrides(),
    crops: world.farm.serialize().crops,
    now: Date.now(), // 時計を合わせるため（ゲーム内時間は現実の時刻から計算する）
    inv: packInventory(player.inv),
    w: player.inv.weapon ? [player.inv.weapon.id, player.inv.weapon.n] : 0, // 装備欄
    job: player.job, // null なら職業の選択画面を出す
    jobs: player.job ? undefined : jobBoard(world.players.values()),
  };
}
