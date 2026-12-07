// 体力・空腹・水分のゲージと、死亡画面

import { DEATH_CAUSES } from '../../shared/survival.js';

const LOW = 25; // これを下回ったらゲージを点滅させる

export class LifeUI {
  /**
   * @param {{hp, food, water, death, cause, lived, respawn}} el
   */
  constructor(el) {
    this.el = el;
    this.warned = { food: false, water: false };
    this.onRespawn = null; // 「新しい人生を始める」が押されたとき（ワールド画面が設定する）
    el.respawn.addEventListener('click', () => {
      el.respawn.disabled = true;
      if (this.onRespawn) this.onRespawn();
    });
    el.death.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** @param {[number, number, number]} st 体力・空腹・水分 */
  setStats(st, toast) {
    const [hp, food, water, stamina] = st;
    this.bar(this.el.hp, hp);
    this.bar(this.el.food, food);
    this.bar(this.el.water, water);
    if (stamina !== undefined && this.el.stamina) this.bar(this.el.stamina, stamina);
    // 少なくなったときに一度だけ知らせる
    if (toast) {
      if (food < LOW && !this.warned.food) toast('お腹がすいてきた');
      if (water < LOW && !this.warned.water) toast('喉がかわいてきた');
    }
    this.warned.food = food < LOW;
    this.warned.water = water < LOW;
  }

  /** スタミナだけ更新する（走っている間は毎フレーム） */
  setStamina(value) {
    if (this.el.stamina) this.bar(this.el.stamina, value);
  }

  bar(el, value) {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    el.style.setProperty('--v', v + '%');
    const text = el.querySelector('b');
    if (text) text.textContent = `${v}/100`;
    el.classList.toggle('low', v < LOW);
    el.setAttribute('aria-valuenow', String(v));
  }

  showDeath(cause, livedSec) {
    this.el.cause.textContent = `死因：${DEATH_CAUSES[cause] || cause}`;
    const sec = Math.max(0, Math.round(livedSec || 0));
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const text = d > 0 ? `${d}日${h}時間` : h > 0 ? `${h}時間${m}分` : `${m}分${s}秒`;
    this.el.lived.textContent = `生きた時間：${text}`;
    this.el.respawn.disabled = false;
    this.el.death.hidden = false;
  }

  hideDeath() {
    this.el.death.hidden = true;
    this.warned = { food: false, water: false };
  }
}
