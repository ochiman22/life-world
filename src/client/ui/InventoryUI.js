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
  not_yours: '他の人が置いたものは壊せない',
  safe_zone: '安全地帯の中では攻撃できない',
  job_full: 'その職業は選べない（満員か準備中）',
  job_only: 'その職業の人しか作れない',
  no_ammo: '弾がない',
  no_fuel: '燃料がない（作業台で作れる）',
  cooked: '焼けた',
  cant_place: 'ここには置けない（人が立っている）',
  boiled: '海水を煮沸して、飲み水にした',
  need_bench: '作業台の近くで作ろう',
  no_materials: '材料が足りない',
  unknown: '作れない',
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
    this.selected = -1; // ホットバーで選んでいる枠（手に持っているもの）。-1 は素手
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

  /** 手に持っているアイテムのid（素手なら null） */
  get held() {
    const s = this.selected >= 0 ? this.slots[this.selected] : null;
    return s ? s.id : null;
  }

  /**
   * ホットバーの枠をタップしたとき：
   * ・別の枠 → その枠を手に持つ
   * ・選んでいる食べ物の枠 → 食べる
   * ・選んでいるそれ以外の枠 → 手放す（素手）
   */
  tapHotbar(i) {
    const s = this.slots[i];
    if (this.selected === i) {
      if (s && ITEMS[s.id] && ITEMS[s.id].food && this.onUse) this.onUse(i);
      else this.selected = -1;
    } else {
      this.selected = i;
    }
    this.renderSelection();
    if (this.onSelect) this.onSelect(this.selected);
  }

  renderSelection() {
    if (!this.hotCells) return;
    this.hotCells.forEach((cell, i) => cell.classList.toggle('sel', i === this.selected));
    if (this.el.heldLabel) {
      const id = this.held;
      this.el.heldLabel.textContent = id ? itemName(id) : '素手';
    }
  }

  /** 画面下のホットバー：持ち物の最初の8枠。タップで手に持つ */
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
          this.tapHotbar(i);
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
      cell.setAttribute('aria-label', `${itemName(s.id)} ${s.n}個${ITEMS[s.id].food ? '（選んでもう一度タップで食べる）' : ''}`);
      cell.append(img, n);
    });
    this.renderSelection();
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
    const warn = ['inv_full', 'not_hungry', 'no_seed', 'no_water', 'salt_water', 'not_yours', 'cant_place', 'need_bench', 'no_materials', 'safe_zone', 'job_full', 'job_only', 'no_ammo', 'no_fuel'].includes(code);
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
