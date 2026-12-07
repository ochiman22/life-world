// サーバーとの通信（接続・自動再接続・入力の送信）

import { PROTOCOL_VERSION, INPUT_SEND_MS, HEARTBEAT_MS } from '../../shared/protocol.js';
import { loadToken, saveToken } from './tokenStore.js';

const MIN_SEND_GAP_MS = 50;  // 入力を送る最短間隔（1秒に最大20回）
const RETRY_MAX_MS = 10000;

export class NetClient {
  /**
   * @param {string} url wss://〜/ws
   * @param {{onWelcome, onSnapshot, onStatus, onEvent, onDead}} handlers
   */
  constructor(url, handlers) {
    this.url = url;
    this.h = handlers;
    this.ws = null;
    this.retryMs = 1000;
    this.stopped = false;
    this.joined = false;
    this.lastSent = { x: 0, y: 0 };
    this.lastSentAt = 0;
    this.heartbeat = null;
  }

  connect() {
    if (this.stopped) return;
    this.h.onStatus('connecting');
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      // 端末に保存した鍵で自動ログイン（なければサーバーが新しく作って渡してくれる）
      const token = loadToken();
      ws.send(JSON.stringify(token ? { t: 'hello', v: PROTOCOL_VERSION, token } : { t: 'hello', v: PROTOCOL_VERSION }));
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.handle(msg);
    };
    ws.onclose = () => {
      this.joined = false;
      clearInterval(this.heartbeat);
      if (this.ws === ws) this.ws = null;
      if (!this.stopped) {
        this.h.onStatus('reconnecting');
        this.scheduleRetry();
      }
    };
    ws.onerror = () => { /* onclose で処理する */ };
  }

  handle(msg) {
    if (msg.t === 'welcome') {
      this.joined = true;
      this.retryMs = 1000;
      this.lastSent = { x: 0, y: 0 };
      clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => this.raw({ t: 'hb' }), HEARTBEAT_MS);
      this.h.onStatus('online');
      this.h.onWelcome(msg);
    } else if (msg.t === 's') {
      this.h.onSnapshot(msg);
    } else if (msg.t === 'hit' || msg.t === 'tile' || msg.t === 'crop' || msg.t === 'inv' || msg.t === 'gain' || msg.t === 'notice'
      || msg.t === 'job' || msg.t === 'jobs' || msg.t === 'shot') {
      this.h.onEvent(msg);
    } else if (msg.t === 'dead') {
      this.h.onDead(msg);
    } else if (msg.t === 'token') {
      if (typeof msg.token === 'string') saveToken(msg.token);
    } else if (msg.t === 'kicked') {
      // 別の画面・端末で同じアカウントが入った。こちらは再接続しない
      this.stopped = true;
      this.h.onStatus('kicked');
    } else if (msg.t === 'full') {
      this.h.onStatus('full');
    } else if (msg.t === 'bad_version') {
      this.stopped = true;
      this.h.onStatus('bad_version');
    }
  }

  scheduleRetry() {
    const wait = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
    setTimeout(() => this.connect(), wait);
  }

  /**
   * 毎フレーム呼んでよい。変化したときと定期的にだけ実際に送る
   * @param {{x, y}} [pos] 今の位置。止まったときに一緒に送り、サーバーの位置を合わせてもらう
   */
  sendInput(x, y, now = performance.now(), pos = null, run = false) {
    if (!this.joined) return;
    const qx = Math.round(x * 20) / 20;
    const qy = Math.round(y * 20) / 20;
    const changed = qx !== this.lastSent.x || qy !== this.lastSent.y || run !== !!this.lastSent.r;
    const moving = qx !== 0 || qy !== 0;
    const gap = now - this.lastSentAt;
    if (gap < MIN_SEND_GAP_MS) return;
    if (changed || (moving && gap >= INPUT_SEND_MS)) {
      const msg = { t: 'in', x: qx, y: qy };
      if (run) msg.r = 1;
      if (!moving && pos) {
        msg.px = Math.round(pos.x * 10) / 10;
        msg.py = Math.round(pos.y * 10) / 10;
      }
      this.raw(msg);
      this.lastSent = { x: qx, y: qy, r: run };
      this.lastSentAt = now;
    }
  }

  /** 行動ボタン（slot = 手に持っている枠。-1 は素手） */
  act(slot = -1) {
    if (this.joined) this.raw({ t: 'act', s: slot });
  }

  /** 攻撃（slot = 手に持っている枠。-1 は素手） */
  attack(slot = -1, target = null, facing = null) {
    if (!this.joined) return;
    const m = { t: 'atk', s: slot };
    if (target) m.tg = target;
    if (facing) m.f = facing;
    this.raw(m);
  }

  /** 持ち物の入れ替え・装備（-1 は装備欄） */
  move(a, b) {
    if (this.joined) this.raw({ t: 'mv', a, b });
  }

  /** 手に持つ枠（乗り物に乗る・降りる） */
  hold(slot) {
    if (this.joined) this.raw({ t: 'hold', s: slot });
  }

  /** 職業を選ぶ */
  pickJob(job) {
    if (this.joined) this.raw({ t: 'job', j: job });
  }

  /** クラフト */
  craft(recipeId) {
    if (this.joined) this.raw({ t: 'craft', r: recipeId });
  }

  /** 持ち物の i 番目を使う（食べる） */
  use(i) {
    if (this.joined) this.raw({ t: 'use', i });
  }

  /** 死亡後、新しい人生を始める */
  respawn() {
    this.raw({ t: 'respawn' });
  }

  raw(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  get isOnline() {
    return this.joined;
  }
}
