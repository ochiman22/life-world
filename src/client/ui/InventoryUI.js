// 持ち物の画面と、アイテムを得たときのお知らせ表示

import { ITEMS, itemName } from '../../shared/items.js';
import { itemIconUrl } from './itemIcons.js';

const NOTICE_TEXT = {
  inv_full: '持ち物がいっぱいです',
  drank: '水を飲んだ',
  salt_water: '海の水はそのままでは飲めない（煮沸が必要）',
  not_hungry: 'お腹はいっぱいです',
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
    if (!this.el.panel.hidden) this.render();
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
    this.toast(NOTICE_TEXT[code] || code, null, code === 'inv_full' || code === 'not_hungry');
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
