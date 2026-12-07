// 持ち物の画面と、アイテムを得たときのお知らせ表示

import { ITEMS, itemName } from '../../shared/items.js';
import { itemIconUrl } from './itemIcons.js';

const HOTBAR_SIZE = 8;

const NOTICE_TEXT = {
  inv_full: '持ち物がいっぱいです',
  drank: '水を飲んだ',
  salt_water: '海の水はそのままでは飲めない（煮沸が必要）',
  not_hungry: 'お腹はいっぱいです',
  no_seed: '種がない（草むらを採集すると見つかることがある）',
  no_water: '水がない（川や湖で「くむ」）',
  watered: '水をやった',
  growing: '育っている。明日まで待とう',
};

export class InventoryUI {
  /**
   * @param {{button: HTMLElement, panel: HTMLElement, grid: HTMLElement, close: HTMLElement, toasts: HTMLElement}} el
   */
  constructor(el) {
    this.el = el;
    this.slots = [];
    this.onUse = null; // 枠をタップしたとき（食べ物なら食べる）
    const toggle = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setOpen(el.panel.hidden);
    };
    el.button.addEventListener('pointerdown', toggle);
    el.close.addEventListener('pointerdown', toggle);
    el.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  setOpen(open) {
    this.el.panel.hidden = !open;
    this.el.button.setAttribute('aria-expanded', String(open));
    if (open) this.render();
  }

  /** @param {{slots: Array<{id, n}|null>}} inv */
  setInventory(inv) {
    this.slots = inv.slots;
    this.updateBadge();
    this.renderHotbar();
    if (!this.el.panel.hidden) this.render();
  }

  /** 画面下のホットバー：持ち物の最初の8枠。食べ物はタップで食べる */
  renderHotbar() {
    const bar = this.el.hotbar;
    if (!bar) return;
    if (!this.hotCells) {
      this.hotCells = [];
      for (let i = 0; i < HOTBAR_SIZE; i++) {
        const cell = document.createElement('div');
        cell.className = 'hot';
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const s = this.slots[i];
          if (s && ITEMS[s.id] && ITEMS[s.id].food && this.onUse) this.onUse(i);
        });
        bar.append(cell);
        this.hotCells.push(cell);
      }
    }
    this.hotCells.forEach((cell, i) => {
      const s = this.slots[i];
      const key = s ? s.id + ':' + s.n : '';
      if (cell.dataset.key === key) return;
      cell.dataset.key = key;
      cell.textContent = '';
      cell.classList.toggle('usable', !!(s && ITEMS[s.id] && ITEMS[s.id].food));
      cell.removeAttribute('aria-label');
      if (!s) return;
      const img = document.createElement('img');
      img.src = itemIconUrl(s.id);
      img.alt = itemName(s.id);
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(s.n);
      cell.setAttribute('aria-label', `${itemName(s.id)} ${s.n}個${ITEMS[s.id].food ? '（タップで食べる）' : ''}`);
      cell.append(img, n);
    });
  }

  updateBadge() {
    const used = this.slots.filter(Boolean).length;
    this.el.button.dataset.count = used ? String(used) : '';
  }

  render() {
    const grid = this.el.grid;
    grid.textContent = '';
    this.slots.forEach((s, index) => {
      const cell = document.createElement('div');
      cell.className = 'slot';
      if (s) {
        const def = ITEMS[s.id];
        if (def && def.food) {
          cell.classList.add('usable');
          cell.setAttribute('role', 'button');
          cell.setAttribute('aria-label', `${itemName(s.id)}を食べる`);
          cell.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            if (this.onUse) this.onUse(index);
          });
        }
        const img = document.createElement('img');
        img.src = itemIconUrl(s.id);
        img.alt = itemName(s.id);
        const n = document.createElement('span');
        n.className = 'n';
        n.textContent = String(s.n);
        cell.title = itemName(s.id);
        cell.append(img, n);
      }
      grid.append(cell);
    });
  }

  /** アイテムを得たときの小さな表示 */
  gain(id, n) {
    this.toast(`+${n} ${itemName(id)}`, itemIconUrl(id));
  }

  notice(code, item) {
    if (code === 'ate') {
      this.toast(`${itemName(item)}を食べた`, itemIconUrl(item));
      return;
    }
    if (code === 'planted') {
      this.toast(`${itemName(item)}をまいた`, itemIconUrl(item));
      return;
    }
    const warn = ['inv_full', 'not_hungry', 'no_seed', 'no_water', 'salt_water'].includes(code);
    this.toast(NOTICE_TEXT[code] || code, null, warn);
  }

  toast(text, icon, warn = false) {
    const t = document.createElement('div');
    t.className = 'toast' + (warn ? ' warn' : '');
    if (icon) {
      const img = document.createElement('img');
      img.src = icon;
      img.alt = '';
      t.append(img);
    }
    t.append(document.createTextNode(text));
    this.el.toasts.append(t);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 1400);
    setTimeout(() => t.remove(), 1900);
  }
}
